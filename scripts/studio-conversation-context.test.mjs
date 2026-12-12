import { test } from "node:test";
import assert from "node:assert/strict";
import { contextTerms, selectConversationContext } from "../src/lib/studio-conversation-context.ts";
const msg = (id, body, extra = {}) => ({
  id,
  body,
  conversation_id: "thread",
  role: "user",
  pal: "kiana",
  created_at: "2026-12-11",
  ...extra,
});
test("retrieval terms exclude filter punctuation and generic words", () => {
  assert.deepEqual(contextTerms("Please help with bakery, launch) or(workspace_id.eq.secret)"), [
    "bakery",
    "launch",
    "workspace",
    "secret",
  ]);
  assert.equal(contextTerms("what should I do").length, 0);
});
test("old relevant discussion survives recent unrelated messages; duplicates and archived messages do not", () => {
  const recent = Array.from({ length: 20 }, (_, i) => msg("r" + i, "unrelated"));
  const old = msg("old", "bakery launch", { created_at: "2026-01-01" });
  const result = selectConversationContext(
    recent,
    [
      old,
      old,
      msg("hidden", "bakery", { conversations: { title: "Private", archived: true } }),
      msg("system", "bakery", { role: "system" }),
    ],
    "bakery launch",
  );
  assert.equal(result.length, 13);
  assert.equal(result[0].id, "old");
  assert.ok(!result.some((m) => m.id === "hidden" || m.id === "system"));
});
test("context remains bounded and title relevance ranks ahead of weak matches", () => {
  const result = selectConversationContext(
    [],
    Array.from({ length: 90 }, (_, i) =>
      msg(String(i), "bakery", {
        conversations: { title: i === 89 ? "bakery launch" : "Other", archived: false },
      }),
    ),
    "bakery launch",
  );
  assert.equal(result.length, 24);
  assert.ok(result.some((m) => m.id === "89"));
});
