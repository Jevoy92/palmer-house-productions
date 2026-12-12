import { recentStudioArtwork } from "./studio-art-direction.server";
import { chooseArtStyle } from "./studio-art-direction";
import type { z } from "zod";
import { CampaignVisualRequest, campaignVisualPrompt } from "./studio-campaign-visual";
import { authorizedStudioClient } from "./studio-auth.server";
import {
  withStudioCredits,
  currentStudioUsageId,
  StudioCreditReconciliationError,
} from "./studio-credit-runtime.server";
import { generateStudioImage } from "./ai.server";
import { loadWorkspaceKnowledge } from "./studio-knowledge";
import { validateImageBytes } from "./studio-artifact.server";

type Auth = { accessToken: string; workspaceId: string };
export async function createCampaignVisual(
  auth: Auth,
  input: z.infer<typeof CampaignVisualRequest>,
  requestID: string,
) {
  const { client, user } = await authorizedStudioClient(auth.accessToken, auth.workspaceId);
  const campaign = await client
    .from("campaigns")
    .select("id,title,topic,goal,audience")
    .eq("workspace_id", auth.workspaceId)
    .eq("id", input.campaignId)
    .maybeSingle();
  if (campaign.error || !campaign.data)
    throw new Error("This campaign is no longer in this workspace. Return to your Library.");
  const existing = await client
    .from("campaign_assets")
    .select("id,metadata,campaign_id")
    .eq("workspace_id", auth.workspaceId)
    .eq("id", requestID)
    .maybeSingle();
  if (existing.error)
    throw new Error(
      "Could not check the previous image request. Try again before generating another.",
    );
  if (existing.data) {
    if (
      existing.data.campaign_id !== input.campaignId ||
      (existing.data.metadata as Record<string, unknown> | null)?.visualRole !== input.role
    )
      throw new Error("This request identifier belongs to a different image. Start a new request.");
    return { assetId: existing.data.id, recovered: true };
  }
  let reference: string | undefined;
  let referenceKind: "logo" | "person" | "image" = "logo";
  if (input.referenceAssetId) {
    const selected = await client
      .from("campaign_assets")
      .select("kind,metadata")
      .eq("workspace_id", auth.workspaceId)
      .eq("campaign_id", input.campaignId)
      .eq("id", input.referenceAssetId)
      .maybeSingle();
    if (selected.error || !selected.data || selected.data.kind !== "image")
      throw new Error("Choose an image from this campaign before generating.");
    const metadata = selected.data.metadata as Record<string, unknown> | null;
    const path = typeof metadata?.storagePath === "string" ? metadata.storagePath : "";
    const mime = typeof metadata?.mimeType === "string" ? metadata.mimeType : "";
    if (
      !path.startsWith(auth.workspaceId + "/") ||
      path.includes("..") ||
      !["image/jpeg", "image/png", "image/webp"].includes(mime)
    )
      throw new Error("This reference image cannot be opened. Upload a new photo.");
    const file = await client.storage.from("campaign-assets").download(path);
    if (file.error || !file.data || file.data.size > 10 * 1024 * 1024)
      throw new Error("Choose a reference photo smaller than 10 MB.");
    const bytes = new Uint8Array(await file.data.arrayBuffer());
    validateImageBytes(bytes, mime);
    reference = `data:${mime};base64,${Buffer.from(bytes).toString("base64")}`;
    referenceKind = metadata?.visualRole === "personal_reference" ? "person" : "image";
  } else {
    reference = (
      await (
        await import("./studio-brand-logo.server")
      ).loadStudioBrandLogo(client, auth.workspaceId)
    )?.dataUrl;
  }
  const recent =
    input.role === "campaign_cover" ? await recentStudioArtwork(client, auth.workspaceId) : [];
  const knowledge = await loadWorkspaceKnowledge(client, auth.workspaceId);
  return withStudioCredits(auth, "image", async () => {
    const image = await generateStudioImage(
      campaignVisualPrompt(campaign.data!, input, knowledge, recent, requestID),
      reference,
      referenceKind,
    );
    const path = `${auth.workspaceId}/generated/${requestID}.${image.extension}`;
    const uploaded = await client.storage
      .from("campaign-assets")
      .upload(path, image.bytes, { contentType: image.mimeType, upsert: false });
    if (uploaded.error)
      throw new Error("The image could not be saved. Your chosen cover has not changed.");
    const asset = await client.from("campaign_assets").insert({
      id: requestID,
      workspace_id: auth.workspaceId,
      campaign_id: input.campaignId,
      kind: "image",
      title: `${campaign.data!.title.slice(0, 140)} · ${input.role === "campaign_cover" ? "Campaign cover" : `Video thumbnail ${input.variation + 1}`}`,
      content: input.direction,
      metadata: {
        usageReservationId: currentStudioUsageId(),
        storagePath: path,
        mimeType: image.mimeType,
        generated: true,
        visualRole: input.role,
        ...(input.role === "campaign_cover"
          ? { artStyleId: chooseArtStyle(requestID, recent).id, artDirectionVersion: 1 }
          : {}),
        direction: input.direction,
        colors: input.colors,
        style: input.style,
        variation: input.variation,
        ...(input.referenceAssetId ? { referenceAssetId: input.referenceAssetId } : {}),
        createdBy: user.id,
      },
    });
    if (asset.error)
      throw new StudioCreditReconciliationError(
        "The image was generated, but saving it is still being confirmed. Your existing cover is safe. Keep this request and contact Palmer House before generating another.",
      );
    return { assetId: requestID };
  });
}
