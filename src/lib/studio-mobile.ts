import { z } from "zod";
import { palNames } from "./studio-model.ts";

export const MobileRequest = z.object({
  version: z.literal(1),
  workspaceId: z.string().uuid(),
  action: z.enum(["reply", "brief", "analyze", "memory", "saveMemory", "forgetMemory"]),
  requestId: z.string().uuid().optional(),
  conversationId: z.string().uuid().optional(),
  pal: z.enum(palNames).default("kiana"),
  question: z.string().trim().min(3).max(3000).optional(),
  website: z.string().url().max(500).optional(),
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
  if (["reply", "brief", "analyze"].includes(input.action) && !input.requestId)
    throw new Error("A request identifier is required.");
  if (["reply", "brief"].includes(input.action) && !input.conversationId)
    throw new Error("Open a conversation first.");
  if (input.action === "reply" && !input.question) throw new Error("Write a message first.");
  if (input.action === "analyze" && !input.website) throw new Error("Add a website first.");
  if (input.action === "saveMemory" && !input.memory) throw new Error("Add a memory first.");
  if (input.memory?.id && !input.memory.expectedRevision)
    throw new Error("Reload this memory before editing.");
  if (input.action === "forgetMemory" && (!input.memory?.id || !input.memory.expectedRevision))
    throw new Error("Reload this memory before removing it.");
  return input;
}
