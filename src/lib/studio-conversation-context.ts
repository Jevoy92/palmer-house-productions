export type ContextMessage = {
  id: string;
  conversation_id: string | null;
  role: string;
  pal: string;
  body: string;
  created_at: string;
  metadata?: { author?: { name?: string; profileId?: string } };
  conversations?: { title: string; archived: boolean } | null;
};
const stop = new Set(
  "about after again also another before could from have help just know like make more please should some that them then there these they this want what when where which with would your".split(
    " ",
  ),
);
export function contextTerms(question: string) {
  return [...new Set(question.toLowerCase().match(/[a-z0-9]{4,32}/g) || [])]
    .filter((t) => !stop.has(t))
    .slice(0, 6);
}
export function selectConversationContext(
  recent: ContextMessage[],
  matches: ContextMessage[],
  question: string,
) {
  const terms = contextTerms(question);
  const valid = (m: ContextMessage) =>
    !m.conversations?.archived && ["user", "assistant"].includes(m.role);
  const chosen = new Map(
    recent
      .filter(valid)
      .slice(0, 12)
      .map((m) => [m.id, m]),
  );
  const score = (m: ContextMessage) =>
    terms.reduce(
      (n, t) =>
        n +
        (m.body.toLowerCase().includes(t) ? 1 : 0) +
        (m.conversations?.title.toLowerCase().includes(t) ? 2 : 0),
      0,
    );
  for (const m of matches
    .filter(valid)
    .sort((a, b) => score(b) - score(a) || b.created_at.localeCompare(a.created_at))) {
    if (chosen.size >= 24) break;
    if (score(m) > 0) chosen.set(m.id, m);
  }
  return [...chosen.values()].sort((a, b) => a.created_at.localeCompare(b.created_at));
}
