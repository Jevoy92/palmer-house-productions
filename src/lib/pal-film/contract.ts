import { z } from "zod";

/**
 * Daily Pal Stories: the immutable film plan ("manifest") shared by the Studio
 * server and the render worker. A plan is never a Story. Only a verified,
 * playable export promoted by the server counts as delivery.
 * Brief: docs/daily-pal-stories/brief.md
 */
export const FILM_SCHEMA_VERSION = 1;
export const RENDERER_VERSION = "pal-film-1";
export const filmPals = [
  "kiana",
  "kareem",
  "ryder",
  "raquel",
  "cyrus",
  "clara",
  "silas",
  "samira",
] as const;
export type FilmPal = (typeof filmPals)[number];

/** Job lifecycle. `ready` is set only by the atomic promote step. */
export const filmStatuses = [
  "queued",
  "resolving",
  "timing",
  "rendering",
  "verifying",
  "ready",
  "retrying",
  "blocked",
  "insufficient_material",
] as const;
export type FilmStatus = (typeof filmStatuses)[number];
export const filmWorkerStages = ["resolving", "timing", "rendering", "verifying"] as const;

/** Original flat illustrations drawn by the renderer. No remote images. */
export const filmGlyphs = [
  "tile",
  "cup",
  "lid",
  "bowl",
  "jar",
  "grain",
  "box",
  "bag",
  "door",
  "clock",
  "calendar",
  "phone",
  "document",
  "tag",
  "leaf",
  "tool",
  "key",
  "heart",
] as const;
export type FilmGlyph = (typeof filmGlyphs)[number];

const line = (max: number) =>
  z
    .string()
    .trim()
    .min(2)
    .max(max)
    .refine((value) => !/[<>]|https?:|data:|javascript:/i.test(value), "unsafe text");
const glyph = z.enum(filmGlyphs);
const part = z.object({ label: line(22), glyph });

/** Registry of supported editing actions. Unknown components are rejected. */
export const filmComponents = {
  "question-hook@1": {
    params: z.object({ text: line(48), glyph }).strict(),
    actions: ["nudge", "push-in"],
    opening: "object-question",
  },
  "label-parts@1": {
    params: z.object({ text: line(48), parts: z.array(part).min(1).max(3) }).strict(),
    actions: ["outline"],
    opening: "labelled-parts",
  },
  "separate-flow@1": {
    params: z.object({ text: line(48), parts: z.array(part).length(2) }).strict(),
    actions: ["separate"],
    opening: "split",
  },
  "reveal-answer@1": {
    params: z.object({ text: line(48), from: glyph, to: glyph }).strict(),
    actions: ["pour"],
    opening: "mask-reveal",
  },
  "quiet-payoff@1": {
    params: z.object({ text: line(48), signature: line(40), glyph }).strict(),
    actions: ["settle"],
    opening: "quiet-object",
  },
  "kinetic-line@1": {
    params: z.object({ text: line(48) }).strict(),
    actions: ["snap", "freeze"],
    opening: "kinetic-type",
  },
  "compare-split@1": {
    params: z.object({ text: line(48), left: part, right: part }).strict(),
    actions: ["swap"],
    opening: "paired-choice",
  },
  "route-steps@1": {
    params: z.object({ text: line(48), steps: z.array(line(22)).min(2).max(3) }).strict(),
    actions: ["trace"],
    opening: "route",
  },
} as const;
export type FilmComponentId = keyof typeof filmComponents;

/**
 * Sound library. Every cue is an original tonal accent synthesised by the
 * renderer: no imitation of physical material, no foley. `ms` is the audible
 * length used to check that a cue ends inside its scene or declares a tail.
 */
export const filmSounds = {
  "sound:tick": { ms: 180, role: "accent" },
  "sound:tap": { ms: 240, role: "accent" },
  "sound:pulse": { ms: 520, role: "accent" },
  "sound:lift": { ms: 900, role: "accent" },
  "sound:resolve": { ms: 1600, role: "accent" },
  "sound:hush": { ms: 500, role: "dropout" },
  "sound:bed": { ms: 0, role: "stem" },
} as const;
export type FilmSoundId = keyof typeof filmSounds;

export const filmFonts = {
  "font:poppins-bold": "Poppins-Bold.ttf",
  "font:poppins-medium": "Poppins-Medium.ttf",
  "font:anton": "Anton-Regular.ttf",
  "font:dm-serif-display": "DMSerifDisplay-Regular.ttf",
  "font:caveat-bold": "Caveat-Bold.ttf",
} as const;
export type FilmFontId = keyof typeof filmFonts;

