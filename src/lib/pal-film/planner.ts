import { z } from "zod";
import {
  FILM_SCHEMA_VERSION,
  RENDERER_VERSION,
  beatMs,
  filmGlyphs,
  filmPals,
  filmSounds,
  partAppearMs,
  platformAssets,
  type FilmClaim,
  type FilmComponentId,
  type FilmContext,
  type FilmGlyph,
  type FilmManifest,
  type FilmPal,
} from "./contract.ts";
import { filmProfiles, type FilmLine, type FilmProfile } from "./profiles.ts";
import { addressesOwner, validateFilm } from "./validate.ts";
import { storyCandidate, storyFilmContext, type StoryContext } from "./story-context.ts";

const short = (max: number) => z.string().trim().min(2).max(max);
/** Legacy approved input; researched multi-detail stories use StoryContext instead. */
export const FilmFactInput = z.object({
  kind: z.enum(["offer", "question", "process", "detail", "value", "event", "outcome"]),
  topic: short(60),
  audience: short(120),
  question: short(44),
  statement: short(44),
  reason: short(44),
  payoff: short(44),
  offer: short(44),
  takeaway: short(160),
  caption: z.string().trim().min(8).max(500),
  parts: z
    .array(z.object({ label: short(20), glyph: z.enum(filmGlyphs) }))
    .min(2)
    .max(3),
  sourceNote: short(200),
  sourceDate: z.iso.date(),
  expiresOn: z.iso.date().nullable(),
});
export type FilmFact = z.infer<typeof FilmFactInput> & {
  id: string;
  workspaceId: string;
  status: "pending" | "approved" | "verified" | "revoked";
  storyContext?: StoryContext;
};

/** Compact record of a planned film, kept for 45 days of variety checks. */
export type FilmVariety = {
  topic: string;
  takeaway: string;
  hook: string;
  opening: string;
  hero: string;
  structure: string;
  soundMotif: string;
  ending: string;
  kind: string;
};
export type FilmHistory = FilmVariety & { pal: FilmPal; localDate: string; factId: string | null };
export type FilmBrand = {
  name: string;
  colors?: { primary?: string; secondary?: string; accent?: string } | null;
};
export type PlannedSlot = {
  pal: FilmPal;
  status: "queued" | "insufficient_material";
  factId: string | null;
  manifest: FilmManifest | null;
  variety: FilmVariety | null;
  codes: string[];
  estimate: { frames: number; renderSeconds: number } | null;
};

const key = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const slug = (value: string) => key(value).replace(/ /g, "-").slice(0, 60) || "topic";
function daysBetween(a: string, b: string) {
  return Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
}
function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const isHex = (value?: string): value is string => !!value && /^#[0-9a-f]{6}$/i.test(value);
/** The business owns the exported palette. Fall back only where a colour cannot be read on paper. */
export function brandPalette(colors: FilmBrand["colors"]) {
  const paper = "#FBF7EF";
  const ink =
    isHex(colors?.primary) && luminance(colors.primary) < 0.3 ? colors.primary : "#1F2933";
  const candidate = [colors?.accent, colors?.primary, colors?.secondary].find(
    (value) => isHex(value) && luminance(value) < 0.62 && luminance(value) > 0.08,
  );
  const accent = isHex(candidate) ? candidate : "#C8553D";
  const support =
    isHex(colors?.secondary) &&
    colors.secondary.toLowerCase() !== accent.toLowerCase() &&
    luminance(colors.secondary) > 0.35
      ? colors.secondary
      : "#E9DFC8";
  return { paper, ink, accent, support };
}
function seedOf(text: string) {
  let hash = 2166136261;
  for (const char of text) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return (hash >>> 0) % 2 ** 31;
}

