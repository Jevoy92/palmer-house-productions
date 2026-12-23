import {
  FilmManifest,
  filmComponents,
  filmFonts,
  filmSounds,
  frameAt,
  type FilmComponentId,
  type FilmContext,
} from "./contract.ts";
import type { FilmManifest as FilmPlan } from "./contract.ts";

export type FilmIssue = { code: string; path: string; message: string };

/** Production advice belongs in coaching. It must never reach an audience-facing film. */
const ownerInstruction =
  /\b(film this|film a|record a|record your|shoot a|shoot your|post this|shot list|b-roll|your audience|your customers|your followers|next hour|call to action|content idea|try filming|caption idea)\b/i;
export function addressesOwner(text: string) {
  return ownerInstruction.test(text);
}

function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const item of value) strings(item, out);
  else if (value && typeof value === "object")
    for (const item of Object.values(value)) strings(item, out);
  return out;
}
const glyphKeys = new Set(["glyph", "from", "to"]);
/** On-screen words of a scene, excluding illustration names. */
export function sceneWords(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const item of value) sceneWords(item, out);
  else if (value && typeof value === "object")
    for (const [key, item] of Object.entries(value)) if (!glyphKeys.has(key)) sceneWords(item, out);
  return out;
}
export function sceneGlyphs(value: unknown, out: string[] = []): string[] {
  if (Array.isArray(value)) for (const item of value) sceneGlyphs(item, out);
  else if (value && typeof value === "object")
    for (const [key, item] of Object.entries(value))
      if (glyphKeys.has(key) && typeof item === "string") out.push(item);
      else sceneGlyphs(item, out);
  return out;
}

/**
 * Structural, rights and truth checks run before a plan is queued and again
 * by internal export tests before rendering. Returns specific repair codes for the planner.
 */
