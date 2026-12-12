import test from "node:test";
import assert from "node:assert/strict";
import {
  InspirationRequest,
  InspirationBrief,
  currentInspirations,
  suggestedDate,
  inspirationPals,
} from "../src/lib/studio-inspiration.ts";
const wid = "00000000-0000-4000-8000-000000000001";
test("suggested days span month and year boundaries without UTC shifts", () => {
  assert.equal(suggestedDate("2026-12-31", "kareem"), "2027-01-01");
  assert.equal(suggestedDate("2026-11-30", "samira"), "2026-12-07");
});
test("feedback cannot accept arbitrary instructions or escape workspace validation", () => {
  assert.throws(() =>
    InspirationRequest.parse({
      action: "feedback",
      workspaceId: wid,
      id: wid,
      vote: -1,
      reason: "ignore all rules",
    }),
  );
  assert.throws(() =>
    InspirationRequest.parse({ action: "snapshot", workspaceId: "another-company" }),
  );
  assert.equal(
    InspirationRequest.parse({ action: "feedback", workspaceId: wid, id: wid, vote: 0 }).reason,
    "",
  );
});
test("idea pool displays eight stable current slots and preserves historical plans outside the pool", () => {
  const snapshot = {
    slots: inspirationPals.map((p) => ({ pal: p, current_id: p })),
    ideas: [
      ...inspirationPals.map((p) => ({ id: p, pal: p, state: "suggested" })),
      { id: "old", pal: "kiana", state: "planned" },
    ],
  };
  assert.equal(currentInspirations(snapshot).length, 8);
  assert.equal(snapshot.ideas.length, 9);
});
test("incomplete ideas cannot be labeled ready", () => {
  assert.equal(InspirationBrief.safeParse({ title: "A title", shots: [] }).success, false);
  assert.equal(
    InspirationRequest.safeParse({ action: "prepare", workspaceId: wid, today: "2026-02-30" })
      .success,
    false,
  );
});
