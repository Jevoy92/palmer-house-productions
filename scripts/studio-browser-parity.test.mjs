import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import {
  palIdentity,
  palInbox,
  readQuote,
  quoteReply,
  studioVoicePath,
} from "../src/lib/studio-pal-inbox.ts";
import { chooseBusiness, workspaceKey } from "../src/lib/studio-workspaces.ts";
import { questMissionIDs } from "../src/lib/studio-quest-catalog.ts";
import {
  personalChallenges,
  questCollections,
  questMissions,
} from "../src/lib/studio-quest-missions.ts";
import {
  challengePeriod,
  missionTitles,
  momentum,
  personalChallenge,
} from "../src/lib/studio-quest-progress.ts";
import {
  brandReady,
  setupPending,
  editSetup,
  mergeResearch,
  setupChanges,
  setupInitial,
  setupKey,
} from "../src/lib/studio-brand-setup.ts";

test("Inbox opens the oldest active thread, combining counts and recent activity without mutating rows", () => {
  const thread = {
    pal: "kiana",
    pal_profile_id: null,
    created_at: "2026-01-01",
    last_message_at: "2026-02-01",
    message_count: 2,
  };
  const oldest = { ...thread, id: "a" };
  const rows = [
    {
      ...thread,
      id: "z",
      created_at: "2026-03-01",
      last_message_at: "2026-04-01",
      message_count: 5,
    },
    { ...thread, id: "b" },
    {
      ...thread,
      id: "past",
      created_at: "2025-01-01",
      last_message_at: "2026-06-01",
      archived: true,
    },
    { ...thread, id: "clara", pal: "clara", last_message_at: "2026-03-01" },
    oldest,
  ];
  const original = structuredClone(rows);
  const expected = [{ ...oldest, last_message_at: "2026-04-01", message_count: 9 }, rows[3]];
  assert.deepEqual(palInbox(rows), expected);
  assert.deepEqual(palInbox([...rows].reverse()), expected);
  assert.deepEqual(rows, original);
});

test("Custom profiles never merge into their base Pal or a different custom profile", () => {
  const row = {
    id: "crew",
    pal: "kiana",
    pal_profile_id: null,
    message_count: 1,
    created_at: "2026-01-01",
    last_message_at: "2026-02-01",
  };
  const first = { ...row, id: "p", pal_profile_id: "first" };
  const second = { ...row, id: "s", pal_profile_id: "second" };
  const inbox = palInbox([row, first, second, { ...first, id: "z", pal: "clara" }]);
  assert.equal(inbox.length, 3);
  assert.notEqual(palIdentity(first), palIdentity(row));
  assert.notEqual(palIdentity(first), palIdentity(second));
  assert.equal(inbox.find((item) => item.id === "p").message_count, 2);
});

test("Workspace selection validates membership and scopes saved preferences and drafts", () => {
  const a = { id: "garden", name: "Garden" },
    b = { id: "bakery", name: "Bakery" };
  assert.equal(chooseBusiness([], "garden"), undefined);
  assert.equal(chooseBusiness([b], "garden"), b);
  assert.equal(chooseBusiness([a, b]), undefined);
  assert.equal(chooseBusiness([a, b], "former"), undefined);
  assert.equal(chooseBusiness([a, b], "bakery"), b);
  assert.notEqual(workspaceKey("alex"), workspaceKey("sam"));
  assert.notEqual(setupKey("alex", a.id), setupKey("sam", a.id));
  assert.notEqual(setupKey("alex", a.id), setupKey("alex", b.id));
});

