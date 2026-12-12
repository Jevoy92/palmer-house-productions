import test from "node:test";
import assert from "node:assert/strict";
import {
  artStyles,
  chooseArtStyle,
  artStyleFromVisual,
  taggedArtDirection,
  artDirectionPrompt,
  artHistoryFromAssets,
} from "../src/lib/studio-art-direction.ts";
import { campaignVisualPrompt, CampaignVisualRequest } from "../src/lib/studio-campaign-visual.ts";
import { buildAssetImageBrief, assetImagePrompt } from "../src/lib/studio-image-brief.ts";
test("eight first Pal artworks start with eight distinct media, not eight stock photos", () => {
  const styles = ["kiana", "kareem", "ryder", "raquel", "cyrus", "clara", "silas", "samira"].map(
    (p) => chooseArtStyle(p).id,
  );
  assert.equal(new Set(styles).size, 8);
  assert.equal(styles.filter((id) => /photography|cinematic/.test(id)).length, 2);
});
test("a Pal rotates away from recent styles while retry selection stays deterministic", () => {
  const first = chooseArtStyle("kiana");
  const recent = [{ styleId: first.id, title: "Old", direction: "Old scene" }];
  assert.notEqual(chooseArtStyle("kiana", recent).id, first.id);
  assert.deepEqual(chooseArtStyle("request", recent), chooseArtStyle("request", recent));
  const history = artStyles.map((s) => ({ styleId: s.id, title: "", direction: "" }));
  assert.ok(!history.slice(0, 2).some((r) => r.styleId === chooseArtStyle("kiana", history).id));
});
test("durable direction tags survive schema bounds and avoid double prefixes", () => {
  const text = taggedArtDirection("paper-collage", "a".repeat(2000));
  assert.equal(text.length, 1400);
  assert.equal(artStyleFromVisual(text).id, "paper-collage");
  assert.equal(taggedArtDirection("visual-diagram", text).match(/art:v1/g).length, 1);
});
test("history excludes private portraits and final video thumbnails, retains legacy scenes", () => {
  const rows = [
    { title: "old", content: "Woman at a desk" },
    { metadata: { visualRole: "personal_reference" } },
    { metadata: { visualRole: "video_thumbnail" } },
    { metadata: { imageBrief: { purpose: "thumbnail" } } },
    { title: "new", content: taggedArtDirection("paper-collage", "A handoff bridge") },
  ];
  const recent = artHistoryFromAssets(rows);
  assert.equal(recent.length, 2);
  assert.equal(recent[0].direction, "Woman at a desk");
  assert.equal(recent[1].styleId, "paper-collage");
  assert.match(artDirectionPrompt(artStyles[1], recent), /Woman at a desk/);
});
test("campaign covers and post images use topic-specific art direction; explicit requests still win", () => {
  const campaign = {
    title: "Clear handoffs",
    topic: "Ownership transfer",
    goal: "Teach",
    audience: "Founders",
  };
  const input = CampaignVisualRequest.parse({
    campaignId: "22222222-2222-4222-8222-222222222222",
    role: "campaign_cover",
    style: "Surprise me · varied artwork",
  });
  const prompt = campaignVisualPrompt(campaign, input, "Brand palette");
  assert.match(prompt, /Ownership transfer/);
  assert.match(prompt, /not a new concept/);
  assert.doesNotMatch(prompt, /Premium editorial photography/);
  assert.match(
    campaignVisualPrompt(campaign, { ...input, style: "Editorial photography" }, ""),
    /Visual style: Editorial photography/,
  );
  const post = assetImagePrompt(
    buildAssetImageBrief({
      kind: "platform_post",
      title: "One clear handoff",
      content: "Separate ownership from approvals",
    }),
    "",
    "Brand",
  );
  assert.match(post, /Separate ownership from approvals/);
  assert.match(post, /ART DIRECTION/);
  const thumb = campaignVisualPrompt(campaign, { ...input, role: "video_thumbnail" }, "");
  assert.doesNotMatch(thumb, /ART DIRECTION/);
  assert.match(thumb, /Preserve the subject's likeness/);
});
