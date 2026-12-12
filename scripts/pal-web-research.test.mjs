import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";
import { webcrypto } from "node:crypto";
import * as helpers from "../src/lib/pal-web-research.ts";
import { recoverReplyRequest } from "../src/lib/studio-reply-recovery.ts";

class Reconciliation extends Error {}
function load(file, mocks) {
  const module = { exports: {} };
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync(new URL("../src/lib/" + file, import.meta.url), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    {
      module,
      exports: module.exports,
      require: (n) => {
        if (n in mocks) return mocks[n];
        throw new Error("Missing mock " + n);
      },
      console,
      TextEncoder,
      crypto: webcrypto,
      Error,
      Date,
    },
  );
  return module.exports;
}
const evidence = [
  {
    url: "https://example.org/official",
    title: "Official guide",
    text: "A successfully read public page, with actionable information.",
  },
];
function fixture(options = {}) {
  const calls = [],
    billing = [],
    progress = [];
  const api = load("pal-web-research.server.ts", {
    "./ai.server": {
      parseStructured: async (_s, name, _i, input, limits) => {
        calls.push({ name, input, limits });
        if (name === "pal_research_decision") {
          if (options.plannerFailure) throw Error("planner failed");
          return {
            needed: options.needed ?? true,
            query: options.query ?? "official Instagram Reels specifications",
          };
        }
        return { reply: "A useful idea based on the guide [1]. A missing citation [9]." };
      },
    },
    "./studio-model": { AssistantResponseSchema: z.object({ reply: z.string() }) },
    "./studio-credit-runtime.server": {
      StudioCreditReconciliationError: Reconciliation,
      withStudioCredits: async (_auth, op, fn) => {
        billing.push("reserve:" + op);
        if (options.noCredits) throw Error("No credits");
        try {
          const result = await fn();
          billing.push("complete");
          return result;
        } catch (e) {
          billing.push("release");
          throw e;
        }
      },
    },
    "./studio-research.server": {
      researchPublicTopic: async (_q, reading) => {
        if (options.reconcile) throw new Reconciliation("pending");
        if (options.failed) throw Error("service down");
        await reading();
        return { sources: evidence };
      },
    },
    "./pal-web-research": helpers,
  });
  return {
    calls,
    billing,
    progress,
    run: () =>
      api.answerWithPalResearch({
        auth: { workspaceId: "a", accessToken: "synthetic" },
        enabled: options.enabled ?? true,
        question: "Check current Reels guidance",
        brand: { business_name: "Cedar", industry: "Renovation" },
        instructions: "Help the owner",
        context: "Confirmed business facts",
        progress: async (phase) => progress.push(phase),
      }),
  };
}
test("planner excludes attachments and rejects secret-bearing/private search queries", () => {
  const value = helpers.publicPlannerInput(
    "Find public guidance\n\n---\nSecret private attachment",
    { business_name: "Cedar", industry: "Renovation" },
  );
  assert.ok(!value.includes("attachment"));
  assert.match(value, /Renovation/);
  for (const value of [
    "password: fake",
    "person@example.com",
    "https://127.0.0.1/a",
    "https://user:pass@example.com",
    "https://example.com/?token=private",
    "secret key",
  ])
    assert.equal(helpers.safePublicQuery(value), null);
  assert.equal(helpers.safePublicQuery(" official  Reels guidance "), "official Reels guidance");
});
test("researched replies use actual sources and exactly one extra research reservation", async () => {
  const f = fixture();
  const value = await f.run();
  assert.equal(value.research.additionalCredits, 5);
  assert.match(value.reply, /\[1\]\(<https:\/\/example.org\/official>\)/);
  assert.match(value.reply, /source unavailable/);
  assert.deepEqual(f.billing, ["reserve:analysis", "complete"]);
  assert.deepEqual(f.progress, ["considering", "searching", "reading", "answering"]);
  assert.equal(f.calls.length, 2);
});
test("non-research replies never reserve extra credits; disabled legacy choice uses one call", async () => {
  const f = fixture({ needed: false });
  assert.equal((await f.run()).research.status, "not_needed");
  assert.equal(f.billing.length, 0);
  const off = fixture({ enabled: false });
  await off.run();
  assert.equal(off.calls.length, 1);
  assert.equal(off.billing.length, 0);
});
test("failed or unaffordable research is explicit and does not pretend to verify facts", async () => {
  for (const options of [
    { failed: true },
    { noCredits: true },
    { plannerFailure: true },
    { query: "password secret" },
  ]) {
    const f = fixture(options),
      result = await f.run();
    assert.equal(result.research.status, "unavailable");
    assert.equal(result.research.additionalCredits, 0);
    assert.match(result.reply, /No extra research credits/i);
  }
  const f = fixture({ reconcile: true });
  await assert.rejects(f.run(), /pending/);
});
test("reply recovery reuses IDs only for the same account/workspace payload and never stores content", async () => {
  const items = new Map();
  const storage = {
    getItem: (k) => items.get(k),
    setItem: (k, v) => items.set(k, v),
    removeItem: (k) => items.delete(k),
  };
  const a = await recoverReplyRequest(storage, "account:workspace:thread", {
    question: "Private customer text",
    webResearch: true,
  });
  assert.deepEqual(
    a,
    await recoverReplyRequest(storage, "account:workspace:thread", {
      question: "Private customer text",
      webResearch: true,
    }),
  );
  assert.ok(!items.values().next().value.includes("Private customer"));
  assert.notEqual(
    a.requestId,
    (
      await recoverReplyRequest(storage, "another workspace", {
        question: "Private customer text",
        webResearch: true,
      })
    ).requestId,
  );
  assert.notEqual(
    a.requestId,
    (
      await recoverReplyRequest(storage, "account:workspace:thread", {
        question: "Changed message",
        webResearch: true,
      })
    ).requestId,
  );
  await assert.rejects(
    recoverReplyRequest(
      {
        ...storage,
        setItem() {
          throw Error("blocked");
        },
      },
      "new",
      {},
    ),
    /no AI credits were used/,
  );
});

