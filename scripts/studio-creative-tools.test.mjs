import test from "node:test";
import assert from "node:assert/strict";
import {
  dailyStudioSelection,
  studioVoiceTurnDecision,
  appendKeptStudioIdeas,
} from "../src/lib/studio-creative-tools.ts";
test("daily three is stable, unique and safe for a small or empty workspace", () => {
  const items = [1, 2, 3, 4, 5, 6, 7, 8];
  const selection = dailyStudioSelection(items, "2026-12-01");
  assert.deepEqual(selection, dailyStudioSelection(items, "2026-12-01"));
  assert.equal(new Set(selection).size, 3);
  assert.deepEqual(dailyStudioSelection([], "2026-12-01"), []);
  assert.equal(dailyStudioSelection([1, 2], "2026-12-01").length, 2);
  assert.deepEqual(dailyStudioSelection(items, "2026-12-01", 0), []);
});
test("voice waits for a real turn and never submits silence", () => {
  assert.equal(studioVoiceTurnDecision(1, true, 2), "wait");
  assert.equal(studioVoiceTurnDecision(4, true, 2), "send");
  assert.equal(studioVoiceTurnDecision(15, false, 15), "pause");
  assert.equal(studioVoiceTurnDecision(60, false, 60), "pause");
  assert.equal(studioVoiceTurnDecision(60, true, 0), "send");
  assert.equal(studioVoiceTurnDecision(NaN, true, 0), "pause");
  assert.equal(studioVoiceTurnDecision(4, true, -1), "pause");
});
test("kept ideas survive feed replacement without duplicates or another business's content", () => {
  const current = [{ id: "current", workspace_id: "a", vote: 0 }];
  const old = [
    { id: "kept", workspace_id: "a", vote: 0 },
    { id: "current", workspace_id: "a", vote: 0 },
    { id: "unliked", workspace_id: "a", vote: 0 },
    { id: "foreign", workspace_id: "b", vote: 0 },
  ];
  assert.deepEqual(
    appendKeptStudioIdeas(current, old, "a", new Set(["kept", "current", "foreign"])),
    [...current, { id: "kept", workspace_id: "a", vote: 1 }],
  );
  assert.equal(current.length, 1);
});