export function validateFilm(input: unknown, context: FilmContext) {
  const issues: FilmIssue[] = [];
  const add = (code: string, path: string, message: string) => issues.push({ code, path, message });
  const parsed = FilmManifest.safeParse(input);
  if (!parsed.success) {
    for (const issue of parsed.error.issues.slice(0, 8))
      add("schema_invalid", issue.path.join("."), issue.message);
    return { ok: false as const, issues };
  }
  const film = parsed.data;
  const { durationMs, fps } = film.render;
  if (durationMs < 6000 || durationMs > 40000)
    add("duration_out_of_range", "render.durationMs", "A film runs 6 to 40 seconds.");

  // Dependencies: only authorized records, never external addresses.
  for (const value of strings(film))
    if (/https?:|data:|javascript:|<\s*[a-z!/]/i.test(value))
      add("external_reference", "manifest", "External addresses and markup are not allowed.");
  const declared = new Set(film.assetRefs);
  const checkAsset = (ref: string, path: string) => {
    const record = context.assets[ref];
    if (!record) return add("unknown_asset", path, `Asset ${ref} is not registered.`);
    if (!declared.has(ref))
      add("undeclared_asset", path, `Asset ${ref} is missing from assetRefs.`);
    if (record.workspaceId && record.workspaceId !== film.workspaceId)
      add("asset_wrong_workspace", path, `Asset ${ref} belongs to another workspace.`);
    if (record.status !== "cleared") add("asset_revoked", path, `Asset ${ref} is not cleared.`);
    if (record.expiresOn && record.expiresOn < film.localDate)
      add("license_expired", path, `The license for ${ref} has expired.`);
  };
  for (const ref of film.assetRefs) checkAsset(ref, "assetRefs");
  if (!(film.fontRef in filmFonts)) add("unknown_asset", "fontRef", "Unknown font.");
  else checkAsset(film.fontRef, "fontRef");

  const declaredClaims = new Set(film.claimRefs);
  const checkClaim = (ref: string, path: string) => {
    const claim = context.claims[ref];
    if (!claim) return add("claim_unknown", path, `Claim ${ref} has no recorded evidence.`);
    if (!declaredClaims.has(ref)) add("undeclared_claim", path, `Claim ${ref} is not declared.`);
    if (claim.workspaceId !== film.workspaceId)
      add("claim_wrong_workspace", path, `Claim ${ref} belongs to another workspace.`);
    if (claim.status !== "approved" && claim.status !== "verified")
      add("claim_not_approved", path, `Claim ${ref} is not approved.`);
    if (!claim.source.trim()) add("claim_missing_source", path, `Claim ${ref} has no source.`);
    if (claim.expiresOn && claim.expiresOn < film.localDate)
      add("claim_expired", path, `Claim ${ref} has expired.`);
  };
  for (const ref of film.claimRefs) checkClaim(ref, "claimRefs");
  for (const ref of film.share.claimRefs) checkClaim(ref, "share.claimRefs");

  // Timeline: contiguous coverage on shared frame boundaries. Never extend runtime.
  let cursor = 0;
  film.scenes.forEach((scene, index) => {
    const path = `scenes.${index}`;
    if (scene.startMs !== cursor)
      add(
        scene.startMs < cursor ? "scene_overlap" : "scene_gap",
        path,
        "Scenes must cover the timeline without gaps or overlaps.",
      );
    if (scene.endMs <= scene.startMs) add("scene_empty", path, "A scene needs a duration.");
    if (frameAt(scene.endMs, fps) - frameAt(scene.startMs, fps) < 15)
      add("scene_too_short", path, "A scene needs at least half a second.");
    cursor = scene.endMs;

    const component = filmComponents[scene.component as FilmComponentId];
    if (!component) {
      add("unknown_component", `${path}.component`, `Unknown component ${scene.component}.`);
      return;
    }
    const params = component.params.safeParse(scene.params);
    if (!params.success)
      add("params_invalid", `${path}.params`, params.error.issues[0]?.message || "Invalid params.");
    else {
      for (const name of sceneGlyphs(params.data)) checkAsset(`glyph:${name}`, `${path}.params`);
      const words = sceneWords(params.data).join(" ").split(/\s+/).filter(Boolean).length;
      const seconds = (scene.endMs - scene.startMs) / 1000;
      // Fast type has to settle long enough to read.
      if (words / seconds > 4.2)
        add("unreadable_pace", path, "The words need more time on screen.");
      for (const value of sceneWords(params.data))
        if (addressesOwner(value))
          add("owner_instruction", `${path}.params`, "On-screen words must address the audience.");
    }
    if (!scene.claimRefs.length)
      add("claim_missing_source", `${path}.claimRefs`, "Every scene maps to recorded support.");
    for (const ref of scene.claimRefs) checkClaim(ref, `${path}.claimRefs`);
    for (const cue of scene.motionCues) {
      if (!(component.actions as readonly string[]).includes(cue.action))
        add("unknown_action", `${path}.motionCues`, `Unknown action ${cue.action}.`);
      if (cue.timeMs < scene.startMs || cue.timeMs >= scene.endMs)
        add("cue_out_of_scene", `${path}.motionCues`, "A motion cue sits outside its scene.");
    }
    for (const cue of scene.soundCues) {
      const sound = filmSounds[cue.assetRef as keyof typeof filmSounds];
      if (!sound || sound.role === "stem") {
        add("unknown_asset", `${path}.soundCues`, `Unknown sound ${cue.assetRef}.`);
        continue;
      }
      checkAsset(cue.assetRef, `${path}.soundCues`);
      if (cue.timeMs < scene.startMs || cue.timeMs >= scene.endMs)
        add("cue_out_of_scene", `${path}.soundCues`, "A sound cue sits outside its scene.");
      const end = cue.timeMs + sound.ms;
      if (end > scene.endMs && (cue.tailMs === undefined || cue.timeMs + cue.tailMs < end))
        add(
          "cue_tail_undeclared",
          `${path}.soundCues`,
          "A sound outlives its scene without a tail.",
        );
      if (end > durationMs)
        add("cue_out_of_film", `${path}.soundCues`, "A sound outlives the film.");
    }
  });
  if (cursor !== durationMs)
    add("duration_mismatch", "render.durationMs", "Scenes must end exactly at the film's end.");
  for (const [index, stem] of film.audio.stems.entries()) {
    const sound = filmSounds[stem.assetRef as keyof typeof filmSounds];
    if (!sound || sound.role !== "stem")
      add("unknown_asset", `audio.stems.${index}`, `Unknown stem ${stem.assetRef}.`);
    else checkAsset(stem.assetRef, `audio.stems.${index}`);
    if (
      stem.endMs > durationMs ||
      stem.startMs >= stem.endMs ||
      stem.fadeOutMs > stem.endMs - stem.startMs
    )
      add("stem_out_of_range", `audio.stems.${index}`, "A stem must fit inside the film.");
  }
  // The cover is a real frame of the final cut.
  if (frameAt(film.share.coverFrameMs, fps) >= frameAt(durationMs, fps))
    add("cover_out_of_range", "share.coverFrameMs", "The cover must be a frame of the film.");
  if (addressesOwner(film.share.caption) || addressesOwner(film.share.description))
    add("owner_instruction", "share", "Captions must address the audience.");
  return issues.length ? { ok: false as const, issues } : { ok: true as const, film, issues };
}

function normalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalize);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, item]) => item !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([key, item]) => [key, normalize(item)]),
    );
  return value;
}
/** Fingerprint of the normalized plan and the dependency versions it resolved to. */
export async function filmFingerprint(film: unknown, dependencies: Record<string, string> = {}) {
  const text = JSON.stringify(normalize({ film, dependencies }));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Measurements of the encoded file. Every required field is checked before delivery. */
export type FilmVerification = {
  rendererVersion: string;
  video: {
    codec: string;
    width: number;
    height: number;
    fps: number;
    frames: number;
    pixelFormat: string;
  };
  audio: {
    codec: string;
    sampleRate: number;
    channels: number;
    lufs: number;
    truePeak: number;
    monoRatio: number;
  };
  durationMs: number;
  decodeErrors: number;
  textOutOfBounds: number;
  flashesPerSecond: number;
  blankFrames: number;
  cover: { width: number; height: number; bytes: number };
  bytes: number;
  sha256: string;
  renderMs: number;
};
/** Delivery gate. Any failure blocks the film; none can be offset by another. */
export function verificationIssues(report: FilmVerification, film: FilmPlan) {
  const codes: string[] = [];
  const { render } = film;
  if (report.rendererVersion !== render.rendererVersion) codes.push("renderer_mismatch");
  if (report.video.codec !== "h264" || report.video.pixelFormat !== "yuv420p")
    codes.push("wrong_video_codec");
  if (report.video.width !== render.width || report.video.height !== render.height)
    codes.push("wrong_dimensions");
  if (report.video.fps !== render.fps) codes.push("wrong_frame_rate");
  if (report.video.frames !== frameAt(render.durationMs, render.fps))
    codes.push("wrong_frame_count");
  if (Math.abs(report.durationMs - render.durationMs) > 70) codes.push("wrong_duration");
  if (
    report.audio.codec !== "aac" ||
    report.audio.channels !== 2 ||
    report.audio.sampleRate !== 48000
  )
    codes.push("wrong_audio_codec");
  if (!(report.audio.lufs >= -18 && report.audio.lufs <= -14)) codes.push("loudness_out_of_range");
  if (!(report.audio.truePeak <= -1)) codes.push("true_peak_too_high");
  if (!(report.audio.monoRatio >= 0.7)) codes.push("mono_incompatible");
  if (report.decodeErrors !== 0) codes.push("unplayable_file");
  if (report.textOutOfBounds !== 0) codes.push("clipped_text");
  if (report.flashesPerSecond > 3) codes.push("unsafe_flashing");
  if (report.blankFrames !== 0) codes.push("blank_frames");
  if (
    report.cover.width !== render.width ||
    report.cover.height !== render.height ||
    report.cover.bytes < 5000
  )
    codes.push("cover_invalid");
  if (!/^[0-9a-f]{64}$/.test(report.sha256) || report.bytes < 50_000 || report.bytes > 60_000_000)
    codes.push("file_invalid");
  return codes;
}

/** Stable fingerprint for a validated plan and its pinned dependencies. */
export function planFingerprint(film: FilmPlan) {
  return filmFingerprint(film, {
    renderer: film.render.rendererVersion,
    profile: `${film.palId}@${film.styleProfileVersion}`,
    font: film.fontRef,
  });
}
