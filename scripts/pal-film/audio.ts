import { beatMs, type FilmManifest } from "../../src/lib/pal-film/contract.ts";
import type { FilmProfile } from "../../src/lib/pal-film/profiles.ts";

const RATE = 48000;
const TAU = Math.PI * 2;
/**
 * Original score, synthesised per film from the director's sound profile.
 * Only tonal accents and a quiet bed: nothing here imitates a physical material.
 */
export function mixAudio(film: FilmManifest, profile: FilmProfile) {
  const total = Math.round((film.render.durationMs / 1000) * RATE);
  const left = new Float32Array(total);
  const right = new Float32Array(total);
  const bed = new Float32Array(total);
  const { root, scale, brightness, bpm } = profile.sound;
  const note = (step: number, octave = 1) => root * octave * 2 ** (scale[step % scale.length] / 12);

  function pluck(
    atMs: number,
    freq: number,
    amp: number,
    decay: number,
    pan = 0,
    target?: Float32Array,
  ) {
    const start = Math.round((atMs / 1000) * RATE);
    const length = Math.min(total - start, Math.round(decay * 7 * RATE));
    const l = Math.sqrt(0.5 - pan / 2);
    const r = Math.sqrt(0.5 + pan / 2);
    for (let i = 0; i < length; i++) {
      const t = i / RATE;
      const attack = Math.min(1, t / 0.003);
      const value =
        amp *
        attack *
        (Math.sin(TAU * freq * t) * Math.exp(-t / decay) +
          brightness * 0.5 * Math.sin(TAU * freq * 2 * t) * Math.exp(-t / (decay * 0.5)) +
          brightness * 0.3 * Math.sin(TAU * freq * 4.01 * t) * Math.exp(-t / (decay * 0.22)));
      if (target) target[start + i] += value;
      else {
        left[start + i] += value * l * 1.414;
        right[start + i] += value * r * 1.414;
      }
    }
  }
  function sweep(
    atMs: number,
    from: number,
    to: number,
    amp: number,
    decay: number,
    target?: Float32Array,
  ) {
    const start = Math.round((atMs / 1000) * RATE);
    const length = Math.min(total - start, Math.round(decay * 6 * RATE));
    let phase = 0;
    for (let i = 0; i < length; i++) {
      const t = i / RATE;
      phase += (TAU * (to + (from - to) * Math.exp(-t / 0.06))) / RATE;
      const value = amp * Math.min(1, t / 0.004) * Math.sin(phase) * Math.exp(-t / decay);
      if (target) target[start + i] += value;
      else {
        left[start + i] += value;
        right[start + i] += value;
      }
    }
  }

  // Bed: quiet, flat-toned and rhythmic enough to carry pace without competing with accents.
  for (const stem of film.audio.stems) {
    const from = Math.round((stem.startMs / 1000) * RATE);
    const to = Math.round((stem.endMs / 1000) * RATE);
    const stemBed = new Float32Array(total);
    const level = { pad: 0.07, pulse: 0.05, percussion: 0.035, room: 0.035 }[profile.sound.bed];
    const tones = [root / 2, (root / 2) * 1.4983, root];
    for (let i = from; i < to; i++) {
      const t = (i - from) / RATE;
      const swell = Math.min(1, t / 0.7) * (0.82 + 0.18 * Math.sin((TAU * t * bpm) / 240));
      let value = 0;
      for (const [k, f] of tones.entries())
        value +=
          (Math.sin(TAU * f * 1.003 * t) + Math.sin(TAU * f * 0.997 * t)) * (k === 2 ? 0.4 : 0.6);
      stemBed[i] = value * level * swell;
    }
    const beat = beatMs(bpm);
    const pattern = {
      pad: [0, 0, 1, 0, 0, 0, 1, 0],
      pulse: [2, 0, 0, 0, 2, 0, 0, 0],
      percussion: [2, 0, 1, 0, 0, 1, 2, 1],
      room: [0, 0, 0, 0, 0, 0, 0, 0],
    }[profile.sound.bed];
    for (let n = 0, at = stem.startMs; at < stem.endMs - 260; n++, at += beat) {
      const hit = pattern[n % pattern.length];
      if (hit === 1) pluck(at, note(n >> 1, 2), 0.05, 0.07, 0, stemBed);
      if (hit === 2) sweep(at, 96, root / 4 < 45 ? 48 : root / 4, 0.22, 0.14, stemBed);
    }
    const fade = Math.round((stem.fadeOutMs / 1000) * RATE);
    for (let i = from; i < to; i++) bed[i] += stemBed[i] * (i > to - fade ? (to - i) / fade : 1);
  }

  let step = 0;
  for (const scene of film.scenes)
    for (const cue of scene.soundCues) {
      const at = cue.timeMs;
      switch (cue.assetRef) {
        case "sound:tick":
          pluck(at, note(step++, 2), 0.34, 0.06, step % 2 ? -0.15 : 0.15);
          break;
        case "sound:tap":
          pluck(at, note(step++), 0.42, 0.085, step % 2 ? 0.2 : -0.2);
          break;
        case "sound:pulse":
          sweep(at, 110, 52, 0.55, 0.17);
          break;
        case "sound:lift":
          [0, 130, 260].forEach((offset, i) =>
            pluck(at + offset, note(step + i, 2), 0.3, 0.2, (i - 1) * 0.25),
          );
          step += 3;
          break;
        case "sound:resolve":
          [1, 1.4983, 2, 2.52].forEach((ratio, i) =>
            pluck(at + i * 28, root * ratio, 0.26, 0.5, (i - 1.5) * 0.18),
          );
          break;
        case "sound:hush": {
          // A deliberate dropout: the bed steps back so the next image lands in space.
          const from = Math.round((at / 1000) * RATE);
          const length = Math.round(0.5 * RATE);
          const ramp = Math.round(0.06 * RATE);
          for (let i = 0; i < length && from + i < total; i++)
            bed[from + i] *=
              i < ramp ? 1 - i / ramp : i > length - ramp ? 1 - (length - i) / ramp : 0;
          break;
        }
      }
    }
  let peak = 0;
  let stereo = 0;
  let mono = 0;
  for (let i = 0; i < total; i++) {
    left[i] = Math.tanh(left[i] + bed[i]);
    right[i] = Math.tanh(right[i] + bed[i]);
    peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
    stereo += (left[i] ** 2 + right[i] ** 2) / 2;
    mono += ((left[i] + right[i]) / 2) ** 2;
  }
  const gain = peak > 0 ? 0.7 / peak : 1;
  const wav = Buffer.alloc(44 + total * 4);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + total * 4, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(2, 22);
  wav.writeUInt32LE(RATE, 24);
  wav.writeUInt32LE(RATE * 4, 28);
  wav.writeUInt16LE(4, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(total * 4, 40);
  for (let i = 0; i < total; i++) {
    wav.writeInt16LE(Math.round(left[i] * gain * 32767), 44 + i * 4);
    wav.writeInt16LE(Math.round(right[i] * gain * 32767), 46 + i * 4);
  }
  return { wav, monoRatio: stereo > 0 ? Math.sqrt(mono / stereo) : 0, silent: peak < 0.01 };
}
