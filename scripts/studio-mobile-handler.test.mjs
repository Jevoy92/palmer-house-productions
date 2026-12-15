import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { webcrypto } from "node:crypto";
import * as contract from "../src/lib/studio-mobile.ts";
import * as errors from "../src/lib/studio-error-message.ts";
const workspace = "11111111-1111-4111-8111-111111111111",
  conversation = "22222222-2222-4222-8222-222222222222",
  requestId = "33333333-3333-4333-8333-333333333333";
function fixture({ fail = false, pending = false, profileID = null } = {}) {
  const operations = new Map();
  let calls = 0;
  let lastInput;
  const builder = (result, mutate) => {
    const value = {
      then(resolve) {
        mutate?.();
        return Promise.resolve(result).then(resolve);
      },
    };
    for (const method of ["select", "eq", "order", "limit", "maybeSingle"])
      value[method] = () => value;
    return value;
  };
  const client = {
    async rpc(name, args) {
      if (name === "studio_pal_history")
        return { data: [{ role: "user", body: "Earlier shared history" }], error: null };
      if (name === "apply_studio_pal_action")
        return { data: { id: requestId, kind: args.action_kind, status: "saved" }, error: null };
      throw new Error("Unexpected RPC " + name);
    },
    from(table) {
      return builder({
        error: null,
        data:
          table === "conversations"
            ? { id: conversation, pal: "ryder", pal_profile_id: profileID }
            : [],
      });
    },
  };
  const admin = {
    async rpc(_name, input) {
      const key = input.request_key;
      let op = operations.get(key);
      if (op) return { data: op.hash !== input.input_hash ? { state: "mismatch" } : op };
      op = { state: pending ? "working" : "claimed", hash: input.input_hash };
      operations.set(key, op);
      return { data: op };
    },
    from() {
      return {
        update(values) {
          return builder({ error: null }, () => {
            const op = operations.get(requestId);
            Object.assign(op, values);
          });
        },
      };
    },
  };
  const mocks = {
    "./studio-error-message": errors,
    "./studio-mobile": contract,
    "./studio-auth.server": {
      async authorizedStudioClient(_token, wid) {
        if (wid !== workspace) throw new Error("You do not have access to this workspace.");
        return { client, user: { id: "test-actor" } };
      },
    },
    "./studio-credit-runtime.server": {
      studioBillingAdmin: () => admin,
      withStudioCredits: (_a, _b, fn) => fn(),
      StudioCreditReconciliationError: class extends Error {},
    },
    "./studio-server": {
      async askStudioPal({ data }) {
        lastInput = data;
        calls++;
        if (fail) throw new Error("Membership is inactive");
        return { response: { reply: "A useful next step" } };
      },
    },
    "./studio-memory-server": { loadStudioMemory: async () => ({ entries: [] }) },
    "./studio-knowledge": { loadWorkspaceKnowledge: async () => "" },
    "./pal-personas": { personaPrompt: () => "" },
    "./ai.server": {},
  };
  const module = { exports: {} };
  vm.runInNewContext(
    ts.transpileModule(
      fs.readFileSync(new URL("../src/lib/studio-mobile.server.ts", import.meta.url), "utf8"),
      { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
    ).outputText,
    {
      exports: module.exports,
      module,
      require: (name) => {
        if (!(name in mocks)) throw new Error(name);
        return mocks[name];
      },
      crypto: webcrypto,
      TextEncoder,
      TextDecoder,
      Response,
      Error,
    },
  );
  const input = {
    version: 1,
    workspaceId: workspace,
    conversationId: conversation,
    requestId,
    pal: "kiana",
    action: "reply",
    question: "Help me find an angle",
  };
  const request = (patch = {}, token = true) =>
    new Request("https://studio.test/api/studio/mobile", {
      method: "POST",
      headers: token ? { authorization: "Bearer synthetic-test-token-not-a-credential" } : {},
      body: JSON.stringify({ ...input, ...patch }),
    });
  return {
    handle: module.exports.handleMobileStudio,
    request,
    calls: () => calls,
    lastInput: () => lastInput,
  };
}
test("mobile service rejects missing auth and cross-workspace access before AI", async () => {
  const f = fixture();
  assert.equal((await f.handle(f.request({}, false))).status, 401);
  assert.equal(
    (await f.handle(f.request({ workspaceId: "44444444-4444-4444-8444-444444444444" }))).status,
    403,
  );
  assert.equal(f.calls(), 0);
});
test("network retry returns the completed paid reply without another generation", async () => {
  const f = fixture();
  const first = await f.handle(f.request());
  const second = await f.handle(f.request());
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), await second.json());
  assert.equal(f.calls(), 1);
  assert.equal((await f.handle(f.request({ question: "Changed after sending" }))).status, 409);
});
test("failed generation is explicit and cached; pending calls do not invite a duplicate", async () => {
  const f = fixture({ fail: true });
  assert.equal((await f.handle(f.request())).status, 422);
  assert.equal((await f.handle(f.request())).status, 422);
  assert.equal(f.calls(), 1);
  const p = fixture({ pending: true });
  assert.equal((await p.handle(p.request())).status, 409);
  assert.equal(p.calls(), 0);
});
test("oversized bodies are rejected before authorization or generation", async () => {
  const f = fixture();
  assert.equal((await f.handle(f.request({ question: "x".repeat(25000) }))).status, 413);
  assert.equal(f.calls(), 0);
});

test("mobile reply uses the saved custom identity, not client impersonation", async () => {
  const profileID = "66666666-6666-4666-8666-666666666666";
  const f = fixture({ profileID });
  assert.equal(
    (
      await f.handle(
        f.request({ palProfileId: "77777777-7777-4777-8777-777777777777", pal: "kareem" }),
      )
    ).status,
    200,
  );
  assert.equal(f.lastInput().palProfileId, profileID);
  assert.equal(f.lastInput().pal, "ryder");
  const standard = fixture();
  await standard.handle(standard.request({ palProfileId: profileID }));
  assert.equal(standard.lastInput().palProfileId, undefined);
});

test("Pal reply receives the combined ongoing history", async () => {
  const f = fixture();
  const r = await f.handle(f.request());
  assert.equal(r.status, 200);
  assert.equal(f.lastInput().recentMessages[0].body, "Earlier shared history");
});
test("calendar actions require explicit date and channel before saving", async () => {
  const f = fixture();
  const r = await f.handle(
    f.request({
      action: "applyPalAction",
      actionKind: "calendar",
      proposal: { title: "A post", body: "Useful content" },
    }),
  );
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /channel and date/);
  assert.equal(f.calls(), 0);
});
test("reviewed actions save without another paid model request", async () => {
  const f = fixture();
  const r = await f.handle(
    f.request({
      action: "applyPalAction",
      actionKind: "memory",
      proposal: { title: "My voice", body: "Keep my captions direct" },
    }),
  );
  assert.equal(r.status, 200);
  assert.equal((await r.json()).status, "saved");
  assert.equal(f.calls(), 0);
});
