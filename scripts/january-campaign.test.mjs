import test from "node:test";
import assert from "node:assert/strict";
import {
  JANUARY_CAMPAIGN,
  januaryCampaignPhase,
  januaryTimeRemaining,
  studioJanuaryEligible,
  studioJanuaryPrice,
} from "../src/lib/january-campaign.ts";
const start = Date.parse(JANUARY_CAMPAIGN.startsAt),
  end = Date.parse(JANUARY_CAMPAIGN.endsAt);
test("campaign uses one Pacific deadline and never restarts an expired timer", () => {
  assert.equal(januaryCampaignPhase(start - 1), "upcoming");
  assert.equal(januaryCampaignPhase(start), "active");
  assert.equal(januaryCampaignPhase(end - 1), "active");
  assert.equal(januaryCampaignPhase(end), "ended");
  assert.deepEqual(januaryTimeRemaining(end + 86400000), {
    days: 0,
    hours: 0,
    minutes: 0,
    seconds: 0,
  });
});
test("Studio intro excludes annual, entry, repeat memberships and out-of-window requests", () => {
  for (const plan of ["business", "partner"]) {
    const input = { plan, interval: "month", previousSubscriptions: 0, now: start };
    assert.equal(studioJanuaryEligible(input), true);
    for (const override of [
      { interval: "year" },
      { plan: "creator" },
      { previousSubscriptions: 1 },
      { now: start - 1 },
      { now: end },
    ])
      assert.equal(studioJanuaryEligible({ ...input, ...override }), false);
  }
  assert.equal(studioJanuaryPrice(499), 399.2);
  assert.equal(studioJanuaryPrice(1199), 959.2);
});
