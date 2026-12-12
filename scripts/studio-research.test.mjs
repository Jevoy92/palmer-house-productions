import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import {
  publicResearchURL,
  researchInput,
  collectBusinessResearch,
  ResearchServiceError,
} from "../src/lib/studio-research.ts";

test("research accepts useful names while refusing private or credential-bearing URLs", () => {
  assert.equal(researchInput("Cedar and Stone Seattle").url, null);
  assert.equal(researchInput("jevoypalmer.com").url, "https://jevoypalmer.com/");
  for (const url of [
    "http://127.0.0.1",
    "http://2130706433",
    "http://[::1]",
    "https://user:password@example.com",
    "http://app.internal",
    "http://example.com:8080",
  ])
    assert.equal(publicResearchURL(url), null);
  assert.throws(() => researchInput("file:///private/profile"));
});
test("website research reads at most three pages and excludes unrelated namesakes", async () => {
  const calls = [];
  const result = await collectBusinessResearch(
    "https://cedar.example.com",
    async (action, body) => {
      calls.push({ action, body });
      if (action === "search")
        return {
          web: [
            { url: "https://cedar.example.com/about", title: "About" },
            { url: "https://unrelated.example.com", title: "A different Cedar" },
            { url: "https://cedar.example.com/services", title: "Services" },
          ],
        };
      return {
        markdown: "Cedar builds kitchen cabinets for homeowners in Seattle.",
        metadata: { sourceURL: body.url },
      };
    },
  );
  assert.equal(calls.filter((v) => v.action === "search").length, 1);
  assert.equal(calls.filter((v) => v.action === "scrape").length, 3);
  assert.equal(result.sources.length, 3);
  assert.ok(result.sources.every((v) => new URL(v.url).hostname === "cedar.example.com"));
});
test("search snippets alone never become brand evidence", async () => {
  await assert.rejects(
    collectBusinessResearch("A bakery in Seattle", async (action) => {
      if (action === "search")
        return {
          web: [
            {
              url: "https://bread.example.com",
              description: "World famous bakery, 10,000 customers",
            },
          ],
        };
      throw new Error("Private page");
    }),
    /couldn’t verify enough/,
  );
});
test("a readable supplied page still works when search fails", async () => {
  const result = await collectBusinessResearch("https://studio.example.com", async (action) => {
    if (action === "search") throw new Error("Search unavailable");
    return { markdown: "Our team provides commercial video production for local business owners." };
  });
  assert.equal(result.sources.length, 1);
  assert.match(result.notices[0], /search was unavailable/);
});

test("service configuration failures are not mislabeled as missing business information", async () => {
  let calls = 0;
  await assert.rejects(
    collectBusinessResearch("https://studio.example.com", async () => {
      calls++;
      throw new ResearchServiceError("Research connection needs attention.");
    }),
    /connection needs attention/,
  );
  assert.equal(calls, 1, "stop before any further paid requests");
});

test("one blocked search result does not discard successfully read sources", async () => {
  const result = await collectBusinessResearch(
    "official video guidance",
    async (action, body) => {
      if (action === "search")
        return {
          web: [
            { url: "https://guide.example.com/official", title: "Official guide" },
            { url: "https://blocked.example.com/article", title: "Blocked page" },
          ],
        };
      if (body.url.includes("blocked"))
        throw new Error("This page does not allow automated reading.");
      return {
        markdown:
          "Successfully read official video guidance with enough detail to use as evidence.",
      };
    },
    { query: "official video guidance" },
  );
  assert.equal(result.sources.length, 1);
  assert.equal(result.sources[0].title, "Official guide");
  assert.match(result.notices[0], /Could not read blocked/);
});

test("provider 403 on a page is skipped, but 403 on search remains a service failure", async () => {
  async function run(blockSearch) {
    const module = { exports: {} };
    const source = ts.transpileModule(
      fs.readFileSync(new URL("../src/lib/studio-research.server.ts", import.meta.url), "utf8"),
      { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
    ).outputText;
    const bodies = [];
    vm.runInNewContext(source, {
      module,
      exports: module.exports,
      Error,
      Response,
      TextDecoder,
      Uint8Array,
      AbortSignal,
      process: { env: { FIRECRAWL_API_KEY: "test", LOVABLE_API_KEY: "test" } },
      console: { error() {} },
      require(name) {
        if (name === "./studio-research") return { collectBusinessResearch, ResearchServiceError };
        if (name === "./studio-credit-runtime.server") return { beginStudioResearchCall() {} };
        throw Error(name);
      },
      fetch: async (url, request) => {
        const body = JSON.parse(request.body);
        bodies.push(body);
        if ((blockSearch && url.endsWith("/search")) || body.url?.includes("blocked"))
          return new Response("", { status: 403 });
        const data = url.endsWith("/search")
          ? {
              web: [
                { url: "https://readable.example.com/guide" },
                { url: "https://blocked.example.com/guide" },
              ],
            }
          : {
              markdown:
                "Successfully read official video guidance with enough detail to use as evidence.",
            };
        return new Response(JSON.stringify({ success: true, data }), { status: 200 });
      },
    });
    return { result: module.exports.researchPublicTopic("official video guidance"), bodies };
  }
  const good = await run(false);
  assert.equal((await good.result).sources.length, 1);
  assert.equal(good.bodies.length, 3);
  const bad = await run(true);
  await assert.rejects(bad.result, ResearchServiceError);
  assert.equal(bad.bodies.length, 1);
});
