import test from "node:test";
import assert from "node:assert/strict";
import {
  chatActionKey,
  openChatAction,
  chatActionRequest,
  chatActionReceipt,
  canSubmitChatAction,
  reviewChatAction,
  localPlanTime,
} from "../src/lib/studio-chat-action.ts";
import { MobileRequest, validateMobileAction } from "../src/lib/studio-mobile.ts";

function store() {
  const data = new Map();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  };
}
const proposal = {
  title: "New release",
  body: "Show a first look",
  goal: "Increase awareness",
  audience: "Local buyers",
};
const scope = ["member", "workspace", "thread", "campaign"];
const key = chatActionKey(...scope);

test("Action drafts survive reopening and isolate accounts, businesses, conversations and kinds", () => {
  const storage = store();
  const original = openChatAction(key, storage);
  const draft = reviewChatAction("campaign", "Latest release", proposal);
  draft.proposal.body = "";
  original.save(draft);
  assert.deepEqual(openChatAction(key, storage).draft, draft);
  assert.equal(canSubmitChatAction("campaign", draft), false);
  for (let i = 0; i < scope.length; i++) {
    const other = chatActionKey(...scope.with(i, "memory"));
    assert.equal(openChatAction(other, storage).draft.question, "");
  }
  storage.setItem(key, "not JSON");
  assert.throws(() => openChatAction(key, storage));
  assert.throws(() => original.save(null));
  assert.equal(storage.getItem(key), "not JSON");
});

test("Preparation and confirmation are separate. Retrying a pending request keeps its id and edited payload", () => {
  const storage = store();
  const local = openChatAction(key, storage);
  const start = { ...local.draft, question: "Build a campaign" };
  const prepare = chatActionRequest("campaign", start);
  assert.equal(prepare.action, "preparePalAction");
  local.save({ ...start, pendingId: prepare.requestId });
  assert.deepEqual(chatActionRequest("campaign", openChatAction(key, storage).draft), prepare);
  const review = reviewChatAction("campaign", start.question, proposal);
  review.proposal.title = "My edit";
  const save = chatActionRequest("campaign", review);
  assert.notEqual(save.requestId, prepare.requestId);
  assert.equal(save.action, "applyPalAction");
  assert.equal(save.proposal.title, "My edit");
  assert.equal(save.proposal.audience, proposal.audience);
  local.save({ ...review, pendingId: save.requestId });
  assert.deepEqual(chatActionRequest("campaign", openChatAction(key, storage).draft), save);
  for (const request of [prepare, save]) {
    validateMobileAction(
      MobileRequest.parse({
        version: 1,
        workspaceId: crypto.randomUUID(),
        conversationId: crypto.randomUUID(),
        ...request,
      }),
    );
  }
  local.save(null);
  assert.equal(storage.getItem(key), null);
});

test("Calendar plans require explicit confirmation of a supported channel and date", () => {
  const publishAt = "2027-02-13T08:17:00-08:00";
  const draft = reviewChatAction("calendar", "Plan our release", {
    ...proposal,
    channel: "instagram",
    publishAt,
  });
  assert.equal(draft.proposal.channel, "Instagram");
  assert.equal(new Date(localPlanTime(draft.proposal.publishAt)).getTime(), Date.parse(publishAt));
  assert.throws(() => chatActionRequest("calendar", draft));
  draft.confirmed = true;
  assert.ok(canSubmitChatAction("calendar", draft));
  for (const fields of [{ publishAt: "" }, { channel: "" }, { channel: "unknown" }]) {
    assert.throws(() =>
      chatActionRequest("calendar", { ...draft, proposal: { ...draft.proposal, ...fields } }),
    );
  }
});

test("Memory contains only reviewed fields and only a matching saved receipt confirms success", () => {
  const draft = reviewChatAction("memory", "Remember this release", proposal);
  assert.equal(draft.proposal.goal, "");
  assert.equal(draft.proposal.audience, "");
  const id = crypto.randomUUID();
  const receipt = { id, status: "saved", kind: "memory" };
  assert.equal(chatActionReceipt("memory", receipt), id);
  assert.throws(() => chatActionReceipt("campaign", receipt));
  assert.throws(() => chatActionReceipt("memory", { ...receipt, status: "pending" }));
  assert.throws(() => chatActionReceipt("memory", { ...receipt, id: null }));
});
