/**
 * A past pay stub on the month grid is a bank of fog behind its days, with the
 * dates and project titles on top of it (owner, 2026-12-22: "more foggy, cloud
 * like, that the other project title can go on top of").
 */

/**
 * Uneven puffs across the days, wider than a day so they run together, each
 * fading to nothing so the bank has no edge. White mist over the employer's
 * colour makes it fog rather than a stain. `faded(a)` is that colour at a strength.
 */
export function cloudBackground(days: number, faded: (alpha: number) => string): string {
  const col = 100 / days;
  const mist = (a: number) => `hsl(210 40% 96% / ${a.toFixed(3)})`;
  const puff = (x: number, y: number, w: number, h: number, ink: (a: number) => string, a: number) =>
    `radial-gradient(ellipse ${w.toFixed(1)}% ${h}% at ${x.toFixed(1)}% ${y}%, ${ink(a)}, ${ink(a * 0.6)} 40%, ${ink(a * 0.18)} 72%, transparent 100%)`;
  const white: string[] = [];
  const colour: string[] = [];
  for (let i = 0; i < days; i++) {
    // Kept in from the ends, so the first and last puffs fade out instead of being cut.
    const at = (f: number) => Math.min(100 - col * 0.5, Math.max(col * 0.5, (i + f) * col));
    const up = i % 2 === 0;
    white.push(puff(at(0.3), up ? 36 : 48, col * 0.5, up ? 34 : 28, mist, 0.17));
    white.push(puff(at(0.8), up ? 52 : 38, col * 0.46, up ? 28 : 36, mist, 0.13));
    colour.push(puff(at(0.5), up ? 46 : 54, col * (i === 0 || i === days - 1 ? 0.5 : 0.95), 46, faded, 0.42));
  }
  return [...white, ...colour].join(', ');
}

/** The longest run of the stub's days with no project title on it, where its own name can be read. */
export function clearRun(from: number, to: number, titles: { from: number; to: number }[]): { from: number; to: number } | null {
  let best: { from: number; to: number } | null = null;
  let start = -1;
  for (let c = from; c <= to + 1; c++) {
    const clear = c <= to && !titles.some(t => t.from <= c && c <= t.to);
    if (clear && start < 0) start = c;
    if (!clear && start >= 0) {
      if (!best || c - 1 - start > best.to - best.from) best = { from: start, to: c - 1 };
      start = -1;
    }
  }
  return best;
}
