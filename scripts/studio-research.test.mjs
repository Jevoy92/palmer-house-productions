import test from "node:test";
import assert from "node:assert/strict";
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
