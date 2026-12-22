import { z } from "zod";
import type { PalName } from "./studio-model";

// Coaching mode only: this pitches an idea to the owner and may suggest filming.
// Audience-facing finished films are planned separately in src/lib/pal-film and
// never reuse this prompt or its owner-directed language.
// Filled polygons in a normalized 100 x 100 artboard. No executable markup or remote images.
const point = z.object({
  x: z.number().int().min(0).max(100),
  y: z.number().int().min(0).max(100),
});
const shape = z.object({
  ink: z.enum(["paper", "accent", "shadow", "highlight"]),
  points: z.array(point).min(3).max(9),
});
export const PalStory = z.object({
  beats: z
    .array(
      z.object({
        line: z.string().trim().min(4).max(120),
        alt: z.string().trim().min(4).max(160),
        shapes: z.array(shape).min(2).max(5),
      }),
    )
    .length(3),
});
const formats: Record<PalName, string[]> = {
  kiana: [
    "an object that opens a human story",
    "an off-camera question",
    "a founder's turning point",
  ],
  kareem: [
    "before and after one lighting change",
    "the detail a wide shot misses",
    "two ways to frame one object",
  ],
  ryder: ["cut straight to the payoff", "a visual interruption", "a myth tested with one prop"],
  raquel: [
    "two opening shots and their different promises",
    "predict the reveal",
    "a familiar customer dilemma",
  ],
  cyrus: [
    "one decision with two consequences",
    "the question before the purchase",
    "a misconception and its cost",
  ],
  clara: [
    "take an object apart to explain it",
    "sort a messy process into three steps",
    "a visual analogy",
  ],
  silas: [
    "one recording reused three ways",
    "a broken handoff repaired",
    "a batch capture sequence",
  ],
  samira: [
    "a first visit from the customer's viewpoint",
    "what to bring and why",
    "the moment a new customer gets stuck",
  ],
};
export function pitchDirection(pal: PalName, revision: number) {
  const format = formats[pal][Math.max(0, revision - 1) % formats[pal].length];
  return `Also direct a three-beat illustrated STORY pitching the campaign to the business owner. Today's approach: ${format}. Show a specific example, reveal something, then suggest a filmable action. Write original spoken lines. Never paste the campaign title, caption, hook or shot list. Make three different original paper-cut illustrations using three or four layered, recognizable silhouettes in a square artboard, coordinates 0–100. Alt describes what is visible. Vary scale, objects and composition for each beat. Do not draw text, logos or invent testimonials. Use recent artwork directions as ideas and images to avoid.`;
}

export function verifyPitch(story: z.infer<typeof PalStory>, campaignCopy: string[]) {
  const normalize = (value: string) =>
    value
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  const lines = story.beats.map((beat) => normalize(beat.line));
  const reusedCopy = campaignCopy.map(normalize);
  if (new Set(lines).size !== lines.length || lines.some((line) => reusedCopy.includes(line))) {
    throw new Error(
      "The story repeated its campaign copy. Prepare the idea again for a fresh pitch.",
    );
  }
  const drawings = story.beats.map((beat) =>
    JSON.stringify(beat.shapes.map((shape) => shape.points)),
  );
  if (new Set(drawings).size !== drawings.length) {
    throw new Error("The story reused its artwork. Prepare the idea again for distinct scenes.");
  }
}
