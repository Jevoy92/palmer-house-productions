import { useJanuaryCampaign } from "@/hooks/use-january-campaign";
import "./january-campaign.css";
import { JANUARY_CAMPAIGN } from "@/lib/january-campaign";

type Remaining = { days: number; hours: number; minutes: number; seconds: number } | null;

function Digits({ value, unit, compact }: { value: number | null; unit: string; compact: boolean }) {
  const text = value === null ? "--" : String(value).padStart(2, "0");
  return (
    <div className="cy-unit">
      <div className="cy-digits">
        {text.split("").map((d, i) => (
          // Re-keying on the digit replays the flip only on the digit that changed.
          <span key={`${i}-${d}`} className="cy-digit">
            {d}
          </span>
        ))}
      </div>
      {!compact && <span className="cy-label">{unit}</span>}
    </div>
  );
}

export function CyberCountdown({
  remaining,
  variant = "full",
}: {
  remaining: Remaining;
  variant?: "full" | "compact";
}) {
  const compact = variant === "compact";
  const parts: Array<[keyof NonNullable<Remaining>, string]> = [
    ["days", "days"],
    ["hours", "hours"],
    ["minutes", "min"],
    ["seconds", "sec"],
  ];
  return (
    <div
      className={compact ? "cy-clock cy-clock--compact" : "cy-clock"}
      role="timer"
      aria-live="off"
      aria-label={`Offer closes ${JANUARY_CAMPAIGN.deadlineLabel}`}
    >
      {parts.map(([key, unit], i) => (
        <div key={key} className="cy-group" aria-hidden="true">
          {i > 0 && <span className="cy-sep">:</span>}
          <Digits value={remaining ? remaining[key] : null} unit={unit} compact={compact} />
        </div>
      ))}
    </div>
  );
}

/** Self-contained compact clock for places that only need the deadline. */
export function CyberWeekClock() {
  const { remaining } = useJanuaryCampaign();
  return (
    <span className="cy-inline">
      <span className="cy-ends">ENDS IN</span>
      <CyberCountdown remaining={remaining} variant="compact" />
    </span>
  );
}
