import test from "node:test";
import assert from "node:assert/strict";
import {
  changedPal,
  palDraftKey,
  palPreviewRequest,
  palSaveRequest,
  savedPal,
  validatedPalDraft,
} from "../src/lib/studio-pal-editor.ts";
import { MobileRequest, validateMobileAction } from "../src/lib/studio-mobile.ts";
const workspaceId = crypto.randomUUID();
const profileId = crypto.randomUUID();
const version = "2026-12-11T12:22:00Z";
const first = { path: workspaceId + "/pals/first.png", description: "A green clay artist." };
const second = {
  path: workspaceId + "/pals/second.png",
  description: "Change the jacket to yellow.",
};
const details = {
  business_pal: {
    ...second,
    name: "Scout",
    color: "#62c2ad",
    personality: "Warm and practical",
    profileId,
  },
  business_pal_history: [first, second, first],
};
const { draft } = savedPal(workspaceId, version, details);

test("Your Pal opens the saved identity, newest look first with duplicate paths removed", () => {
  assert.equal(savedPal(workspaceId, version, details).profileId, profileId);
  assert.equal(draft.name, "Scout");
  assert.equal(draft.color, "#62C2AD");
  assert.deepEqual(draft.looks, [second, first]);
  assert.equal(changedPal({ ...draft, color: "#111111" }, draft), true);
  assert.equal(changedPal({ ...draft, prompt: "Change the jacket" }, draft), false);
  assert.equal(savedPal(workspaceId, version, null).draft.name, "Pip");
  assert.equal(
    savedPal(workspaceId, version, { business_pal: { path: "other/pals/foreign.png" } }).draft.path,
    "",
  );
});

test("Draft recovery is scoped, strips temporary links and rejects foreign artwork", () => {
  assert.notEqual(palDraftKey("one", "one"), palDraftKey("two", "one"));
  assert.notEqual(palDraftKey("one", "one"), palDraftKey("one", "two"));
  assert.deepEqual(
    validatedPalDraft(workspaceId, { ...draft, looks: [{ ...second, url: "temporary" }, first] }),
    draft,
  );
  assert.throws(() => validatedPalDraft("other", draft));
  assert.throws(() => validatedPalDraft(workspaceId, { ...draft, path: "unlisted" }));
  assert.throws(() => validatedPalDraft(workspaceId, { ...draft, color: "red" }));
});

test("Preview uses the chosen look and color. An interrupted request can resume after reopening", () => {
  const direction = { ...draft, path: first.path, prompt: "Show the whole character." };
  const { request, body } = palPreviewRequest(direction);
  const input = validateMobileAction(MobileRequest.parse({ version: 1, workspaceId, ...body }));
  assert.equal(input.palDesign.referencePath, first.path);
  assert.equal(input.palDesign.mainColor, draft.color);
  const retry = validatedPalDraft(
    workspaceId,
    JSON.parse(JSON.stringify({ ...direction, request })),
  );
  assert.equal(palPreviewRequest(retry).body.requestId, request.id);
  for (const edit of [
    { path: second.path },
    { color: "#123456" },
    { prompt: "A different look" },
    { name: "Pip" },
  ]) {
    assert.notEqual(palPreviewRequest({ ...retry, ...edit }).body.requestId, request.id);
  }
});

test("Saving sends selected artwork, original version and personality without generating again", () => {
  const request = palSaveRequest({ ...draft, path: first.path, prompt: "Unused directions" });
  const input = validateMobileAction(MobileRequest.parse({ version: 1, workspaceId, ...request }));
  assert.equal(input.action, "saveBusinessPal");
  assert.equal(input.palDesign.expectedUpdatedAt, version);
  assert.equal(input.palDesign.personality, "Warm and practical");
  assert.equal(input.palDesign.description, first.description);
  assert.equal(input.palDesign.path, first.path);
  assert.equal(input.requestId, undefined);
  assert.throws(() => palSaveRequest({ ...draft, path: "missing" }));
});