// The browser lifecycle suite exercises the actual actions. Also guard their call sites
// during the ordinary Node run, which doesn't launch Chrome or mount the workspace.
function componentCalls(component, name) {
  const path = new URL(`../src/components/studio/${component}.tsx`, import.meta.url);
  const source = ts.createSourceFile(
    path.pathname,
    readFileSync(path, "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  const calls = [];
  function visit(node) {
    if (ts.isCallExpression(node) && node.expression.getText() === name) calls.push(node);
    ts.forEachChild(node, visit);
  }
  visit(source);
  assert.ok(calls.length, `${component} must retain the ${name} action`);
  return calls;
}

test("Only an explicit click can prepare ideas, including after planning or feedback", () => {
  for (const call of componentCalls("StudioInspiration", "prepare")) {
    const handler = ts.findAncestor(call, ts.isJsxAttribute);
    assert.equal(handler?.name.getText(), "onClick", call.getText());
  }
});

test("The browser only requests manual feed generation through Refresh Pal ideas", () => {
  for (const call of componentCalls("StudioProvider", "refreshStudioPalFeed")) {
    const action = ts.findAncestor(call, ts.isFunctionDeclaration);
    assert.equal(action?.name?.text, "refreshPalFeed");
    assert.match(call.getText(), /mode:\s*["']manual["']/);
  }
  for (const call of componentCalls("StudioFeed", "refresh")) {
    const handler = ts.findAncestor(call, ts.isJsxAttribute);
    assert.equal(handler?.name.getText(), "onClick", call.getText());
  }
});

test("Every browser mission matches the shared catalog and every challenge references valid missions", () => {
  assert.deepEqual(
    questMissions.map((m) => m.id),
    questMissionIDs,
  );
  assert.equal(new Set(personalChallenges.map((c) => c.id)).size, personalChallenges.length);
  for (const mission of questMissions) assert.ok(questCollections[mission.collection]);
  for (const challenge of personalChallenges) {
    assert.ok(challenge.missions.length);
    for (const id of challenge.missions) assert.ok(questMissionIDs.includes(id), id);
  }
});

test("Personal challenge periods follow local dates, Monday weeks and month boundaries", () => {
  const sunday = new Date(2021, 0, 3, 23, 59);
  const monday = new Date(2021, 0, 4);
  assert.equal(challengePeriod("day", monday).index, challengePeriod("day", sunday).index + 1);
  assert.deepEqual(
    challengePeriod("week", sunday),
    challengePeriod("week", new Date(2020, 11, 28)),
  );
  assert.equal(challengePeriod("week", sunday).index, 2020 * 53 + 53);
  assert.equal(challengePeriod("week", monday).index, 2021 * 53 + 1);
  assert.equal(
    challengePeriod("month", new Date(2024, 2, 1)).index,
    challengePeriod("month", new Date(2024, 1, 29)).index + 1,
  );
});

test("Personal challenges rotate on swap and require every mission within the current period", () => {
  const now = new Date(2026, 11, 15, 12);
  const first = personalChallenge("week", now, 0, []);
  assert.notEqual(personalChallenge("week", now, 1, []).id, first.id);
  const takes = first.missions.map((missionID) => ({
    missionID,
    loggedAt: new Date(2026, 11, 14).getTime(),
  }));
  assert.equal(personalChallenge("week", now, 0, takes).complete, true);
  const incomplete = [
    ...takes.slice(1),
    takes[1],
    { ...takes[0], loggedAt: new Date(2026, 11, 13, 23, 59).getTime() },
    { ...takes[0], loggedAt: now.getTime() + 1 },
  ];
  assert.equal(personalChallenge("week", now, 0, incomplete).complete, false);
});

test("Streaks count distinct local days, preserve yesterday, ignore future takes and retain the best run", () => {
  const now = new Date(2026, 2, 10, 12);
  const takes = [7, 8, 9, 8, 2, 1, 3, 4, 11].map((date) => ({
    loggedAt: new Date(2026, 2, date, 10).getTime(),
  }));
  assert.deepEqual(momentum(takes, now), {
    current: 3,
    best: 4,
    week: [true, false, false, true, true, true, false],
  });
  assert.equal(momentum(takes, new Date(2026, 2, 11, 9)).current, 0);
  assert.equal(momentum([...takes, { loggedAt: now.getTime() }], now).current, 4);
});

test("Mission titles require brand context, skip missing locations and fill every template", () => {
  const brand = {
    business_name: "Garden Works",
    industry: "Landscape design",
    primary_audience: "Homeowners who want a new garden",
    offers: ["Garden planning"],
  };
  const welcome = questMissions.find((m) => m.id === "homepage-hero");
  assert.deepEqual(missionTitles(welcome, { ...brand, primary_audience: "" }), []);
  assert.equal(
    missionTitles(welcome, brand)[0],
    "Welcome to Garden Works: landscape design for homeowners",
  );
  const day = questMissions.find((m) => m.id === "day-in-the-life");
  assert.equal(missionTitles(day, brand).length, day.templates.length - 1);
  const complete = { ...brand, locations: ["Seattle"] };
  assert.ok(missionTitles(day, complete).includes("A day of landscape design in Seattle"));
  for (const mission of questMissions) {
    const titles = missionTitles(mission, complete);
    assert.equal(titles.length, mission.templates.length);
    for (const title of titles) assert.doesNotMatch(title, /\{|\}|undefined/);
  }
});

const profile = {
  businessName: "Garden Works",
  description: "We plan gardens.",
  primaryAudience: "Homeowners",
  industry: "Landscaping",
  offers: ["Consultations"],
  voiceTraits: [],
  avoidLanguage: [],
  proofPoints: [],
  callsToAction: [],
  platforms: [],
  socialLinks: [],
  visual: { primaryColor: "#008800" },
  sources: [{ url: "https://directory.example.org", title: "Listing" }],
  notice: "Check the details.",
};

test("Brand setup requires meaningful name and description, independent of optional audience", () => {
  const ready = { business_name: "Garden Works", description: "We plan gardens." };
  assert.equal(brandReady(ready), true);
  const details = { onboarding_research: { status: "pending" } };
  assert.equal(setupPending({ ...ready, brand_details: details }), true);
  assert.equal(
    setupPending({ ...ready, brand_details: { ...details, confirmed_at: "2026-12-12T12:00:00Z" } }),
    false,
  );
  assert.equal(brandReady(null), false);
  for (const placeholder of [
    "",
    "  ",
    "TBD",
    "Not sure yet",
    "to confirm",
    "UNKNOWN",
    "N/A",
    "My business",
  ]) {
    assert.equal(brandReady({ ...ready, business_name: placeholder }), false);
    assert.equal(brandReady({ ...ready, description: placeholder }), false);
  }
});

test("Repeat research preserves owner edits and explicit clears while refreshing untouched suggestions and sources", () => {
  const start = setupInitial(
    { business_name: "Owner's business", updated_at: "original" },
    "Garden",
  );
  const original = mergeResearch(start, profile);
  let edited = editSetup(original, "primary_audience", "First-time gardeners");
  edited = editSetup(edited, "offers", "");
  const next = {
    ...profile,
    industry: "Garden design",
    primaryAudience: "Contractors",
    offers: ["Plans"],
    visual: {},
    sources: [{ url: "https://example.org", title: "Official" }],
  };
  const revised = mergeResearch(edited, next);
  const patch = setupChanges(revised);
  assert.equal(revised.revision, "original");
  assert.ok(Number.isFinite(Date.parse(patch.brand_details.confirmed_at)));
  assert.equal(patch.business_name, "Owner's business");
  assert.equal(patch.primary_audience, "First-time gardeners");
  assert.deepEqual(patch.offers, []);
  assert.equal(patch.industry, "Garden design");
  assert.equal(revised.values.primaryColor, undefined);
  assert.deepEqual(JSON.parse(patch.brand_details.source_references), next.sources);
  assert.equal(original.values.offers, "Consultations");
  assert.equal(
    brandReady(mergeResearch(editSetup(revised, "description", ""), profile).values),
    false,
  );
});

test("Research restores the pending lookup ID and suggests a website only from an explicit public website clue", () => {
  const query = "https://garden.example.org/work?token=private#fragment";
  const initial = setupInitial(
    {
      business_name: query,
      brand_details: { onboarding_research: { query, requestId: "existing" } },
    },
    "Garden",
  );
  assert.equal(initial.requestId, "existing");
  assert.equal(initial.values.business_name, undefined);
  assert.equal(mergeResearch(initial, profile).values.website, "https://garden.example.org/work");
  for (const clue of ["Garden Works Seattle", "@garden", "https://www.instagram.com/garden"])
    assert.equal(mergeResearch({ ...initial, query: clue }, profile).values.website, undefined);
});

test("Replies match iPhone quotes and can replace an earlier quote without discarding draft text", () => {
  const source = "> original\n\nFirst sentence.\nSecond sentence.";
  const next = quoteReply(source, "> an older quote\n\nMy draft");
  assert.equal(next, "> First sentence.\n> Second sentence.\n\nMy draft");
  assert.equal(readQuote(next).body, "My draft");
  assert.equal(readQuote(quoteReply(source, "")).body, "");
  assert.equal(readQuote("> just a line\nnot a quoted reply").quote, "");
  assert.equal(readQuote(quoteReply("x".repeat(1500), "Answer")).quote.length, 800);
});

test("Voice playback accepts private Studio recording paths only in the active business", () => {
  const root = "business/conversation/" + crypto.randomUUID();
  assert.equal(studioVoicePath("business", root + ".m4a"), true);
  assert.equal(studioVoicePath("business", root + "-voice-note.wav"), true);
  assert.equal(studioVoicePath("another", root + ".m4a"), false);
  assert.equal(studioVoicePath("business", root + "/../file.m4a"), false);
  assert.equal(studioVoicePath("business", "https://example.org/track.wav"), false);
});