function sceneParams(
  component: FilmComponentId,
  text: string,
  fact: FilmFact,
  hero: FilmGlyph,
  brand: string,
) {
  const [a, b] = fact.parts;
  const last = fact.parts[fact.parts.length - 1];
  switch (component) {
    case "question-hook@1":
      return { text, glyph: hero };
    case "label-parts@1":
      return { text, parts: fact.parts };
    case "separate-flow@1":
      return { text, parts: [a, b] };
    case "reveal-answer@1":
      return { text, from: a.glyph, to: b.glyph };
    case "quiet-payoff@1":
      return { text, signature: brand, glyph: last.glyph === hero ? a.glyph : last.glyph };
    case "kinetic-line@1":
      return { text };
    case "compare-split@1":
      return { text, left: a, right: b };
    case "route-steps@1":
      return { text, steps: fact.parts.map((part) => part.label) };
  }
}
function sceneCues(
  component: FilmComponentId,
  start: number,
  ms: number,
  profile: FilmProfile,
  parts: number,
) {
  const at = (ratio: number) => start + Math.round(ms * ratio);
  const accent = profile.sound.accent;
  const sound = (timeMs: number, assetRef: string) => ({ timeMs, assetRef });
  switch (component) {
    case "question-hook@1":
      return {
        motion: [{ timeMs: at(0.2), action: profile.intensity <= 2 ? "push-in" : "nudge" }],
        sound: [sound(at(0.13), accent)],
      };
    case "label-parts@1":
      return {
        motion: [{ timeMs: start, action: "outline" }],
        sound: Array.from({ length: parts }, (_, i) => sound(start + partAppearMs(ms, i), accent)),
      };
    case "separate-flow@1":
      return {
        motion: [{ timeMs: at(0.05), action: "separate" }],
        sound: [sound(at(0.05), "sound:pulse"), sound(at(0.35), accent)],
      };
    case "reveal-answer@1":
      return {
        motion: [{ timeMs: at(0.16), action: "pour" }],
        sound: [sound(at(0.16), "sound:lift")],
      };
    case "quiet-payoff@1":
      return {
        motion: [{ timeMs: start, action: "settle" }],
        sound: [sound(at(0.1), "sound:resolve")],
      };
    case "kinetic-line@1": {
      const beat = beatMs(profile.sound.bpm);
      return {
        motion: [
          { timeMs: start, action: "snap" },
          { timeMs: at(0.5), action: "freeze" },
        ],
        sound: [0, 1, 2]
          .map((n) => start + n * beat)
          .filter((time) => time + filmSounds["sound:tap"].ms <= start + ms * 0.5)
          .map((time) => sound(time, "sound:tap")),
      };
    }
    case "compare-split@1":
      return {
        motion: [{ timeMs: at(0.45), action: "swap" }],
        sound: [sound(at(0.12), "sound:tap"), sound(at(0.45), "sound:tap")],
      };
    case "route-steps@1":
      return {
        motion: [{ timeMs: at(0.08), action: "trace" }],
        sound: Array.from({ length: parts }, (_, i) => sound(start + partAppearMs(ms, i), accent)),
      };
  }
}

