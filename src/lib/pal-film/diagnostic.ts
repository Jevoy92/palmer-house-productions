import { z } from "zod";

/** A finite, non-customer namespace. Never accept object paths from the caller. */
export const DiagnosticRequest = z.object({
  action: z.enum(["diagnostic_upload", "diagnostic_read", "diagnostic_cleanup"]),
  runId: z.string().uuid(),
}).strict();
export function diagnosticPaths(runId: string) {
  const id = z.string().uuid().parse(runId);
  return [`_diagnostics/${id}/connection.mp4`, `_diagnostics/${id}/connection.jpg`];
}
export function diagnosticAllowed(runId: string, configuredRun: string | undefined, until: string | undefined, now = Date.now()) {
  const expires = Number(until);
  return runId === configuredRun && Number.isFinite(expires) && expires > now && expires <= now + 30 * 60_000;
}