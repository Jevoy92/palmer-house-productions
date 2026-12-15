import { useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Bookmark, ChevronLeft, ClipboardCheck, Mic, Video, X, Undo2 } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { currentInspirations, type Inspiration } from "@/lib/studio-inspiration";
import { shotListWithNewTask } from "@/lib/studio-daily-stories";
import { palDirectory } from "@/lib/pal-directory";
import { studioErrorMessage } from "@/lib/studio-error-message";
import { useStudio } from "./StudioProvider";
import { Cover, PostEditor, StudioStoryStrip, useExperience } from "./StudioInspiration";
import { StudioCameraPrep } from "./StudioCameraPrep";

const tools = [
  { id: "swipe", title: "Idea swipe", detail: "Keep what clicks", icon: Bookmark },
  {
    id: "checklist",
    title: "Filming checklist",
    detail: "Add and check off shots",
    icon: ClipboardCheck,
  },
  { id: "recipes", title: "Filming recipes", detail: "One shot at a time", icon: Video },
  { id: "prep", title: "On-camera prep", detail: "Settle in, rehearse or time a take", icon: Mic },
] as const;
type Tool = (typeof tools)[number];
export function StudioCreativeTools() {
  const { workspace, session } = useStudio();
  return <CreativeTools key={`${session?.user.id}:${workspace?.id}`} />;
}

function CreativeTools() {
  const { snapshot } = useExperience();
  const current = useMemo(() => currentInspirations(snapshot), [snapshot]);
  const [tool, setTool] = useState<Tool | null>(null);
  const [selected, setSelected] = useState<Inspiration | null>(null);
  return (
    <section className="my-8 min-w-0" aria-label="Creative toolkit">
      <StudioStoryStrip />
      <div className="mb-4 flex items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-primary">
            Your creative toolkit
          </p>
          <h2 className="mt-2 text-2xl font-semibold">Make a little room for a good idea.</h2>
        </div>
        <Link to="/studio/success" className="whitespace-nowrap text-sm text-primary">
          My progress
        </Link>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tools.map((item) => (
          <button
            key={item.id}
            onClick={() => setTool(item)}
            className="rounded-2xl bg-muted/50 p-5 text-left transition-colors hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-primary"
          >
            <item.icon className="mb-4 text-primary" size={24} />
            <strong className="block text-sm">{item.title}</strong>
            <span className="mt-1 block text-xs text-muted-foreground">{item.detail}</span>
          </button>
        ))}
      </div>
      <Dialog
        open={!!tool}
        onOpenChange={(open) => {
          if (!open) setTool(null);
        }}
      >
        <DialogContent
          className="studio-tool-dialog grid-cols-1 max-h-[90dvh] max-w-2xl overflow-y-auto"
          aria-describedby={undefined}
        >
          <DialogTitle>{tool?.title}</DialogTitle>
          {tool?.id === "prep" && <StudioCameraPrep />}
          {tool?.id === "checklist" && <FilmingChecklist current={current} />}
          {tool?.id === "swipe" && <IdeaSwipe ideas={current} open={setSelected} />}
          {tool?.id === "recipes" && (
            <div className="space-y-6">
              {current.map((item) => (
                <div key={item.id} className="space-y-4 rounded-2xl bg-muted/40 p-4">
                  <Cover idea={item} />
                  <p className="text-sm text-muted-foreground">
                    {item.body.minutes} min prep · {item.body.shots.length} shots ·{" "}
                    {palDirectory[item.pal].name}
                  </p>
                  <p className="font-semibold">{item.body.hook}</p>
                  <ol className="list-inside list-decimal space-y-3 text-sm">
                    {item.body.shots.map((shot, n) => (
                      <li key={n}>{shot}</li>
                    ))}
                  </ol>
                  <Button onClick={() => setSelected(item)}>Open filming checklist</Button>
                </div>
              ))}
              {!current.length && <p>Your saved Pal ideas will become filming recipes here.</p>}
            </div>
          )}
        </DialogContent>
        <Dialog
          open={!!selected}
          onOpenChange={(open) => {
            if (!open) setSelected(null);
          }}
        >
          <DialogContent className="studio-tool-dialog vi-dialog" aria-describedby={undefined}>
            <DialogTitle className="sr-only">{selected?.body.title}</DialogTitle>
            <button className="vi-back ml-4 mt-4" onClick={() => setSelected(null)}>
              <ChevronLeft size={18} /> Back to {tool?.title}
            </button>
            {selected && (
              <PostEditor
                key={selected.id}
                idea={snapshot.ideas.find((item) => item.id === selected.id) ?? selected}
                initialStep={tool?.id === "recipes" ? 1 : 0}
              />
            )}
          </DialogContent>
        </Dialog>
      </Dialog>
    </section>
  );
}

