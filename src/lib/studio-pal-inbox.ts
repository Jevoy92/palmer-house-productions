import type { Tables } from "./supabase/database.types";

type Thread = Tables<"conversations">;

export function readQuote(text: string) {
  const lines = text.split("\n");
  let count = 0;
  while (lines[count]?.startsWith("> ")) count++;
  if (!count || lines[count] !== "" || count + 1 === lines.length)
    return { quote: "", prefix: "", body: text };
  return {
    quote: lines
      .slice(0, count)
      .map((line) => line.slice(2))
      .join("\n"),
    prefix: lines.slice(0, count).join("\n") + "\n\n",
    body: lines.slice(count + 1).join("\n"),
  };
}

export function quoteReply(source: string, draft: string) {
  const excerpt = readQuote(source).body.slice(0, 800).split("\n").filter(Boolean);
  if (!excerpt.length) return draft;
  return excerpt.map((line) => "> " + line).join("\n") + "\n\n" + readQuote(draft).body;
}

export function studioVoicePath(workspace: string, path: unknown): path is string {
  const prefix = workspace + "/conversation/";
  return (
    typeof path === "string" &&
    path.startsWith(prefix) &&
    /^[a-f0-9-]{36}(?:\.m4a|-voice-note\.wav)$/i.test(path.slice(prefix.length))
  );
}

export function palIdentity(thread: Pick<Thread, "pal" | "pal_profile_id">) {
  return thread.pal_profile_id ? "custom:" + thread.pal_profile_id : "crew:" + thread.pal;
}

/** Match ensure_studio_pal_conversation's oldest open row, keeping the latest
 * activity across previous threads. Never write a combined count back to a row. */
export function palInbox(threads: Thread[]) {
  const groups = new Map<string, Thread>();
  for (const thread of threads) {
    if (thread.archived) continue;
    const key = palIdentity(thread);
    const prior = groups.get(key);
    if (!prior) {
      groups.set(key, thread);
      continue;
    }
    const earlier =
      thread.created_at < prior.created_at ||
      (thread.created_at === prior.created_at && thread.id < prior.id);
    groups.set(key, {
      ...(earlier ? thread : prior),
      last_message_at: [thread.last_message_at, prior.last_message_at].sort().at(-1)!,
      message_count: prior.message_count + thread.message_count,
    });
  }
  return [...groups.values()].sort((a, b) =>
    (b.last_message_at || b.updated_at || "").localeCompare(
      a.last_message_at || a.updated_at || "",
    ),
  );
}
