import test from "node:test";
import assert from "node:assert/strict";
import { StoryContext, checkStoryContext, storyCandidate } from "../src/lib/pal-film/story-context.ts";
import { planDay, filmContext } from "../src/lib/pal-film/planner.ts";
import { validateFilm } from "../src/lib/pal-film/validate.ts";
import { oatFacts, oatBrand, oatWorkspaceId } from "../src/lib/pal-film/fixtures/oat-and-co.ts";
import { diagnosticAllowed, diagnosticPaths, DiagnosticRequest } from "../src/lib/pal-film/diagnostic.ts";
import { verifyWorkerSignature } from "../src/lib/pal-film/worker-auth.ts";
import { createHmac } from "node:crypto";
import { workerPreflight } from "../workers/pal-film/preflight.ts";

const day = "2026-12-22";
const other = "99999999-9999-4999-8999-999999999999";
function story() {
  const { sourceNote, sourceDate, expiresOn, id, workspaceId, status, ...draft } = oatFacts[0];
  Object.assign(draft, {
    question: "Ready for a little crunch?", statement: "The lid keeps toppings separate.",
    reason: "Add toppings when you are ready.", payoff: "Keep the crunch", offer: "Discover your next bite",
    takeaway: "Keep the crunch for your next bite", caption: "Enjoy a little crunch when you are ready.",
  });
  return { contextVersion: 2, id, workspaceId, draft,
    sources: [{ id: "pack", kind: "offline_recording", locator: "fixture:package-description", retrievedOn: day,
      excerpt: "The lid keeps toppings separate. Add toppings when you are ready.", expiresOn: null, withdrawn: false }],
    claims: [
      { id: "separate", assertion: draft.statement, sourceIds: ["pack"], disputed: false },
      { id: "timing", assertion: draft.reason, sourceIds: ["pack"], disputed: false },
    ],
    lines: ["question", "statement", "reason", "payoff", "offer", "takeaway", "caption"].map(field => ({
      field, kind: ["statement", "reason"].includes(field) ? "claim" : "creative",
      claimIds: field === "statement" ? ["separate"] : field === "reason" ? ["timing"] : [],
    })), media: [],
  };
}
const plan = input => planDay({ workspaceId: oatWorkspaceId, localDate: day, timeZone: "UTC", brand: oatBrand,
  history: [], facts: [], pals: ["clara"], takenAt: `${day}T12:00:00.000Z`, ...input });

test("a sourced multi-detail story needs no advance owner approval and compiles a verified plan", () => {
  const input = story();
  assert.equal(StoryContext.safeParse(input).success, true);
  const candidate = storyCandidate(input, oatWorkspaceId, day);
  assert.equal(candidate.status, "verified");
  const slot = plan({ stories: [input] }).slots[0];
  assert.equal(slot.status, "queued");
  assert.equal(slot.manifest.claimRefs.length, 2);
  assert.equal(validateFilm(slot.manifest, filmContext([candidate], day)).ok, true);
  assert.equal(slot.manifest.share.caption, input.draft.caption);
});
test("missing evidence blocks the affected story", () => {
  const input = story(); input.claims[0].sourceIds = ["absent"];
  assert.ok(checkStoryContext(input, oatWorkspaceId, day).codes.includes("missing_source"));
  assert.equal(plan({ stories: [input] }).slots[0].manifest, null);
});
test("conflicting sources cannot be treated as proof", () => {
  const input = story(); input.claims[0].disputed = true;
  assert.ok(checkStoryContext(input, oatWorkspaceId, day).codes.includes("conflicting_sources"));
});
test("a source must actually contain support and factual lines must map to that support", () => {
  const input = story(); input.claims[0].assertion = "Sales doubled";
  assert.ok(checkStoryContext(input, oatWorkspaceId, day).codes.includes("unsupported_claim"));
  input.claims[0].assertion = input.draft.statement; input.draft.statement = "Sales doubled";
  assert.ok(checkStoryContext(input, oatWorkspaceId, day).codes.includes("unsupported_line"));
});
test("concrete proof cannot be smuggled into a creative line", () => {
  const input = story(); input.draft.payoff = "Enjoy 100% guaranteed results";
  assert.ok(checkStoryContext(input, oatWorkspaceId, day).codes.includes("creative_line_needs_review"));
});
test("unknown asset rights exclude that asset without stopping an illustrated story", () => {
  const input = story(); input.media = [{ id: "photo", kind: "photograph", locator: "https://example.com/photo",
    creator: "Example", license: "Unknown reuse terms", permission: "unknown", expiresOn: null, fallbackGlyph: "cup" }];
  const result = checkStoryContext(input, oatWorkspaceId, day);
  assert.equal(result.ok, true); assert.equal(result.usableMedia.length, 0); assert.equal(result.excludedMedia.length, 1);
  assert.equal(plan({ stories: [input] }).slots[0].status, "queued");
});
test("cross-workspace and withdrawn evidence cannot render", () => {
  assert.equal(storyCandidate(story(), other, day), null);
  const input = story(); input.sources[0].withdrawn = true;
  assert.equal(storyCandidate(input, oatWorkspaceId, day), null);
});
test("legacy approved fixtures still compile unchanged", () => {
  const slot = plan({ facts: oatFacts.slice(0, 1) }).slots[0];
  assert.equal(slot.status, "queued");
  assert.equal(slot.manifest.share.caption, oatFacts[0].caption);
  assert.equal(slot.manifest.claimRefs[0], `fact:${oatFacts[0].id}`);
});
test("a bare verified label without a trusted context does not bypass evidence checks", () => {
  assert.equal(plan({ facts: [{ ...oatFacts[0], status: "verified" }] }).slots[0].manifest, null);
});
test("diagnostic is default off, finite and accepts no arbitrary object path", () => {
  const run = oatWorkspaceId, now = 100000;
  assert.equal(diagnosticAllowed(run, undefined, undefined, now), false);
  assert.equal(diagnosticAllowed(run, run, String(now + 60000), now), true);
  assert.equal(diagnosticAllowed(run, run, String(now - 1), now), false);
  assert.equal(diagnosticAllowed(run, run, String(now + 3600000), now), false);
  assert.equal(diagnosticAllowed(other, run, String(now + 60000), now), false);
  assert.deepEqual(diagnosticPaths(run), [`_diagnostics/${run}/connection.mp4`, `_diagnostics/${run}/connection.jpg`]);
  assert.throws(() => diagnosticPaths("../customer"));
  assert.equal(DiagnosticRequest.safeParse({ action: "diagnostic_upload", runId: run, path: "customer/file" }).success, false);
});
test("worker refuses missing, invalid and stale signatures", () => {
  const key = "isolated-test-key-not-a-deployment-credential", body = '{"action":"claim","worker":"test"}', now = Date.now();
  const time = String(now), sign = createHmac("sha256", key).update(`${time}.${body}`).digest("hex");
  assert.equal(verifyWorkerSignature(key, time, sign, body, now), true);
  assert.equal(verifyWorkerSignature(undefined, time, sign, body, now), false);
  assert.equal(verifyWorkerSignature(key, time, "bad", body, now), false);
  assert.equal(verifyWorkerSignature(key, time, sign, body, now + 300001), false);
});
test("worker fonts match their recorded hashes and encoders are available", () => {
  assert.deepEqual(workerPreflight(), { fonts: 5, encoders: 2 });
});