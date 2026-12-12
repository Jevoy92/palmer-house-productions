import type { StudioServerClient } from "./studio-auth.server";
import { withStudioCredits } from "./studio-credit-runtime.server";
import { validateImageBytes } from "./studio-artifact.server";
import { assertWorkspaceStoragePath } from "./studio-recovery";
import { palAvatarPrompt } from "./studio-image-brief";
type Design = {
  name: string;
  description: string;
  path?: string;
  expectedUpdatedAt?: string;
  personality?: string;
  referencePath?: string;
  mainColor?: string;
};
export async function createBusinessPal(
  auth: { accessToken: string; workspaceId: string },
  client: StudioServerClient,
  design: Design,
) {
  const profile = await client
    .from("brand_profiles")
    .select("business_name,description,industry,colors,brand_details")
    .eq("workspace_id", auth.workspaceId)
    .single();
  if (profile.error) throw new Error("Add your Brand Identity first.");
  const details = (profile.data.brand_details as Record<string, unknown>) || {};
  const previous = details.business_pal as { path?: string; description?: string } | undefined;
  let reference: string | undefined;
  if (design.referencePath || previous?.path) {
    const path = assertWorkspaceStoragePath(
      auth.workspaceId,
      design.referencePath || previous!.path!,
    );
    if (!path.startsWith(auth.workspaceId + "/pals/"))
      throw new Error("Your Pal reference is unavailable.");
    const result = await client.storage.from("campaign-assets").download(path);
    if (result.error || !result.data || result.data.size > 5 * 1024 * 1024)
      throw new Error("Your existing Pal could not load. Please retry.");
    const bytes = Buffer.from(await result.data.arrayBuffer());
    validateImageBytes(bytes, result.data.type);
    reference = `data:${result.data.type};base64,${bytes.toString("base64")}`;
  }
  return withStudioCredits(auth, "avatar", async () => {
    const { generateStudioImage } = await import("./ai.server");
    const prompt =
      palAvatarPrompt(design.name, design.description, "full-body") +
      (design.mainColor
        ? `\nUse ${design.mainColor} as this character’s main clothing/accessory accent, preserving natural material and skin colors.`
        : "") +
      (reference
        ? "\nThis is an edit of the supplied character. Preserve their identity and unchanged details; apply only the requested appearance changes. Show the full body with room around the character, no text or logo."
        : "\nShow a full-body fictional character with room around them, no text or logo.") +
      `\nBusiness context (visual inspiration only): ${JSON.stringify({
        name: profile.data.business_name,
        description: profile.data.description,
        industry: profile.data.industry,
        colors: profile.data.colors,
        previousDirection: previous?.description,
      }).slice(
        0,
        3500,
      )}. Express this business through appropriate workwear, material colors and one or two small accessories. Do not invent demographic details of the actual owner. This is a fictional mascot, not the owner’s likeness.`;
    const image = await generateStudioImage(prompt, reference, "character");
    if (image.bytes.length > 5 * 1024 * 1024)
      throw new Error("This portrait is too large. Try a simpler design.");
    const path = `${auth.workspaceId}/pals/${crypto.randomUUID()}.${image.extension}`;
    const uploaded = await client.storage
      .from("campaign-assets")
      .upload(path, image.bytes, { contentType: image.mimeType, upsert: false });
    if (uploaded.error) throw new Error("Your Pal could not be saved. Please retry.");
    const signed = await client.storage.from("campaign-assets").createSignedUrl(path, 3600);
    return {
      storagePath: path,
      url: signed.data?.signedUrl || "",
      mimeType: image.mimeType,
      name: design.name,
      description: design.description,
    };
  });
}
export async function saveBusinessPal(client: StudioServerClient, wid: string, design: Design) {
  const path = assertWorkspaceStoragePath(wid, design.path!);
  if (!path.startsWith(wid + "/pals/")) throw new Error("Choose a generated look for your Pal.");
  const file = await client.storage.from("campaign-assets").download(path);
  if (file.error || !file.data || file.data.size > 5 * 1024 * 1024)
    throw new Error("Your Pal image is unavailable.");
  validateImageBytes(Buffer.from(await file.data.arrayBuffer()), file.data.type);
  const result = await client.rpc("save_studio_business_pal_v2", {
    wid,
    main_color: design.mainColor || null,
    expected_at: design.expectedUpdatedAt!,
    pal_name: design.name,
    direction: design.description,
    image_path: path,
    personality_text:
      design.personality || "Warm, curious and practical. Help turn ideas into useful content.",
  });
  if (result.error || !result.data)
    throw new Error(
      result.error?.message || "Your Pal could not save. Your preview is kept; try again.",
    );
  return result.data;
}
