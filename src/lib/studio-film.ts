import { z } from "zod";
import { filmPals, type FilmPal, type FilmStatus } from "./pal-film/contract.ts";
import { FilmFactInput } from "./pal-film/planner.ts";

/** Client-safe contract for Daily Pal Stories finished films. */
export const filmEventKinds = [
  "viewed",
  "share_opened",
  "share_cancelled",
  "downloaded",
  "caption_copied",
  "shared_as_is",
  "too_similar",
  "wrong_for_us",
  "wrong_fact",
  "love_this_style",
] as const;
export type FilmEventKind = (typeof filmEventKinds)[number];
const workspaceId = z.string().uuid();
export const FilmRequest = z.discriminatedUnion("action", [
  z.object({ action: z.literal("snapshot"), workspaceId }),
  z.object({ action: z.literal("fact_save"), workspaceId, fact: FilmFactInput }),
  z.object({ action: z.literal("fact_approve"), workspaceId, id: z.string().uuid() }),
  z.object({ action: z.literal("fact_revoke"), workspaceId, id: z.string().uuid() }),
  z.object({
    action: z.literal("event"),
    workspaceId,
    localDate: z.iso.date(),
    pal: z.enum(filmPals),
    kind: z.enum(filmEventKinds),
  }),
  z.object({
    action: z.literal("flag"),
    workspaceId,
    enabled: z.boolean(),
    timeZone: z.string().min(2).max(64),
  }),
]);
export type FilmFactView = z.infer<typeof FilmFactInput> & {
  id: string;
  status: "pending" | "approved" | "revoked";
};
export type FilmSlotView = {
  pal: FilmPal;
  localDate: string;
  status: FilmStatus;
  code: string | null;
  /** Present only for a verified, playable export. */
  film?: {
    videoUrl: string;
    coverUrl: string;
    caption: string;
    description: string;
    takeaway: string;
    durationMs: number;
    bytes: number;
    fileName: string;
    evidence: { source: string; date: string }[];
  };
};
export type FilmSnapshot = {
  enabled: boolean;
  operator: boolean;
  canApprove: boolean;
  timeZone: string;
  localDate: string;
  slots: FilmSlotView[];
  earlier: FilmSlotView[];
  facts: FilmFactView[];
};
/** Honest, private status wording. Nothing here is shown as a delivered film. */
export function filmStatusLabel(slot: Pick<FilmSlotView, "status" | "code">) {
  switch (slot.status) {
    case "ready":
      return "Ready to share";
    case "queued":
      return "Waiting to be made";
    case "resolving":
    case "timing":
    case "rendering":
    case "verifying":
      return "In production";
    case "retrying":
      return "Trying again";
    case "insufficient_material":
      return "Needs an approved fact";
    case "blocked":
      return slot.code === "source_revoked" ? "Withdrawn" : "Not delivered";
  }
}
