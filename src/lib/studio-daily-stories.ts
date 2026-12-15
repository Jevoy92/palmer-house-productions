import {
  currentInspirations,
  inspirationPals,
  type Inspiration,
  type InspirationSnapshot,
} from "./studio-inspiration.ts";

// Missing during a rolling deployment and an empty edition have different meanings.
export function dailyStories(snapshot: InspirationSnapshot) {
  if (!snapshot.daily) return currentInspirations(snapshot);
  return [...snapshot.daily].sort(
    (a, b) => inspirationPals.indexOf(a.pal) - inspirationPals.indexOf(b.pal),
  );
}

export function linkedPosts(snapshot: InspirationSnapshot) {
  const current = new Set(snapshot.ideas.map((idea) => idea.id));
  // A replacement can archive the post pinned to today's story.
  return [...snapshot.ideas, ...(snapshot.daily || []).filter((idea) => !current.has(idea.id))];
}

export function beatDuration(line?: string) {
  return line ? Math.min(10, Math.max(3.5, 1.2 + line.trim().split(/\s+/).length * 0.35)) : 5;
}

export function storyQuestion(idea: Inspiration, reply: string) {
  return `About your idea “${idea.body.title}” (${idea.body.hook}):\n\n${reply.trim()}`;
}

export function shotListWithNewTask(idea: Inspiration, shot: string) {
  return {
    body: { ...idea.body, shots: [shot.trim(), ...idea.body.shots] },
    checks: idea.checks.map((index) => index + 1),
  };
}
