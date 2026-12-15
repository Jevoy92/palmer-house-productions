import { z } from "zod";
import { PalActionProposal } from "./studio-mobile.ts";

export type ChatActionKind = "campaign" | "calendar" | "memory";
export const postChannels = ["Instagram", "Facebook", "LinkedIn", "TikTok", "YouTube"];

// The working copy may have empty required fields while a member is editing.
const actionDraft = z.object({
  question: z.string().max(3000),
  proposal: PalActionProposal.extend({
    title: z.string().max(100),
    body: z.string().max(2000),
  }).optional(),
  confirmed: z.boolean(),
  pendingId: z.string().uuid().optional(),
});
export type ChatActionDraft = z.infer<typeof actionDraft>;

export function chatActionKey(
  user: string,
  workspace: string,
  conversation: string,
  kind: ChatActionKind,
) {
  return `studio-action-v1:${user}:${workspace}:${conversation}:${kind}`;
}

// Do not overwrite a newer draft or remove another tab's pending receipt.
export function openChatAction(key: string, storage = localStorage) {
  let original = storage.getItem(key);
  const draft: ChatActionDraft =
    original === null
      ? { question: "", confirmed: false }
      : actionDraft.parse(JSON.parse(original));
  return {
    draft,
    save(next: ChatActionDraft | null) {
      if (storage.getItem(key) !== original) {
        throw new Error("The draft changed in another tab. Reopen it before continuing.");
      }
      const value = next && (next.question || next.proposal) ? JSON.stringify(next) : null;
      if (value === null) storage.removeItem(key);
      else storage.setItem(key, value);
      original = value;
    },
  };
}

export function reviewChatAction(
  kind: ChatActionKind,
  question: string,
  result: unknown,
): ChatActionDraft {
  const parsed = PalActionProposal.safeParse(result);
  if (!parsed.success) throw new Error("The draft could not be read. Retry to retrieve it.");
  const { title, body, goal, audience, channel, publishAt } = parsed.data;
  const selected = postChannels.find((name) => name.toLowerCase() === channel.toLowerCase());
  return {
    question,
    confirmed: false,
    proposal: {
      title,
      body,
      goal: kind === "campaign" ? goal : "",
      audience: kind === "campaign" ? audience : "",
      channel: kind === "calendar" ? selected || "" : "",
      publishAt: kind === "calendar" && publishAt ? new Date(publishAt).toISOString() : "",
    },
  };
}

export function localPlanTime(iso: string) {
  if (!iso) return "";
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export function canSubmitChatAction(kind: ChatActionKind, draft: ChatActionDraft) {
  const p = draft.proposal;
  if (!p) return draft.question.trim().length >= 3 && draft.question.length <= 3000;
  return (
    PalActionProposal.safeParse(p).success &&
    (kind !== "calendar" ||
      (draft.confirmed && postChannels.includes(p.channel) && Boolean(p.publishAt)))
  );
}

export function chatActionRequest(kind: ChatActionKind, draft: ChatActionDraft) {
  if (!canSubmitChatAction(kind, draft)) throw new Error("Review the fields before continuing.");
  const requestId = draft.pendingId ?? crypto.randomUUID();
  return draft.proposal
    ? { action: "applyPalAction", requestId, actionKind: kind, proposal: draft.proposal }
    : { action: "preparePalAction", requestId, actionKind: kind, question: draft.question };
}

export function chatActionReceipt(kind: ChatActionKind, data: unknown) {
  const receipt = z
    .object({
      id: z.string().uuid(),
      status: z.literal("saved"),
      kind: z.literal(kind),
    })
    .safeParse(data);
  if (!receipt.success) throw new Error("Studio hasn’t confirmed the save. Retry to check it.");
  return receipt.data.id;
}
