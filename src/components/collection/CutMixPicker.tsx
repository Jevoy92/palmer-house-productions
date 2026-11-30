import { CUT_LENGTHS, cutSeconds, type CutMix } from "@/lib/production-contracts";
import { Stepper } from "./controls";
export function CutMixPicker({
  minutes,
  cuts,
  onChange,
}: {
  minutes: number;
  cuts: CutMix;
  onChange: (cuts: CutMix) => void;
}) {
  const used = cutSeconds(cuts),
    available = minutes * 60;
  return (
    <fieldset className="pc-cut-picker">
      <legend>Choose your cuts</legend>
      <p>
        {minutes} finished {minutes === 1 ? "minute" : "minutes"} to divide. Cut count does not
        change the price.
      </p>
      <div className="pc-segmented" aria-label="Cut presets">
        {CUT_LENGTHS.map((length) => (
          <button
            type="button"
            key={length}
            onClick={() => onChange({ 15: 0, 30: 0, 60: 0, [length]: available / length })}
          >
            {available / length} × {length}s
          </button>
        ))}
      </div>
      <details>
        <summary>Or mix your cut lengths</summary>
        {CUT_LENGTHS.map((length) => (
          <div className="pc-estimate-control" key={length}>
            <span>{length}-second videos</span>
            <Stepper
              value={cuts[length]}
              min={0}
              max={Math.min(
                80,
                cuts[length] + Math.max(0, Math.floor((available - used) / length)),
              )}
              label={`${length}-second cuts`}
              onChange={(value) => onChange({ ...cuts, [length]: value })}
            />
          </div>
        ))}
      </details>
      <p role="status">
        {used > available
          ? `Your cuts exceed the runtime by ${used - available}s. Remove cuts or add finished minutes.`
          : used === available
            ? `${used}s allocated. Your mix fits.`
            : `${available - used}s left to plan with the team.`}
      </p>
    </fieldset>
  );
}
