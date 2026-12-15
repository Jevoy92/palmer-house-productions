import { z } from "zod";
import { QuestRequest, questMP4Seconds } from "./studio-quest.ts";
import { validateStudioVideo } from "./studio-video.ts";

export function isQuestLink(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && value.length <= 2000;
  } catch {
    return false;
  }
}

const post = z.object({
  id: z.string().uuid(),
  author: z.string(),
  business: z.string(),
  caption: z.string(),
  missionID: z.string(),
  videoURL: z.string().refine(isQuestLink),
  fullVideoURL: z
    .string()
    .nullish()
    .transform((value) => (value && isQuestLink(value) ? value : null)),
  likes: z.number(),
  liked: z.boolean(),
  saved: z.boolean(),
  mine: z.boolean(),
});

export const questHome = z.object({
  posts: z.array(post),
  challenges: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      detail: z.string(),
      endsAt: z.string(),
      missionIDs: z.array(z.string()),
      joined: z.boolean(),
    }),
  ),
  leaderboard: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      business: z.string(),
      rank: z.number(),
      score: z.number(),
    }),
  ),
});

export type QuestHome = z.infer<typeof questHome>;
export type QuestPayload<T = z.infer<typeof QuestRequest>> = T extends unknown
  ? Omit<T, "version" | "workspaceId">
  : never;
export type QuestCall = (payload: QuestPayload, signal?: AbortSignal) => Promise<unknown>;

export function questCaptionKey(
  actor: string,
  workspace: string,
  mission: string,
  takeID?: string,
) {
  return `studio-quest-share-v1:${actor}:${workspace}:${mission}:${takeID ?? "new"}`;
}

export const questCaption = z.object({ caption: z.string().max(2000), link: z.string().max(2000) });

export async function inspectQuestClip(file: File, scope: string) {
  validateStudioVideo(file);
  const bytes = await file.arrayBuffer();
  const seconds = questMP4Seconds(new Uint8Array(bytes));
  // Derive an immutable upload ID from this member's take and its actual bytes.
  // Reselecting a clip after a lost response recovers the same source. Picking a
  // different excerpt must never publish the old file under the same path.
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  const key = new TextEncoder().encode(scope + ":" + Array.from(new Uint8Array(hash)).join("."));
  const id = new Uint8Array(await crypto.subtle.digest("SHA-256", key)).slice(0, 16);
  id[6] = (id[6] & 15) | 128;
  id[8] = (id[8] & 63) | 128;
  const hex = Array.from(id, (x) => x.toString(16).padStart(2, "0")).join("");
  const sourceID = [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
  return { file, seconds, sourceID };
}
export type QuestClip = Awaited<ReturnType<typeof inspectQuestClip>>;

const status = z.object({ posted: z.boolean() });
export async function shareQuestClip(
  input: {
    workspaceId: string;
    missionID: string;
    takeID?: string;
    clip: QuestClip;
    caption: string;
    link: string;
    confirmed: boolean;
  },
  call: QuestCall,
  upload: (path: string, file: File) => Promise<void>,
  signal: AbortSignal,
) {
  if (!input.confirmed) throw new Error("Confirm who will see the clip first.");
  const { clip, workspaceId, missionID, caption, link } = input;
  const takeID = input.takeID ?? clip.sourceID;
  const path = `${workspaceId}/journey/${clip.sourceID}.mp4`;
  const request = QuestRequest.safeParse({
    version: 1,
    workspaceId,
    action: "questPublish",
    takeID,
    missionID,
    path,
    seconds: clip.seconds,
    caption,
    fullVideoURL: link.trim() || undefined,
  });
  if (!request.success || request.data.action !== "questPublish") {
    throw new Error("Check the selected mission, caption and full video link before sharing.");
  }
  signal.throwIfAborted();
  const prior = status.safeParse(await call({ action: "questPostStatus", takeID }, signal));
  if (!prior.success)
    throw new Error("Couldn’t verify whether this clip is already shared. Try again.");
  if (prior.data.posted) return "existing";
  signal.throwIfAborted();
  await upload(path, clip.file);
  signal.throwIfAborted();
  const receipt = status.safeParse(await call(request.data, signal));
  if (!receipt.success || !receipt.data.posted) {
    throw new Error("Sharing wasn’t confirmed. Retry with this clip to check its status.");
  }
  return "posted";
}