const ms = z.number().int().min(0).max(40000);
const hex = z.string().regex(/^#[0-9a-f]{6}$/i);
const id = z.string().regex(/^[a-z0-9][a-z0-9:._-]{0,79}$/i);

export const FilmScene = z
  .object({
    sceneId: id,
    startMs: ms,
    endMs: ms,
    component: z.string().max(40),
    purpose: z.string().trim().min(4).max(160),
    params: z.record(z.string(), z.unknown()),
    claimRefs: z.array(id).max(4),
    motionCues: z.array(z.object({ timeMs: ms, action: z.string().max(24) }).strict()).max(6),
    soundCues: z
      .array(z.object({ timeMs: ms, assetRef: id, tailMs: ms.optional() }).strict())
      .max(8),
  })
  .strict();

export const FilmManifest = z
  .object({
    schemaVersion: z.literal(FILM_SCHEMA_VERSION),
    storyId: id,
    workspaceId: z.string().uuid(),
    localDate: z.iso.date(),
    timeZone: z.string().min(2).max(64),
    palId: z.enum(filmPals),
    styleProfileVersion: z.number().int().min(1),
    brandSnapshot: z
      .object({
        name: line(40),
        palette: z.object({ paper: hex, ink: hex, accent: hex, support: hex }).strict(),
        takenAt: z.string().datetime({ offset: true }),
      })
      .strict(),
    angle: z
      .object({
        topicId: id,
        audience: z.string().trim().min(2).max(160),
        pattern: id,
        takeaway: z.string().trim().min(4).max(200),
      })
      .strict(),
    render: z
      .object({
        width: z.literal(1080),
        height: z.literal(1920),
        fps: z.literal(30),
        durationMs: z.number().int(),
        seed: z
          .number()
          .int()
          .min(0)
          .max(2 ** 31),
        rendererVersion: z.literal(RENDERER_VERSION),
        video: z.literal("h264"),
        audio: z.literal("aac"),
      })
      .strict(),
    assetRefs: z.array(id).min(1).max(40),
    claimRefs: z.array(id).min(1).max(8),
    voiceover: z.null(),
    captions: z.array(z.never()).max(0),
    fontRef: id,
    scenes: z.array(FilmScene).min(2).max(12),
    audio: z
      .object({
        stems: z
          .array(z.object({ assetRef: id, startMs: ms, endMs: ms, fadeOutMs: ms }).strict())
          .max(3),
      })
      .strict(),
    share: z
      .object({
        coverFrameMs: ms,
        caption: z.string().trim().min(8).max(600),
        claimRefs: z.array(id).min(1).max(8),
        description: z.string().trim().min(8).max(400),
      })
      .strict(),
  })
  .strict();
export type FilmManifest = z.infer<typeof FilmManifest>;
export type FilmScene = z.infer<typeof FilmScene>;

/** Authorized records a plan may reference. Built by the server, never by a model. */
export type FilmClaim = {
  id: string;
  workspaceId: string;
  status: "pending" | "approved" | "verified" | "revoked";
  source: string;
  sourceDate?: string | null;
  expiresOn?: string | null;
};
export type FilmAssetRecord = {
  id: string;
  /** null = platform library, cleared for every workspace. */
  workspaceId: string | null;
  kind: "font" | "glyph" | "sound";
  license: string;
  creator: string;
  status: "cleared" | "revoked";
  expiresOn?: string | null;
};
export type FilmContext = {
  today: string;
  claims: Record<string, FilmClaim>;
  assets: Record<string, FilmAssetRecord>;
};

/** Platform library: original drawings and sound, OFL type. */
export function platformAssets(): Record<string, FilmAssetRecord> {
  const records: Record<string, FilmAssetRecord> = {};
  for (const name of filmGlyphs)
    records[`glyph:${name}`] = {
      id: `glyph:${name}`,
      workspaceId: null,
      kind: "glyph",
      license: "Original Palmer House illustration",
      creator: "Palmer House Productions",
      status: "cleared",
    };
  for (const key of Object.keys(filmSounds))
    records[key] = {
      id: key,
      workspaceId: null,
      kind: "sound",
      license: "Original Palmer House sound, synthesised at render",
      creator: "Palmer House Productions",
      status: "cleared",
    };
  for (const key of Object.keys(filmFonts))
    records[key] = {
      id: key,
      workspaceId: null,
      kind: "font",
      license: "SIL Open Font License 1.1",
      creator: "See workers/pal-film/assets/LICENSES.md",
      status: "cleared",
    };
  return records;
}

/** One frame boundary per plan time, rounded once and shared by adjacent scenes. */
export function frameAt(timeMs: number, fps = 30) {
  return Math.round((timeMs * fps) / 1000);
}

/** Shared timing so planned sound cues land on the drawn contact. Milliseconds from scene start. */
export function partAppearMs(sceneMs: number, index: number) {
  return Math.round(sceneMs * 0.12 + index * sceneMs * 0.24);
}
export function beatMs(bpm: number) {
  return Math.round(60000 / bpm / 2);
}
