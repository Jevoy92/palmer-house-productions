import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { frameAt, type FilmContext, type FilmManifest } from "../../src/lib/pal-film/contract.ts";
import { filmProfiles } from "../../src/lib/pal-film/profiles.ts";
import {
  validateFilm,
  verificationIssues,
  type FilmVerification,
} from "../../src/lib/pal-film/validate.ts";
import { mixAudio } from "./audio.ts";
import { frameSvg, outOfBounds } from "./scenes.ts";
import { FilmError } from "./text.ts";

type Stage = "resolving" | "timing" | "rendering" | "verifying";
export type RenderOptions = {
  outDir: string;
  context: FilmContext;
  onStage?: (stage: Stage) => Promise<void> | void;
  /** Stop a runaway render. The job fails as transient and is retried within its attempt budget. */
  timeoutMs?: number;
  ffmpeg?: string;
  ffprobe?: string;
  /** Test hook: corrupt the encode to prove a broken file is never delivered. */
  sabotage?: "encode";
};

function run(
  command: string,
  args: string[],
  input?: (stdin: NodeJS.WritableStream) => Promise<void>,
) {
  return new Promise<{ code: number; stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr = (stderr + chunk).slice(-20000)));
    child.on("error", (error) => reject(new FilmError("encoder_unavailable", error.message, true)));
    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
    child.stdin.on("error", () => {});
    if (input)
      input(child.stdin).then(
        () => child.stdin.end(),
        (error) => {
          // Never leave an encoder running after a failed or timed-out render.
          child.kill("SIGKILL");
          reject(error);
        },
      );
    else child.stdin.end();
  });
}
async function loudness(ffmpeg: string, file: string) {
  const result = await run(ffmpeg, [
    "-nostats",
    "-hide_banner",
    "-i",
    file,
    "-map",
    "0:a:0",
    "-af",
    "ebur128=peak=true",
    "-f",
    "null",
    "-",
  ]);
  const summary = result.stderr.slice(result.stderr.lastIndexOf("Summary:"));
  const lufs = Number(/I:\s+(-?[\d.]+) LUFS/.exec(summary)?.[1]);
  const truePeak = Number(/Peak:\s+(-?[\d.]+) dBFS/.exec(summary)?.[1]);
  if (!Number.isFinite(lufs) || !Number.isFinite(truePeak))
    throw new FilmError("broken_audio", "Loudness could not be measured.");
  return { lufs, truePeak };
}

/**
 * Plan -> resolve -> time -> render -> verify. Returns only after the encoded
 * file has been decoded and measured; any failed check throws with a repair code.
 */
