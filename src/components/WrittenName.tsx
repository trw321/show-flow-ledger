import { useState } from 'react';

/**
 * "Show Flow" in one-line handwriting, drawn as the app starts, like a second
 * filament (owner, 2026-12-22: "maybe small, maybe an animated written
 * overlay"). Each stroke is a pen line, so it needs no font to load first.
 * `weight` is about how long a stroke takes to write.
 */
const STROKES: { d: string; weight: number }[] = [
  // S
  { d: 'M31 19 C27 10 12 11 12 22 C12 33 31 34 31 47 C31 60 13 63 7 52', weight: 80 },
  // how
  { d: 'M37 58 C47 49 55 28 52 16 C50 8 43 14 43 28 L42 60 C44 48 51 38 57 40 C62 42 58 54 61 58 C64 62 69 56 72 50 C75 42 82 38 86 41 C92 46 89 60 80 60 C71 60 70 48 76 43 C82 40 86 48 99 41 C97 50 97 60 103 60 C110 60 113 50 114 41 C112 52 113 60 119 60 C126 60 130 50 129 41 C130 46 134 46 138 43', weight: 260 },
  // F: stem, top, bar
  { d: 'M170 17 C166 34 164 51 157 58 C153 62 147 60 148 55', weight: 48 },
  { d: 'M152 20 C162 12 175 19 188 13', weight: 36 },
  { d: 'M157 38 C164 36 171 37 177 35', weight: 20 },
  // low
  { d: 'M180 57 C192 47 200 25 196 15 C193 9 187 18 187 32 C187 46 186 60 193 60 C198 60 202 55 204 50 C207 42 214 38 218 41 C224 46 221 60 212 60 C203 60 202 48 208 43 C214 40 218 48 231 41 C229 50 229 60 235 60 C242 60 245 50 246 41 C244 52 245 60 251 60 C258 60 262 50 261 41 C262 46 267 45 272 41', weight: 250 },
];
const TOTAL = STROKES.reduce((n, s) => n + s.weight, 0);

/** How much of each stroke is on the page, 0 to 1, once `written` (0 to 1) of the name is. */
export function strokesWritten(written: number): number[] {
  let before = 0;
  return STROKES.map(({ weight }) => {
    const part = (written * TOTAL - before) / weight;
    before += weight;
    return Math.min(1, Math.max(0, part));
  });
}

export default function WrittenName({ written, colour, width = 150 }: { written: number; colour: string; width?: number }) {
  const [still] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
  const parts = strokesWritten(still ? 1 : written);
  return (
    <svg viewBox="0 0 290 72" width={width} fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" data-testid="written-name" className="overflow-visible">
      {STROKES.map(({ d }, i) => parts[i] > 0 && (
        // The glow is a wide faint line under the pen line: cheaper than a filter.
        <g key={d} transform={i > 1 ? 'translate(10 0)' : undefined} strokeDasharray="1 1" strokeDashoffset={1 - parts[i]}>
          <path d={d} pathLength={1} stroke={colour} strokeWidth="11" opacity="0.28" />
          <path d={d} pathLength={1} stroke="hsl(var(--foreground))" strokeWidth="3.6" />
        </g>
      ))}
    </svg>
  );
}
