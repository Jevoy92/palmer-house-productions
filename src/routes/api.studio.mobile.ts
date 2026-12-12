import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/studio/mobile")({
  server: {
    handlers: {
      GET: () =>
        Response.json({
          service: "Content Studio",
          version: 1,
          capabilities: ["campaignVisual", "variedArtwork"],
        }),
      POST: async ({ request }) => {
        try {
          const { handleMobileStudio } = await import("@/lib/studio-mobile.server");
          return await handleMobileStudio(request);
        } catch {
          return Response.json(
            { error: "Studio could not complete this request. Your draft is safe." },
            { status: 500 },
          );
        }
      },
    },
  },
});