type ComposeInput = {
  workspaceId: string;
  localDate: string;
  timeZone: string;
  generation: number;
  pal: FilmPal;
  fact: FilmFact;
  brand: FilmBrand;
  pattern: FilmProfile["patterns"][number];
  hero: FilmGlyph;
  takenAt: string;
};
/** Compile a supported story/legacy input into one of the eight director profiles. */
export function composeFilm(input: ComposeInput): { manifest: FilmManifest; variety: FilmVariety } {
  const { fact, pal, pattern } = input;
  const profile = filmProfiles[pal];
  const claims = fact.storyContext
    ? fact.storyContext.claims.map(c => `claim:${fact.id}:${c.id}`)
    : [`fact:${fact.id}`];
  const name = input.brand.name.trim().slice(0, 40);
  const assets = new Set<string>([profile.font, profile.labelFont, "sound:bed"]);
  let cursor = 0;
  const scenes = pattern.scenes.map((spec, index) => {
    const start = cursor;
    cursor += spec.ms;
    const text = fact[spec.line as FilmLine];
    const params = sceneParams(spec.component, text, fact, input.hero, name);
    const cues = sceneCues(spec.component, start, spec.ms, profile, fact.parts.length);
    for (const glyph of JSON.stringify(params).match(/"(?:glyph|from|to)":"[a-z]+"/g) || [])
      assets.add(`glyph:${glyph.split('"')[3]}`);
    for (const cue of cues.sound) assets.add(cue.assetRef);
    return {
      sceneId: `s${index + 1}`,
      startMs: start,
      endMs: cursor,
      component: spec.component,
      purpose: `${profile.discovers}: ${spec.line}`,
      params,
      claimRefs: fact.storyContext
        ? (fact.storyContext.lines.find(l => l.field === spec.line)?.claimIds.map(id => `claim:${fact.id}:${id}`).length
          ? fact.storyContext.lines.find(l => l.field === spec.line)!.claimIds.map(id => `claim:${fact.id}:${id}`)
          : claims)
        : claims,
      motionCues: cues.motion,
      soundCues: cues.sound,
    };
  });
  const durationMs = cursor;
  // A brief drop before the result, for directors whose sound identity asks for one.
  if (/drop/.test(profile.sound.motif) && scenes.length > 2) {
    const before = scenes[scenes.length - 2];
    before.soundCues.push({ timeMs: before.endMs - 520, assetRef: "sound:hush" });
    assets.add("sound:hush");
  }
  const last = scenes[scenes.length - 1];
  const first = scenes[0];
  const quiet = profile.sound.bed === "room";
  const manifest: FilmManifest = {
    schemaVersion: FILM_SCHEMA_VERSION,
    storyId: `${input.localDate}-${pal}-g${input.generation}`,
    workspaceId: input.workspaceId,
    localDate: input.localDate,
    timeZone: input.timeZone,
    palId: pal,
    styleProfileVersion: profile.version,
    brandSnapshot: { name, palette: brandPalette(input.brand.colors), takenAt: input.takenAt },
    angle: {
      topicId: slug(fact.topic),
      audience: fact.audience,
      pattern: pattern.id,
      takeaway: fact.takeaway,
    },
    render: {
      width: 1080,
      height: 1920,
      fps: 30,
      durationMs,
      seed: seedOf(`${input.workspaceId}:${input.localDate}:${pal}:${input.generation}`),
      rendererVersion: RENDERER_VERSION,
      video: "h264",
      audio: "aac",
    },
    assetRefs: [...assets].sort(),
    claimRefs: claims,
    voiceover: null,
    captions: [],
    fontRef: profile.font,
    scenes,
    audio: {
      stems: [
        {
          assetRef: "sound:bed",
          startMs: 0,
          endMs: quiet ? durationMs : last.startMs + 300,
          fadeOutMs: quiet ? 400 : 350,
        },
      ],
    },
    share: {
      coverFrameMs: Math.round(first.endMs * 0.74),
      caption: fact.caption,
      claimRefs: claims,
      description: `A short illustrated film, ${Math.round(durationMs / 1000)} seconds, with on-screen words and music. It opens on “${fact[pattern.scenes[0].line]}” and ends on “${fact[pattern.scenes[pattern.scenes.length - 1].line]}”, signed ${name.replace(/\.$/, "")}.`,
    },
  };
  return {
    manifest,
    variety: {
      topic: slug(fact.topic),
      takeaway: key(fact.takeaway),
      hook: key(fact[pattern.scenes[0].line]),
      opening: `${pattern.scenes[0].component}:${pattern.scenes[0].line}`,
      hero: input.hero,
      structure: pattern.id,
      soundMotif: profile.sound.motif,
      ending: `${last.component}:${pattern.scenes[pattern.scenes.length - 1].line}`,
      kind: fact.kind,
    },
  };
}

export function filmClaims(facts: FilmFact[]): Record<string, FilmClaim> {
  return Object.fromEntries(
    facts.map((fact) => [
      `fact:${fact.id}`,
      {
        id: `fact:${fact.id}`,
        workspaceId: fact.workspaceId,
        status: fact.status,
        source: fact.sourceNote,
        sourceDate: fact.sourceDate,
        expiresOn: fact.expiresOn,
      },
    ]),
  );
}
export function filmContext(facts: FilmFact[], today: string): FilmContext {
  const context = storyFilmContext(facts, today);
  return { ...context, assets: platformAssets() };
}

