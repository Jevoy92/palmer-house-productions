import { createFileRoute } from "@tanstack/react-router";
import { StudioPage } from "@/components/studio/StudioApp";

export const Route = createFileRoute("/studio/")({
  head: () => ({
    meta: [{ title: "Today — Content Studio" }, { name: "robots", content: "noindex, nofollow" }],
  }),
  component: () => <StudioPage view="home" />,
});
