/**
 * Daily Pal Stories render worker.
 * Polls the Studio for one job at a time, renders and verifies it, uploads the
 * files to private storage through one-time addresses and asks the server to
 * promote it. The worker holds no database or storage credentials.
 *
 *   STUDIO_FILM_API=https://<site>/api/public/studio-film-worker \
 *   STUDIO_FILM_WORKER_SECRET=<same value as the Studio secret> \
 *   node workers/pal-film/worker.ts
 */
import { createHmac } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { FilmContext } from "../../src/lib/pal-film/contract.ts";
import { planFingerprint, type FilmVerification } from "../../src/lib/pal-film/validate.ts";
import { renderFilm, type RenderOptions } from "./render.ts";
import { FilmError } from "./text.ts";
import { workerPreflight } from "./preflight.ts";

export type FilmJob = {
  workspaceId: string;
  localDate: string;
  pal: string;
  generation: number;
  token: string;
  attempt: number;
  manifest: unknown;
  fingerprint: string;
  context: FilmContext;
};
export type FilmTransport = {
  claim(): Promise<FilmJob | null>;
  stage(job: FilmJob, stage: string): Promise<boolean>;
  upload(job: FilmJob, files: { video: string; cover: string }): Promise<void>;
  complete(job: FilmJob, fingerprint: string, report: FilmVerification): Promise<string>;
  fail(job: FilmJob, code: string, transient: boolean): Promise<string>;
};

/** One attempt. Any failure is reported with its code; nothing is delivered unless every check passed. */
export async function runJob(
  job: FilmJob,
  transport: FilmTransport,
  options: Partial<RenderOptions> = {},
) {
  const outDir = await mkdtemp(join(tmpdir(), "pal-film-"));
  try {
    const done = await renderFilm(job.manifest, {
      ...options,
      outDir,
      context: job.context,
      onStage: async (stage) => {
        // A lost lease means a newer attempt owns the slot. Stop without touching it.
        if (!(await transport.stage(job, stage))) throw new FilmError("lease_lost");
      },
    });
    const fingerprint = await planFingerprint(done.film);
    if (fingerprint !== job.fingerprint) throw new FilmError("plan_changed");
    await transport.upload(job, { video: done.videoPath, cover: done.coverPath });
    return await transport.complete(job, fingerprint, done.report);
  } catch (error) {
    if (error instanceof FilmError && error.code === "lease_lost") return "stale";
    const code = error instanceof FilmError ? error.code : "worker_error";
    // Unknown crashes are retried against the same approved plan, within the attempt budget.
    return await transport.fail(job, code, error instanceof FilmError ? error.transient : true);
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
}

export function httpTransport(api: string, secret: string, worker: string): FilmTransport {
  async function call(payload: Record<string, unknown>) {
    const body = JSON.stringify(payload);
    const timestamp = String(Date.now());
    const response = await fetch(api, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-film-timestamp": timestamp,
        "x-film-signature": createHmac("sha256", secret)
          .update(`${timestamp}.${body}`)
          .digest("hex"),
      },
      body,
    });
    if (!response.ok)
      throw new FilmError("studio_unreachable", `Studio answered ${response.status}`, true);
    return (await response.json()) as Record<string, unknown>;
  }
  const key = (job: FilmJob) => ({
    workspaceId: job.workspaceId,
    localDate: job.localDate,
    pal: job.pal,
    generation: job.generation,
    token: job.token,
  });
  return {
    claim: async () => ((await call({ action: "claim", worker })).job as FilmJob | null) ?? null,
    stage: async (job, stage) => (await call({ action: "stage", ...key(job), stage })).ok === true,
    async upload(job, files) {
      const urls = await call({ action: "upload", ...key(job) });
      if (urls.status === "stale") throw new FilmError("lease_lost");
      for (const [url, path, type] of [
        [urls.video, files.video, "video/mp4"],
        [urls.cover, files.cover, "image/jpeg"],
      ] as [string, string, string][]) {
        const sent = await fetch(url, {
          method: "PUT",
          headers: { "Content-Type": type, "x-upsert": "true" },
          body: await readFile(path),
        });
        if (!sent.ok) throw new FilmError("upload_failed", `Storage answered ${sent.status}`, true);
      }
    },
    complete: async (job, fingerprint, report) =>
      String((await call({ action: "complete", ...key(job), fingerprint, report })).status),
    fail: async (job, code, transient) =>
      String((await call({ action: "fail", ...key(job), code, transient })).status),
  };
}

async function main() {
  workerPreflight();
  const once = process.env.STUDIO_FILM_ONCE === "true";
  const api = process.env.STUDIO_FILM_API;
  const secret = process.env.STUDIO_FILM_WORKER_SECRET;
  if (!api || !secret || secret.length < 32)
    throw new Error(
      "Set STUDIO_FILM_API and a STUDIO_FILM_WORKER_SECRET of at least 32 characters.",
    );
  const transport = httpTransport(
    api,
    secret,
    process.env.STUDIO_FILM_WORKER_NAME || `worker-${process.pid}`,
  );
  const idle = Math.max(5000, Number(process.env.STUDIO_FILM_POLL_MS || "15000"));
  let stopping = false;
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => (stopping = true));
  while (!stopping) {
    try {
      const job = await transport.claim();
      if (!job) {
        if (once) return;
        await new Promise((resolve) => setTimeout(resolve, idle));
        continue;
      }
      const status = await runJob(job, transport, {
        timeoutMs: Math.min(600_000, Number(process.env.STUDIO_FILM_TIMEOUT_MS || "240000")),
      });
      console.log(
        JSON.stringify({
          at: new Date().toISOString(),
          pal: job.pal,
          date: job.localDate,
          attempt: job.attempt,
          status,
        }),
      );
      if (once) return;
    } catch (error) {
      console.error("worker loop:", error instanceof Error ? error.message : error);
      if (once) { process.exitCode = 1; return; }
      await new Promise((resolve) => setTimeout(resolve, idle));
    }
  }
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) void main();