export type PlanInput = {
  workspaceId: string;
  localDate: string;
  timeZone: string;
  brand: FilmBrand;
  facts: FilmFact[];
  /** Trusted server-adapter outputs; no live provider calls occur here. */
  stories?: unknown[];
  /** 30 to 45 days of this workspace's planned and delivered films. */
  history: FilmHistory[];
  /** Pals that still need a slot today. Defaults to all eight. */
  pals?: readonly FilmPal[];
  takenAt?: string;
};
/**
 * Plan all open slots together before any render is paid for.
 * Unsupported material is rejected first, then eligible facts are compared across
 * Pals. Cosmetic rules loosen before truth or usefulness are sacrificed.
 */
export function planDay(input: PlanInput) {
  const supplied = input.stories ?? [];
  const candidates = supplied.map(story => storyCandidate(story, input.workspaceId, input.localDate));
  const facts = [...input.facts, ...candidates.filter((fact): fact is FilmFact => !!fact)];
  const pals = input.pals ?? filmPals;
  const rejected: { factId: string; code: string }[] = [];
  const recent = input.history.filter((row) => {
    const age = daysBetween(row.localDate, input.localDate);
    return age >= 0 && age <= 45;
  });
  const within = (row: FilmHistory, days: number) =>
    daysBetween(row.localDate, input.localDate) <= days;
  const usedToday = recent.filter((row) => row.localDate === input.localDate);

  const eligible = facts.filter((fact) => {
    const reject = (code: string) => (rejected.push({ factId: fact.id, code }), false);
    if (fact.workspaceId !== input.workspaceId) return reject("wrong_workspace");
    if (fact.status !== "approved" && fact.status !== "verified") return reject("not_approved");
    if (fact.status === "verified" && !fact.storyContext) return reject("context_missing");
    if (fact.storyContext && !storyCandidate(fact.storyContext, input.workspaceId, input.localDate)) return reject("context_invalid");
    if (!fact.sourceNote.trim()) return reject("missing_evidence");
    if (fact.expiresOn && fact.expiresOn < input.localDate) return reject("expired");
    const words = [
      fact.question,
      fact.statement,
      fact.reason,
      fact.payoff,
      fact.offer,
      fact.caption,
    ];
    if (words.some(addressesOwner)) return reject("owner_instruction");
    if (!FilmFactInput.safeParse(fact).success) return reject("unrenderable");
    if (recent.some((row) => within(row, 30) && row.topic === slug(fact.topic)))
      return reject("same_topic_30d");
    if (recent.some((row) => within(row, 30) && row.takeaway === key(fact.takeaway)))
      return reject("same_takeaway");
    if (usedToday.some((row) => row.factId === fact.id)) return reject("same_takeaway");
    return true;
  });

  const score = (pal: FilmPal, fact: FilmFact) => {
    const role = filmProfiles[pal].roles.indexOf(fact.kind);
    const told = input.history.some((row) => row.pal === pal && row.factId === fact.id);
    return (role < 0 ? 0.5 : 3 - role) + (told ? 0 : 1);
  };
  const taken = new Set<string>();
  const takeaways = new Set(usedToday.map((row) => row.takeaway));
  const context = filmContext(facts, input.localDate);
  const planned = new Map<FilmPal, PlannedSlot>();
  const notes = new Map<FilmPal, string[]>(pals.map((pal) => [pal, []]));

  function build(pal: FilmPal, fact: FilmFact): PlannedSlot | null {
    const profile = filmProfiles[pal];
    const codes = notes.get(pal)!;
    const mine = recent
      .filter((row) => row.pal === pal && row.localDate < input.localDate)
      .sort((a, b) => b.localDate.localeCompare(a.localDate));
    const lastThree = mine.slice(0, 3);
    const fresh = profile.patterns.filter(
      (pattern) =>
        !lastThree.some(
          (row) => row.opening === `${pattern.scenes[0].component}:${pattern.scenes[0].line}`,
        ) && mine[0]?.structure !== pattern.id,
    );
    if (fresh.length && fresh.length < profile.patterns.length) codes.push("opening_rotated");
    const patterns = fresh.length
      ? [...fresh, ...profile.patterns.filter((p) => !fresh.includes(p))]
      : (codes.push("opening_repeat_allowed"),
        [...profile.patterns].sort(
          (a, b) =>
            mine.findIndex((row) => row.structure === b.id) -
            mine.findIndex((row) => row.structure === a.id),
        ));
    const heroes = [...fact.parts.map((part) => part.glyph), "tile" as FilmGlyph];
    const hero =
      heroes.find((glyph) => !recent.some((row) => within(row, 7) && row.hero === glyph)) ??
      heroes[0];
    if (hero !== heroes[0]) codes.push("hero_rotated");
    for (const pattern of patterns) {
      const built = composeFilm({
        workspaceId: input.workspaceId,
        localDate: input.localDate,
        timeZone: input.timeZone,
        generation: 1,
        pal,
        fact,
        brand: input.brand,
        pattern,
        hero,
        takenAt: input.takenAt ?? new Date().toISOString(),
      });
      const checked = validateFilm(built.manifest, context);
      if (!checked.ok) {
        codes.push(...checked.issues.map((issue) => issue.code));
        continue;
      }
      const frames = Math.round((built.manifest.render.durationMs * 30) / 1000);
      return {
        pal,
        status: "queued",
        factId: fact.id,
        manifest: checked.film,
        variety: built.variety,
        codes: [],
        estimate: { frames, renderSeconds: Math.ceil(frames * 0.12) },
      };
    }
    return null;
  }

  // Compare every eligible pairing across all Pals: role fit and novelty first,
  // then the Pal who has delivered least, then a daily rotation so ties are shared.
  const delivered = (pal: FilmPal) =>
    recent.filter((row) => row.pal === pal && within(row, 7)).length;
  const turn = (pal: FilmPal) =>
    (filmPals.indexOf(pal) +
      filmPals.length -
      (Math.abs(daysBetween("2026-01-01", input.localDate)) % filmPals.length)) %
    filmPals.length;
  const pairs = pals
    .flatMap((pal) => eligible.map((fact) => ({ pal, fact, value: score(pal, fact) })))
    .sort(
      (a, b) =>
        b.value - a.value ||
        delivered(a.pal) - delivered(b.pal) ||
        turn(a.pal) - turn(b.pal) ||
        a.fact.id.localeCompare(b.fact.id),
    );
  for (const { pal, fact } of pairs) {
    if (planned.has(pal)) continue;
    if (taken.has(fact.id) || takeaways.has(key(fact.takeaway))) {
      // The weaker candidate moves to another subject.
      notes.get(pal)!.push("same_takeaway");
      continue;
    }
    const slot = build(pal, fact);
    if (!slot) continue;
    slot.codes = [...new Set(notes.get(pal)!.filter((code) => code !== "same_takeaway"))];
    planned.set(pal, slot);
    taken.add(fact.id);
    takeaways.add(key(fact.takeaway));
    recent.push({ ...slot.variety!, pal, localDate: input.localDate, factId: fact.id });
  }
  // A shortage is flagged privately. It never becomes a public film or a counted delivery.
  for (const pal of pals)
    if (!planned.has(pal))
      planned.set(pal, {
        pal,
        status: "insufficient_material",
        factId: null,
        manifest: null,
        variety: null,
        codes: [...new Set([...notes.get(pal)!, "no_supported_premise"])],
        estimate: null,
      });
  return { slots: pals.map((pal) => planned.get(pal)!), rejected };
}

/** Local calendar date of a workspace. The configured zone is recorded on every slot. */
export function localDateIn(timeZone: string, now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)!.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}
