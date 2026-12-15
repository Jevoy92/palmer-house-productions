import { Suspense, lazy, useState } from "react";
import { Clapperboard, Flame, Users } from "lucide-react";
import { useStudio } from "./StudioProvider";

const Quest = lazy(() => import("./StudioQuest"));
export type QuestPage = "challenges" | "missions" | "community";

export function StudioQuestEntry() {
  const [page, setPage] = useState<QuestPage>();
  const { workspace, user } = useStudio();
  if (!workspace || !user) return null;
  const scope = user.id + ":" + workspace.id;
  return (
    <div className="mb-6 flex flex-wrap gap-2" role="group" aria-label="Studio Quest">
      <button type="button" className="secondary-action" onClick={() => setPage("challenges")}>
        <Flame size={17} />
        Video challenges
      </button>
      <button type="button" className="secondary-action" onClick={() => setPage("missions")}>
        <Clapperboard size={17} />
        Video missions
      </button>
      <button type="button" className="secondary-action" onClick={() => setPage("community")}>
        <Users size={17} />
        Studio community
      </button>
      {page && (
        <Suspense fallback={<span role="status">Opening Studio Quest…</span>}>
          <Quest key={scope} scope={scope} initial={page} onClose={() => setPage(undefined)} />
        </Suspense>
      )}
    </div>
  );
}
