import { createFileRoute } from "@tanstack/react-router";
export const Route = createFileRoute("/api/studio/inspiration")({
  server: {
    handlers: {
      GET: () => Response.json({ service: "Content Studio visual ideas", version: 1 }),
      POST: async ({ request }) => {
        const { handleStudioInspiration } = await import("@/lib/studio-inspiration.server");
        return handleStudioInspiration(request);
      },
    },
  },
});
