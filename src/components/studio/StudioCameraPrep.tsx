import { useEffect, useState, useRef } from "react";
import { Button } from "@/components/ui/button";
import { breathingStep, patterns, rehearsalCards } from "@/lib/studio-camera-prep";
import { useStudioMotion } from "./studio-motion";

export function StudioCameraPrep() {
  const [mode, setMode] = useState("Settle in");
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        {["Settle in", "Rehearse", "Time a take"].map((item) => (
          <Button
            key={item}
            variant={mode === item ? "default" : "outline"}
            aria-pressed={mode === item}
            onClick={() => setMode(item)}
          >
            {item}
          </Button>
        ))}
      </div>
      {mode === "Rehearse" ? <Rehearsal /> : <PrepClock key={mode} settle={mode === "Settle in"} />}
    </div>
  );
}

function PrepClock({ settle }: { settle: boolean }) {
  const { reduceMotion } = useStudioMotion();
  const [pattern, setPattern] = useState(0);
  const [minutes, setMinutes] = useState(5);
  const [running, setRunning] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const elapsedAtStart = useRef(0);
  const limit = settle ? minutes * 60 + 3 : Infinity;
  const done = seconds >= limit;
  const step = breathingStep(seconds, patterns[pattern].phases);
  const display = settle ? Math.min(limit - 3, limit - seconds) : seconds;
  useEffect(() => {
    if (!running) return;
    const start = Date.now();
    const offset = elapsedAtStart.current;
    const interval = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - start) / 1000);
      setSeconds(Math.min(limit, offset + elapsed));
      if (offset + elapsed >= limit) setRunning(false);
    }, 250);

    function pauseOnHide() {
      if (document.hidden) setRunning(false);
    }
    document.addEventListener("visibilitychange", pauseOnHide);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", pauseOnHide);
    };
  }, [running, limit]);
  return (
    <div className="space-y-6 text-center">
      {settle && (
        <>
          <div className="flex flex-wrap justify-center gap-2">
            {patterns.map(({ title, phases }, i) => (
              <Button
                key={title}
                disabled={running}
                aria-pressed={pattern === i}
                variant={pattern === i ? "default" : "outline"}
                onClick={() => {
                  setPattern(i);
                  setSeconds(0);
                }}
              >
                {title} · {phases.join("–")}
              </Button>
            ))}
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            {[1, 3, 5, 10].map((n) => (
              <Button
                key={n}
                disabled={running}
                aria-pressed={n === minutes}
                variant={n === minutes ? "default" : "outline"}
                onClick={() => {
                  setMinutes(n);
                  setSeconds(0);
                }}
              >
                {n} min
              </Button>
            ))}
          </div>
          <div
            className="mx-auto grid size-48 place-content-center rounded-full bg-primary/10 text-xl font-semibold text-primary"
            style={{
              transform: !reduceMotion && step.expanded ? "scale(1.1)" : "scale(1)",
              transition: reduceMotion ? "none" : `transform ${step.duration}s ease-in-out`,
            }}
          >
            <strong aria-live="polite">
              {done ? "Complete" : running ? step.label : seconds ? "Paused" : "A moment for you"}
            </strong>
            <span>{done ? `${step.cycles} full cycles` : running ? step.left : ""}</span>
          </div>
        </>
      )}
      <p className={settle ? "text-xl tabular-nums" : "font-mono text-6xl tabular-nums"}>
        {String(Math.floor(display / 60)).padStart(2, "0")}:{String(display % 60).padStart(2, "0")}
      </p>
      <div className="flex justify-center gap-3">
        {!done && (
          <Button
            onClick={() => {
              elapsedAtStart.current = seconds;
              setRunning(!running);
            }}
          >
            {running ? "Pause" : seconds ? "Resume" : "Start"}
          </Button>
        )}
        <Button
          variant="outline"
          onClick={() => {
            setRunning(false);
            setSeconds(0);
          }}
        >
          Reset
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        {settle
          ? "Breathe at a comfortable pace. Skip whenever you’re ready."
          : "A rehearsal timer only. Open your camera when you’re ready to record."}
      </p>
    </div>
  );
}

function Rehearsal() {
  const [cards, setCards] = useState(rehearsalCards);
  const [answers, setAnswers] = useState<boolean[]>([]);
  const [hint, setHint] = useState(false);
  const [example, setExample] = useState(false);
  const current = cards[answers.length];
  const review = cards.filter((_, n) => answers[n] === false);
  function show(next: boolean[]) {
    setHint(false);
    setExample(false);
    setAnswers(next);
  }
  return (
    <div className="space-y-5 text-center">
      {current ? (
        <>
          <div className="space-y-5 rounded-3xl bg-primary/10 p-8">
            <p className="text-xs font-bold uppercase tracking-widest text-primary">
              {current.title} · {answers.length + 1} / {cards.length}
            </p>
            <p className="text-2xl font-semibold">{example ? current.example : current.point}</p>
            <Button variant="outline" onClick={() => setExample(!example)}>
              {example ? "Show prompt" : "Show example"}
            </Button>
            <Button variant="ghost" onClick={() => setHint(!hint)}>
              {hint ? "Hide hint" : "Show hint"}
            </Button>
            {hint && <p>{current.hint}</p>}
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="outline" onClick={() => show([...answers, false])}>
              Practice again
            </Button>
            <Button onClick={() => show([...answers, true])}>Ready</Button>
          </div>
        </>
      ) : (
        <>
          <h3 className="text-xl font-semibold">
            {cards.length - review.length} of {cards.length} ready
          </h3>
          {review.length > 0 && (
            <Button
              onClick={() => {
                setCards(review);
                show([]);
              }}
            >
              Review practice cards
            </Button>
          )}
          <Button
            variant="outline"
            onClick={() => {
              setCards(rehearsalCards);
              show([]);
            }}
          >
            Start over
          </Button>
        </>
      )}
      <div className="flex flex-wrap justify-center gap-2">
        <Button
          variant="ghost"
          disabled={!answers.length}
          onClick={() => show(answers.slice(0, -1))}
        >
          Undo
        </Button>
        <Button
          variant="ghost"
          disabled={cards.length - answers.length < 2}
          onClick={() => {
            const shuffled = [...cards];
            for (let n = cards.length - 1; n > answers.length; n--) {
              const k = answers.length + Math.floor(Math.random() * (n + 1 - answers.length));
              [shuffled[k], shuffled[n]] = [shuffled[n], shuffled[k]];
            }
            setCards(shuffled);
            show(answers);
          }}
        >
          Shuffle remaining
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        Say it in your own words. This rehearsal isn’t recorded.
      </p>
    </div>
  );
}
