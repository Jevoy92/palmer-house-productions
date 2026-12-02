/** Stable across devices, without generating or charging for another idea. */
export function dailyStudioSelection<T>(items: T[], day: string, count = 3): T[] {
  if (!items.length || count <= 0) return [];
  const seed = [...day].reduce(
    (value, character) => (value * 31 + character.charCodeAt(0)) % 65521,
    0,
  );
  return Array.from(
    { length: Math.min(count, items.length) },
    (_, index) => items[(seed + index) % items.length],
  );
}
export function studioVoiceTurnDecision(
  seconds: number,
  heardSpeech: boolean,
  silenceSeconds: number,
): "wait" | "send" | "pause" {
  if (
    !Number.isFinite(seconds) ||
    !Number.isFinite(silenceSeconds) ||
    seconds < 0 ||
    silenceSeconds < 0
  )
    return "pause";
  if (heardSpeech && seconds >= 1.5 && silenceSeconds > 1.8) return "send";
  if (seconds >= 60) return heardSpeech ? "send" : "pause";
  if (!heardSpeech && seconds >= 15) return "pause";
  return "wait";
}
export function appendKeptStudioIdeas<T extends { id: string; workspace_id: string; vote: number }>(
  current: T[],
  retained: T[],
  workspaceId: string,
  likedIds: Set<string>,
): T[] {
  const ids = new Set(current.map((item) => item.id));
  return [
    ...current,
    ...retained
      .filter(
        (item) => item.workspace_id === workspaceId && likedIds.has(item.id) && !ids.has(item.id),
      )
      .map((item) => ({ ...item, vote: 1 })),
  ];
}
