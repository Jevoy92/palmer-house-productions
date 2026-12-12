import { z } from "zod";
import { questMissionIDs } from "./studio-quest-catalog.ts";

const base = z.object({ version: z.literal(1), workspaceId: z.string().uuid() });
const postID = z.string().uuid();
export const QuestRequest = z.discriminatedUnion("action", [
  base.extend({ action: z.literal("questHome") }),
  base.extend({ action: z.literal("questPostStatus"), takeID: postID }),
  base.extend({
    action: z.literal("questPublish"),
    takeID: postID,
    missionID: z.enum(questMissionIDs),
    caption: z.string().trim().min(1).max(2000),
    path: z.string().regex(/^[a-f0-9-]{36}\/journey\/[a-f0-9-]{36}\.mp4$/),
    seconds: z.number().positive().max(60.1),
    fullVideoURL: z
      .string()
      .url()
      .max(2000)
      .refine((value) => {
        const u = new URL(value);
        return u.protocol === "https:" && !u.username && !u.password;
      })
      .optional(),
  }),
  ...(["questJoin", "questLeave"] as const).map((action) =>
    base.extend({ action: z.literal(action), challengeID: z.string().min(1).max(80) }),
  ),
  base.extend({ action: z.literal("questReact"), postID, liked: z.boolean(), saved: z.boolean() }),
  base.extend({
    action: z.literal("questReport"),
    postID,
    reason: z.string().trim().min(1).max(1000),
  }),
  base.extend({ action: z.literal("questBlock"), postID }),
  base.extend({ action: z.literal("questRemove"), postID }),
]);

// Bounded ISO base media parsing: verify the uploaded MP4 has a video track and a real <=60s duration.
export function questMP4Seconds(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const text = (i: number) => String.fromCharCode(...bytes.subarray(i, i + 4));
  type Box = { type: string; start: number; end: number };
  function boxes(start: number, end: number): Box[] {
    const result: Box[] = [];
    for (let i = start; i < end; ) {
      if (i + 8 > end || result.length > 10000) throw new Error("Invalid video container.");
      let size = view.getUint32(i);
      let header = 8;
      if (size === 1) {
        if (i + 16 > end) throw new Error("Invalid video container.");
        size = Number(view.getBigUint64(i + 8));
        header = 16;
      }
      if (size === 0) size = end - i;
      if (!Number.isSafeInteger(size) || size < header || i + size > end)
        throw new Error("Invalid video container.");
      result.push({ type: text(i + 4), start: i + header, end: i + size });
      i += size;
    }
    return result;
  }
  const top = boxes(0, bytes.length),
    moov = top.find((b) => b.type === "moov");
  if (!moov || !top.some((b) => b.type === "ftyp") || !top.some((b) => b.type === "mdat"))
    throw new Error("Choose a playable MP4 video.");
  const children = boxes(moov.start, moov.end),
    mvhd = children.find((b) => b.type === "mvhd");
  if (!mvhd) throw new Error("The video has no duration.");
  const v = bytes[mvhd.start];
  if (v !== 0 && v !== 1) throw new Error("Unsupported video duration.");
  const scaleAt = mvhd.start + (v === 1 ? 20 : 12),
    durationAt = scaleAt + 4;
  if (durationAt + (v === 1 ? 8 : 4) > mvhd.end) throw new Error("Invalid video duration.");
  const scale = view.getUint32(scaleAt),
    duration = v === 1 ? Number(view.getBigUint64(durationAt)) : view.getUint32(durationAt);
  const seconds = duration / scale;
  const video = children
    .filter((b) => b.type === "trak")
    .some((track) => {
      const media = boxes(track.start, track.end).find((b) => b.type === "mdia");
      if (!media) return false;
      const h = boxes(media.start, media.end).find((b) => b.type === "hdlr");
      return !!h && h.start + 12 <= h.end && text(h.start + 8) === "vide";
    });
  if (!video || !Number.isFinite(seconds) || seconds <= 0 || seconds > 60.1)
    throw new Error("Choose a video excerpt up to 60 seconds.");
  return seconds;
}
