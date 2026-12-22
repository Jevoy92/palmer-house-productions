import test from "node:test";
import assert from "node:assert/strict";
import { filmPals } from "../src/lib/pal-film/contract.ts";
import { oatBrand, oatFacts, oatWorkspaceId } from "../src/lib/pal-film/fixtures/oat-and-co.ts";
import { brandPalette, filmContext, localDateIn, planDay } from "../src/lib/pal-film/planner.ts";
import { filmProfiles } from "../src/lib/pal-film/profiles.ts";
import { addressesOwner, validateFilm } from "../src/lib/pal-film/validate.ts";

const base = {
  workspaceId: oatWorkspaceId,
  localDate: "2026-06-08",
  timeZone: "America/Los_Angeles",
  brand: oatBrand,
  history: [],
  takenAt: "2026-06-08T12:00:00.000Z",
};
const plan = (extra) => planDay({ ...base, facts: oatFacts, ...extra });
const historyOf = (slots, localDate) =>
  slots
    .filter((slot) => slot.variety)
    .map((slot) => ({ ...slot.variety, pal: slot.pal, localDate, factId: slot.factId }));

test("all eight slots are planned together and no takeaway repeats in one edition", () => {
  const { slots } = plan();
  assert.deepEqual(
    slots.map((slot) => slot.pal),
    [...filmPals],
  );
  const queued = slots.filter((slot) => slot.status === "queued");
  assert.equal(queued.length, 3, "three approved facts support exactly three films");
  assert.equal(new Set(queued.map((slot) => slot.factId)).size, 3);
  assert.equal(new Set(queued.map((slot) => slot.variety.takeaway)).size, 3);
  for (const slot of slots.filter((item) => item.status !== "queued")) {
    // A shortage is private: no plan, no film, a reason code.
    assert.equal(slot.status, "insufficient_material");
    assert.equal(slot.manifest, null);
    assert.ok(slot.codes.includes("no_supported_premise"));
  }
});

test("every director compiles a valid plan from one approved fact, in its own style", () => {
  const openings = new Set();
  for (const pal of filmPals) {
    const [slot] = plan({ facts: oatFacts.slice(0, 1), pals: [pal] }).slots;
    assert.equal(slot.status, "queued", pal);
    assert.equal(validateFilm(slot.manifest, filmContext(oatFacts, base.localDate)).ok, true, pal);
    assert.equal(slot.manifest.fontRef, filmProfiles[pal].font);
    assert.equal(slot.manifest.styleProfileVersion, filmProfiles[pal].version);
    assert.ok(slot.manifest.render.durationMs >= 6000 && slot.manifest.render.durationMs <= 40000);
    openings.add(slot.variety.structure);
    // Every on-screen line is one of the owner's approved lines, never generated copy.
    const approved = new Set(
      ["question", "statement", "reason", "payoff", "offer"].map((key) => oatFacts[0][key]),
    );
    for (const scene of slot.manifest.scenes)
      assert.ok(approved.has(scene.params.text), `${pal}: ${scene.params.text}`);
    assert.equal(slot.manifest.share.caption, oatFacts[0].caption);
    assert.equal(slot.manifest.voiceover, null);
  }
  assert.equal(openings.size, 8, "eight distinct narrative structures");
});

test("coaching language never reaches a film plan", () => {
  for (const slot of plan().slots.filter((item) => item.manifest)) {
    const text = JSON.stringify([
      slot.manifest.scenes.map((scene) => scene.params),
      slot.manifest.share.caption,
    ]);
    assert.equal(addressesOwner(text), false);
    assert.doesNotMatch(text, /film|shot list|hook|next hour/i);
  }
});

test("unsupported material is rejected first, with a decision code", () => {
  const [granola, door, loaf] = oatFacts;
  const { slots, rejected } = plan({
    facts: [
      { ...granola, status: "pending" },
      { ...door, expiresOn: "2026-06-01" },
      { ...loaf, sourceNote: " " },
      {
        ...granola,
        id: "44444444-4444-4444-8444-444444444444",
        workspaceId: "99999999-9999-4999-8999-999999999999",
      },
      { ...loaf, id: "55555555-5555-4555-8555-555555555555", payoff: "Film this in the next hour" },
      { ...door, id: "66666666-6666-4666-8666-666666666666", status: "revoked" },
    ],
  });
  assert.deepEqual(
    rejected.map((item) => item.code),
    [
      "not_approved",
      "expired",
      "missing_evidence",
      "wrong_workspace",
      "owner_instruction",
      "not_approved",
    ],
  );
  assert.ok(
    slots.every((slot) => slot.status === "insufficient_material" && slot.manifest === null),
  );
});

test("a topic or takeaway is not repeated within 30 days, and returns after that", () => {
  const first = plan();
  const next = plan({ localDate: "2026-06-09", history: historyOf(first.slots, "2026-06-08") });
  assert.ok(next.slots.every((slot) => slot.status === "insufficient_material"));
  assert.ok(next.rejected.every((item) => item.code === "same_topic_30d"));
  const later = plan({ localDate: "2026-07-10", history: historyOf(first.slots, "2026-06-08") });
  assert.equal(later.slots.filter((slot) => slot.status === "queued").length, 3);
});

test("a second plan on the same day only fills open slots and never reuses a fact", () => {
  const first = plan();
  const told = first.slots.filter((slot) => slot.status === "queued").map((slot) => slot.pal);
  const open = filmPals.filter((pal) => !told.includes(pal));
  const again = plan({ pals: open, history: historyOf(first.slots, "2026-06-08") });
  assert.deepEqual(
    again.slots.map((slot) => slot.pal),
    open,
  );
  assert.ok(again.slots.every((slot) => slot.status === "insufficient_material"));
});

test("a Pal's opening rotates and a recent hero image is replaced", () => {
  const one = plan({ facts: oatFacts.slice(0, 1), pals: ["clara"] }).slots[0];
  assert.equal(one.variety.structure, "question-demonstration-answer");
  assert.equal(one.variety.hero, "cup");
  const history = [
    {
      ...one.variety,
      topic: "another-topic",
      takeaway: "another takeaway",
      pal: "clara",
      localDate: "2026-06-07",
      factId: "x",
    },
  ];
  const two = plan({ facts: oatFacts.slice(0, 1), pals: ["clara"], history }).slots[0];
  assert.equal(two.status, "queued");
  assert.equal(two.variety.structure, "parts-then-answer");
  assert.notEqual(two.variety.opening, one.variety.opening);
  assert.equal(two.variety.hero, "bowl");
  assert.ok(two.codes.includes("opening_rotated") && two.codes.includes("hero_rotated"));
});

test("the business owns the exported palette; unreadable colours fall back", () => {
  assert.deepEqual(brandPalette(oatBrand.colors), {
    paper: "#FBF7EF",
    ink: "#2B2A33",
    accent: "#B4472E",
    support: "#F2D9A0",
  });
  const pale = brandPalette({ primary: "#FFFFFF", accent: "#FFFDE0", secondary: "not-a-colour" });
  assert.deepEqual(pale, {
    paper: "#FBF7EF",
    ink: "#1F2933",
    accent: "#C8553D",
    support: "#E9DFC8",
  });
  assert.deepEqual(brandPalette(null), pale);
});

test("the local date follows the workspace time zone", () => {
  const moment = new Date("2026-06-09T03:30:00Z");
  assert.equal(localDateIn("America/Los_Angeles", moment), "2026-06-08");
  assert.equal(localDateIn("Pacific/Auckland", moment), "2026-06-09");
});
