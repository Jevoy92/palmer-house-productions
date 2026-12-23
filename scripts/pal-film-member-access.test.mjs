import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import * as contract from "../src/lib/pal-film/contract.ts";
import * as planner from "../src/lib/pal-film/planner.ts";
import * as share from "../src/lib/pal-film/share.ts";
import * as validate from "../src/lib/pal-film/validate.ts";
import * as policy from "../src/lib/pal-film/export-policy.ts";
import * as context from "../src/lib/pal-film/story-context.ts";
import * as requestContract from "../src/lib/studio-film.ts";
import { oatFacts, oatBrand, oatWorkspaceId as wid } from "../src/lib/pal-film/fixtures/oat-and-co.ts";
const foreign = "99999999-9999-4999-8999-999999999999";

function fixture({ foreignFile = false } = {}) {
  let adminCalls = 0, writes = 0, rpcCalls = 0;
  const queries = [], signed = [];
  const day = planner.localDateIn("UTC");
  const manifest = planner.planDay({ workspaceId: wid, localDate: day, timeZone: "UTC", brand: oatBrand,
    facts: oatFacts.slice(0, 1), history: [], pals: ["clara"] }).slots[0].manifest;
  const admin = {
    from(table) {
      const filters = {}, builder = {
        select() { return builder; }, eq(k, v) { filters[k] = v; return builder; },
        order() { return builder; }, gte() { return builder; }, lte() { return builder; }, limit() { return builder; },
        async maybeSingle() { queries.push({ table, filters }); return { data: { enabled: true, time_zone: "UTC" }, error: null }; },
        then(resolve, reject) {
          queries.push({ table, filters });
          const data = table === "studio_film_facts" ? [{ id: oatFacts[0].id, workspace_id: wid, status: "approved", body: oatFacts[0] }]
            : [{ workspace_id: wid, local_date: day, pal: "clara", status: "ready", generation: 1, fact_id: oatFacts[0].id,
                manifest, bytes: 900000, block_code: null,
                video_path: `${foreignFile ? foreign : wid}/film.mp4`, cover_path: `${wid}/cover.jpg` }];
          return Promise.resolve({ data, error: null }).then(resolve, reject);
        },
        async insert() { writes++; return { error: null }; }, async upsert() { writes++; return { error: null }; },
      };
      return builder;
    },
    async rpc() { rpcCalls++; return { data: 0, error: null }; },
    storage: { from: () => ({ async createSignedUrls(paths) {
      signed.push(...paths); return { data: paths.map(path => ({ path, signedUrl: `https://private.example/${path}` })), error: null };
    } }) },
  };
  const mocks = {
    "./pal-film/contract.ts": contract, "./pal-film/planner.ts": planner, "./pal-film/share.ts": share,
    "./pal-film/validate.ts": validate, "./pal-film/export-policy.ts": policy, "./pal-film/story-context.ts": context,
    "./studio-film": requestContract,
    "./studio-auth.server": { authorizedStudioClient: async (_token, requested) => {
      if (requested !== wid) throw new Error("Workspace access required.");
      return { user: { id: "actor" }, role: "owner" };
    } },
    "./studio-credit-runtime.server": { isStudioOperator: () => true, studioBillingAdmin: () => { adminCalls++; return admin; } },
    "./studio-error-message": { studioErrorMessage: error => error.message },
  };
  const module = { exports: {} };
  vm.runInNewContext(ts.transpileModule(readFileSync("src/lib/studio-film.server.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports: module.exports, module, require: name => {
    if (!(name in mocks)) throw new Error(`Unexpected import: ${name}`); return mocks[name];
  }, process: { env: {} }, Response, Request, console, Intl, Date });
  const call = (payload, auth = true) => module.exports.handleStudioFilms(new Request("http://localhost/api/studio/films", {
    method: "POST", headers: auth ? { authorization: "Bearer isolated-test-session" } : {}, body: JSON.stringify(payload),
  }));
  return { call, queries, signed, counts: () => ({ adminCalls, writes, rpcCalls }) };
}
test("anonymous members cannot read private films", async () => {
  const f = fixture(), response = await f.call({ action: "snapshot", workspaceId: wid }, false);
  assert.equal(response.status, 401); assert.equal(f.counts().adminCalls, 0);
});
test("cross-workspace access stops before private storage or admin reads", async () => {
  const f = fixture(), response = await f.call({ action: "snapshot", workspaceId: foreign });
  assert.equal(response.status, 400); assert.equal(f.counts().adminCalls, 0); assert.equal(f.signed.length, 0);
});
test("existing ready films remain readable without creating new work", async () => {
  const f = fixture(), response = await f.call({ action: "snapshot", workspaceId: wid });
  const result = await response.json();
  assert.equal(response.status, 200); assert.equal(result.slots[0].status, "ready");
  assert.equal(result.slots[0].film.caption, oatFacts[0].caption);
  assert.equal(f.signed.length, 2); assert.ok(f.signed.every(path => path.startsWith(`${wid}/`)));
  assert.equal(f.counts().writes, 0); assert.equal(f.counts().rpcCalls, 0);
  assert.ok(f.queries.every(query => query.filters.workspace_id === wid));
});
test("foreign file paths never receive private addresses", async () => {
  const f = fixture({ foreignFile: true }), response = await f.call({ action: "snapshot", workspaceId: wid });
  const result = await response.json();
  assert.equal(f.signed.length, 0); assert.equal(result.slots[0].status, "blocked");
  assert.equal(result.slots[0].film, undefined);
});
test("operator cannot enable a workspace for a removed export path", async () => {
  const f = fixture(), response = await f.call({ action: "flag", workspaceId: wid, enabled: true, timeZone: "UTC" });
  assert.equal(response.status, 400); assert.match((await response.json()).error, /not connected/);
  assert.equal(f.counts().writes, 0);
});