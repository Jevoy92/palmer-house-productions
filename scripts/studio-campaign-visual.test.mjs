import test from "node:test";
import assert from "node:assert/strict";
import {
  campaignCover,
  attachedCampaignVisual,
  campaignVisualPrompt,
  CampaignVisualRequest,
} from "../src/lib/studio-campaign-visual.ts";
import { MobileRequest, validateMobileAction } from "../src/lib/studio-mobile.ts";
const wid = "11111111-1111-4111-8111-111111111111",
  cid = "22222222-2222-4222-8222-222222222222";
const campaign = {
  id: cid,
  workspace_id: wid,
  strategy: {},
  title: "Bake your first sourdough",
  topic: "Fermentation",
  goal: "Teach a useful skill",
  audience: "Home bakers",
};
const image = (id, metadata = {}, rest = {}) => ({
  id,
  workspace_id: wid,
  campaign_id: cid,
  kind: "image",
  metadata,
  created_at: "2026-12-11",
  ...rest,
});
test("campaign covers never silently choose a video thumbnail or another workspace image", () => {
  const old = image("old", { visualConcept: true }),
    thumb = image("thumb", { visualRole: "video_thumbnail" }),
    foreign = image("foreign", {}, { workspace_id: "other" });
  assert.equal(campaignCover(campaign, [thumb, foreign, old])?.id, "old");
  assert.equal(
    campaignCover({ ...campaign, strategy: { campaign_visual: { coverAssetId: "foreign" } } }, [
      thumb,
      foreign,
      old,
    ])?.id,
    "old",
  );
  assert.equal(campaignCover(campaign, [thumb, foreign]), undefined);
});
test("explicit cover choice wins while thumbnail selection stays independent", () => {
  const a = image("a"),
    b = image("b", { visualRole: "campaign_cover" });
  assert.equal(
    campaignCover(
      { ...campaign, strategy: { campaign_visual: { coverAssetId: "a", thumbnailAssetId: "b" } } },
      [b, a],
    )?.id,
    "a",
  );
});
test("only verified attached artwork is combined with its parent", () => {
  const child = image("image", { targetAssetId: "script" }),
    parent = image("script", { mediaAssetId: "image" }, { kind: "short_script" });
  assert.equal(attachedCampaignVisual(child, [parent, child]), true);
  assert.equal(attachedCampaignVisual(child, [{ ...parent, workspace_id: "other" }, child]), false);
  assert.equal(attachedCampaignVisual(image("standalone"), [parent]), false);
});
test("image direction separates covers and three thumbnail compositions", () => {
  const input = CampaignVisualRequest.parse({ campaignId: cid, role: "campaign_cover" });
  assert.match(campaignVisualPrompt(campaign, input, "Brand DNA"), /not a final video thumbnail/);
  assert.match(
    campaignVisualPrompt(
      campaign,
      { ...input, role: "video_thumbnail", variation: 2 },
      "Brand DNA",
    ),
    /different angle/,
  );
  assert.throws(() => CampaignVisualRequest.parse({ ...input, variation: 3 }));
});
test("paid image requests require a stable ID and bounded campaign input", () => {
  const base = {
    version: 1,
    workspaceId: wid,
    action: "campaignVisual",
    campaignVisual: { campaignId: cid, role: "campaign_cover" },
  };
  assert.throws(() => validateMobileAction(MobileRequest.parse(base)));
  assert.throws(() =>
    validateMobileAction(
      MobileRequest.parse({ ...base, requestId: wid, campaignVisual: undefined }),
    ),
  );
  assert.equal(
    validateMobileAction(MobileRequest.parse({ ...base, requestId: wid })).campaignVisual
      .campaignId,
    cid,
  );
});

test("unselected generated covers do not replace the current legacy artwork", () => {
  const old = image("old", { visualConcept: true });
  const candidate = image(
    "candidate",
    { visualRole: "campaign_cover" },
    { created_at: "2026-12-12" },
  );
  assert.equal(campaignCover(campaign, [candidate, old])?.id, "old");
  assert.equal(campaignCover(campaign, [candidate]), undefined);
  assert.equal(
    campaignCover({ ...campaign, strategy: { campaign_visual: { coverAssetId: "candidate" } } }, [
      candidate,
      old,
    ])?.id,
    "candidate",
  );
});
