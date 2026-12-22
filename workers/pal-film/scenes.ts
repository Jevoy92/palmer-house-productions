import {
  partAppearMs,
  beatMs,
  type FilmGlyph,
  type FilmManifest,
  type FilmScene,
} from "../../src/lib/pal-film/contract.ts";
import type { FilmProfile } from "../../src/lib/pal-film/profiles.ts";
import { drawText, fitText, type Box } from "./text.ts";
import { placed, type Inks } from "./glyphs.ts";

export const W = 1080;
export const H = 1920;
/** Clear of destination interface chrome: status and title bars above, caption and actions below. */
export const SAFE: Box = { x: 72, y: 220, w: 936, h: 1350 };
const HEAD = { y: 300, maxH: 380, maxW: 880 };

const clamp = (value: number) => Math.min(1, Math.max(0, value));
const prog = (t: number, start: number, length: number) => clamp((t - start) / length);
const outCubic = (u: number) => 1 - (1 - u) ** 3;
const inOut = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);
const outBack = (u: number, k: number) => 1 + (k + 1) * (u - 1) ** 3 + k * (u - 1) ** 2;
function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Ctx = {
  film: FilmManifest;
  scene: FilmScene;
  index: number;
  t: number;
  d: number;
  profile: FilmProfile;
  c: Inks;
  cue: (action: string, fallback: number) => number;
};
type Out = { svg: string; boxes: Box[] };

function headline(ctx: Ctx, text: string, fill = ctx.c.ink): Out {
  const { profile, t } = ctx;
  const layout = fitText(profile.font, text, {
    maxW: HEAD.maxW,
    maxH: HEAD.maxH,
    size: profile.font === "font:caveat-bold" ? 150 : profile.font === "font:anton" ? 150 : 112,
    min: 64,
    upper: profile.uppercase,
  });
  const stagger = 118 - profile.intensity * 16;
  const y = HEAD.y + (HEAD.maxH - layout.height) / 2;
  const drawn = drawText(layout, { x: W / 2, y, fill }, (i) => {
    const u =
      profile.cut === "hard" ? prog(t + 1, i * stagger, 90) : prog(t, 90 + i * stagger, 190);
    return profile.cut === "hard"
      ? { opacity: u > 0 ? 1 : 0, scale: 1 + (1 - outCubic(u)) * 0.22 }
      : { opacity: u, dy: (1 - outCubic(u)) * 26 };
  });
  return { svg: drawn.svg, boxes: [drawn.box] };
}
function label(
  ctx: Ctx,
  text: string,
  x: number,
  y: number,
  maxW: number,
  opacity: number,
  align: "center" | "left" | "right" = "center",
  fill = ctx.c.ink,
): Out {
  const layout = fitText(ctx.profile.labelFont, text, { maxW, maxH: 130, size: 46, min: 30 });
  const drawn = drawText(layout, { x, y, fill, opacity, align });
  return { svg: drawn.svg, boxes: opacity > 0.3 ? [drawn.box] : [] };
}
function pop(ctx: Ctx, at: number) {
  const u = ctx.profile.cut === "hard" ? prog(ctx.t + 1, at, 110) : prog(ctx.t, at, 320);
  if (u <= 0) return 0;
  return ctx.profile.cut === "hard"
    ? 1 + (1 - outCubic(u)) * 0.2
    : outBack(u, 0.6 + ctx.profile.intensity * 0.35);
}
function ring(x: number, y: number, r: number, u: number, color: string, width = 8, dash = "") {
  if (u <= 0) return "";
  const length = 2 * Math.PI * r;
  return `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-dasharray="${dash || `${(length * u).toFixed(1)} ${length.toFixed(1)}`}" transform="rotate(-90 ${x} ${y})"${dash ? ` opacity="${u.toFixed(3)}"` : ""}/>`;
}

