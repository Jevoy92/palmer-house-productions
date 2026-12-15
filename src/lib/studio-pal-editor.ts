import { z } from "zod";
import { assertWorkspaceStoragePath } from "./studio-recovery.ts";

const look = z.object({
  path: z.string().min(1).max(600),
  description: z.string().trim().min(8).max(1200),
});
export type PalLook = z.infer<typeof look>;
const color = z.string().regex(/^#[0-9a-f]{6}$/i);
const fields = z.object({
  name: z.string().max(60),
  personality: z.string().max(1600),
  color,
  prompt: z.string().max(1200),
  path: z.string().max(600),
  version: z.string().min(1).max(80),
  looks: z.array(look),
  request: z.object({ id: z.string().uuid(), key: z.string() }).optional(),
});
export type PalDraft = z.infer<typeof fields>;

function validPath(workspace: string, value: string) {
  try {
    return assertWorkspaceStoragePath(workspace, value).startsWith(workspace + "/pals/");
  } catch {
    return false;
  }
}

const brandDetails = z.object({
  business_pal: z.record(z.string(), z.unknown()).catch({}),
  business_pal_history: z.array(z.unknown()).catch([]),
});
const identity = z.object({
  name: z.string().trim().min(1).max(60).catch("Pip"),
  color: color.catch("#D7B4FF"),
  personality: z
    .string()
    .trim()
    .min(3)
    .max(1600)
    .catch("Warm, curious and practical. Help turn ideas into useful content."),
  profileId: z.string().uuid().optional().catch(undefined),
});
const savedLook = look.extend({
  description: look.shape.description.catch("A character inspired by my business."),
});

export function savedPal(workspace: string, version: string, details: unknown) {
  const source = brandDetails.safeParse(details).data;
  const current = source?.business_pal ?? {};
  const saved = identity.parse(current);
  const looks: PalLook[] = [];
  let path = "";
  for (const [index, entry] of [
    current,
    ...(source?.business_pal_history ?? []).reverse(),
  ].entries()) {
    const parsed = savedLook.safeParse(entry);
    if (
      !parsed.success ||
      !validPath(workspace, parsed.data.path) ||
      looks.some((item) => item.path === parsed.data.path)
    )
      continue;
    if (!index) path = parsed.data.path;
    looks.push(parsed.data);
  }
  const draft: PalDraft = {
    version,
    looks,
    path,
    prompt: "",
    color: saved.color.toUpperCase(),
    name: saved.name === "My business Pal" ? "Pip" : saved.name,
    personality: saved.personality,
  };
  return { draft, profileId: saved.profileId };
}

export const palDraftKey = (account: string, workspace: string) =>
  `studio:your-pal:v1:${account}:${workspace}`;

// Strip transient fields (especially expiring signed URLs) before use or storage.
export function validatedPalDraft(workspace: string, value: unknown) {
  const draft = fields.parse(value);
  if (
    draft.looks.some((item) => !validPath(workspace, item.path)) ||
    (draft.path && !draft.looks.some((item) => item.path === draft.path))
  )
    throw new Error("The saved artwork is unavailable in this workspace.");
  return draft;
}

export function changedPal(draft: PalDraft, saved: PalDraft) {
  return (
    draft.name.trim() !== saved.name.trim() ||
    draft.personality.trim() !== saved.personality.trim() ||
    draft.path !== saved.path ||
    draft.color !== saved.color
  );
}

export function hasPalDraft(draft: PalDraft, saved: PalDraft) {
  return (
    changedPal(draft, saved) ||
    draft.prompt.length > 0 ||
    draft.looks.some((look) => !saved.looks.some((savedLook) => look.path === savedLook.path))
  );
}

export function palPreviewRequest(draft: PalDraft) {
  const palDesign = {
    name: draft.name.trim(),
    description: draft.prompt.trim(),
    mainColor: draft.color,
    referencePath: draft.path || undefined,
  };
  const key = JSON.stringify(palDesign);
  const request = draft.request?.key === key ? draft.request : { key, id: crypto.randomUUID() };
  return { request, body: { action: "businessPal", requestId: request.id, palDesign } };
}

export function palSaveRequest(draft: PalDraft) {
  const selected = draft.looks.find((item) => item.path === draft.path);
  if (!selected) throw new Error("Choose a look for your Pal first.");
  return {
    action: "saveBusinessPal",
    palDesign: {
      name: draft.name.trim(),
      personality: draft.personality.trim(),
      mainColor: draft.color,
      expectedUpdatedAt: draft.version,
      ...selected,
    },
  };
}