function sharedFixture(options = {}) {
  let cached = null;
  const paid = [],
    queries = [],
    plannerInputs = [];
  let settings = options.enabled ?? true;
  const client = {
    from(table) {
      const q = {
        select() {
          return q;
        },
        eq() {
          return q;
        },
        async maybeSingle() {
          return {
            data:
              table === "workspace_settings"
                ? { proactive_web_research: settings }
                : {
                    business_name: "Cedar",
                    industry: "Renovation",
                    description: "Renovation services",
                  },
          };
        },
      };
      return q;
    },
  };
  const admin = {
    async rpc(name, args) {
      if (name === "claim_studio_shared_research") {
        if (options.pending) return { data: { state: "working" } };
        return {
          data:
            cached && !args.refresh_now
              ? { state: "complete", result: cached }
              : { state: "claimed", token: "lease" },
        };
      }
      if (options.saveFailure) return { error: { message: "save failed" } };
      cached = args.value;
      return { data: true };
    },
  };
  const api = load("studio-shared-research.server.ts", {
    zod: { z },
    "./studio-auth.server": {
      authorizedStudioClient: async () => ({ client, user: { id: "actor" } }),
    },
    "./studio-credit-runtime.server": {
      studioBillingAdmin: () => admin,
      StudioCreditReconciliationError: Reconciliation,
      withStudioCredits: async (_a, op, fn) => {
        paid.push("reserve");
        try {
          const v = await fn();
          paid.push("complete");
          return v;
        } catch (e) {
          if (!(e instanceof Reconciliation)) paid.push("release");
          throw e;
        }
      },
    },
    "./ai.server": {
      parseStructured: async (_schema, _name, _instructions, input) => {
        plannerInputs.push(input);
        return { needed: options.needed ?? true, query: "renovation educational guidance" };
      },
    },
    "./studio-research.server": {
      researchPublicTopic: async (query) => {
        queries.push(query);
        if (options.fail) throw Error("offline");
        return { sources: evidence };
      },
    },
    "./pal-web-research": helpers,
    "./studio-research": { publicResearchURL: (url) => (url.startsWith("https://") ? url : null) },
  });
  return {
    paid,
    queries,
    plannerInputs,
    run: (refresh) =>
      api.sharedPalResearch({ accessToken: "synthetic", workspaceId: "workspace" }, refresh),
    disable: () => {
      settings = false;
    },
  };
}
test("all eight Pals share paid research, while an explicit fresh check is available immediately", async () => {
  const f = sharedFixture();
  for (let i = 0; i < 8; i++) assert.equal((await f.run()).status, "used");
  assert.equal(f.queries.length, 1);
  assert.match(f.plannerInputs[0], /Renovation services/);
  assert.deepEqual(f.paid, ["reserve", "complete"]);
  await f.run(true);
  assert.equal(f.queries.length, 2);
  f.disable();
  assert.equal((await f.run()).status, "disabled");
});
test("failed research releases the charge and preserves an honest cached fallback; refresh can retry", async () => {
  const f = sharedFixture({ fail: true });
  assert.equal((await f.run()).status, "unavailable");
  await f.run();
  assert.deepEqual(f.paid, ["reserve", "release"]);
  await f.run(true);
  assert.equal(f.queries.length, 2);
});
test("a concurrent or ambiguously saved research pass cannot start another billable pass", async () => {
  const pending = sharedFixture({ pending: true });
  await assert.rejects(pending.run(), /checking sources together/);
  assert.equal(pending.paid.length, 0);
  const uncertain = sharedFixture({ saveFailure: true });
  await assert.rejects(uncertain.run(), /still being confirmed/);
  assert.deepEqual(uncertain.paid, ["reserve"]);
});