function FilmingChecklist({ current }: { current: Inspiration[] }) {
  const { snapshot, mutate, load } = useExperience();
  const [target, setTarget] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ideas = [
    ...current,
    ...snapshot.ideas.filter(
      (idea) => idea.state === "planned" && !current.some((item) => item.id === idea.id),
    ),
  ];
  const idea = target ? ideas.find((item) => item.id === target) : ideas[0];
  async function save(
    post: Inspiration,
    changes: Pick<Inspiration, "checks" | "body">,
    added = false,
  ) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await mutate({
        action: "save",
        id: post.id,
        expectedUpdatedAt: post.updated_at,
        checks: changes.checks,
        body: { ...changes.body, story: undefined },
        date: post.suggested_date,
        publishAt: new Date(`${post.suggested_date}T12:00:00`).toISOString(),
        // Checking off a shot must never move a confirmed calendar entry.
        planned: false,
      });
      if (added) setText("");
    } catch (e) {
      setError(studioErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  if (!ideas.length) return <p>Your checklist will appear when your first idea is ready.</p>;
  return (
    <div className="vi-studio vi-checklist">
      <label>
        Choose a post
        <select
          disabled={busy}
          value={idea?.id || ""}
          onChange={(e) => {
            setTarget(e.target.value);
            setText("");
            setError("");
          }}
        >
          {!idea && (
            <option value="" disabled>
              Choose a current idea
            </option>
          )}
          {ideas.map((post) => (
            <option key={post.id} value={post.id}>
              {palDirectory[post.pal].name} · {post.body.title}
            </option>
          ))}
        </select>
      </label>
      {idea ? (
        <>
          <p role="status">
            {busy ? "Saving…" : `${idea.checks.length} of ${idea.body.shots.length} shots prepared`}
          </p>
          <progress
            max={idea.body.shots.length}
            value={idea.checks.length}
            aria-label="Shots prepared"
          />
          <div className="vi-shots">
            {idea.body.shots.map((shot, index) => {
              const checked = idea.checks.includes(index);
              return (
                <label key={index}>
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={checked}
                    onChange={() =>
                      void save(idea, {
                        body: idea.body,
                        checks: checked
                          ? idea.checks.filter((n) => n !== index)
                          : [...idea.checks, index],
                      })
                    }
                  />
                  {shot}
                </label>
              );
            })}
          </div>
          {idea.body.shots.length < 24 ? (
            <form
              className="flex flex-wrap gap-2 mt-5"
              onSubmit={(e) => {
                e.preventDefault();
                if (text.trim().length >= 5) void save(idea, shotListWithNewTask(idea, text), true);
              }}
            >
              <input
                className="flex-1"
                placeholder="Add a shot…"
                aria-label="New shot"
                minLength={5}
                maxLength={260}
                disabled={busy}
                value={text}
                onChange={(e) => {
                  setTarget(idea.id);
                  setText(e.target.value);
                }}
              />
              <Button disabled={busy || text.trim().length < 5}>Add shot</Button>
            </form>
          ) : (
            <p>This post has reached its limit of 24 shots.</p>
          )}
        </>
      ) : (
        <p>That post changed. Choose another idea.</p>
      )}
      {error && (
        <div role="alert">
          {error}{" "}
          <Button
            variant="outline"
            onClick={() =>
              void load()
                .then(() => setError(""))
                .catch((e) => setError(studioErrorMessage(e)))
            }
          >
            Refresh checklist
          </Button>
        </div>
      )}
    </div>
  );
}

type Choice = { id: string; prior: number; kept: boolean };
function IdeaSwipe({ ideas, open }: { ideas: Inspiration[]; open: (post: Inspiration) => void }) {
  const { mutate } = useExperience();
  const [history, setHistory] = useState<Choice[]>([]);
  const [quick, setQuick] = useState(false);
  const [channel, setChannel] = useState("All");
  const [lane, setLane] = useState("All");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const drag = useRef<{ x: number; y: number } | null>(null);
  const remaining = ideas.filter(
    (idea) =>
      !history.some((choice) => choice.id === idea.id) &&
      (!quick || idea.body.minutes <= 15) &&
      (channel === "All" || idea.body.channel === channel) &&
      (lane === "All" || idea.body.lane === lane),
  );
  const idea = remaining[0];

  async function choose(action: "pass" | "keep" | "develop") {
    if (!idea || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    const kept = action !== "pass";
    try {
      if (kept && idea.vote !== 1) await mutate({ action: "feedback", id: idea.id, vote: 1 });
      setHistory((previous) => [...previous, { id: idea.id, prior: idea.vote, kept }]);
      if (kept) setNotice("Kept in My Ideas.");
      if (action === "develop") open(idea);
    } catch (e) {
      setError(studioErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  async function undo() {
    const last = history.at(-1);
    if (busy || !last) return;
    setBusy(true);
    setError("");
    try {
      if (last.kept && last.prior !== 1)
        await mutate({ action: "feedback", id: last.id, vote: last.prior });
      setHistory((previous) => previous.slice(0, -1));
      setNotice("Last choice undone.");
    } catch (e) {
      setError(studioErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="vi-swipe space-y-4">
      <div className="flex flex-wrap gap-2">
        <select
          aria-label="Channel"
          value={channel}
          onChange={(e) => setChannel(e.target.value)}
          disabled={busy}
        >
          <option value="All">All channels</option>
          {[...new Set(ideas.map((i) => i.body.channel))].map((option) => (
            <option key={option}>{option}</option>
          ))}
        </select>
        <select
          aria-label="Creative direction"
          value={lane}
          onChange={(e) => setLane(e.target.value)}
          disabled={busy}
        >
          <option value="All">All directions</option>
          {["spotlight", "reel", "evergreen", "system"].map((option) => (
            <option key={option} value={option}>
              {option[0].toUpperCase() + option.slice(1)}
            </option>
          ))}
        </select>
        <Button
          variant={quick ? "default" : "outline"}
          aria-pressed={quick}
          disabled={busy}
          onClick={() => setQuick(!quick)}
        >
          15 min or less
        </Button>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="flex flex-wrap justify-between items-center gap-2 text-sm">
        <span role="status">
          {notice} {remaining.length} left
        </span>
        <Button variant="ghost" disabled={busy || !history.length} onClick={() => void undo()}>
          <Undo2 /> Undo last choice
        </Button>
      </div>
      {idea ? (
        <>
          <div
            className="vi-swipe-cover"
            onPointerDown={(event) => {
              if (!event.isPrimary || event.button || busy) return;
              drag.current = { x: event.clientX, y: event.clientY };
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerCancel={() => {
              drag.current = null;
            }}
            onPointerUp={(event) => {
              if (!drag.current) return;
              const dx = event.clientX - drag.current.x,
                dy = event.clientY - drag.current.y;
              drag.current = null;
              if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 70)
                void choose(dx > 0 ? "keep" : "pass");
              else if (dy < -70 && Math.abs(dy) > Math.abs(dx)) void choose("develop");
            }}
          >
            <Cover idea={idea} wide />
          </div>
          <p className="text-xs text-muted-foreground">
            Swipe right to keep, left to pass or up to develop.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={busy} onClick={() => void choose("pass")}>
              <X /> Pass
            </Button>
            <Button disabled={busy} onClick={() => void choose("keep")}>
              <Bookmark /> Keep idea
            </Button>
            <Button variant="outline" disabled={busy} onClick={() => void choose("develop")}>
              Keep and develop
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => open(idea)}>
              Explore idea
            </Button>
          </div>
          <p className="text-sm">
            {palDirectory[idea.pal].name} · {idea.body.minutes} min to make
          </p>
          <p className="font-semibold">{idea.body.hook}</p>
          <p className="text-sm text-muted-foreground">{idea.body.why}</p>
        </>
      ) : ideas.length ? (
        <>
          <p>No more ideas match these filters. Your kept ideas are in My Ideas.</p>
          <Button
            onClick={() => {
              setChannel("All");
              setQuick(false);
              setLane("All");
              setHistory([]);
              setNotice("");
            }}
          >
            Browse all ideas
          </Button>
        </>
      ) : (
        <p>
          Choose Prepare in My Ideas to create your first set. Then return here to swipe through it.
        </p>
      )}
    </div>
  );
}
