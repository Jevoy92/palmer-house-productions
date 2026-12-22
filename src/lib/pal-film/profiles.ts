import type { FilmComponentId, FilmFontId, FilmPal, FilmSoundId } from "./contract.ts";

/**
 * Versioned direction profiles. A film pins the version it was planned with,
 * so a later profile change never silently alters an approved export.
 * Family colours identify Pals inside Studio only; exports use the business palette.
 */
export type FilmProfile = {
  pal: FilmPal;
  version: number;
  family: "spotlight" | "reel" | "evergreen" | "system";
  discovers: string;
  /** Fact kinds this director is best placed to tell, strongest first. */
  roles: string[];
  font: FilmFontId;
  labelFont: FilmFontId;
  uppercase: boolean;
  /** 1 calm to 5 fast. Drives stagger, overshoot and cut style. */
  intensity: 1 | 2 | 3 | 4 | 5;
  cut: "soft" | "hard";
  backdrop: "plain" | "paper" | "negative" | "blocks" | "editorial" | "grid" | "route";
  sound: {
    motif: string;
    bpm: number;
    root: number;
    scale: number[];
    brightness: number;
    bed: "pad" | "pulse" | "percussion" | "room";
    accent: FilmSoundId;
  };
  exclusions: string[];
  /** Narrative structures, rotated so a Pal's openings do not repeat. */
  patterns: { id: string; scenes: { component: FilmComponentId; line: FilmLine; ms: number }[] }[];
};
export type FilmLine = "question" | "statement" | "reason" | "payoff" | "offer";

