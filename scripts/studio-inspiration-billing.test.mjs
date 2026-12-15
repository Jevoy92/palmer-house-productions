import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import * as stories from "../src/lib/pal-story.ts";
import * as artwork from "../src/lib/studio-art-direction.ts";
import * as inspiration from "../src/lib/studio-inspiration.ts";
import * as errors from "../src/lib/studio-error-message.ts";

const workspaceId = "00000000-0000-4000-8000-000000000001";
const brief = {
  title: "Bread at dawn",
  campaign: "Early mornings",
  lane: "spotlight",
  audience: "Local regulars",
  goal: "Visit the bakery",
  hook: "When does your loaf begin?",
  caption: "A morning in the bakery. Visit for the first batch.",
  why: "Customers can see when their bread is made.",
  channel: "Instagram",
  format: "Reel",
  minutes: 15,
  shots: ["Mix flour", "Knead dough", "Remove the loaf"],
  followups: ["Meet the baker", "Tour the kitchen"],
  visual: "A freshly sliced loaf on a wooden board in the morning light.",
  story: {
    beats: ["Start before sunrise.", "Look at that crust.", "Film the first cut."].map(
      (line, x) => ({
        line,
        alt: "A slice of bread",
        shapes: ["accent", "shadow"].map((ink, y) => ({
          ink,
          points: [
            { x, y },
            { x: 10, y: 10 },
            { x: 20, y: 5 },
          ],
        })),
      }),
    ),
  },
};

// Exercise the real handler, schemas and duplicate detection with no external I/O.
const handler = ts.transpileModule(
  readFileSync(new URL("../src/lib/studio-inspiration.server.ts", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText;

async function prepare(fields, { pending, recent = [], collision = false } = {}) {
  const events = [];
  let saved;
  const client = {
    from(table) {
      events.push(table);
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        order() {
          return this;
        },
        limit: () => ({ data: [] }),
        maybeSingle: () => ({ data: { business_name: "Loaf", description: "A local bakery" } }),
      };
    },
    storage: { from: () => ({ upload: () => ({ error: null }) }) },
  };
  const admin = {
    rpc(name, { action, payload }) {
      assert.equal(name, "studio_inspiration_action");
      events.push(action);
      if (action === "claim")
        return {
          data: { status: "claimed", pal: "kiana", revision: 1, token: "lease", recent, pending },
        };
      if (action === "draft" || action === "complete") {
        if (collision) return { data: { status: "paused", message: "Duplicate title" } };
        saved = payload;
        return { data: { status: action === "draft" ? "image_pending" : "ready" } };
      }
      return { data: {} };
    },
  };
  const mocks = {
    "./studio-inspiration": inspiration,
    "./studio-art-direction": artwork,
    "./studio-error-message": errors,
    "./pal-story": stories,
    "./pal-personas": { personaPrompt: () => "" },
    "./studio-art-direction.server": { recentStudioArtwork: () => [] },
    "./studio-brand-logo.server": { loadStudioBrandLogo: () => null },
    "./studio-creative-tools": {},
    "./studio-voice": { buildBrandVoiceContext: () => "" },
    "./studio-auth.server": { authorizedStudioClient: () => ({ client, user: { id: "member" } }) },
    "./studio-shared-research.server": {
      sharedPalResearch: () => ({ status: "disabled", sources: [] }),
      sharedResearchContext: () => "",
    },
    "./ai.server": {
      parseStructured: () => brief,
      generateStudioImage: () => ({
        extension: "png",
        mimeType: "image/png",
        bytes: Buffer.alloc(1),
      }),
    },
    "./studio-credit-runtime.server": {
      studioBillingAdmin: () => admin,
      async withStudioCredits(_auth, operation, work) {
        events.push("reserve:" + operation);
        try {
          const result = await work();
          events.push("charged");
          return result;
        } catch (error) {
          events.push("released");
          throw error;
        }
      },
    },
  };
  const exports = {};
  vm.runInNewContext(handler, {
    exports,
    Buffer,
    Response,
    Error,
    crypto,
    require(name) {
      if (!(name in mocks)) throw new Error("Unexpected import " + name);
      return mocks[name];
    },
  });
  const request = new Request("https://studio.invalid/api/studio/inspiration", {
    method: "POST",
    headers: { authorization: "Bearer synthetic" },
    body: JSON.stringify({
      action: "prepare",
      workspaceId,
      today: new Date().toISOString().slice(0, 10),
      ...fields,
    }),
  });
  const response = await exports.handleStudioInspiration(request);
  const result = await response.json();
  assert.equal(response.status, 200, result.error);
  return { events, result, saved };
}

test("old passive requests stop before claiming a slot or reserving credits", async () => {
  for (const fields of [{}, { daily: false }, { daily: true, requested: false }]) {
    const { events, result } = await prepare(fields);
    assert.equal(result.status, "paused");
    assert.match(result.message, /no credits were used/i);
    assert.deepEqual(events, []);
  }
});

test("an explicit browser refill charges once, after the draft is accepted", async () => {
  const { events, result, saved } = await prepare({ requested: true, daily: false });
  assert.equal(result.status, "image_pending");
  assert.equal(saved.body.title, brief.title);
  assert.equal(saved.token, "lease");
  assert.deepEqual(events, [
    "brand_profiles",
    "roll_dates",
    "claim",
    "studio_inspirations",
    "reserve:automatic_idea",
    "draft",
    "charged",
  ]);
});

test("a repeated title is rejected before writing and releases the idea reservation", async () => {
  const { events, result } = await prepare({ requested: true }, { recent: ["  BREAD AT DAWN  "] });
  assert.equal(result.status, "paused");
  assert.match(result.message, /too close/i);
  assert.deepEqual(events.slice(-3), ["reserve:automatic_idea", "released", "fail"]);
});

test("a competing Pal's duplicate at draft or artwork save releases that stage", async () => {
  const { saved } = await prepare({ requested: true });
  for (const pending of [undefined, saved.body]) {
    const { events, result } = await prepare({ requested: true }, { pending, collision: true });
    assert.equal(result.status, "paused");
    assert.equal(result.message, "Duplicate title");
    assert.deepEqual(events.slice(-4), [
      pending ? "reserve:automatic_visual" : "reserve:automatic_idea",
      pending ? "complete" : "draft",
      "released",
      "fail",
    ]);
  }
});

test("iPhone daily requests without the browser flag still prepare and finish a story", async () => {
  const draft = await prepare({ daily: true });
  assert.equal(draft.result.status, "image_pending");
  assert.deepEqual(draft.events.slice(1, 4), ["roll_dates", "daily_refill", "claim"]);
  const { events, result } = await prepare({ daily: true }, { pending: draft.saved.body });
  assert.equal(result.status, "ready");
  assert.deepEqual(events.slice(-3), ["reserve:automatic_visual", "complete", "charged"]);
});
