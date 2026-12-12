import { authorizedStudioClient, type StudioServerClient } from "./studio-auth.server";
import { validateImageBytes } from "./studio-artifact.server";
import type { Json } from "./supabase/database.types";
import { z } from "zod";
export async function loadStudioBrandLogo(client: StudioServerClient, workspaceId: string) {
  const profile = await client
    .from("brand_profiles")
    .select("brand_details")
    .eq("workspace_id", workspaceId)
    .maybeSingle();
  if (profile.error) throw new Error("Your brand identity could not load. Please retry.");
  const details = profile.data?.brand_details as Record<string, unknown> | undefined;
  const id = z.string().uuid().safeParse(details?.logo_reference_id);
  if (!id.success) return null;
  const reference = await client
    .from("brand_references")
    .select("storage_path,metadata")
    .eq("workspace_id", workspaceId)
    .eq("id", id.data)
    .eq("kind", "logo")
    .maybeSingle();
  if (reference.error || !reference.data)
    throw new Error("Your selected logo is unavailable. Update it in Brand Identity.");
  const path = reference.data.storage_path;
  const mime = (reference.data.metadata as Record<string, unknown>)?.mimeType;
  if (
    !path?.startsWith(workspaceId + "/logos/") ||
    path.includes("..") ||
    !["image/png", "image/jpeg", "image/webp"].includes(String(mime))
  )
    throw new Error("Choose a valid brand logo in Brand Identity.");
  const image = await client.storage.from("brand-assets").download(path);
  if (image.error || !image.data)
    throw new Error("Your brand logo could not load. Retry or replace it in Brand Identity.");
  if (image.data.size > 2 * 1024 * 1024) throw new Error("Choose a brand logo smaller than 2 MB.");
  const bytes = Buffer.from(await image.data.arrayBuffer());
  validateImageBytes(bytes, String(mime));
  return { id: id.data, dataUrl: `data:${mime};base64,${bytes.toString("base64")}` };
}
export async function handleStudioBrandLogo(request: Request) {
  try {
    const token = request.headers.get("authorization")?.replace(/^Bearer /i, "");
    if (!token) return Response.json({ error: "Sign in to your Studio." }, { status: 401 });
    const reader = request.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    if (reader)
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        size += part.value.byteLength;
        if (size > 2200000) {
          await reader.cancel();
          return Response.json({ error: "Choose a PNG, JPG or WebP under 2 MB." }, { status: 413 });
        }
        chunks.push(part.value);
      }
    const copy = new Request(request.url, {
      method: "POST",
      headers: { "Content-Type": request.headers.get("content-type") || "" },
      body: Buffer.concat(chunks),
    });
    const form = await copy.formData();
    const workspaceId = z.string().uuid().parse(form.get("workspaceId"));
    const { client } = await authorizedStudioClient(token, workspaceId);
    const profile = await client
      .from("brand_profiles")
      .select("brand_details,updated_at")
      .eq("workspace_id", workspaceId)
      .single();
    if (profile.error) throw new Error("Create your Brand DNA first.");
    const details =
      profile.data.brand_details &&
      typeof profile.data.brand_details === "object" &&
      !Array.isArray(profile.data.brand_details)
        ? profile.data.brand_details
        : {};
    if (form.get("action") === "read") {
      const id = z.string().uuid().safeParse(details.logo_reference_id);
      if (!id.success) {
        if (form.get("onlyLogo") === "true") return Response.json({ url: null });
        const pal = details.business_pal as { path?: string; name?: string } | undefined;
        if (pal?.path?.startsWith(workspaceId + "/pals/") && !pal.path.includes("..")) {
          const signed = await client.storage
            .from("campaign-assets")
            .createSignedUrl(pal.path, 1800);
          return Response.json(
            { url: signed.data?.signedUrl || null, kind: "pal", name: pal.name },
            { headers: { "Cache-Control": "no-store" } },
          );
        }
        return Response.json({ url: null, kind: "initials" });
      }
      const ref = await client
        .from("brand_references")
        .select("storage_path")
        .eq("workspace_id", workspaceId)
        .eq("id", id.data)
        .eq("kind", "logo")
        .maybeSingle();
      const path = ref.data?.storage_path;
      if (!path?.startsWith(workspaceId + "/logos/") || path.includes(".."))
        return Response.json({ url: null });
      const signed = await client.storage.from("brand-assets").createSignedUrl(path, 1800);
      if (signed.error) throw new Error("Your logo could not load.");
      return Response.json(
        { url: signed.data.signedUrl },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    if (form.get("expectedUpdatedAt") !== profile.data.updated_at)
      throw new Error("Brand Identity changed on another device. Refresh before uploading.");
    const file = form.get("file");
    if (!(file instanceof File) || !file.size || file.size > 2 * 1024 * 1024)
      throw new Error("Choose a PNG, JPG or WebP under 2 MB.");
    const bytes = Buffer.from(await file.arrayBuffer());
    validateImageBytes(bytes, file.type);
    const id = crypto.randomUUID();
    const extension =
      file.type === "image/png" ? "png" : file.type === "image/jpeg" ? "jpg" : "webp";
    const path = `${workspaceId}/logos/${id}.${extension}`;
    const uploaded = await client.storage
      .from("brand-assets")
      .upload(path, bytes, { contentType: file.type, upsert: false });
    if (uploaded.error) throw new Error("Your logo could not upload. Please retry.");
    const ref = await client.from("brand_references").insert({
      id,
      workspace_id: workspaceId,
      kind: "logo",
      label: file.name.slice(0, 180),
      storage_path: path,
      metadata: { mimeType: file.type, purpose: "primary-brand-logo" },
    });
    if (ref.error) throw new Error("The uploaded logo could not be linked. Please retry.");
    const saved = await client
      .from("brand_profiles")
      .update({ brand_details: { ...details, logo_reference_id: id } as Exclude<Json, null> })
      .eq("workspace_id", workspaceId)
      .eq("updated_at", profile.data.updated_at)
      .select("updated_at")
      .maybeSingle();
    if (saved.error || !saved.data)
      throw new Error(
        "Your logo was saved as a reference, but Brand Identity changed. Refresh before selecting it again.",
      );
    const signed = await client.storage.from("brand-assets").createSignedUrl(path, 1800);
    return Response.json(
      { url: signed.data?.signedUrl || null, referenceId: id },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Your logo could not be saved.";
    return Response.json(
      { error: message },
      { status: message.includes("session has expired") ? 401 : 400 },
    );
  }
}