const s = (component: FilmComponentId, line: FilmLine, ms: number) => ({ component, line, ms });
export const filmProfiles: Record<FilmPal, FilmProfile> = {
  kiana: {
    pal: "kiana",
    version: 1,
    family: "spotlight",
    discovers: "A human detail behind the work",
    roles: ["value", "detail", "event"],
    font: "font:caveat-bold",
    labelFont: "font:poppins-medium",
    uppercase: false,
    intensity: 2,
    cut: "soft",
    backdrop: "paper",
    sound: {
      motif: "paper-melody",
      bpm: 72,
      root: 196,
      scale: [0, 4, 7, 9, 12],
      brightness: 0.35,
      bed: "room",
      accent: "sound:tap",
    },
    exclusions: ["Never invent a memory."],
    patterns: [
      {
        id: "mini-story",
        scenes: [
          s("question-hook@1", "question", 2600),
          s("label-parts@1", "statement", 3400),
          s("reveal-answer@1", "reason", 3400),
          s("quiet-payoff@1", "payoff", 3600),
        ],
      },
      {
        id: "keepsake",
        scenes: [
          s("label-parts@1", "statement", 3200),
          s("reveal-answer@1", "reason", 3600),
          s("quiet-payoff@1", "payoff", 4200),
        ],
      },
    ],
  },
  kareem: {
    pal: "kareem",
    version: 1,
    family: "spotlight",
    discovers: "A craft decision you can see or hear",
    roles: ["detail", "process", "outcome"],
    font: "font:dm-serif-display",
    labelFont: "font:poppins-medium",
    uppercase: false,
    intensity: 2,
    cut: "soft",
    backdrop: "negative",
    sound: {
      motif: "isolated-tone-drop",
      bpm: 60,
      root: 146.83,
      scale: [0, 7, 12, 14],
      brightness: 0.25,
      bed: "room",
      accent: "sound:tick",
    },
    exclusions: ["Avoid luxury clichés.", "No imitation of physical material sounds."],
    patterns: [
      {
        id: "quiet-showcase",
        scenes: [
          s("question-hook@1", "statement", 2800),
          s("separate-flow@1", "reason", 3400),
          s("reveal-answer@1", "payoff", 3300),
          s("quiet-payoff@1", "offer", 3500),
        ],
      },
      {
        id: "matched-comparison",
        scenes: [
          s("compare-split@1", "statement", 3400),
          s("label-parts@1", "reason", 3400),
          s("quiet-payoff@1", "payoff", 4200),
        ],
      },
    ],
  },
  ryder: {
    pal: "ryder",
    version: 1,
    family: "reel",
    discovers: "A surprising result or belief worth testing",
    roles: ["outcome", "detail", "question"],
    font: "font:anton",
    labelFont: "font:poppins-bold",
    uppercase: true,
    intensity: 5,
    cut: "hard",
    backdrop: "blocks",
    sound: {
      motif: "syncopated-dropout",
      bpm: 124,
      root: 110,
      scale: [0, 3, 7, 10, 12],
      brightness: 0.7,
      bed: "percussion",
      accent: "sound:tap",
    },
    exclusions: ["No manufactured controversy."],
    patterns: [
      {
        id: "payoff-first",
        scenes: [
          s("kinetic-line@1", "payoff", 1600),
          s("kinetic-line@1", "question", 1700),
          s("compare-split@1", "statement", 2500),
          s("kinetic-line@1", "reason", 2000),
          s("quiet-payoff@1", "offer", 2600),
        ],
      },
      {
        id: "belief-tested",
        scenes: [
          s("question-hook@1", "question", 1700),
          s("kinetic-line@1", "statement", 2000),
          s("separate-flow@1", "reason", 2500),
          s("quiet-payoff@1", "payoff", 2800),
        ],
      },
    ],
  },
  raquel: {
    pal: "raquel",
    version: 1,
    family: "reel",
    discovers: "A choice viewers recognize themselves in",
    roles: ["offer", "question", "value"],
    font: "font:poppins-bold",
    labelFont: "font:poppins-bold",
    uppercase: false,
    intensity: 4,
    cut: "hard",
    backdrop: "blocks",
    sound: {
      motif: "call-and-response",
      bpm: 104,
      root: 174.61,
      scale: [0, 5, 7, 12],
      brightness: 0.6,
      bed: "pulse",
      accent: "sound:tap",
    },
    exclusions: ["Avoid fake interactive controls."],
    patterns: [
      {
        id: "paired-choice",
        scenes: [
          s("compare-split@1", "question", 2600),
          s("kinetic-line@1", "statement", 2200),
          s("separate-flow@1", "reason", 2800),
          s("quiet-payoff@1", "payoff", 3000),
        ],
      },
      {
        id: "pause-to-choose",
        scenes: [
          s("question-hook@1", "question", 2200),
          s("compare-split@1", "statement", 3200),
          s("quiet-payoff@1", "payoff", 3400),
        ],
      },
    ],
  },
  cyrus: {
    pal: "cyrus",
    version: 1,
    family: "evergreen",
    discovers: "A useful buying distinction",
    roles: ["offer", "outcome", "question"],
    font: "font:dm-serif-display",
    labelFont: "font:poppins-medium",
    uppercase: false,
    intensity: 2,
    cut: "soft",
    backdrop: "editorial",
    sound: {
      motif: "low-pulse-page",
      bpm: 66,
      root: 130.81,
      scale: [0, 7, 12, 16],
      brightness: 0.2,
      bed: "pulse",
      accent: "sound:tick",
    },
    exclusions: ["Avoid unsupported numbers."],
    patterns: [
      {
        id: "measured-comparison",
        scenes: [
          s("kinetic-line@1", "question", 2800),
          s("compare-split@1", "statement", 3600),
          s("label-parts@1", "reason", 3600),
          s("quiet-payoff@1", "payoff", 4000),
        ],
      },
      {
        id: "one-distinction",
        scenes: [
          s("question-hook@1", "question", 2800),
          s("separate-flow@1", "statement", 3600),
          s("quiet-payoff@1", "reason", 4200),
        ],
      },
    ],
  },
  clara: {
    pal: "clara",
    version: 1,
    family: "evergreen",
    discovers: "How something works",
    roles: ["process", "question", "detail"],
    font: "font:poppins-bold",
    labelFont: "font:poppins-medium",
    uppercase: false,
    intensity: 3,
    cut: "soft",
    backdrop: "plain",
    sound: {
      motif: "light-clicks",
      bpm: 96,
      root: 261.63,
      scale: [0, 2, 4, 7, 9, 12],
      brightness: 0.5,
      bed: "pad",
      accent: "sound:tick",
    },
    exclusions: ["Keep one relationship visible at a time."],
    patterns: [
      {
        id: "question-demonstration-answer",
        scenes: [
          s("question-hook@1", "question", 1500),
          s("label-parts@1", "statement", 2500),
          s("separate-flow@1", "reason", 3000),
          s("reveal-answer@1", "payoff", 3000),
          s("quiet-payoff@1", "offer", 3000),
        ],
      },
      {
        id: "parts-then-answer",
        scenes: [
          s("label-parts@1", "statement", 2800),
          s("separate-flow@1", "question", 2800),
          s("reveal-answer@1", "reason", 3000),
          s("quiet-payoff@1", "payoff", 3400),
        ],
      },
    ],
  },
  silas: {
    pal: "silas",
    version: 1,
    family: "system",
    discovers: "How the business makes several parts work together",
    roles: ["process", "offer", "detail"],
    font: "font:poppins-medium",
    labelFont: "font:poppins-medium",
    uppercase: false,
    intensity: 3,
    cut: "soft",
    backdrop: "grid",
    sound: {
      motif: "work-rhythm",
      bpm: 88,
      root: 164.81,
      scale: [0, 3, 5, 7, 12],
      brightness: 0.4,
      bed: "pulse",
      accent: "sound:tap",
    },
    exclusions: ["Show the customer's benefit."],
    patterns: [
      {
        id: "paths-converge",
        scenes: [
          s("label-parts@1", "statement", 2800),
          s("route-steps@1", "reason", 3400),
          s("reveal-answer@1", "payoff", 2800),
          s("quiet-payoff@1", "offer", 3000),
        ],
      },
      {
        id: "one-handoff",
        scenes: [
          s("route-steps@1", "statement", 3400),
          s("separate-flow@1", "reason", 3000),
          s("quiet-payoff@1", "payoff", 3600),
        ],
      },
    ],
  },
  samira: {
    pal: "samira",
    version: 1,
    family: "system",
    discovers: "What a first experience feels like",
    roles: ["event", "process", "offer"],
    font: "font:poppins-bold",
    labelFont: "font:poppins-medium",
    uppercase: false,
    intensity: 3,
    cut: "soft",
    backdrop: "route",
    sound: {
      motif: "soft-arrival",
      bpm: 80,
      root: 220,
      scale: [0, 4, 7, 11, 12],
      brightness: 0.45,
      bed: "pad",
      accent: "sound:tick",
    },
    exclusions: ["Avoid overwhelming checklists."],
    patterns: [
      {
        id: "first-visit",
        scenes: [
          s("question-hook@1", "question", 2200),
          s("route-steps@1", "statement", 3400),
          s("reveal-answer@1", "reason", 3000),
          s("quiet-payoff@1", "payoff", 3400),
        ],
      },
      {
        id: "wayfinding",
        scenes: [
          s("route-steps@1", "question", 3200),
          s("label-parts@1", "statement", 3000),
          s("quiet-payoff@1", "payoff", 3800),
        ],
      },
    ],
  },
};
