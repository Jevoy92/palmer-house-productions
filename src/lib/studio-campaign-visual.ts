import { z } from "zod";

export const CampaignVisualRequest = z.object({
  campaignId: z.string().uuid(),
  role: z.enum(["campaign_cover", "video_thumbnail"]),
  direction: z.string().trim().max(2500).default(""),
  colors: z.string().trim().max(200).default(""),
  style: z.string().trim().max(300).default(""),
  referenceAssetId: z.string().uuid().optional(),
  variation: z.number().int().min(0).max(2).default(0),
});
export function campaignVisualPrompt(
  campaign: { title: string; topic: string; goal: string; audience: string },
  input: z.infer<typeof CampaignVisualRequest>,
  knowledge: string,
) {
  const variations = [
    "A strong close focal subject with clean negative space and an immediate visual hook.",
    "A wider environmental composition that makes the topic clear through setting and action.",
    "A bold editorial composition with a different angle, crop and lighting from the other options.",
  ];
  return `Create one original still image, landscape 16:9. ${
    input.role === "campaign_cover"
      ? "This is the campaign's identifying cover: an editorial image specifically illustrating its theme, not a final video thumbnail. No text unless the member explicitly requests exact words."
      : "This is an optional video thumbnail, separate from the campaign's identifying cover. Use a clear focal subject and readable composition at small size. Do not invent sensational claims, numbers or results. No lettering unless exact words were requested."
  }
${variations[input.variation]}
Brand context: ${knowledge}
Campaign source data: ${JSON.stringify(campaign)}
Member direction: ${input.direction || "Illustrate the campaign's specific topic and goal."}
Preferred colors: ${input.colors || "Use the saved Brand DNA palette."}
Visual style: ${input.style || "Premium editorial photography."}
Never present an illustrative scene as evidence of completed client work or real results. Preserve the subject's likeness if a member-supplied personal reference is attached. Do not change their identity or invent endorsements.`;
}

type VisualAsset = {
  id: string;
  workspace_id: string;
  campaign_id: string | null;
  kind: string;
  metadata: unknown;
  created_at: string;
};
const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
export function campaignCover<T extends VisualAsset>(
  campaign: { id: string; workspace_id: string; strategy: unknown },
  assets: T[],
): T | undefined {
  const candidates = assets.filter(
    (a) =>
      a.workspace_id === campaign.workspace_id &&
      a.campaign_id === campaign.id &&
      a.kind === "image" &&
      object(a.metadata).library_archived !== true,
  );
  const selected = object(object(campaign.strategy).campaign_visual).coverAssetId;
  const exact = candidates.find((a) => a.id === selected);
  if (exact) return exact;
  return candidates
    .filter((a) => {
      const metadata = object(a.metadata);
      return (
        !["campaign_cover", "video_thumbnail", "personal_reference"].includes(
          String(metadata.visualRole || ""),
        ) && object(metadata.imageBrief).purpose !== "thumbnail"
      );
    })
    .sort(
      (a, b) =>
        Number(object(b.metadata).visualRole === "campaign_cover") -
          Number(object(a.metadata).visualRole === "campaign_cover") ||
        b.created_at.localeCompare(a.created_at),
    )[0];
}
export function attachedCampaignVisual(asset: VisualAsset, assets: VisualAsset[]) {
  if (asset.kind !== "image") return false;
  const metadata = object(asset.metadata);
  if (
    ["campaign_cover", "video_thumbnail", "personal_reference"].includes(
      String(metadata.visualRole || ""),
    )
  )
    return Boolean(asset.campaign_id);
  return assets.some(
    (target) =>
      target.id === metadata.targetAssetId &&
      target.workspace_id === asset.workspace_id &&
      target.campaign_id === asset.campaign_id &&
      object(target.metadata).mediaAssetId === asset.id,
  );
}
