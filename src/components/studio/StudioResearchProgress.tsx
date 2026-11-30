import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { Search, Check, FileText } from "lucide-react";
import { PalAvatar } from "./PalAvatar";
import { useStudioMotion } from "./studio-motion";

/** Personality can rotate; completion is only driven by a successful response. */
export function StudioResearchProgress({
  business,
  complete = false,
  count = 0,
}: {
  business: string;
  complete?: boolean;
  count?: number;
}) {
  const { reduceMotion } = useStudioMotion();
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (complete) return;
    const started = Date.now();
    const timer = window.setInterval(
      () => setSeconds(Math.floor((Date.now() - started) / 1000)),
      1000,
    );
    return () => window.clearInterval(timer);
  }, [complete]);
  const name = business.trim() || "your business";
  const lines = [
    `Putting our detective hat on for ${name}.`,
    "A little homework. A lot less typing.",
    "Connecting dots. Resisting the urge to buy a corkboard.",
    "Your brand has a story. We brought a notebook.",
  ];
  return (
    <section
      aria-label="Brand research progress"
      className="rounded-2xl bg-spotlight-soft/60 p-6 text-center"
    >
      <div className="relative mx-auto mb-5 grid size-32 place-items-center">
        <motion.span
          aria-hidden="true"
          className="absolute inset-0 rounded-full border border-spotlight/20"
          animate={!reduceMotion && !complete ? { rotate: 360 } : { rotate: 0 }}
          transition={{ duration: 9, ease: "linear", repeat: Infinity }}
        >
          <span className="absolute -top-2 left-1/2 rounded-full bg-spotlight p-1.5 text-white">
            <Search className="size-3" />
          </span>
        </motion.span>
        <PalAvatar pal="kiana" size="lg" activity={complete ? "idle" : "thinking"} />
        <span className="absolute bottom-0 right-0 rounded-full bg-white p-2 text-spotlight">
          {complete ? <Check className="size-5" /> : <FileText className="size-5" />}
        </span>
      </div>
      <p className="text-lg font-bold">
        {complete ? "Your first draft is ready." : lines[Math.floor(seconds / 8) % lines.length]}
      </p>
      <p role="status" className="mt-2 text-sm text-muted-foreground">
        {complete
          ? `${count} fields filled. Review the sources and make it yours.`
          : "Reading public sources and preparing your editable Brand Identity Kit."}
      </p>
      {!complete && (
        <p className="mt-3 text-xs text-muted-foreground">
          {seconds < 45
            ? "You’ll review the results before anything is saved."
            : "Still working on your request. Some websites take longer to read. You can leave this page and try again later."}
        </p>
      )}
    </section>
  );
}
