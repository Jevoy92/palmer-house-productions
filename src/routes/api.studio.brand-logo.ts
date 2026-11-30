import { createFileRoute } from "@tanstack/react-router";
export const Route = createFileRoute("/api/studio/brand-logo")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { handleStudioBrandLogo } = await import("@/lib/studio-brand-logo.server");
        return handleStudioBrandLogo(request);
      },
    },
  },
});
