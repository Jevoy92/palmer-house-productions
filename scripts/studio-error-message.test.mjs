import test from "node:test";
import assert from "node:assert/strict";
import { studioErrorMessage } from "../src/lib/studio-error-message.ts";
test("member errors retain specific account and credit recovery directions", () => {
  for (const message of [
    "Your session has expired. Sign in again.",
    "Not enough credits. Open membership & usage.",
    "Brand DNA changed. Reload before saving.",
  ])
    assert.equal(studioErrorMessage(new Error(message)), message);
});
test("runtime and validation failures give readable next steps", () => {
  assert.doesNotMatch(
    studioErrorMessage(
      new Error("Cannot destructure property '__extends' of '__toESM(...).default'"),
    ),
    /__extends|__toESM/,
  );
  assert.match(studioErrorMessage(new Error('[{"code":"invalid_type"}]')), /Review the fields/);
});
test("a lost response asks members to check completion before repeating work", () => {
  assert.match(studioErrorMessage(new TypeError("Failed to fetch")), /whether your work completed/);
});
