import { PalStory } from "./pal-story.ts";
import { z } from "zod";
export const inspirationPals = [
  "kiana",
  "kareem",
  "ryder",
  "raquel",
  "cyrus",
  "clara",
  "silas",
  "samira",
] as const;
export const InspirationBrief = z.object({
  title: z.string().trim().min(3).max(140),
  campaign: z.string().trim().min(3).max(140),
  lane: z.enum(["spotlight", "reel", "evergreen", "system"]),
  goal: z.string().min(10).max(400),
  audience: z.string().min(3).max(400),
  hook: z.string().min(5).max(400),
  caption: z.string().min(20).max(2400),
  why: z.string().min(20).max(600),
  channel: z.enum(["Instagram", "TikTok", "LinkedIn", "YouTube", "Facebook"]),
  format: z.enum(["Reel", "Carousel", "Talking head", "Short video", "Video tutorial"]),
  minutes: z.number().int().min(5).max(90),
  shots: z.array(z.string().min(5).max(260)).length(3),
  followups: z.array(z.string().min(5).max(180)).length(2),
  visual: z.string().min(30).max(1400),
  story: PalStory.optional(),
  research: z
    .object({
      status: z.enum(["used", "disabled", "unavailable", "not_needed"]),
      checkedAt: z.string().optional(),
      sources: z
        .array(z.object({ title: z.string().max(180), url: z.string().url().max(2048) }))
        .max(3),
      notice: z.string().optional(),
    })
    .optional(),
});
export type InspirationBody = z.infer<typeof InspirationBrief>;
export type Inspiration = {
  id: string;
  workspace_id: string;
  campaign_id: string;
  pal: (typeof inspirationPals)[number];
  revision: number;
  body: InspirationBody;
  image_path: string;
  image_url?: string;
  suggested_date: string;
  state: "suggested" | "planned" | "archived";
  checks: number[];
  vote: number;
  created_at: string;
  updated_at: string;
};
export type InspirationSnapshot = {
  ideas: Inspiration[];
  daily?: Inspiration[];
  slots: {
    pal: string;
    current_id: string | null;
    needs_refill: boolean;
    preparing: boolean;
    retry_at: string | null;
    error: string | null;
  }[];
};
export function currentInspirations(snapshot: InspirationSnapshot) {
  const ids = new Set(snapshot.slots.map((s) => s.current_id));
  return snapshot.ideas
    .filter((i) => ids.has(i.id))
    .sort((a, b) => inspirationPals.indexOf(a.pal) - inspirationPals.indexOf(b.pal));
}
export function suggestedDate(anchor: string, pal: string) {
  const date = new Date(anchor + "T12:00:00Z");
  date.setUTCDate(
    date.getUTCDate() +
      Math.max(0, inspirationPals.indexOf(pal as (typeof inspirationPals)[number])),
  );
  return date.toISOString().slice(0, 10);
}
// The AI contract remains three shots. Only owner edits can extend a checklist.
const OwnerBrief = InspirationBrief.extend({
  shots: z.array(z.string().trim().min(5).max(260)).min(3).max(24),
});
export const InspirationRequest = z
  .discriminatedUnion("action", [
    z.object({ action: z.literal("snapshot"), workspaceId: z.string().uuid() }),
    z.object({
      action: z.literal("prepare"),
      workspaceId: z.string().uuid(),
      today: z.iso.date(),
      daily: z.boolean().optional(),
      requested: z.boolean().optional(),
    }),
    z.object({
      action: z.literal("feedback"),
      workspaceId: z.string().uuid(),
      id: z.string().uuid(),
      vote: z.number().int().min(-1).max(1),
      reason: z
        .enum(["", "Not relevant", "Wrong tone", "Too much effort", "Already covered"])
        .default(""),
    }),
    z.object({
      action: z.literal("save"),
      workspaceId: z.string().uuid(),
      id: z.string().uuid(),
      expectedUpdatedAt: z.string().datetime({ offset: true }),
      body: OwnerBrief,
      checks: z.array(z.number().int().min(0).max(23)).max(24),
      date: z.iso.date(),
      planned: z.boolean(),
      publishAt: z.string().datetime({ offset: true }),
    }),
  ])
  .refine(
    (input) =>
      input.action !== "save" ||
      (input.checks.every((n) => n < input.body.shots.length) &&
        new Set(input.checks).size === input.checks.length),
    { message: "Each check must refer to a different shot in this post.", path: ["checks"] },
  );
