import assert from "node:assert/strict";
import { test } from "node:test";
import {
  JANUARY_CAMPAIGN,
  januaryCampaignPhase,
  januaryCampaignProgress,
  januaryTimeRemaining,
} from "./january-campaign.ts";

const end = Date.parse(JANUARY_CAMPAIGN.endsAt);
const start = Date.parse(JANUARY_CAMPAIGN.startsAt);

test("countdown includes seconds", () => {
  const r = januaryTimeRemaining(end - (86400 + 3600 + 60 + 7) * 1000);
  assert.deepEqual(r, { days: 1, hours: 1, minutes: 1, seconds: 7 });
});

test("countdown stops at zero once the sale has ended", () => {
  assert.deepEqual(januaryTimeRemaining(end + 5000), { days: 0, hours: 0, minutes: 0, seconds: 0 });
  assert.equal(januaryCampaignPhase(end), "ended");
});

test("progress runs from 0 at start to 1 at the end", () => {
  assert.equal(januaryCampaignProgress(start - 1000), 0);
  assert.equal(januaryCampaignProgress((start + end) / 2), 0.5);
  assert.equal(januaryCampaignProgress(end + 1000), 1);
});
