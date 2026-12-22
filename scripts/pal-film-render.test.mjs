// Renders a real film with ffmpeg. Skipped automatically where ffmpeg is unavailable.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { oatBrand, oatFacts, oatWorkspaceId } from "../src/lib/pal-film/fixtures/oat-and-co.ts";
import { filmContext, planDay } from "../src/lib/pal-film/planner.ts";
import { planFingerprint } from "../src/lib/pal-film/validate.ts";
import { renderFilm } from "../workers/pal-film/render.ts";
import { runJob } from "../workers/pal-film/worker.ts";

const hasEncoder =
  spawnSync("ffmpeg", ["-version"]).status === 0 && spawnSync("ffprobe", ["-version"]).status === 0;
const day = "2026-06-08";
const slot = planDay({
  workspaceId: oatWorkspaceId,
  localDate: day,
  timeZone: "America/Los_Angeles",
  brand: oatBrand,
  facts: oatFacts.slice(0, 1),
  history: [],
  pals: ["clara"],
  takenAt: "2026-06-08T12:00:00.000Z",
}).slots[0];
const context = () => filmContext(oatFacts, day);
async function job(extra = {}) {
  return {
    workspaceId: oatWorkspaceId,
    localDate: day,
    pal: "clara",
    generation: 1,
    token: "7d2f0c1e-0000-4000-8000-000000000001",
    attempt: 1,
    manifest: slot.manifest,
    fingerprint: await planFingerprint(slot.manifest),
    context: context(),
    ...extra,
  };
}
/** In-memory stand-in for the Studio: one slot, one lease, promote once. */
function studio() {
  const state = {
    status: "resolving",
    lease: "7d2f0c1e-0000-4000-8000-000000000001",
    stages: [],
    uploads: 0,
    promoted: [],
    failures: [],
    bytes: 0,
  };
  const live = (item) =>
    state.lease === item.token &&
    ["resolving", "timing", "rendering", "verifying"].includes(state.status);
  return {
    state,
    transport: {
      claim: async () => null,
      stage: async (item, stage) =>
        live(item) ? (state.stages.push(stage), (state.status = stage), true) : false,
      upload: async (item, files) => {
        assert.ok(live(item));
        state.uploads++;
        state.bytes = readFileSync(files.video).byteLength;
        assert.ok(readFileSync(files.cover).byteLength > 5000);
      },
      complete: async (item, fingerprint, report) => {
        if (!live(item)) return "stale";
        state.promoted.push({ fingerprint, report });
        state.status = "ready";
        state.lease = null;
        return "ready";
      },
      fail: async (item, code, transient) => {
        if (!live(item)) return "stale";
        state.failures.push({ code, transient });
        state.status = transient ? "retrying" : "blocked";
        state.lease = null;
        return state.status;
      },
    },
  };
}

