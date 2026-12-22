import { createHmac, timingSafeEqual } from "node:crypto";

/** Shared-secret signature over the timestamp and raw body. No secret means the worker is off. */
export function verifyWorkerSignature(
  secret: string | undefined,
  timestamp: string,
  signature: string,
  body: string,
  now = Date.now(),
) {
  if (!secret || secret.length < 32) return false;
  if (!/^\d{10,16}$/.test(timestamp) || Math.abs(now - Number(timestamp)) > 300_000) return false;
  const expected = Buffer.from(
    createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex"),
  );
  const given = Buffer.from(signature);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
