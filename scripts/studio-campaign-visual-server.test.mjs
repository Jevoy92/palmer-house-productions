import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import * as contract from "../src/lib/studio-campaign-visual.ts";
import * as art from "../src/lib/studio-art-direction.ts";
const wid = "11111111-1111-4111-8111-111111111111",
  cid = "22222222-2222-4222-8222-222222222222",
  rid = "33333333-3333-4333-8333-333333333333";
function fixture({
  missingCampaign = false,
  existing = false,
  referencePath,
  uploadFailure = false,
  historyFailure = false,
} = {}) {
  let generated = 0,
    charged = 0,
    inserts = [];
  const queries = [];
  const client = {
    from(table) {
      const filters = {};
      const builder = {
        select() {
          return builder;
        },
        eq(k, v) {
          filters[k] = v;
          return builder;
        },
        maybeSingle: async () => {
          queries.push({ table, filters });
          if (table === "campaigns")
            return {
              data: missingCampaign
                ? null
                : {
                    id: cid,
                    title: "Sourdough",
                    topic: "Fermentation",
                    goal: "Teach",
                    audience: "Bakers",
                  },
              error: null,
            };
          if (filters.id === rid)
            return {
              data: existing
                ? { id: rid, campaign_id: cid, metadata: { visualRole: "campaign_cover" } }
                : null,
              error: null,
            };
          return {
            data: {
              kind: "image",
              metadata: {
                storagePath: referencePath,
                mimeType: "image/jpeg",
                visualRole: "personal_reference",
              },
            },
            error: null,
          };
        },
        insert: async (value) => {
          inserts.push(value);
          return { error: null };
        },
      };
      return builder;
    },
    storage: {
      from() {
        return {
          download: async () => ({
            data: new Blob([new Uint8Array([255, 216, 255, 0])]),
            error: null,
          }),
          upload: async () => ({ error: uploadFailure ? new Error("offline") : null }),
        };
      },
    },
  };
  const mocks = {
    "./studio-campaign-visual": contract,
    "./studio-art-direction": art,
    "./studio-art-direction.server": {
      recentStudioArtwork: async (_client, workspaceId) => {
        assert.equal(workspaceId, wid);
        if (historyFailure) throw new Error("Recent artwork could not load");
        return [];
      },
    },
    "./studio-auth.server": {
      authorizedStudioClient: async () => ({ client, user: { id: "actor" } }),
    },
    "./studio-credit-runtime.server": {
      currentStudioUsageId: () => "reservation-test",
      StudioCreditReconciliationError: class extends Error {},
      withStudioCredits: async (_a, operation, work) => {
        assert.equal(operation, "image");
        charged++;
        return work();
      },
    },
    "./ai.server": {
      generateStudioImage: async () => {
        generated++;
        return { bytes: new Uint8Array([255, 216, 255]), mimeType: "image/jpeg", extension: "jpg" };
      },
    },
    "./studio-knowledge": { loadWorkspaceKnowledge: async () => "Brand palette" },
    "./studio-artifact.server": { validateImageBytes: () => {} },
    "./studio-brand-logo.server": { loadStudioBrandLogo: async () => null },
  };
  const module = { exports: {} };
  vm.runInNewContext(
    ts.transpileModule(
      fs.readFileSync(
        new URL("../src/lib/studio-campaign-visual.server.ts", import.meta.url),
        "utf8",
      ),
      { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
    ).outputText,
    {
      exports: module.exports,
      module,
      require: (n) => {
        if (!mocks[n]) throw Error(n);
        return mocks[n];
      },
      Buffer,
      Uint8Array,
      Error,
    },
  );
  return {
    run: (patch = {}) =>
      module.exports.createCampaignVisual(
        { workspaceId: wid, accessToken: "test-only" },
        contract.CampaignVisualRequest.parse({ campaignId: cid, role: "campaign_cover", ...patch }),
        rid,
      ),
    stats: () => ({ generated, charged, inserts, queries }),
  };
}
test("foreign or missing campaigns are rejected before billing or generation", async () => {
  const f = fixture({ missingCampaign: true });
  await assert.rejects(f.run(), /workspace/);
  assert.equal(f.stats().charged, 0);
  assert.equal(f.stats().generated, 0);
});
test("recovered image returns its original ID without charging again", async () => {
  const f = fixture({ existing: true });
  assert.equal((await f.run()).assetId, rid);
  assert.equal(f.stats().charged, 0);
});
test("reference path escape is rejected before model use", async () => {
  const f = fixture({ referencePath: "other-business/photo.jpg" });
  await assert.rejects(f.run({ referenceAssetId: cid }), /Upload a new photo/);
  assert.equal(f.stats().generated, 0);
  assert.equal(f.stats().charged, 0);
});
test("generated thumbnail is saved with separate role and never changes campaign selection", async () => {
  const f = fixture();
  await f.run({ role: "video_thumbnail", variation: 2 });
  const s = f.stats();
  assert.equal(s.generated, 1);
  assert.equal(s.charged, 1);
  assert.equal(s.inserts.length, 1);
  assert.equal(s.inserts[0].metadata.visualRole, "video_thumbnail");
  assert.equal(s.inserts[0].campaign_id, cid);
  assert.equal(s.inserts[0].id, rid);
  assert.ok(s.queries.every((q) => q.filters.workspace_id === wid));
});
test("storage failures do not create broken campaign image records", async () => {
  const f = fixture({ uploadFailure: true });
  await assert.rejects(f.run(), /could not be saved/);
  assert.equal(f.stats().inserts.length, 0);
});

test("artwork history failure prevents new cover charges and generation", async () => {
  const f = fixture({ historyFailure: true });
  await assert.rejects(f.run(), /Recent artwork/);
  assert.equal(f.stats().charged, 0);
  assert.equal(f.stats().generated, 0);
});