// Params are validated against the registry before any scene is drawn.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const components: Record<string, (ctx: Ctx, p: any) => Out> = {
  "question-hook@1"(ctx, p: { text: string; glyph: FilmGlyph }) {
    const { t, c, profile } = ctx;
    const head = headline(ctx, p.text);
    const calm = profile.backdrop === "negative";
    const x = calm ? 660 : 540;
    const y = 1130;
    const nudge = ctx.cue("nudge", -1);
    const push = ctx.cue("push-in", -1);
    const u = nudge >= 0 ? prog(t, nudge, 620) : 0;
    const rotate = u > 0 && u < 1 ? Math.sin(u * Math.PI * 4) * 9 * (1 - u) : 0;
    const scale =
      pop(ctx, 0) * (calm ? 2.0 : 2.5) * (push >= 0 ? 1 + prog(t, push, ctx.d - push) * 0.07 : 1);
    const svg =
      ring(x, y, calm ? 300 : 345, outCubic(prog(t, 140, 520)), c.accent, 10) +
      placed(p.glyph, c, x, y + (u > 0 && u < 1 ? -Math.sin(u * Math.PI) * 18 : 0), scale, rotate) +
      head.svg;
    return { svg, boxes: head.boxes };
  },
  "label-parts@1"(ctx, p: { text: string; parts: { label: string; glyph: FilmGlyph }[] }) {
    const { t, c, d } = ctx;
    const head = headline(ctx, p.text);
    const n = p.parts.length;
    const xs = n === 1 ? [540] : n === 2 ? [300, 780] : [210, 540, 870];
    const size = n === 1 ? 2.1 : n === 2 ? 1.65 : 1.2;
    let svg = "";
    const boxes = [...head.boxes];
    p.parts.forEach((part, i) => {
      const at = partAppearMs(d, i);
      const y = 1070 + (n === 3 && i === 1 ? 40 : 0);
      svg += ring(xs[i], y, 118 * size, prog(t, at + 180, 380), c.accent, 6, "2 20");
      svg += placed(part.glyph, c, xs[i], y, pop(ctx, at) * size);
      const text = label(
        ctx,
        part.label,
        xs[i],
        y + 130 * size + 24,
        n === 1 ? 700 : n === 2 ? 400 : 290,
        prog(t, at + 160, 220),
      );
      svg += text.svg;
      boxes.push(...text.boxes);
    });
    return { svg: svg + head.svg, boxes };
  },
  "separate-flow@1"(ctx, p: { text: string; parts: { label: string; glyph: FilmGlyph }[] }) {
    const { t, c } = ctx;
    const head = headline(ctx, p.text);
    const at = ctx.cue("separate", 150);
    const u = inOut(prog(t, at, 620));
    const y = 1080;
    const left = 470 - u * 190;
    const right = 610 + u * 190;
    const line = prog(t, at + 200, 520);
    let svg = `<path d="M540 ${820} V${(820 + 540 * outCubic(line)).toFixed(1)}" stroke="${c.ink}" stroke-width="7" stroke-dasharray="4 22" stroke-linecap="round" fill="none"/>`;
    svg += placed(p.parts[1].glyph, c, right, y, pop(ctx, 0) * 1.6, u * 4);
    svg += placed(p.parts[0].glyph, c, left, y, pop(ctx, 60) * 1.6, -u * 4);
    const shown = prog(t, at + 560, 260);
    const a = label(ctx, p.parts[0].label, 280, y + 220, 400, shown);
    const b = label(ctx, p.parts[1].label, 800, y + 220, 400, shown);
    return { svg: svg + a.svg + b.svg + head.svg, boxes: [...head.boxes, ...a.boxes, ...b.boxes] };
  },
  "reveal-answer@1"(ctx, p: { text: string; from: FilmGlyph; to: FilmGlyph }) {
    const { t, c, film, index } = ctx;
    const head = headline(ctx, p.text);
    const cx = 500;
    const cy = 1200;
    const open = outCubic(prog(t, 0, 520));
    const at = ctx.cue("pour", 400);
    const tilt = inOut(prog(t, at, 520));
    const inverse: Inks = { paper: c.paper, ink: c.ink, accent: c.paper, support: c.support };
    let svg = `<circle cx="${cx}" cy="${cy}" r="${(330 * open).toFixed(1)}" fill="${c.accent}"/>`;
    svg += placed(p.to, inverse, cx, cy + 30, open * 1.85);
    const rand = random(film.render.seed + index * 977);
    for (let i = 0; i < 10; i++) {
      const start = at + 260 + i * 62;
      const u = prog(t, start, 520);
      const sx = 742 + rand() * 30;
      const ex = cx - 90 + rand() * 180;
      const ey = cy - 60 + rand() * 46;
      const r = 12 + rand() * 8;
      if (u <= 0) continue;
      const e = u * u;
      const x = sx + (ex - sx) * u;
      const yy = 880 + (ey - 880) * e - Math.sin(u * Math.PI) * 40;
      svg += `<ellipse cx="${x.toFixed(1)}" cy="${yy.toFixed(1)}" rx="${r.toFixed(1)}" ry="${(r * 0.72).toFixed(1)}" fill="${i % 3 ? c.ink : c.support}" transform="rotate(${(u * 160 + i * 40).toFixed(1)} ${x.toFixed(1)} ${yy.toFixed(1)})"/>`;
    }
    svg += placed(p.from, c, 790, 850, pop(ctx, 80) * 1.15, -118 * tilt);
    return { svg: svg + head.svg, boxes: head.boxes };
  },
  "quiet-payoff@1"(ctx, p: { text: string; signature: string; glyph: FilmGlyph }) {
    const { t, c, profile } = ctx;
    const head = headline(ctx, p.text);
    const settle = 1 + (1 - outCubic(prog(t, 0, 900))) * 0.06;
    const calm = profile.backdrop === "negative";
    let svg = placed(
      p.glyph,
      c,
      540,
      calm ? 1010 : 1020,
      settle * (calm ? 1.7 : 2.05),
      0,
      prog(t, 0, 200),
    );
    const rule = outCubic(prog(t, 500, 600)) * 150;
    svg += `<rect x="${(540 - rule).toFixed(1)}" y="1356" width="${(rule * 2).toFixed(1)}" height="8" rx="4" fill="${c.accent}"/>`;
    const layout = fitText(profile.labelFont, p.signature, {
      maxW: 760,
      maxH: 120,
      size: 62,
      min: 34,
    });
    const sign = drawText(layout, { x: 540, y: 1396, fill: c.ink, opacity: prog(t, 700, 320) });
    return { svg: svg + sign.svg + head.svg, boxes: [...head.boxes, sign.box] };
  },
  "kinetic-line@1"(ctx, p: { text: string }) {
    const { t, c, profile, index, d } = ctx;
    const loud = profile.cut === "hard";
    const invert = loud && index % 2 === 1;
    const layout = fitText(profile.font, p.text, {
      maxW: 880,
      maxH: 900,
      size: loud ? 250 : 150,
      min: 76,
      upper: profile.uppercase,
      lineHeight: loud ? 1.06 : 1.16,
    });
    const y = 930 - layout.height / 2;
    const freeze = ctx.cue("freeze", d * 0.5);
    const gap = Math.min(
      loud ? beatMs(profile.sound.bpm) : 260,
      (freeze - 120) / Math.max(1, layout.count),
    );
    const fill = invert ? c.paper : c.ink;
    const drawn = drawText(layout, { x: 540, y, fill }, (i, n) => {
      const u = loud ? prog(t + 1, i * gap, 90) : prog(t, i * gap, 240);
      const accent = i === n - 1 ? c.accent : undefined;
      return loud
        ? {
            opacity: u > 0 ? 1 : 0,
            scale: 1 + (1 - outCubic(u)) * 0.34,
            fill: accent && !invert ? accent : accent ? c.support : undefined,
          }
        : { opacity: u, dy: (1 - outCubic(u)) * 30, fill: accent };
    });
    const under = outCubic(prog(t, layout.count * gap, 260));
    const svg =
      (invert ? `<rect width="${W}" height="${H}" fill="${c.ink}"/>` : "") +
      `<rect x="${(540 - layout.width / 2).toFixed(1)}" y="${(y + layout.height + (loud ? 70 : 30)).toFixed(1)}" width="${(layout.width * under).toFixed(1)}" height="${loud ? 18 : 6}" fill="${c.accent}"/>` +
      drawn.svg;
    return { svg, boxes: [drawn.box] };
  },
  "compare-split@1"(
    ctx,
    p: {
      text: string;
      left: { label: string; glyph: FilmGlyph };
      right: { label: string; glyph: FilmGlyph };
    },
  ) {
    const { t, c } = ctx;
    const head = headline(ctx, p.text);
    const slide = outCubic(prog(t, 0, 320));
    const at = ctx.cue("swap", 900);
    const bump = (start: number) => {
      const u = prog(t, start, 340);
      return u > 0 && u < 1 ? 1 + Math.sin(u * Math.PI) * 0.2 : 1;
    };
    const y = 1090;
    let svg = `<rect x="${(1080 - 540 * slide).toFixed(1)}" y="740" width="540" height="${H - 740}" fill="${c.support}"/>`;
    svg += placed(p.left.glyph, c, 270, y, pop(ctx, 140) * 1.5 * bump(at));
    svg += placed(p.right.glyph, c, 810, y, pop(ctx, 300) * 1.5 * bump(at + 330));
    const a = label(ctx, p.left.label, 270, y + 200, 430, prog(t, 320, 220));
    const b = label(ctx, p.right.label, 810, y + 200, 430, prog(t, 480, 220));
    return { svg: svg + a.svg + b.svg + head.svg, boxes: [...head.boxes, ...a.boxes, ...b.boxes] };
  },
  "route-steps@1"(ctx, p: { text: string; steps: string[] }) {
    const { t, c, d } = ctx;
    const head = headline(ctx, p.text);
    const nodes =
      p.steps.length === 2
        ? [
            [270, 900],
            [810, 1290],
          ]
        : [
            [250, 850],
            [830, 1085],
            [250, 1320],
          ];
    const times = nodes.map((_, i) => partAppearMs(d, i));
    let path = "";
    for (let i = 0; i < nodes.length - 1; i++) {
      const u = inOut(prog(t, times[i], times[i + 1] - times[i]));
      if (u <= 0) break;
      const [x1, y1] = nodes[i];
      const [x2, y2] = nodes[i + 1];
      path += `M${x1} ${y1}L${(x1 + (x2 - x1) * u).toFixed(1)} ${(y1 + (y2 - y1) * u).toFixed(1)}`;
    }
    let svg = path
      ? `<path d="${path}" stroke="${c.ink}" stroke-width="10" stroke-linecap="round" stroke-dasharray="2 26" fill="none"/>`
      : "";
    const boxes = [...head.boxes];
    nodes.forEach(([x, y], i) => {
      const s = pop(ctx, times[i]);
      if (s <= 0) return;
      const end = i === nodes.length - 1;
      svg += `<circle cx="${x}" cy="${y}" r="${(54 * s).toFixed(1)}" fill="${end ? c.accent : c.paper}" stroke="${c.ink}" stroke-width="8"/><circle cx="${x}" cy="${y}" r="${(16 * s).toFixed(1)}" fill="${end ? c.paper : c.accent}"/>`;
      if (end) svg += ring(x, y, 84, prog(t, times[i] + 150, 400), c.accent, 6);
      const leftSide = x < 540;
      const text = label(
        ctx,
        p.steps[i],
        leftSide ? x + 96 : x - 96,
        y - 30,
        470,
        prog(t, times[i] + 120, 220),
        leftSide ? "left" : "right",
      );
      svg += text.svg;
      boxes.push(...text.boxes);
    });
    return { svg: svg + head.svg, boxes };
  },
};

