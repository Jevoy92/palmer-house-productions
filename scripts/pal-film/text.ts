import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import opentype from "opentype.js";
import { filmFonts, type FilmFontId } from "../../src/lib/pal-film/contract.ts";

export class FilmError extends Error {
  code: string;
  transient: boolean;
  constructor(code: string, message = code, transient = false) {
    super(message);
    this.code = code;
    this.transient = transient;
  }
}
type Font = ReturnType<typeof opentype.parse>;
const fonts = new Map<string, Font>();
export function fontPath(id: FilmFontId) {
  return fileURLToPath(new URL(`./assets/fonts/${filmFonts[id]}`, import.meta.url));
}
function font(id: FilmFontId) {
  let value = fonts.get(id);
  if (!value) {
    const bytes = readFileSync(fontPath(id));
    value = opentype.parse(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    );
    fonts.set(id, value);
  }
  return value;
}
const paths = new Map<string, string>();
function wordPath(id: FilmFontId, word: string, size: number) {
  const key = `${id}|${size}|${word}`;
  let d = paths.get(key);
  if (d === undefined) {
    d = font(id).getPath(word, 0, 0, size).toPathData(1);
    paths.set(key, d);
  }
  return d;
}

export type TextLayout = {
  font: FilmFontId;
  size: number;
  step: number;
  ascent: number;
  width: number;
  height: number;
  lines: { width: number; words: { text: string; x: number; width: number; index: number }[] }[];
  count: number;
};
const layouts = new Map<string, TextLayout>();
/** Wrap and fit words inside a box, shrinking type until it fits. Fails rather than clip. */
export function fitText(
  id: FilmFontId,
  raw: string,
  box: {
    maxW: number;
    maxH: number;
    size: number;
    min: number;
    upper?: boolean;
    lineHeight?: number;
  },
): TextLayout {
  const key = JSON.stringify([id, raw, box]);
  const cached = layouts.get(key);
  if (cached) return cached;
  const f = font(id);
  const text = box.upper ? raw.toUpperCase() : raw;
  const words = text.split(/\s+/).filter(Boolean);
  for (let size = box.size; size >= box.min; size = Math.floor(size * 0.94)) {
    const space = f.getAdvanceWidth(" ", size);
    const lines: TextLayout["lines"] = [];
    let line: TextLayout["lines"][number] = { width: 0, words: [] };
    let fits = true;
    words.forEach((word, index) => {
      const width = f.getAdvanceWidth(word, size);
      if (width > box.maxW) fits = false;
      const x = line.words.length ? line.width + space : 0;
      if (line.words.length && x + width > box.maxW) {
        lines.push(line);
        line = { width, words: [{ text: word, x: 0, width, index }] };
      } else {
        line.words.push({ text: word, x, width, index });
        line.width = x + width;
      }
    });
    lines.push(line);
    const step = size * (box.lineHeight ?? 1.14);
    const height = step * lines.length;
    if (fits && height <= box.maxH) {
      const layout = {
        font: id,
        size,
        step,
        ascent: (f.ascender / f.unitsPerEm) * size,
        width: Math.max(...lines.map((item) => item.width)),
        height,
        lines,
        count: words.length,
      };
      layouts.set(key, layout);
      return layout;
    }
  }
  throw new FilmError("clipped_text", `“${raw}” cannot be set readably in its space.`);
}

export type Box = { x: number; y: number; w: number; h: number };
type WordFx = { opacity?: number; dy?: number; scale?: number; fill?: string };
/** Draw a fitted block as vector outlines. Returns its occupied box for bounds checks. */
export function drawText(
  layout: TextLayout,
  at: { x: number; y: number; align?: "center" | "left" | "right"; fill: string; opacity?: number },
  fx?: (index: number, count: number) => WordFx,
): { svg: string; box: Box } {
  let svg = "";
  const align = at.align ?? "center";
  layout.lines.forEach((line, row) => {
    const left =
      align === "center" ? at.x - line.width / 2 : align === "right" ? at.x - line.width : at.x;
    const base = at.y + layout.ascent + row * layout.step;
    for (const word of line.words) {
      const effect = fx?.(word.index, layout.count) ?? {};
      const opacity = (effect.opacity ?? 1) * (at.opacity ?? 1);
      if (opacity <= 0.004) continue;
      const scale = effect.scale ?? 1;
      const cx = left + word.x + word.width / 2;
      const cy = base - layout.size * 0.32;
      const move =
        scale === 1
          ? `translate(${(left + word.x).toFixed(1)} ${(base + (effect.dy ?? 0)).toFixed(1)})`
          : `translate(${cx.toFixed(1)} ${(cy + (effect.dy ?? 0)).toFixed(1)}) scale(${scale.toFixed(3)}) translate(${(-word.width / 2).toFixed(1)} ${(layout.size * 0.32).toFixed(1)})`;
      svg += `<path transform="${move}" d="${wordPath(layout.font, word.text, layout.size)}" fill="${effect.fill ?? at.fill}"${opacity < 1 ? ` opacity="${opacity.toFixed(3)}"` : ""}/>`;
    }
  });
  const x =
    align === "center" ? at.x - layout.width / 2 : align === "right" ? at.x - layout.width : at.x;
  return { svg, box: { x, y: at.y, w: layout.width, h: layout.height } };
}
