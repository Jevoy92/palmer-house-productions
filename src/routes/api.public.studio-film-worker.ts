import { createFileRoute } from "@tanstack/react-router";
// Reached only by the render worker. Every request is signed; see studio-film.server.ts.
export const Route = createFileRoute("/api/public/studio-film-worker")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { handleFilmWorker } = await import("@/lib/studio-film.server");
        return handleFilmWorker(request);
      },
    },
  },
});
