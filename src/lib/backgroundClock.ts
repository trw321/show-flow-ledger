/**
 * One slow clock for the background's motion: the stars' drift and the
 * lamp's breathing. They change in the same frame, so the screen is redrawn
 * only that often.
 *
 * Each used to run on its own beat, and the haze on the screen's own 60 a
 * second, so a laptop redrew the whole page 60 times a second just to sit
 * still: about a third of a core and half of Chrome's graphics on the
 * owner's laptop, on every page (Dec 2026). Any one of them alone kept the
 * redraws going; with none of them, 0%.
 *
 * A computer (mouse or trackpad) ticks 10 times a second. A phone ticks 20,
 * as its lamp and stars already ran: phones weren't slow. Nothing ticks
 * while the page is out of sight (the browser holds the frame back).
 */

type Tick = (now: number) => void;

const subscribers = new Set<Tick>();
let running = false;

export const COMPUTER_TICK_MS = 100;
export const PHONE_TICK_MS = 50;

/** How often the background moves, in milliseconds: slower on a computer, where it costs the most. */
export function backgroundTickMs(): number {
  try {
    return window.matchMedia('(pointer: fine)').matches ? COMPUTER_TICK_MS : PHONE_TICK_MS;
  } catch {
    return PHONE_TICK_MS;
  }
}

const inFrame = (fn: (now: number) => void) => {
  if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(fn);
  else setTimeout(() => fn(performance.now()), 0);
};

function next() {
  setTimeout(() => inFrame(now => {
    for (const fn of [...subscribers]) {
      try { fn(now); } catch { /* one broken piece of background stops nothing else */ }
    }
    if (subscribers.size > 0) next();
    else running = false;
  }), backgroundTickMs());
}

/** Calls fn on every tick, in a frame, until the returned function is called. */
export function onBackgroundTick(fn: Tick): () => void {
  subscribers.add(fn);
  if (!running) {
    running = true;
    next();
  }
  return () => { subscribers.delete(fn); };
}
