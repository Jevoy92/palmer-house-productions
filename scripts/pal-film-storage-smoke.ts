/** Explicit operator-only, finite local harness; no public server, workspace or business writes. */
import { createServer } from "node:http";
import { createHmac, createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { handleFilmWorker } from "../src/lib/studio-film.server";
import { httpTransport } from "../workers/pal-film/worker.ts";

const out = process.argv[2];
if (!out || process.env.PAL_FILM_STORAGE_SMOKE !== "approved") throw new Error("Explicit local diagnostic opt-in required.");
// Non-production test signing key: confined to a loopback server that exists only for this process.
const key = "isolated-loopback-test-key-not-for-deployment";
const runId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
process.env.STUDIO_FILM_WORKER_SECRET = key;
process.env.STUDIO_FILM_DIAGNOSTIC_RUN = runId;
process.env.STUDIO_FILM_DIAGNOSTIC_UNTIL = String(Date.now() + 20 * 60_000);
const server = createServer(async (incoming, outgoing) => {
  try {
    const chunks: Buffer[] = [];
    for await (const chunk of incoming) chunks.push(Buffer.from(chunk));
    const headers = new Headers();
    for (const [name, value] of Object.entries(incoming.headers)) if (typeof value === "string") headers.set(name, value);
    const response = await handleFilmWorker(new Request("http://localhost/api/public/studio-film-worker", {
      method: "POST", headers, body: Buffer.concat(chunks).toString(),
    }));
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    outgoing.end(await response.text());
  } catch { outgoing.writeHead(500); outgoing.end("Diagnostic failed."); }
});
await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
const address = server.address();
if (!address || typeof address === "string") throw new Error("Loopback server failed.");
const api = `http://127.0.0.1:${address.port}/api/public/studio-film-worker`;
async function call(action: string, extra: Record<string, unknown> = {}, signature = true) {
  const body = JSON.stringify({ action, runId, ...extra }), timestamp = String(Date.now());
  const response = await fetch(api, { method: "POST", headers: {
    "Content-Type": "application/json", "x-film-timestamp": timestamp,
    "x-film-signature": signature ? createHmac("sha256", key).update(`${timestamp}.${body}`).digest("hex") : "bad",
  }, body });
  return { status: response.status, body: await response.json() };
}
const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const evidence: Record<string, unknown> = { loopbackOnly: true, noWorkspaceEnabled: true, noFilmPromoted: true };
try {
  const denied = await call("claim", { worker: "storage-smoke" }, false);
  if (denied.status !== 401) throw new Error("Invalid signature was not rejected.");
  evidence.invalidSignature = denied.status;
  const job = await httpTransport(api, key, "storage-smoke").claim();
  if (job !== null) throw new Error("Empty queue unexpectedly returned a job.");
  evidence.emptyQueue = true;
  const badScope = await call("diagnostic_upload", { runId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" });
  if (badScope.status !== 403) throw new Error("Wrong diagnostic scope accepted.");
  evidence.wrongScope = badScope.status;
  const prepared = await call("diagnostic_upload");
  if (prepared.status !== 200) throw new Error(`Diagnostic preparation failed (${prepared.status}).`);
  const paths: string[] = prepared.body.paths, urls: string[] = prepared.body.urls;
  const bytes = await Promise.all(["film.mp4", "cover.jpg"].map(file => readFile(join(out, file))));
  for (let i = 0; i < 2; i++) {
    const sent = await fetch(urls[i], { method: "PUT", headers: { "Content-Type": i ? "image/jpeg" : "video/mp4" }, body: bytes[i] });
    if (!sent.ok) throw new Error(`Diagnostic upload failed (${sent.status}).`);
  }
  const duplicate = await call("diagnostic_upload");
  if (duplicate.status !== 409) throw new Error("Duplicate diagnostic upload not refused.");
  evidence.duplicateUpload = duplicate.status;
  const reads = await call("diagnostic_read");
  if (reads.status !== 200) throw new Error("Private readback failed.");
  const verified = [];
  for (let i = 0; i < 2; i++) {
    const response = await fetch(reads.body.urls[i]);
    const back = new Uint8Array(await response.arrayBuffer());
    if (!response.ok || digest(back) !== digest(bytes[i])) throw new Error("Readback hash mismatch.");
    const url = new URL(reads.body.urls[i]);
    url.pathname = `/storage/v1/object/public/studio-films/${paths[i]}`; url.search = "";
    const publicRead = await fetch(url);
    if (publicRead.ok) throw new Error("Diagnostic object was publicly readable.");
    verified.push({ kind: i ? "cover" : "video", bytes: bytes[i].length, sha256: digest(back), publicReadStatus: publicRead.status });
  }
  evidence.files = verified;
} finally {
  const cleanup = await call("diagnostic_cleanup");
  evidence.cleaned = cleanup.status === 200 && cleanup.body.cleaned === true;
  delete process.env.STUDIO_FILM_DIAGNOSTIC_RUN;
  const disabled = await call("diagnostic_upload"); evidence.disabledStatus = disabled.status;
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  await writeFile(join(out, "storage-verification.json"), JSON.stringify(evidence, null, 2));
  if (!evidence.cleaned || disabled.status !== 403) throw new Error("Diagnostic cleanup/disable failed.");
}
console.log(JSON.stringify(evidence, null, 2));