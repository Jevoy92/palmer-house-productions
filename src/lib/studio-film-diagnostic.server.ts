import { DiagnosticRequest, diagnosticAllowed, diagnosticPaths } from "./pal-film/diagnostic.ts";
import { studioBillingAdmin } from "./studio-credit-runtime.server";

/** Called only after the worker signature check. Default off; never reads/updates film jobs. */
export async function handleFilmDiagnostic(input: unknown) {
  const parsed = DiagnosticRequest.safeParse(input);
  if (!parsed.success) return Response.json({ error: "Invalid diagnostic request." }, { status: 400 });
  const { action, runId } = parsed.data;
  if (!diagnosticAllowed(runId, process.env.STUDIO_FILM_DIAGNOSTIC_RUN, process.env.STUDIO_FILM_DIAGNOSTIC_UNTIL))
    return Response.json({ error: "Storage diagnostic is off." }, { status: 403 });
  const admin = studioBillingAdmin();
  // Refuse to run alongside customer work. This check never toggles a flag or changes a row.
  const enabled = await admin.from("studio_film_settings").select("workspace_id", { count: "exact", head: true }).eq("enabled", true);
  if (enabled.error || enabled.count !== 0) return Response.json({ error: "Diagnostic requires all workspaces off." }, { status: 409 });
  const paths = diagnosticPaths(runId);
  const bucket = admin.storage.from("studio-films");
  if (action === "diagnostic_cleanup") {
    const removed = await bucket.remove(paths);
    if (removed.error) throw new Error("Diagnostic cleanup failed.");
    return Response.json({ cleaned: true });
  }
  if (action === "diagnostic_read") {
    const signed = await bucket.createSignedUrls(paths, 60);
    if (signed.error || signed.data?.some(item => item.error || !item.signedUrl)) throw new Error("Diagnostic read failed.");
    return Response.json({ urls: signed.data?.map(item => item.signedUrl) });
  }
  const listed = await bucket.list(`_diagnostics/${runId}`, { limit: 3 });
  if (listed.error || listed.data?.length) return Response.json({ error: "Diagnostic upload already issued or files exist." }, { status: 409 });
  const signed = await Promise.all(paths.map(path => bucket.createSignedUploadUrl(path, { upsert: false })));
  if (signed.some(item => item.error)) throw new Error("Diagnostic upload failed.");
  return Response.json({ paths, urls: signed.map(item => item.data?.signedUrl) });
}