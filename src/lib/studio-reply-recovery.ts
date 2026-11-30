type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;
export type ReplyRecovery = { fingerprint: string; requestId: string; replyId: string };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Only a fingerprint and IDs persist here; the question/credentials are never stored. */
export async function recoverReplyRequest(
  storage: Storage,
  key: string,
  request: unknown,
): Promise<ReplyRecovery> {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(request)),
  );
  const fingerprint = Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
  try {
    const old = JSON.parse(storage.getItem(key) || "null") as ReplyRecovery | null;
    if (old?.fingerprint === fingerprint && uuid.test(old.requestId) && uuid.test(old.replyId))
      return old;
  } catch {
    /* An invalid local marker cannot authorize reuse of a different operation. */
  }
  const next = { fingerprint, requestId: crypto.randomUUID(), replyId: crypto.randomUUID() };
  try {
    storage.setItem(key, JSON.stringify(next));
  } catch {
    throw new Error(
      "Your browser couldn’t keep a recovery marker for this reply. Allow site storage or use another browser before sending; no AI credits were used.",
    );
  }
  return next;
}
export const palProgressText: Record<string, string> = {
  considering: "Checking whether public sources would help…",
  searching: "Searching the public web…",
  reading: "Reading sources and checking what’s useful…",
  answering: "Putting your answer together…",
};