function backdrop(profile: FilmProfile, c: Inks, time: number) {
  const drift = Math.sin(time / 2600) * 14;
  const base = `<rect width="${W}" height="${H}" fill="${c.paper}"/>`;
  switch (profile.backdrop) {
    case "plain":
      return (
        base +
        `<circle cx="${540 + drift}" cy="${1130 - drift / 2}" r="470" fill="${c.support}" opacity=".55"/>`
      );
    case "paper":
      return (
        base +
        `<path d="M0 ${760 + drift}L1080 ${700 - drift}V1640L0 1700Z" fill="${c.support}" opacity=".5"/><path d="M90 ${1500 - drift}L420 1440L360 1700L60 1680Z" fill="${c.accent}" opacity=".16"/>`
      );
    case "negative":
      return base + `<rect x="96" y="716" width="${180 + drift}" height="6" fill="${c.ink}"/>`;
    case "blocks":
      return (
        base + `<path d="M0 ${1320 + drift}L1080 ${1120 - drift}V${H}H0Z" fill="${c.support}"/>`
      );
    case "editorial":
      return (
        base +
        `<rect x="96" y="250" width="888" height="4" fill="${c.ink}"/><rect x="96" y="716" width="888" height="2" fill="${c.ink}" opacity=".5"/><rect x="96" y="1560" width="888" height="4" fill="${c.ink}"/>`
      );
    case "grid": {
      let lines = "";
      for (let i = 1; i < 9; i++) lines += `M${i * 120} 740V1560`;
      for (let i = 0; i < 8; i++) lines += `M96 ${740 + i * 117}H984`;
      return base + `<path d="${lines}" stroke="${c.support}" stroke-width="3" fill="none"/>`;
    }
    case "route":
      return (
        base +
        `<rect x="60" y="${740 + drift / 2}" width="960" height="840" rx="72" fill="${c.support}" opacity=".6"/>`
      );
  }
}