test(
  "Clara: approved facts become a verified 9:16 MP4 with sound and a cover",
  { skip: !hasEncoder },
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "pal-film-test-"));
    try {
      const stages = [];
      const done = await renderFilm(slot.manifest, {
        outDir: dir,
        context: context(),
        onStage: (stage) => void stages.push(stage),
      });
      assert.deepEqual(stages, ["resolving", "timing", "rendering", "verifying"]);
      // Independent inspection of the encoded file, not the renderer's own report.
      const probe = JSON.parse(
        spawnSync("ffprobe", [
          "-v",
          "error",
          "-count_frames",
          "-show_entries",
          "stream=codec_type,codec_name,width,height,r_frame_rate,nb_read_frames,pix_fmt,sample_rate,channels:format=duration,format_name",
          "-of",
          "json",
          done.videoPath,
        ]).stdout.toString(),
      );
      const video = probe.streams.find((stream) => stream.codec_type === "video");
      const audio = probe.streams.find((stream) => stream.codec_type === "audio");
      assert.deepEqual(
        [
          video.codec_name,
          video.width,
          video.height,
          video.r_frame_rate,
          video.nb_read_frames,
          video.pix_fmt,
        ],
        ["h264", 1080, 1920, "30/1", "390", "yuv420p"],
      );
      assert.deepEqual([audio.codec_name, audio.sample_rate, audio.channels], ["aac", "48000", 2]);
      assert.ok(Math.abs(Number(probe.format.duration) - 13) < 0.07);
      assert.match(probe.format.format_name, /mp4/);
      const decode = spawnSync("ffmpeg", ["-v", "error", "-i", done.videoPath, "-f", "null", "-"]);
      assert.equal(decode.status, 0);
      assert.equal(decode.stderr.toString().trim(), "");
      // Sound is integrated and audible, not a silent track.
      const volume = spawnSync("ffmpeg", [
        "-hide_banner",
        "-i",
        done.videoPath,
        "-af",
        "volumedetect",
        "-f",
        "null",
        "-",
      ]).stderr.toString();
      assert.ok(Number(/mean_volume: (-?[\d.]+)/.exec(volume)[1]) > -40);
      assert.ok(done.report.audio.lufs >= -17.5 && done.report.audio.lufs <= -14.5);
      assert.ok(done.report.audio.truePeak <= -1);
      assert.equal(done.report.textOutOfBounds, 0);
      assert.equal(done.report.blankFrames, 0);
      assert.ok(done.report.flashesPerSecond <= 3);
      const cover = JSON.parse(
        spawnSync("ffprobe", [
          "-v",
          "error",
          "-show_entries",
          "stream=width,height",
          "-of",
          "json",
          done.coverPath,
        ]).stdout.toString(),
      ).streams[0];
      assert.deepEqual([cover.width, cover.height], [1080, 1920]);
      // The film is produced from the plan, not copied from a reference movie.
      assert.ok(done.report.bytes < 3_000_000);
      assert.equal(done.film.scenes.length, 5);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

test(
  "worker: one delivery, and a duplicate delivery of the same job changes nothing",
  { skip: !hasEncoder },
  async () => {
    const server = studio();
    assert.equal(await runJob(await job(), server.transport), "ready");
    assert.equal(server.state.promoted.length, 1);
    assert.equal(server.state.uploads, 1);
    assert.equal(server.state.promoted[0].report.bytes, server.state.bytes);
    assert.equal(server.state.promoted[0].fingerprint, await planFingerprint(slot.manifest));
    // The queue hands the same job out again: the lease is gone, so nothing is rendered or promoted.
    assert.equal(await runJob(await job(), server.transport), "stale");
    assert.equal(server.state.promoted.length, 1);
    assert.equal(server.state.uploads, 1);
    assert.equal(server.state.status, "ready");
  },
);

test(
  "worker: a failed encode is retried, never uploaded and never ready",
  { skip: !hasEncoder },
  async () => {
    const server = studio();
    const status = await runJob(await job(), server.transport, { sabotage: "encode" });
    assert.equal(status, "retrying");
    assert.equal(server.state.uploads, 0);
    assert.equal(server.state.promoted.length, 0);
    assert.deepEqual(server.state.failures, [{ code: "wrong_frame_count", transient: true }]);
    // The retry runs against the same approved plan under a new lease.
    server.state.status = "resolving";
    server.state.lease = "7d2f0c1e-0000-4000-8000-000000000002";
    assert.equal(
      await runJob(await job({ token: server.state.lease, attempt: 2 }), server.transport),
      "ready",
    );
    assert.equal(server.state.promoted.length, 1);
  },
);

test("worker: a revoked asset, another workspace's claim or a changed plan blocks before any render", async () => {
  const revoked = context();
  revoked.assets["glyph:cup"] = { ...revoked.assets["glyph:cup"], status: "revoked" };
  const foreign = context();
  const claim = Object.keys(foreign.claims)[0];
  foreign.claims[claim] = {
    ...foreign.claims[claim],
    workspaceId: "99999999-9999-4999-8999-999999999999",
  };
  const withdrawn = context();
  withdrawn.claims[claim] = { ...withdrawn.claims[claim], status: "revoked" };
  for (const [ctx, code] of [
    [revoked, "asset_revoked"],
    [foreign, "claim_wrong_workspace"],
    [withdrawn, "claim_not_approved"],
  ]) {
    const server = studio();
    assert.equal(await runJob(await job({ context: ctx }), server.transport), "blocked");
    assert.deepEqual(server.state.failures, [{ code, transient: false }]);
    assert.deepEqual([server.state.uploads, server.state.promoted.length], [0, 0]);
    assert.deepEqual(server.state.stages, ["resolving"]);
  }
});

test(
  "worker: a plan that no longer matches its fingerprint is not delivered",
  { skip: !hasEncoder },
  async () => {
    const server = studio();
    assert.equal(
      await runJob(await job({ fingerprint: "0".repeat(64) }), server.transport),
      "blocked",
    );
    assert.deepEqual(server.state.failures, [{ code: "plan_changed", transient: false }]);
    assert.equal(server.state.uploads, 0);
  },
);

test("renderer: a runaway render stops at its time budget", { skip: !hasEncoder }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "pal-film-test-"));
  try {
    await assert.rejects(
      renderFilm(slot.manifest, { outDir: dir, context: context(), timeoutMs: 1 }),
      (error) => error.code === "render_timeout" && error.transient === true,
    );
    assert.equal(existsSync(join(dir, "film.mp4")), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
