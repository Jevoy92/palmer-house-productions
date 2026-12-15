import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { webcrypto } from "node:crypto";
import { MobileRequest, validateMobileAction } from "../src/lib/studio-mobile.ts";
const wid = "11111111-1111-4111-8111-111111111111";
function fixture({ downloadFails = false, rpcError = null } = {}) {
  const paths = [],
    prompts = [],
    rpcs = [];
  const client = {
    from() {
      const b = {
        select() {
          return b;
        },
        eq() {
          return b;
        },
        single: async () => ({
          data: {
            business_name: "Bakery",
            brand_details: {
              business_pal: { path: wid + "/pals/saved.png", description: "old look" },
            },
          },
          error: null,
        }),
      };
      return b;
    },
    storage: {
      from: () => ({
        download: async (path) => {
          paths.push(path);
          return downloadFails
            ? { error: "missing" }
            : { data: new Blob(["image"], { type: "image/png" }) };
        },
        upload: async () => ({ error: null }),
        createSignedUrl: async () => ({ data: { signedUrl: "https://test.invalid/portrait.png" } }),
      }),
    },
    rpc: async (name, args) => {
      rpcs.push({ name, args });
      return {
        data: rpcError ? null : { status: "saved", profileId: "test-profile" },
        error: rpcError ? { message: rpcError } : null,
      };
    },
  };
  const mocks = {
    "./studio-credit-runtime.server": { withStudioCredits: async (_a, _b, fn) => fn() },
    "./studio-artifact.server": { validateImageBytes: () => {} },
    "./studio-recovery": {
      assertWorkspaceStoragePath: (w, p) => {
        if (!p.startsWith(w + "/") || p.includes("..")) throw Error("wrong workspace");
        return p;
      },
    },
    "./studio-image-brief": { palAvatarPrompt: (n, d) => n + " " + d },
    "./ai.server": {
      generateStudioImage: async (p, r) => {
        prompts.push({ p, r });
        return { bytes: Buffer.from("new"), mimeType: "image/png", extension: "png" };
      },
    },
  };
  const module = { exports: {} };
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync("src/lib/studio-business-pal.server.ts", "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    {
      exports: module.exports,
      module,
      require: (n) => {
        if (!(n in mocks)) throw Error(n);
        return mocks[n];
      },
      Buffer,
      crypto: webcrypto,
    },
  );
  return { ...module.exports, client, paths, prompts, rpcs };
}
test("appearance edits use the selected unsaved preview as reference", async () => {
  const f = fixture();
  await f.createBusinessPal({ workspaceId: wid }, f.client, {
    name: "Pip",
    description: "Blue jacket please",
    referencePath: wid + "/pals/preview.png",
  });
  assert.deepEqual(f.paths, [wid + "/pals/preview.png"]);
  assert.match(f.prompts[0].p, /Preserve their identity/);
  assert.ok(f.prompts[0].r.startsWith("data:image/png"));
});
test("cross-workspace and non-Pal references never reach the image provider", async () => {
  for (const referencePath of ["other/pals/test.png", wid + "/images/test.png"]) {
    const f = fixture();
    await assert.rejects(
      f.createBusinessPal({ workspaceId: wid }, f.client, {
        name: "Pip",
        description: "Blue jacket please",
        referencePath,
      }),
    );
    assert.equal(f.prompts.length, 0);
  }
});
test("missing source image fails before another paid generation", async () => {
  const f = fixture({ downloadFails: true });
  await assert.rejects(
    f.createBusinessPal({ workspaceId: wid }, f.client, {
      name: "Pip",
      description: "Blue jacket please",
    }),
  );
  assert.equal(f.prompts.length, 0);
});
test("saving sends artwork, editable name and personality to one atomic transaction", async () => {
  const f = fixture();
  const r = await f.saveBusinessPal(f.client, wid, {
    name: "Scout",
    description: "Clay sketch artist",
    path: wid + "/pals/a.png",
    personality: "Direct and kind",
    expectedUpdatedAt: "2026-12-11",
  });
  assert.equal(r.profileId, "test-profile");
  assert.equal(f.rpcs[0].name, "save_studio_business_pal_v2");
  assert.equal(f.rpcs[0].args.main_color, null);
  assert.equal(f.rpcs[0].args.personality_text, "Direct and kind");
  assert.equal(f.prompts.length, 0);
});
test("conflicting save preserves useful recovery message", async () => {
  const f = fixture({ rpcError: "Brand Identity changed. Refresh before saving." });
  await assert.rejects(
    f.saveBusinessPal(f.client, wid, {
      name: "Scout",
      description: "Clay sketch artist",
      path: wid + "/pals/a.png",
      expectedUpdatedAt: "old",
    }),
    /Refresh before saving/,
  );
});
test("mobile contract bounds appearance and personality inputs", () => {
  assert.throws(() =>
    MobileRequest.parse({
      version: 1,
      workspaceId: wid,
      action: "businessPal",
      palDesign: { name: "Pip", description: "x".repeat(1201) },
    }),
  );
  assert.throws(() =>
    validateMobileAction(
      MobileRequest.parse({
        version: 1,
        workspaceId: wid,
        action: "saveBusinessPal",
        palDesign: { name: "Pip", description: "Clay character" },
      }),
    ),
  );
});

test("chosen Pal color reaches the generator and invalid colors are rejected", async () => {
  const f = fixture();
  await f.createBusinessPal({ workspaceId: wid }, f.client, {
    name: "Pip",
    description: "A clay artist",
    mainColor: "#62C2AD",
  });
  assert.match(f.prompts[0].p, /#62C2AD/);
  assert.throws(() =>
    MobileRequest.parse({
      version: 1,
      workspaceId: wid,
      action: "businessPal",
      palDesign: { name: "Pip", description: "A clay artist", mainColor: "red;ignore" },
    }),
  );
});
