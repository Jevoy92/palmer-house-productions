import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { frameAt, platformAssets } from "../src/lib/pal-film/contract.ts";
import { oatBrand, oatFacts, oatWorkspaceId } from "../src/lib/pal-film/fixtures/oat-and-co.ts";
import { filmContext, planDay } from "../src/lib/pal-film/planner.ts";
import { planFingerprint, validateFilm, verificationIssues } from "../src/lib/pal-film/validate.ts";
import { verifyWorkerSignature } from "../src/lib/pal-film/worker-auth.ts";
import { filmStatusLabel } from "../src/lib/studio-film.ts";

const day = "2026-06-08";
const context = () => filmContext(oatFacts, day);
function clara() {
  const plan = planDay({
    workspaceId: oatWorkspaceId,
    localDate: day,
    timeZone: "America/Los_Angeles",
    brand: oatBrand,
    facts: oatFacts.slice(0, 1),
    history: [],
    pals: ["clara"],
    takenAt: "2026-06-08T12:00:00.000Z",
  });
  return structuredClone(plan.slots[0].manifest);
}
const codes = (film, ctx = context()) => {
  const result = validateFilm(film, ctx);
  return result.ok ? [] : result.issues.map((issue) => issue.code);
};

test("the Clara plan from approved fixture facts is valid and versioned", () => {
  const film = clara();
  assert.deepEqual(codes(film), []);
  assert.equal(film.schemaVersion, 1);
  assert.equal(film.palId, "clara");
  assert.equal(film.styleProfileVersion, 1);
  assert.equal(film.render.durationMs, 13000);
  assert.deepEqual(
    film.scenes.map((scene) => scene.params.text),
    [
      "Why the tiny cup?",
      "Granola rides separately.",
      "So it stays crunchy.",
      "Pour when you’re ready.",
      "Takeaway yogurt + granola",
    ],
  );
  // Scenes share frame boundaries and cover the timeline exactly once.
  assert.deepEqual(
    film.scenes.map((scene) => [frameAt(scene.startMs), frameAt(scene.endMs)]),
    [
      [0, 45],
      [45, 120],
      [120, 210],
      [210, 300],
      [300, 390],
    ],
  );
});

test("rejects an unknown action or component", () => {
  const film = clara();
  film.scenes[0].motionCues[0].action = "explode";
  assert.ok(codes(film).includes("unknown_action"));
  const other = clara();
  other.scenes[1].component = "run-script@1";
  assert.ok(codes(other).includes("unknown_component"));
});

test("rejects an asset from another workspace, a revoked asset and an expired license", () => {
  const film = clara();
  const ctx = context();
  ctx.assets["glyph:cup"] = {
    ...ctx.assets["glyph:cup"],
    workspaceId: "99999999-9999-4999-8999-999999999999",
  };
  assert.ok(codes(film, ctx).includes("asset_wrong_workspace"));
  const expired = context();
  expired.assets[film.fontRef] = { ...expired.assets[film.fontRef], expiresOn: "2026-06-01" };
  assert.ok(codes(film, expired).includes("license_expired"));
  const revoked = context();
  revoked.assets["sound:bed"] = { ...revoked.assets["sound:bed"], status: "revoked" };
  assert.ok(codes(film, revoked).includes("asset_revoked"));
  const missing = context();
  delete missing.assets["glyph:bowl"];
  assert.ok(codes(film, missing).includes("unknown_asset"));
});

test("rejects a claim with no source, from another workspace, unapproved or expired", () => {
  const film = clara();
  const claim = film.claimRefs[0];
  const alter = (change) => {
    const ctx = context();
    ctx.claims[claim] = { ...ctx.claims[claim], ...change };
    return codes(film, ctx);
  };
  assert.ok(alter({ source: " " }).includes("claim_missing_source"));
  assert.ok(
    alter({ workspaceId: "99999999-9999-4999-8999-999999999999" }).includes(
      "claim_wrong_workspace",
    ),
  );
  assert.ok(alter({ status: "revoked" }).includes("claim_not_approved"));
  assert.ok(alter({ expiresOn: "2026-06-07" }).includes("claim_expired"));
  const empty = context();
  empty.claims = {};
  assert.ok(codes(film, empty).includes("claim_unknown"));
  const unmapped = clara();
  unmapped.scenes[2].claimRefs = [];
  assert.ok(codes(unmapped).includes("claim_missing_source"));
});

test("rejects a cover after the final frame and a cue that outlives its scene without a tail", () => {
  const film = clara();
  film.share.coverFrameMs = 13000;
  assert.ok(codes(film).includes("cover_out_of_range"));
  const cue = clara();
  cue.scenes[0].soundCues[0].timeMs = 1450;
  assert.ok(codes(cue).includes("cue_tail_undeclared"));
  cue.scenes[0].soundCues[0].tailMs = 400;
  assert.deepEqual(codes(cue), []);
  const outside = clara();
  outside.scenes[1].motionCues[0].timeMs = 100;
  assert.ok(codes(outside).includes("cue_out_of_scene"));
});

test("rejects gaps, overlaps, a silent runtime extension and unreadable pace", () => {
  const gap = clara();
  gap.scenes[1].startMs += 100;
  assert.ok(codes(gap).includes("scene_gap"));
  const overlap = clara();
  overlap.scenes[1].startMs -= 100;
  assert.ok(codes(overlap).includes("scene_overlap"));
  const longer = clara();
  longer.scenes[4].endMs += 500;
  assert.ok(codes(longer).includes("duration_mismatch"));
  const fast = clara();
  fast.scenes[0].endMs = 600;
  fast.scenes[1].startMs = 600;
  assert.ok(codes(fast).includes("unreadable_pace"));
});