/** One frame as a self-contained SVG. No remote references, fonts or scripts. */
export function frameSvg(
  film: FilmManifest,
  profile: FilmProfile,
  sceneIndex: number,
  timeMs: number,
): Out {
  const scene = film.scenes[sceneIndex];
  const c = film.brandSnapshot.palette;
  const t = timeMs - scene.startMs;
  const ctx: Ctx = {
    film,
    scene,
    index: sceneIndex,
    t,
    d: scene.endMs - scene.startMs,
    profile,
    c,
    cue: (action, fallback) => {
      const cue = scene.motionCues.find((item) => item.action === action);
      return cue ? cue.timeMs - scene.startMs : fallback;
    },
  };
  const draw = components[scene.component];
  if (!draw) throw new Error(`unknown_component ${scene.component}`);
  const out = draw(ctx, scene.params);
  const fade = profile.cut === "soft" && sceneIndex > 0 ? prog(t, 0, 130) : 1;
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${backdrop(profile, c, timeMs)}<g${fade < 1 ? ` opacity="${fade.toFixed(3)}"` : ""}>${out.svg}</g></svg>`,
    boxes: out.boxes,
  };
}
export function outOfBounds(boxes: Box[]) {
  return boxes.filter(
    (box) =>
      box.x < SAFE.x ||
      box.y < SAFE.y ||
      box.x + box.w > SAFE.x + SAFE.w ||
      box.y + box.h > SAFE.y + SAFE.h,
  ).length;
}
