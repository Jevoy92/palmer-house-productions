import { QuestRequest, questMP4Seconds } from "./studio-quest";
import { authorizedStudioClient } from "./studio-auth.server";
import { studioBillingAdmin } from "./studio-credit-runtime.server";

type FeedPost = { id: string; path: string; [key: string]: unknown };
export async function handleStudioQuest(raw: unknown, accessToken: string) {
  const parsed = QuestRequest.safeParse(raw);
  if (!parsed.success)
    return Response.json({ error: "Check your community request and try again." }, { status: 400 });
  const input = parsed.data;
  try {
    const { user } = await authorizedStudioClient(accessToken, input.workspaceId);
    const admin = studioBillingAdmin();
    const rpc = async (operation: string, payload: unknown) => {
      const { data, error } = await admin.rpc("studio_quest_action", {
        actor: user.id,
        wid: input.workspaceId,
        operation,
        payload,
      });
      if (error)
        throw new Error(
          error.code === "P0001"
            ? error.message
            : "Community is temporarily unavailable. Your recordings are safe; please retry shortly.",
        );
      return data;
    };
    let payload: unknown = input;
    if (input.action === "questPublish") {
      const status = await rpc("questPostStatus", input);
      if (status?.posted) return Response.json(status);
      if (!input.path.startsWith(input.workspaceId + "/journey/"))
        throw new Error("This recording belongs to a different workspace.");
      const source = await admin.rpc("studio_quest_source", {
        actor: user.id,
        wid: input.workspaceId,
        source_path: input.path,
      });
      if (source.error || !source.data)
        throw new Error("Upload your own recording before sharing.");
      const size = Number(source.data.bytes);
      if (!Number.isFinite(size) || size <= 0 || size > 50 * 1024 * 1024)
        throw new Error("Choose a clip under 50 MB.");
      const downloaded = await admin.storage.from("campaign-assets").download(input.path);
      if (downloaded.error || !downloaded.data || downloaded.data.size > 50 * 1024 * 1024)
        throw new Error("Your clip could not be read. Please try sharing again.");
      const bytes = new Uint8Array(await downloaded.data.arrayBuffer());
      const seconds = questMP4Seconds(bytes);
      // Never expose the user's private source. Only this validated immutable copy is signed for the feed.
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join("");
      const path = `${input.workspaceId}/${user.id}/${input.takeID.toLowerCase()}-${hash}.mp4`;
      const uploaded = await admin.storage
        .from("studio-quest-clips")
        .upload(path, bytes, { contentType: "video/mp4", upsert: false });
      if (uploaded.error && !["409", "Duplicate"].includes(String(uploaded.error.statusCode)))
        throw new Error("Your clip could not be saved. Please retry sharing.");
      payload = { ...input, path, seconds };
    }
    const result = await rpc(input.action, payload);
    if (input.action === "questHome") {
      const posts = await Promise.all(
        (result.posts as FeedPost[]).map(async (post) => {
          const signed = await admin.storage
            .from("studio-quest-clips")
            .createSignedUrl(post.path, 3600);
          if (signed.error || !signed.data?.signedUrl)
            throw new Error("A community clip could not load. Please refresh the feed.");
          const { path: _, ...safe } = post;
          return { ...safe, videoURL: signed.data.signedUrl };
        }),
      );
      return Response.json({ ...result, posts }, { headers: { "Cache-Control": "no-store" } });
    }
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Community is unavailable. Please retry." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
}
