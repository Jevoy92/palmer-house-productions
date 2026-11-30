import test from "node:test";
import assert from "node:assert/strict";
import { MobileRequest, validateMobileAction } from "../src/lib/studio-mobile.ts";
import { readJourney, approveJourneyVersion } from "../src/lib/studio-journey.ts";
const id = "11111111-1111-4111-8111-111111111111",
  second = "22222222-2222-4222-8222-222222222222";
test("mobile paid actions require recovery identifiers and the right inputs", () => {
  for (const action of ["reply", "brief", "analyze"])
    assert.throws(() =>
      validateMobileAction(MobileRequest.parse({ version: 1, workspaceId: id, action })),
    );
  assert.equal(
    validateMobileAction(
      MobileRequest.parse({
        version: 1,
        workspaceId: id,
        action: "reply",
        requestId: id,
        conversationId: id,
        question: "Help me make this",
      }),
    ).pal,
    "kiana",
  );
  assert.throws(() =>
    MobileRequest.parse({ version: 1, workspaceId: "other workspace", action: "memory" }),
  );
  assert.throws(() =>
    validateMobileAction(
      MobileRequest.parse({
        version: 1,
        workspaceId: id,
        action: "saveMemory",
        memory: { id, title: "Name", content: "My business" },
      }),
    ),
  );
});
const journey = {
  version: 1,
  conversationID: id,
  pal: "kiana",
  sourceText: "",
  goal: "",
  audience: "",
  message: "",
  cta: "",
  shots: [],
  checkedShots: [],
  caption: "",
  stage: "review",
  notes: [],
  events: [],
  media: [
    { id, name: "Cut one", path: `${id}/journey/${id}.mp4`, createdAt: "2026-11-30T07:00:00Z" },
  ],
};
test("native ISO dates reopen on web and approval belongs to the latest cut", () => {
  assert.ok(readJourney({ studio_journey: journey }));
  const approved = approveJourneyVersion(journey, id);
  assert.equal(approved.stage, "ready");
  assert.ok(approved.media[0].approvedAt);
  assert.equal(journey.media[0].approvedAt, undefined);
  const replaced = {
    ...approved,
    stage: "review",
    media: [...approved.media, { ...journey.media[0], id: second }],
  };
  assert.throws(() => approveJourneyVersion(replaced, id));
  assert.equal(replaced.media.at(-1).approvedAt, undefined);
  assert.equal(readJourney({ studio_journey: { ...journey, version: 2 } }), null);
});
