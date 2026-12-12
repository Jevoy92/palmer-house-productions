import { z } from "zod";
import { CampaignVisualRequest } from "./studio-campaign-visual.ts";
import { palNames } from "./studio-model.ts";

export const PalActionProposal = z.object({
  title: z.string().trim().min(1).max(100),
  body: z.string().trim().min(1).max(2000),
  goal: z.string().max(1000).default(""),
  audience: z.string().max(1000).default(""),
  channel: z.string().max(80).default(""),
  publishAt: z.string().datetime({ offset: true }).or(z.literal("")).default(""),
});
export const MobileRequest = z.object({
  version: z.literal(1),
  workspaceId: z.string().uuid(),
  action: z.enum([
    "reply",
    "replyStatus",
    "refreshResearch",
    "brief",
    "analyze",
    "memory",
    "saveMemory",
    "forgetMemory",
    "credits",
    "businessPal",
    "campaignVisual",
    "saveBusinessPal",
    "preparePalAction",
    "applyPalAction",
  ]),
  campaignVisual: CampaignVisualRequest.optional(),
  actionKind: z.enum(["campaign", "calendar", "memory"]).optional(),
  proposal: PalActionProposal.optional(),
  requestId: z.string().uuid().optional(),
  webResearch: z.boolean().optional(),
  palProfileId: z.string().uuid().optional(),
  palDesign: z
    .object({
      name: z.string().trim().min(1).max(60),
      description: z.string().trim().min(8).max(1200),
      path: z.string().max(600).optional(),
      expectedUpdatedAt: z.string().max(80).optional(),
      referencePath: z.string().max(600).optional(),
      mainColor: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional(),
      personality: z.string().trim().min(3).max(1600).optional(),
    })
    .optional(),
  conversationId: z.string().uuid().optional(),
  pal: z.enum(palNames).default("kiana"),
  question: z.string().trim().min(3).max(3000).optional(),
  website: z.string().trim().min(3).max(500).optional(),
  memory: z
    .object({
      id: z.string().uuid().optional(),
      title: z.string().trim().min(1).max(100),
      content: z.string().trim().min(1).max(2000),
      expectedRevision: z.number().int().positive().optional(),
    })
    .optional(),
});
export const StudioBrief = z.object({
  title: z.string().max(180),
  goal: z.string().max(1000),
  audience: z.string().max(1000),
  message: z.string().max(1000),
  cta: z.string().max(500),
  script: z.string().max(6000),
  shots: z.array(z.string().max(500)).max(8),
  caption: z.string().max(2000),
});
export function validateMobileAction(input: z.infer<typeof MobileRequest>) {
  if (
    [
      "reply",
      "replyStatus",
      "refreshResearch",
      "brief",
      "analyze",
      "businessPal",
      "campaignVisual",
      "preparePalAction",
      "applyPalAction",
    ].includes(input.action) &&
    !input.requestId
  )
    throw new Error("A request identifier is required.");
  if (
    ["reply", "brief", "preparePalAction", "applyPalAction"].includes(input.action) &&
    !input.conversationId
  )
    throw new Error("Open a conversation first.");
  if (input.action === "reply" && !input.question) throw new Error("Write a message first.");
  if (input.action === "analyze" && !input.website)
    throw new Error("Add a website or business name first.");
  if (input.action === "saveMemory" && !input.memory) throw new Error("Add a memory first.");
  if (input.memory?.id && !input.memory.expectedRevision)
    throw new Error("Reload this memory before editing.");
  if (input.action === "forgetMemory" && (!input.memory?.id || !input.memory.expectedRevision))
    throw new Error("Reload this memory before removing it.");
  if (["businessPal", "saveBusinessPal"].includes(input.action) && !input.palDesign)
    throw new Error("Describe your business Pal first.");
  if (
    input.action === "saveBusinessPal" &&
    (!input.palDesign?.path || !input.palDesign.expectedUpdatedAt)
  )
    throw new Error("Preview your Pal before saving.");
  if (input.action === "campaignVisual" && !input.campaignVisual)
    throw new Error("Choose a campaign and image direction first.");
  if (["preparePalAction", "applyPalAction"].includes(input.action) && !input.actionKind)
    throw new Error("Choose what your Pal should do.");
  if (input.action === "preparePalAction" && !input.question)
    throw new Error("Describe what you want to make.");
  if (input.action === "applyPalAction" && !input.proposal)
    throw new Error("Review your Pal’s proposal first.");
  if (
    input.action === "applyPalAction" &&
    input.actionKind === "calendar" &&
    (!input.proposal?.channel || !input.proposal?.publishAt)
  )
    throw new Error("Choose a channel and date before saving.");
  return input;
}
