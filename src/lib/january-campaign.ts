export const JANUARY_CAMPAIGN = {
  code: "JANUARY27",
  startsAt: "2026-11-30T08:00:00Z",
  endsAt: "2026-12-07T08:00:00Z",
  deadlineLabel: "December 6, 2026 at 11:59 p.m. Pacific",
} as const;
export function januaryCampaignPhase(now = Date.now()): "upcoming" | "active" | "ended" {
  if (now < Date.parse(JANUARY_CAMPAIGN.startsAt)) return "upcoming";
  return now < Date.parse(JANUARY_CAMPAIGN.endsAt) ? "active" : "ended";
}
export function januaryTimeRemaining(now = Date.now()) {
  const seconds = Math.max(0, Math.floor((Date.parse(JANUARY_CAMPAIGN.endsAt) - now) / 1000));
  return {
    days: Math.floor(seconds / 86400),
    hours: Math.floor(seconds / 3600) % 24,
    minutes: Math.floor(seconds / 60) % 60,
    seconds: seconds % 60,
  };
}
/** Share of the campaign window that has passed, 0 to 1. */
export function januaryCampaignProgress(now = Date.now()): number {
  const start = Date.parse(JANUARY_CAMPAIGN.startsAt);
  const end = Date.parse(JANUARY_CAMPAIGN.endsAt);
  return Math.min(1, Math.max(0, (now - start) / (end - start)));
}

export const STUDIO_JANUARY_INTRO = {
  percentOff: 20,
  months: 3,
  checkoutWindowMinutes: 30,
  couponId: "phs-cyberweek-2026-guided-partner-20x3-v1",
} as const;
export function studioJanuaryEligible(input: {
  plan: string;
  interval: string;
  previousSubscriptions: number;
  now?: number;
}): boolean {
  return (
    januaryCampaignPhase(input.now) === "active" &&
    (input.plan === "business" || input.plan === "partner") &&
    input.interval === "month" &&
    input.previousSubscriptions === 0
  );
}
export function studioJanuaryPrice(regular: number): number {
  return Math.round(regular * 80) / 100;
}
