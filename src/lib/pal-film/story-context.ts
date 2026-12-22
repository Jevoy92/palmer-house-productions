import { z } from "zod";
import { filmGlyphs, type FilmContext } from "./contract.ts";
import { filmClaims, type FilmFact } from "./planner.ts";

const text = (max: number) => z.string().trim().min(2).max(max);
const draft = z.object({
  kind: z.enum(["offer", "question", "process", "detail", "value", "event", "outcome"]),
  topic: text(60), audience: text(120), question: text(44), statement: text(44),
  reason: text(44), payoff: text(44), offer: text(44), takeaway: text(160),
  caption: z.string().trim().min(8).max(500),
  parts: z.array(z.object({ label: text(20), glyph: z.enum(filmGlyphs) })).min(2).max(3),
}).strict();

/** Sources are supplied by a trusted server adapter, not a model's claimed verification. */
export const StoryContext = z.object({
  contextVersion: z.literal(2),
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  draft,
  sources: z.array(z.object({
    id: z.string().regex(/^[a-z0-9._-]{1,32}$/i),
    kind: z.enum(["workspace", "web", "offline_recording"]),
    locator: z.string().trim().min(3).max(500),
    retrievedOn: z.iso.date(),
    excerpt: z.string().trim().min(3).max(3000),
    expiresOn: z.iso.date().nullable(),
    withdrawn: z.boolean(),
  }).strict()).min(1).max(8),
  claims: z.array(z.object({
    id: z.string().regex(/^[a-z0-9._-]{1,32}$/i),
    assertion: z.string().trim().min(3).max(300),
    sourceIds: z.array(z.string()).min(1).max(4),
    disputed: z.boolean(),
  }).strict()).min(1).max(8),
  // Every factual line explicitly maps to support; creative lines are labelled separately.
  lines: z.array(z.object({
    field: z.enum(["question", "statement", "reason", "payoff", "offer", "takeaway", "caption"]),
    kind: z.enum(["claim", "creative"]),
    claimIds: z.array(z.string()).max(8),
  }).strict()).length(7),
  media: z.array(z.object({
    id: z.string().regex(/^[a-z0-9._-]{1,40}$/i),
    kind: z.enum(["photograph", "footage", "recorded_sound"]),
    locator: z.string().trim().min(3).max(500),
    creator: z.string().trim().min(2).max(160),
    license: z.string().trim().min(2).max(300),
    permission: z.enum(["cleared", "unknown", "revoked"]),
    expiresOn: z.iso.date().nullable(),
    // The first renderer still only consumes the built-in illustration/sound library.
    fallbackGlyph: z.enum(filmGlyphs),
  }).strict()).max(12),
}).strict();
export type StoryContext = z.infer<typeof StoryContext>;

const normalize = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
export function checkStoryContext(input: unknown, workspaceId: string, today: string) {
  const parsed = StoryContext.safeParse(input);
  if (!parsed.success) return { ok: false as const, codes: ["context_invalid"] };
  const story = parsed.data;
  const codes = new Set<string>();
  if (story.workspaceId !== workspaceId) codes.add("wrong_workspace");
  if (new Set(story.sources.map(s => s.id)).size !== story.sources.length ||
      new Set(story.claims.map(c => c.id)).size !== story.claims.length) codes.add("duplicate_evidence");
  const sources = new Map(story.sources.map(s => [s.id, s]));
  for (const claim of story.claims) {
    if (claim.disputed) codes.add("conflicting_sources");
    for (const sourceId of claim.sourceIds) {
      const source = sources.get(sourceId);
      if (!source) { codes.add("missing_source"); continue; }
      if (source.withdrawn || (source.expiresOn && source.expiresOn < today)) codes.add("source_unavailable");
      if (source.retrievedOn > today) codes.add("future_source");
      // Conservative offline support gate, not a semantic truth-verification model.
      if (!normalize(source.excerpt).includes(normalize(claim.assertion))) codes.add("unsupported_claim");
    }
  }
  const claims = new Map(story.claims.map(c => [c.id, c]));
  if (new Set(story.lines.map(l => l.field)).size !== 7) codes.add("line_coverage");
  for (const line of story.lines) {
    if (line.kind === "claim" && !line.claimIds.length) codes.add("missing_claim");
    if (line.kind === "creative" && line.claimIds.length) codes.add("creative_claim_mix");
    if (line.kind === "creative" && !(/\?$/.test(story.draft[line.field]) || /^(keep|meet|discover|choose|find|make|enjoy|try|take|see|explore)\b/i.test(story.draft[line.field])))
      codes.add("creative_line_needs_review");
    if (line.kind === "creative" && /\d|\b(guarantee|proven|best|only|always|never|customers say|results)\b/i.test(story.draft[line.field]))
      codes.add("creative_line_needs_review");
    const support = line.claimIds.map(id => claims.get(id));
    if (support.some(c => !c)) codes.add("missing_claim");
    if (line.kind === "claim" && !support.some(c => c && normalize(c.assertion).includes(normalize(story.draft[line.field]))))
      codes.add("unsupported_line");
  }
  // An unselected image with unknown rights is excluded, not a reason to stop all stories.
  const usableMedia = story.media.filter(m => m.permission === "cleared" && (!m.expiresOn || m.expiresOn >= today));
  if (codes.size) return { ok: false as const, codes: [...codes] };
  return { ok: true as const, story, usableMedia, excludedMedia: story.media.filter(m => !usableMedia.includes(m)) };
}

/** Adapt a coherent, multi-detail story to the current eight director profiles. */
export function storyCandidate(input: unknown, workspaceId: string, today: string): FilmFact | null {
  const checked = checkStoryContext(input, workspaceId, today);
  if (!checked.ok) return null;
  const { story } = checked;
  const expiries = story.sources.flatMap(s => s.expiresOn ? [s.expiresOn] : []).sort();
  return {
    ...story.draft, id: story.id, workspaceId, status: "verified",
    sourceNote: `${story.claims.length} supported claims; ${story.sources.length} recorded sources`,
    sourceDate: story.sources.map(s => s.retrievedOn).sort().at(-1)!,
    expiresOn: expiries[0] ?? null,
    storyContext: story,
  };
}

/** Only called on server-validated context; reference URLs never enter the render manifest. */
export function storyFilmContext(facts: FilmFact[], today: string): FilmContext {
  const context: FilmContext = { today, claims: filmClaims(facts), assets: {} };
  for (const fact of facts) {
    if (!fact.storyContext) continue;
    const checked = checkStoryContext(fact.storyContext, fact.workspaceId, today);
    if (!checked.ok) continue;
    for (const claim of checked.story.claims) {
      const ref = `claim:${fact.id}:${claim.id}`;
      const used = checked.story.sources.filter(s => claim.sourceIds.includes(s.id));
      context.claims[ref] = { id: ref, workspaceId: fact.workspaceId, status: "verified",
        source: used.map(s => s.locator).join("; "), expiresOn: used.flatMap(s => s.expiresOn ? [s.expiresOn] : []).sort()[0] ?? null };
    }
  }
  return context;
}