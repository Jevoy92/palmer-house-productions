import { dailyStudioSelection } from "@/lib/studio-creative-tools";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Mic,
  Pause,
  Play,
  Sparkles,
  Video,
  X,
} from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { currentInspirations, type Inspiration } from "@/lib/studio-inspiration";
import { palDirectory } from "@/lib/pal-directory";
import { studioErrorMessage } from "@/lib/studio-error-message";
import { useStudio } from "./StudioProvider";
import { Cover, PostEditor, useExperience } from "./StudioInspiration";
import { useStudioMotion } from "./studio-motion";

type Tool = "stories" | "swipe" | "recipes" | "prep";
const tools: { id: Tool; title: string; detail: string; icon: typeof Sparkles }[] = [
  {
    id: "stories",
    title: "Your daily three",
    detail: "Three sparks from your Pals",
    icon: Sparkles,
  },
  { id: "swipe", title: "Idea swipe", detail: "Keep what clicks", icon: Bookmark },
  { id: "recipes", title: "Filming recipes", detail: "One shot at a time", icon: Video },
  { id: "prep", title: "On-camera prep", detail: "Rehearse your next take", icon: Mic },
];
export function StudioCreativeTools() {
  const { workspace } = useStudio();
  return <CreativeTools key={workspace?.id || "none"} />;
}
function CreativeTools() {
  const { snapshot, mutate } = useExperience();
  const { reduceMotion } = useStudioMotion();
  const current = useMemo(() => currentInspirations(snapshot), [snapshot]);
  const [tool, setTool] = useState<Tool | null>(null);
  const [deck, setDeck] = useState<Inspiration[]>([]);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [selected, setSelected] = useState<Inspiration | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [undo, setUndo] = useState<number | null>(null);
  const drag = useRef<number | null>(null);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const idea = deck[index];
  function open(value: Tool) {
    const date = new Date();
    const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    setDeck(value === "stories" ? dailyStudioSelection(current, day) : current);
    setTool(value);
    setIndex(0);
    setElapsed(0);
    setSelected(null);
    setError("");
    setNotice("");
    setUndo(null);
    setPaused(false);
  }
  useEffect(() => {
    if (tool !== "stories" || paused || selected || !idea || reduceMotion) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) setElapsed((v) => v + 0.1);
    }, 100);
    return () => clearInterval(timer);
  }, [tool, paused, selected, idea, reduceMotion]);
  useEffect(() => {
    if (elapsed >= 12) {
      setIndex((n) => n + 1);
      setElapsed(0);
    }
  }, [elapsed]);
  function skip() {
    if (busy || !idea) return;
    setUndo(index);
    setIndex(index + 1);
    setElapsed(0);
    setNotice("");
  }
  async function keep() {
    if (!idea || busy) return;
    setBusy(true);
    setError("");
    try {
      const fresh = snapshot.ideas.find((item) => item.id === idea.id) || idea;
      if (fresh.state !== "planned")
        await mutate({
          action: "save",
          id: fresh.id,
          expectedUpdatedAt: fresh.updated_at,
          body: fresh.body,
          checks: fresh.checks,
          date: fresh.suggested_date,
          publishAt: new Date(`${fresh.suggested_date}T12:00:00`).toISOString(),
          planned: false,
        });
      if (fresh.vote !== 1)
        await mutate({ action: "feedback", id: fresh.id, vote: 1, reason: "Kept in Idea Swipe" });
      if (!active.current) return;
      setIndex((n) => n + 1);
      setUndo(null);
      setNotice("Saved to My Ideas. Your Pal received your thumbs-up.");
    } catch (error) {
      if (active.current) setError(studioErrorMessage(error));
    } finally {
      if (active.current) setBusy(false);
    }
  }
  return (
    <section className="my-8" aria-label="Creative toolkit">
      <div className="mb-4 flex items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-primary">
            Your creative toolkit
          </p>
          <h2 className="mt-2 text-2xl font-semibold">Make a little room for a good idea.</h2>
        </div>
        <Link to="/studio/success" className="text-sm text-primary">
          My progress
        </Link>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tools.map(({ id, title, detail, icon: Icon }) => (
          <button
            key={id}
            onClick={() => open(id)}
            className="rounded-2xl bg-muted/50 p-5 text-left transition-colors hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-primary"
          >
            <Icon className="mb-4 text-primary" size={24} />
            <strong className="block text-sm">{title}</strong>
            <span className="mt-1 block text-xs text-muted-foreground">{detail}</span>
          </button>
        ))}
      </div>
      <Dialog
        open={tool !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setTool(null);
        }}
      >
        <DialogContent className="studio-tool-dialog max-h-[90dvh] max-w-2xl overflow-y-auto">
          <DialogTitle>
            {selected ? selected.body.title : tools.find((v) => v.id === tool)?.title}
          </DialogTitle>
          {selected ? (
            <>
              <Button variant="ghost" onClick={() => setSelected(null)}>
                <ChevronLeft /> Back to ideas
              </Button>
              <PostEditor key={selected.id} idea={selected} />
            </>
          ) : tool === "prep" ? (
            <CameraPrep />
          ) : tool === "recipes" ? (
            <div className="space-y-6">
              {deck.map((item) => (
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
              {!deck.length && <p>Your saved Pal ideas will become filming recipes here.</p>}
            </div>
          ) : (
            <div className="space-y-5">
              {tool === "stories" && (
                <div className="flex items-center gap-2">
                  {deck.map((item, n) => (
                    <progress
                      key={item.id}
                      max={12}
                      value={n < index ? 12 : n === index ? elapsed : 0}
                      className="h-1 w-full accent-primary"
                      aria-label={`Idea ${n + 1}`}
                    />
                  ))}
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={() => setPaused(!paused)}
                    aria-label={paused ? "Play stories" : "Pause stories"}
                  >
                    {paused ? <Play size={18} /> : <Pause size={18} />}
                  </Button>
                </div>
              )}
              {idea ? (
                <>
                  <div
                    className="space-y-4"
                    style={{ touchAction: "pan-y" }}
                    onPointerDown={(event) => {
                      drag.current = event.clientX;
                      if (tool === "stories") setPaused(true);
                    }}
                    onPointerUp={(event) => {
                      if (tool === "swipe" && drag.current !== null && !busy) {
                        const delta = event.clientX - drag.current;
                        if (delta > 100) void keep();
                        else if (delta < -100) skip();
                      }
                      drag.current = null;
                    }}
                  >
                    <Cover idea={idea} />
                    <div className="flex items-center gap-3">
                      <img
                        src={palDirectory[idea.pal].headshot}
                        alt=""
                        className="h-10 w-10 rounded-full"
                      />
                      <div>
                        <strong>{palDirectory[idea.pal].name}</strong>
                        <p className="text-xs text-muted-foreground">
                          {idea.body.channel} · {idea.body.format}
                        </p>
                      </div>
                    </div>
                    <p className="text-lg font-semibold">{idea.body.hook}</p>
                    <p className="text-sm text-muted-foreground">{idea.body.why}</p>
                  </div>
                  <div className="flex flex-wrap gap-3">
                    {tool === "swipe" ? (
                      <>
                        <Button variant="outline" disabled={busy} onClick={skip}>
                          <X size={16} /> Skip
                        </Button>
                        <Button disabled={busy} onClick={() => void keep()}>
                          <Bookmark size={16} /> {busy ? "Saving…" : "Keep idea"}
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button
                          variant="outline"
                          disabled={index === 0}
                          onClick={() => {
                            setIndex(index - 1);
                            setElapsed(0);
                          }}
                        >
                          <ChevronLeft size={16} /> Previous
                        </Button>
                        <Button
                          variant="outline"
                          onClick={() => {
                            setIndex(index + 1);
                            setElapsed(0);
                          }}
                        >
                          Next <ChevronRight size={16} />
                        </Button>
                      </>
                    )}
                    <Button variant="ghost" onClick={() => setSelected(idea)}>
                      Explore idea
                    </Button>
                  </div>
                </>
              ) : (
                <div className="py-10 text-center">
                  <Sparkles className="mx-auto mb-5 text-primary" />
                  <h3 className="text-xl font-semibold">
                    {deck.length ? "A few sparks. Make one yours." : "Your next spark starts here."}
                  </h3>
                  <p className="my-3 text-sm text-muted-foreground">
                    Your saved ideas stay in My Ideas.
                  </p>
                  {deck.length > 0 && (
                    <Button
                      variant="outline"
                      onClick={() => {
                        setIndex(0);
                        setElapsed(0);
                        setUndo(null);
                      }}
                    >
                      Browse again
                    </Button>
                  )}
                </div>
              )}
              {undo !== null && (
                <Button
                  variant="ghost"
                  onClick={() => {
                    setIndex(undo);
                    setUndo(null);
                  }}
                >
                  Undo last skip
                </Button>
              )}
              <p className="text-xs text-muted-foreground">
                {tool === "swipe"
                  ? "Keep saves your draft and records a thumbs-up. Skip leaves the idea available. Requesting a new AI idea uses credits."
                  : "Three directions from your saved Studio ideas. Browsing uses no extra credits. Tap pause to take your time."}
              </p>
            </div>
          )}
          {notice && (
            <p role="status" className="text-sm text-primary">
              {notice}
            </p>
          )}
          {error && (
            <div role="alert" className="rounded-xl bg-destructive/10 p-4 text-sm">
              {error}
              <p className="mt-2">
                Your idea stays available. Retry, or close this panel to return to your Studio.
              </p>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
function CameraPrep() {
  const { reduceMotion } = useStudioMotion();
  const [mode, setMode] = useState("settle");
  const [running, setRunning] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [card, setCard] = useState(0);
  const started = useRef(0);
  const base = useRef(0);
  const points = [
    "What is the one thing your viewer should remember?",
    "Say your opening line to one person, not an audience.",
    "Give one concrete example.",
    "End with a simple next step.",
  ];
  useEffect(() => {
    if (!running) return;
    started.current = Date.now();
    const timer = setInterval(
      () => setSeconds(base.current + Math.floor((Date.now() - started.current) / 1000)),
      250,
    );
    const visibility = () => {
      if (document.hidden) {
        base.current += Math.floor((Date.now() - started.current) / 1000);
        setRunning(false);
      }
    };
    document.addEventListener("visibilitychange", visibility);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [running]);
  const toggle = () => {
    if (running) base.current = seconds;
    setRunning(!running);
  };
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        {[
          ["settle", "Settle in"],
          ["rehearse", "Rehearse"],
          ["timer", "Time a take"],
        ].map(([id, title]) => (
          <Button
            key={id}
            variant={mode === id ? "default" : "outline"}
            onClick={() => {
              setMode(id);
              setRunning(false);
              setSeconds(0);
              base.current = 0;
            }}
          >
            {title}
          </Button>
        ))}
      </div>
      {mode === "rehearse" ? (
        <div className="rounded-3xl bg-primary/10 p-8 text-center">
          <p className="text-xs font-bold tracking-widest text-primary">
            TALKING POINT {card + 1} / 4
          </p>
          <p className="my-10 text-2xl font-semibold">{points[card]}</p>
          <Button variant="outline" onClick={() => setCard((card + 1) % points.length)}>
            Next point
          </Button>
          <p className="mt-5 text-xs text-muted-foreground">
            Say it in your own words. This rehearsal isn’t recorded.
          </p>
        </div>
      ) : (
        <div className="py-8 text-center">
          {mode === "settle" ? (
            <div
              className="mx-auto flex h-52 w-52 items-center justify-center rounded-full bg-primary/10 text-xl font-semibold text-primary"
              style={{
                transform:
                  !reduceMotion && running && seconds % 10 < 5 ? "scale(1.1)" : "scale(.9)",
                transition: reduceMotion ? "none" : "transform 5s ease-in-out",
              }}
            >
              {running ? (seconds % 10 < 5 ? "Breathe in" : "Breathe out") : "A moment for you"}
            </div>
          ) : (
            <p className="font-mono text-6xl tabular-nums">
              {String(Math.floor(seconds / 60)).padStart(2, "0")}:
              {String(seconds % 60).padStart(2, "0")}
            </p>
          )}
          <div className="my-8 flex justify-center gap-3">
            <Button onClick={toggle}>{running ? "Pause" : "Start"}</Button>
            <Button
              variant="outline"
              onClick={() => {
                setRunning(false);
                setSeconds(0);
                base.current = 0;
              }}
            >
              Reset
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">
            {mode === "settle"
              ? "Breathe at a comfortable pace. Skip whenever you’re ready."
              : "A rehearsal timer only. Open your camera when you’re ready to record."}
          </p>
        </div>
      )}
    </div>
  );
}
