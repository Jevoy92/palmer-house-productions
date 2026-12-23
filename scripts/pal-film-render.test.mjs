// Renders a real film with ffmpeg. Skipped automatically where ffmpeg is unavailable.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { oatBrand, oatFacts, oatWorkspaceId } from "../src/lib/pal-film/fixtures/oat-and-co.ts";
import { filmContext, planDay } from "../src/lib/pal-film/planner.ts";
import { validateFilm } from "../src/lib/pal-film/validate.ts";
import { renderFilm } from "./pal-film/render.ts";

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


test("renderer rejects revoked assets, foreign claims and withdrawn evidence before encoding", async () => {
  const claim = slot.manifest.claimRefs[0];
  for (const change of [
    ctx => { ctx.assets[slot.manifest.fontRef].status = "revoked"; },
    ctx => { ctx.claims[claim].workspaceId = "99999999-9999-4999-8999-999999999999"; },
    ctx => { ctx.claims[claim].status = "revoked"; },
  ]) {
    const ctx = context(); change(ctx);
    assert.equal(validateFilm(slot.manifest, ctx).ok, false);
    const dir = mkdtempSync(join(tmpdir(), "pal-film-test-"));
    try {
      await assert.rejects(renderFilm(slot.manifest, { outDir: dir, context: ctx }));
      assert.equal(existsSync(join(dir, "film.mp4")), false);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
});

test("a failed encode produces no verified export", { skip: !hasEncoder }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "pal-film-test-"));
  try {
    await assert.rejects(renderFilm(slot.manifest, { outDir: dir, context: context(), sabotage: "encode" }),
      error => error.code === "wrong_frame_count");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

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