test("rejects external addresses, markup and words addressed to the owner", () => {
  const link = clara();
  link.share.caption = "Order at https://example.com today";
  assert.ok(codes(link).includes("external_reference") || codes(link).includes("schema_invalid"));
  const markup = clara();
  markup.scenes[0].params.text = "<script>x</script>";
  assert.ok(codes(markup).length > 0);
  const coaching = clara();
  coaching.scenes[0].params.text = "Film this in the next hour";
  assert.ok(codes(coaching).includes("owner_instruction"));
  const caption = clara();
  caption.share.caption = "Post this for your audience and add a shot list.";
  assert.ok(codes(caption).includes("owner_instruction"));
});

test("the fingerprint is stable for the same plan and changes with any edit", async () => {
  const a = await planFingerprint(clara());
  assert.equal(a, await planFingerprint(clara()));
  assert.match(a, /^[0-9a-f]{64}$/);
  const edited = clara();
  edited.scenes[0].params.text = "Why the small cup?";
  assert.notEqual(a, await planFingerprint(edited));
});

const goodReport = () => ({
  rendererVersion: "pal-film-1",
  video: { codec: "h264", width: 1080, height: 1920, fps: 30, frames: 390, pixelFormat: "yuv420p" },
  audio: {
    codec: "aac",
    sampleRate: 48000,
    channels: 2,
    lufs: -16.2,
    truePeak: -2,
    monoRatio: 0.99,
  },
  durationMs: 13000,
  decodeErrors: 0,
  textOutOfBounds: 0,
  flashesPerSecond: 0.5,
  blankFrames: 0,
  cover: { width: 1080, height: 1920, bytes: 60000 },
  bytes: 900000,
  sha256: "a".repeat(64),
  renderMs: 9000,
});
test("delivery gate: every failed check blocks and none offsets another", () => {
  const film = clara();
  assert.deepEqual(verificationIssues(goodReport(), film), []);
  const cases = [
    [(r) => (r.video.frames = 389), "wrong_frame_count"],
    [(r) => (r.video.width = 720), "wrong_dimensions"],
    [(r) => (r.video.codec = "vp9"), "wrong_video_codec"],
    [(r) => (r.audio.codec = "mp3"), "wrong_audio_codec"],
    [(r) => (r.audio.lufs = -24), "loudness_out_of_range"],
    [(r) => (r.audio.lufs = NaN), "loudness_out_of_range"],
    [(r) => (r.audio.truePeak = -0.2), "true_peak_too_high"],
    [(r) => (r.audio.monoRatio = 0.3), "mono_incompatible"],
    [(r) => (r.decodeErrors = 1), "unplayable_file"],
    [(r) => (r.textOutOfBounds = 2), "clipped_text"],
    [(r) => (r.flashesPerSecond = 4), "unsafe_flashing"],
    [(r) => (r.blankFrames = 3), "blank_frames"],
    [(r) => (r.cover.bytes = 10), "cover_invalid"],
    [(r) => (r.sha256 = "mock"), "file_invalid"],
    [(r) => (r.durationMs = 12000), "wrong_duration"],
    [(r) => (r.rendererVersion = "demo-1"), "renderer_mismatch"],
  ];
  for (const [change, code] of cases) {
    const report = goodReport();
    change(report);
    assert.ok(verificationIssues(report, film).includes(code), code);
  }
});

test("only a verified export is ever labelled ready", () => {
  for (const status of [
    "queued",
    "resolving",
    "timing",
    "rendering",
    "verifying",
    "retrying",
    "blocked",
    "insufficient_material",
  ])
    assert.notEqual(filmStatusLabel({ status, code: null }), "Ready to share");
  assert.equal(filmStatusLabel({ status: "ready", code: null }), "Ready to share");
});

test("worker requests need a current signature made with the shared secret", () => {
  const secret = "s".repeat(40);
  const body = '{"action":"claim","worker":"w"}';
  const now = 1_800_000_000_000;
  const sign = (key, time, text) =>
    createHmac("sha256", key).update(`${time}.${text}`).digest("hex");
  assert.equal(
    verifyWorkerSignature(secret, String(now), sign(secret, now, body), body, now),
    true,
  );
  assert.equal(
    verifyWorkerSignature(secret, String(now), sign("x".repeat(40), now, body), body, now),
    false,
  );
  assert.equal(
    verifyWorkerSignature(secret, String(now), sign(secret, now, body), body + " ", now),
    false,
  );
  assert.equal(
    verifyWorkerSignature(
      secret,
      String(now - 600_000),
      sign(secret, now - 600_000, body),
      body,
      now,
    ),
    false,
  );
  assert.equal(
    verifyWorkerSignature(undefined, String(now), sign(secret, now, body), body, now),
    false,
  );
  assert.equal(
    verifyWorkerSignature("short", String(now), sign("short", now, body), body, now),
    false,
  );
  assert.equal(verifyWorkerSignature(secret, String(now), "", body, now), false);
});

test("the platform library records a licence for every dependency", () => {
  for (const asset of Object.values(platformAssets())) {
    assert.ok(asset.license.length > 5 && asset.creator.length > 5);
    assert.equal(asset.workspaceId, null);
  }
});
