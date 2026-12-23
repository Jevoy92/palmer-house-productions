import type { FilmGlyph } from "../../src/lib/pal-film/contract.ts";

export type Inks = { paper: string; ink: string; accent: string; support: string };
/**
 * Original flat illustrations in a 200 x 200 box centred on the origin.
 * Simple, recognisable shapes. No text, logos or likenesses.
 */
export function glyph(name: FilmGlyph, c: Inks): string {
  const s = `stroke="${c.ink}" stroke-width="8" stroke-linejoin="round" stroke-linecap="round"`;
  switch (name) {
    case "cup":
      return `<path d="M-62-52H62L46 88H-46Z" fill="${c.accent}" ${s}/><rect x="-74" y="-78" width="148" height="30" rx="12" fill="${c.paper}" ${s}/><path d="M-40 6H40" ${s} fill="none" opacity=".35"/>`;
    case "lid":
      return `<rect x="-88" y="-10" width="176" height="44" rx="20" fill="${c.accent}" ${s}/><rect x="-26" y="-42" width="52" height="34" rx="12" fill="${c.paper}" ${s}/>`;
    case "bowl":
      return `<path d="M-92-22H92A92 92 0 0 1-92-22Z" fill="${c.support}" ${s}/><rect x="-36" y="68" width="72" height="16" rx="8" fill="${c.ink}"/><path d="M-66-22C-40-52 40-52 66-22Z" fill="${c.paper}" ${s}/>`;
    case "jar":
      return `<rect x="-58" y="-52" width="116" height="140" rx="26" fill="${c.support}" ${s}/><rect x="-66" y="-88" width="132" height="40" rx="12" fill="${c.accent}" ${s}/><path d="M-30 8H30M-30 40H12" ${s} fill="none" opacity=".4"/>`;
    case "grain":
      return [
        [-52, -30, 20],
        [0, -52, 24],
        [50, -24, 20],
        [-66, 26, 22],
        [-12, 6, 26],
        [42, 34, 24],
        [-22, 62, 20],
        [70, -68, 14],
      ]
        .map(
          ([x, y, r], i) =>
            `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${r * 0.72}" transform="rotate(${i * 37} ${x} ${y})" fill="${i % 3 ? c.accent : c.ink}"/>`,
        )
        .join("");
    case "box":
      return `<rect x="-84" y="-48" width="168" height="130" rx="10" fill="${c.accent}" ${s}/><path d="M-84-48L-60-88H60L84-48" fill="${c.support}" ${s}/><rect x="-16" y="-48" width="32" height="46" fill="${c.paper}" ${s}/>`;
    case "bag":
      return `<path d="M-66-40H66L78 88H-78Z" fill="${c.accent}" ${s}/><path d="M-34-40V-58A34 34 0 0 1 34-58V-40" fill="none" ${s}/><circle cx="-34" cy="-14" r="8" fill="${c.ink}"/><circle cx="34" cy="-14" r="8" fill="${c.ink}"/>`;
    case "door":
      return `<rect x="-78" y="-92" width="156" height="184" rx="8" fill="${c.support}" ${s}/><rect x="-54" y="-70" width="108" height="162" rx="6" fill="${c.accent}" ${s}/><circle cx="30" cy="16" r="10" fill="${c.paper}" ${s}/>`;
    case "clock":
      return `<circle r="86" fill="${c.paper}" ${s}/><path d="M0-52V0L38 22" fill="none" ${s}/><circle r="10" fill="${c.accent}"/>`;
    case "calendar":
      return `<rect x="-82" y="-70" width="164" height="150" rx="16" fill="${c.paper}" ${s}/><path d="M-82-26H82V-54A16 16 0 0 0 66-70H-66A16 16 0 0 0-82-54Z" fill="${c.accent}" ${s}/><circle cx="-36" cy="16" r="10" fill="${c.ink}"/><circle cx="0" cy="16" r="10" fill="${c.ink}"/><circle cx="36" cy="16" r="10" fill="${c.accent}"/><circle cx="-36" cy="50" r="10" fill="${c.ink}"/>`;
    case "phone":
      return `<rect x="-52" y="-92" width="104" height="184" rx="20" fill="${c.ink}"/><rect x="-40" y="-70" width="80" height="130" rx="8" fill="${c.support}"/><circle cy="76" r="7" fill="${c.paper}"/>`;
    case "document":
      return `<path d="M-64-90H28L64-54V90H-64Z" fill="${c.paper}" ${s}/><path d="M28-90V-54H64" fill="${c.support}" ${s}/><path d="M-36-20H36M-36 14H36M-36 48H8" fill="none" ${s}/>`;
    case "tag":
      return `<path d="M-84 0L-30-62H84V62H-30Z" fill="${c.accent}" ${s}/><circle cx="-34" r="14" fill="${c.paper}" ${s}/>`;
    case "leaf":
      return `<path d="M-70 70C-80-30 0-90 80-80C90 0 30 80-70 70Z" fill="${c.accent}" ${s}/><path d="M-70 70L40-40" fill="none" ${s}/>`;
    case "tool":
      return `<path d="M30-88A52 52 0 1 0 88-30L58-40L40-58Z" fill="${c.support}" ${s}/><path d="M22-22L-70 70" fill="none" stroke="${c.ink}" stroke-width="34" stroke-linecap="round"/><path d="M22-22L-70 70" fill="none" stroke="${c.accent}" stroke-width="18" stroke-linecap="round"/>`;
    case "key":
      return `<circle cx="-40" cy="-30" r="44" fill="${c.accent}" ${s}/><circle cx="-40" cy="-30" r="14" fill="${c.paper}" ${s}/><path d="M-8 2L70 80M44 54L66 32M22 32L40 14" fill="none" ${s}/>`;
    case "heart":
      return `<path d="M0 78C-110 6-84-84-34-84C-12-84 0-66 0-54C0-66 12-84 34-84C84-84 110 6 0 78Z" fill="${c.accent}" ${s}/>`;
    case "tile":
    default:
      return `<rect x="-80" y="-80" width="160" height="160" rx="36" fill="${c.accent}" ${s}/><circle r="26" fill="${c.paper}"/>`;
  }
}
export function placed(
  name: FilmGlyph,
  c: Inks,
  x: number,
  y: number,
  scale: number,
  rotate = 0,
  opacity = 1,
) {
  if (opacity <= 0.004 || scale <= 0.004) return "";
  return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${rotate.toFixed(2)}) scale(${scale.toFixed(3)})"${opacity < 1 ? ` opacity="${opacity.toFixed(3)}"` : ""}>${glyph(name, c)}</g>`;
}
