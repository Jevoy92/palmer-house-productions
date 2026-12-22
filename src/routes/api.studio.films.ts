import { createFileRoute } from "@tanstack/react-router";
export const Route = createFileRoute("/api/studio/films")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { handleStudioFilms } = await import("@/lib/studio-film.server");
        return handleStudioFilms(request);
      },
    },
  },
});
