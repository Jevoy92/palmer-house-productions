import { personalChallenges, type QuestMission } from "./studio-quest-missions.ts";

export type Take = { id: string; scope: string; missionID: string; loggedAt: number; clip?: File };
const day = 86400000;
const dayOf = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / day;
export function momentum(takes: Pick<Take, "loggedAt">[], now = new Date()) {
  const today = dayOf(now);
  const dates = [
    ...new Set(
      takes.filter((t) => t.loggedAt <= now.getTime()).map((t) => dayOf(new Date(t.loggedAt))),
    ),
  ].sort((a, b) => b - a);
  let best = 0,
    current = 0,
    run = 0;
  dates.forEach((date, index) => {
    run = dates[index - 1] === date + 1 ? run + 1 : 1;
    best = Math.max(best, run);
    if (dates[0] >= today - 1 && run === index + 1) current = run;
  });
  return {
    current,
    best,
    week: Array.from({ length: 7 }, (_, i) => dates.includes(today - 6 + i)),
  };
}
export function challengePeriod(rhythm: "day" | "week" | "month", now: Date) {
  const today = dayOf(now);
  if (rhythm === "day") return { index: today + 719163, start: today };
  if (rhythm === "month")
    return {
      index: now.getFullYear() * 12 + now.getMonth() + 1,
      start: Date.UTC(now.getFullYear(), now.getMonth(), 1) / day,
    };
  const start = today - ((now.getDay() + 6) % 7);
  const year = new Date((start + 3) * day).getUTCFullYear();
  const first = Date.UTC(year, 0, 4) / day;
  const offset = (new Date(first * day).getUTCDay() + 6) % 7;
  return { index: year * 53 + 1 + (start - first + offset) / 7, start };
}
export function personalChallenge(
  rhythm: "day" | "week" | "month",
  now: Date,
  swaps: number,
  takes: Take[],
) {
  const pool = personalChallenges.filter((c) => c.rhythm === rhythm);
  const { start, index } = challengePeriod(rhythm, now);
  const selected = pool[(index + swaps) % pool.length];
  const done = new Set(
    takes
      .filter((t) => t.loggedAt <= now.getTime() && dayOf(new Date(t.loggedAt)) >= start)
      .map((t) => t.missionID),
  );
  return { ...selected, done, complete: selected.missions.every((id) => done.has(id)) };
}
function clip(value = "", count = 6, lower = true) {
  const brief = value
    .trim()
    .split(/ (?:who|that|which|so) |[,.;] | [–—] /i)[0]
    .replace(/[ .,;:!]+$/, "")
    .split(/\s+/)
    .slice(0, count)
    .join(" ");
  return lower && /^[A-Z][a-z]+(?: |$)/.test(brief)
    ? brief.charAt(0).toLowerCase() + brief.slice(1)
    : brief;
}
export function missionTitles(
  mission: QuestMission,
  brand?: {
    business_name?: string | null;
    description?: string | null;
    industry?: string | null;
    primary_audience?: string | null;
    offers?: unknown;
    locations?: unknown;
  } | null,
) {
  const name = clip(brand?.business_name || "", 6, false);
  const offer = clip(
    Array.isArray(brand?.offers) && typeof brand.offers[0] === "string" ? brand.offers[0] : "",
  );
  const service = clip(brand?.industry || "", 5) || offer || clip(brand?.description || "");
  const audience = clip(brand?.primary_audience || "");
  if (!name || !service || !audience) return [];
  const values: Record<string, string> = {
    name,
    "name's": name.endsWith("s") ? name + "'" : name + "'s",
    offer: offer || service,
    service,
    audience,
    place: clip(
      Array.isArray(brand?.locations) && typeof brand.locations[0] === "string"
        ? brand.locations[0]
        : "",
      4,
      false,
    ),
  };
  return mission.templates
    .filter((t) => !t.includes("{place}") || values.place)
    .map((template) =>
      template
        .replace(/\{([a-z']+)\}/g, (_, key) => values[key])
        .replace(/^./, (c) => c.toUpperCase()),
    );
}
