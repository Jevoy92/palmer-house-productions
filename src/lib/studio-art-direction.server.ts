import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./supabase/database.types";
import { artHistoryFromAssets } from "./studio-art-direction";
export async function recentStudioArtwork(client: SupabaseClient<Database>, workspaceId: string) {
  const result = await client
    .from("campaign_assets")
    .select("title,content,metadata")
    .eq("workspace_id", workspaceId)
    .eq("kind", "image")
    .order("created_at", { ascending: false })
    .limit(48);
  if (result.error)
    throw new Error(
      "Recent artwork could not load. Please retry so your Pal can avoid repeating it. No new image has been started.",
    );
  return artHistoryFromAssets(result.data || []);
}