export async function renderFilm(input: unknown, options: RenderOptions) {
  const started = Date.now();
  const ffmpeg = options.ffmpeg ?? "ffmpeg";
  const ffprobe = options.ffprobe ?? "ffprobe";
  const deadline = started + (options.timeoutMs ?? 240_000);
  const guard = () => {
    if (Date.now() > deadline)
      throw new FilmError("render_timeout", "The render exceeded its time budget.", true);
  };

  await options.onStage?.("resolving");
  const checked = validateFilm(input, options.context);
  if (!checked.ok)
    throw new FilmError(
      checked.issues[0].code,
      checked.issues.map((issue) => `${issue.code} at ${issue.path}`).join("; "),
    );
  const film: FilmManifest = checked.film;
  const profile = filmProfiles[film.palId];
  if (profile.version !== film.styleProfileVersion)
    throw new FilmError("profile_version_unavailable");
  await mkdir(options.outDir, { recursive: true });

  await options.onStage?.("timing");
  const { fps, width, height, durationMs } = film.render;
  const totalFrames = frameAt(durationMs, fps);
  const bounds = film.scenes.map((scene) => [
    frameAt(scene.startMs, fps),
    frameAt(scene.endMs, fps),
  ]);
  const audio = mixAudio(film, profile);
  if (audio.silent) throw new FilmError("broken_audio", "The mix is silent.");
  const wavPath = join(options.outDir, "mix.wav");
  await writeFile(wavPath, audio.wav);

  await options.onStage?.("rendering");
  const silentPath = join(options.outDir, "picture.mp4");
  let textOutOfBounds = 0;
  let blankFrames = 0;
  const jumps: number[] = [];
  let previous = -1;
  const encode = await run(
    ffmpeg,
    [
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      "-f",
      "rawvideo",
      "-pix_fmt",
      "rgba",
      "-s",
      `${width}x${height}`,
      "-r",
      String(fps),
      "-i",
      "pipe:0",
      "-c:v",
      "libx264",
      "-preset",
      "medium",
      "-crf",
      "18",
      "-profile:v",
      "high",
      "-pix_fmt",
      "yuv420p",
      "-movflags",
      "+faststart",
      silentPath,
    ],
    async (stdin) => {
      let sceneIndex = 0;
      for (let frame = 0; frame < totalFrames; frame++) {
        guard();
        while (frame >= bounds[sceneIndex][1]) sceneIndex++;
        const drawn = frameSvg(film, profile, sceneIndex, (frame * 1000) / fps);
        textOutOfBounds += outOfBounds(drawn.boxes);
        const pixels = new Resvg(drawn.svg, { font: { loadSystemFonts: false } }).render().pixels;
        let sum = 0;
        let squares = 0;
        let count = 0;
        for (let i = 0; i < pixels.length; i += 4 * 97) {
          const luma = 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2];
          sum += luma;
          squares += luma * luma;
          count++;
        }
        const mean = sum / count;
        if (squares / count - mean * mean < 9) blankFrames++;
        if (previous >= 0 && Math.abs(mean - previous) > 25.5) jumps.push(frame);
        previous = mean;
        if (options.sabotage === "encode" && frame === 20) break;
        if (!stdin.write(pixels)) await new Promise((resolve) => stdin.once("drain", resolve));
      }
    },
  );
  if (encode.code !== 0) throw new FilmError("encode_failed", encode.stderr.slice(-400), true);

  await options.onStage?.("verifying");
  // Loudness: aim for -16 LUFS integrated and at most -1 dBTP, measured after AAC encoding.
  const raw = await loudness(ffmpeg, wavPath);
  const videoPath = join(options.outDir, "film.mp4");
  let gain = -16 - raw.lufs;
  let limit = 0.79;
  let measured = { lufs: 0, truePeak: 0 };
  for (let attempt = 0; attempt < 5; attempt++) {
    guard();
    const mux = await run(ffmpeg, [
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      "-i",
      silentPath,
      "-i",
      wavPath,
      "-map",
      "0:v:0",
      "-map",
      "1:a:0",
      "-c:v",
      "copy",
      "-af",
      `volume=${gain.toFixed(2)}dB,alimiter=limit=${limit.toFixed(3)}:level=disabled`,
      "-c:a",
      "aac",
      "-b:a",
      "192k",
      "-ar",
      "48000",
      "-ac",
      "2",
      "-movflags",
      "+faststart",
      videoPath,
    ]);
    if (mux.code !== 0) throw new FilmError("encode_failed", mux.stderr.slice(-400), true);
    measured = await loudness(ffmpeg, videoPath);
    if (measured.truePeak <= -1 && Math.abs(measured.lufs + 16) <= 1.5) break;
    // Peaks are held by the limiter, so lower its ceiling for an overshoot and trim level for loudness.
    if (measured.truePeak > -1) limit *= 10 ** (-(measured.truePeak + 1.4) / 20);
    else gain += -16 - measured.lufs;
  }

  const probe = await run(ffprobe, [
    "-v",
    "error",
    "-count_frames",
    "-show_entries",
    "stream=codec_type,codec_name,width,height,r_frame_rate,nb_read_frames,pix_fmt,sample_rate,channels:format=duration",
    "-of",
    "json",
    videoPath,
  ]);
  if (probe.code !== 0) throw new FilmError("unplayable_file", probe.stderr.slice(-300));
  const info = JSON.parse(probe.stdout) as {
    streams: Record<string, string | number>[];
    format: { duration: string };
  };
  const video = info.streams.find((stream) => stream.codec_type === "video");
  const sound = info.streams.find((stream) => stream.codec_type === "audio");
  if (!video || !sound) throw new FilmError("unplayable_file", "A stream is missing.");
  // A truncated encode is a worker fault: retry the same plan rather than block it.
  if (Number(video.nb_read_frames) !== totalFrames)
    throw new FilmError(
      "wrong_frame_count",
      `Encoded ${video.nb_read_frames} of ${totalFrames} frames.`,
      true,
    );
  const decode = await run(ffmpeg, ["-v", "error", "-i", videoPath, "-f", "null", "-"]);
  const coverPath = join(options.outDir, "cover.jpg");
  const cover = await run(ffmpeg, [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-ss",
    (frameAt(film.share.coverFrameMs, fps) / fps).toFixed(3),
    "-i",
    videoPath,
    "-frames:v",
    "1",
    "-q:v",
    "3",
    coverPath,
  ]);
  if (cover.code !== 0) throw new FilmError("cover_invalid", cover.stderr.slice(-300));
  const coverProbe = await run(ffprobe, [
    "-v",
    "error",
    "-show_entries",
    "stream=width,height",
    "-of",
    "json",
    coverPath,
  ]);
  const coverInfo = JSON.parse(coverProbe.stdout || "{}").streams?.[0] ?? {};
  const bytes = await readFile(videoPath);
  let flashes = 0;
  for (let i = 0; i < jumps.length; i++)
    flashes = Math.max(
      flashes,
      jumps.filter((frame) => frame >= jumps[i] && frame < jumps[i] + fps).length / 2,
    );
  const [rateTop, rateBottom] = String(video.r_frame_rate).split("/").map(Number);
  const report: FilmVerification = {
    rendererVersion: film.render.rendererVersion,
    video: {
      codec: String(video.codec_name),
      width: Number(video.width),
      height: Number(video.height),
      fps: rateTop / (rateBottom || 1),
      frames: Number(video.nb_read_frames),
      pixelFormat: String(video.pix_fmt),
    },
    audio: {
      codec: String(sound.codec_name),
      sampleRate: Number(sound.sample_rate),
      channels: Number(sound.channels),
      lufs: measured.lufs,
      truePeak: measured.truePeak,
      monoRatio: Number(audio.monoRatio.toFixed(3)),
    },
    durationMs: Math.round(Number(info.format.duration) * 1000),
    decodeErrors: decode.code === 0 && !decode.stderr.trim() ? 0 : 1,
    textOutOfBounds,
    flashesPerSecond: flashes,
    blankFrames,
    cover: {
      width: Number(coverInfo.width),
      height: Number(coverInfo.height),
      bytes: (await stat(coverPath)).size,
    },
    bytes: bytes.byteLength,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    renderMs: Date.now() - started,
  };
  const failed = verificationIssues(report, film);
  // A failed check never yields a deliverable. The caller reports the first code and discards the files.
  if (failed.length)
    throw new FilmError(failed[0], failed.join(", "), failed[0] === "wrong_frame_count");
  return { film, videoPath, coverPath, report };
}
