import type { StudioServerClient } from "./studio-auth.server";
import { withStudioCredits } from "./studio-credit-runtime.server";
import { validateImageBytes } from "./studio-artifact.server";
import { assertWorkspaceStoragePath } from "./studio-recovery";
import { palAvatarPrompt } from "./studio-image-brief";
import type { Json } from "./supabase/database.types";
type Design = { name: string; description: string; path?: string; expectedUpdatedAt?: string };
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
  if (previous?.path) {
    const path = assertWorkspaceStoragePath(auth.workspaceId, previous.path);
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
      palAvatarPrompt(design.name, design.description) +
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
  if (!path.startsWith(wid + "/pals/")) throw new Error("Choose a generated business Pal.");
  const file = await client.storage.from("campaign-assets").download(path);
  if (file.error || !file.data || file.data.size > 5 * 1024 * 1024)
    throw new Error("Your Pal image is unavailable.");
  validateImageBytes(Buffer.from(await file.data.arrayBuffer()), file.data.type);
  const profile = await client
    .from("brand_profiles")
    .select("brand_details,updated_at")
    .eq("workspace_id", wid)
    .single();
  if (profile.error || profile.data.updated_at !== design.expectedUpdatedAt)
    throw new Error(
      "Brand Identity changed on another device. Reopen the latest version before choosing this Pal.",
    );
  const details = (profile.data.brand_details as Record<string, Json>) || {};
  const saved = await client
    .from("brand_profiles")
    .update({
      brand_details: {
        ...details,
        business_pal_history: [
          ...(Array.isArray(details.business_pal_history) ? details.business_pal_history : []),
          ...(details.business_pal ? [details.business_pal] : []),
        ].slice(-12),
        business_pal: {
          name: design.name,
          description: design.description,
          path,
          chosen_at: new Date().toISOString(),
        },
      },
    })
    .eq("workspace_id", wid)
    .eq("updated_at", design.expectedUpdatedAt)
    .select("updated_at")
    .maybeSingle();
  if (saved.error || !saved.data)
    throw new Error("Your Brand Identity changed. Refresh before saving.");
  return { status: "saved", updatedAt: saved.data.updated_at };
}
