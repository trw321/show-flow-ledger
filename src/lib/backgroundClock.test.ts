import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COMPUTER_TICK_MS, PHONE_TICK_MS, backgroundTickMs, onBackgroundTick } from './backgroundClock';

const pointer = (fine: boolean | 'broken') => {
  window.matchMedia = ((q: string) => {
    if (fine === 'broken') throw new Error('no matchMedia here');
    return { matches: q === '(pointer: fine)' && fine, media: q, addEventListener() {}, removeEventListener() {} };
  }) as unknown as typeof window.matchMedia;
};

describe('the background clock (desktop slowness, 2026-12-06)', () => {
  let frames = 0;
  beforeEach(() => {
    vi.useFakeTimers();
    frames = 0;
    window.requestAnimationFrame = (cb: FrameRequestCallback) => { frames++; return setTimeout(() => cb(performance.now()), 16) as unknown as number; };
    pointer(true);
  });
  afterEach(() => {
    // Let the clock wind down (nothing is listening by now), so the next test starts it afresh.
    vi.runAllTimers();
    vi.useRealTimers();
  });

  it('ticks 10 times a second on a computer, 20 on a phone, and 20 when it cannot tell', () => {
    expect(backgroundTickMs()).toBe(COMPUTER_TICK_MS);
    pointer(false);
    expect(backgroundTickMs()).toBe(PHONE_TICK_MS);
    pointer('broken');
    expect(backgroundTickMs()).toBe(PHONE_TICK_MS);
  });

  it('moves the stars and the lamp in the same frame, one frame a tick', () => {
    const stars: number[] = [];
    const lamp: number[] = [];
    const offStars = onBackgroundTick(now => stars.push(now));
    const offLamp = onBackgroundTick(now => lamp.push(now));
    vi.advanceTimersByTime(1000);
    // About 10 in a second (each tick waits 100 ms, then for its frame).
    expect(stars.length).toBeGreaterThanOrEqual(8);
    expect(stars.length).toBeLessThanOrEqual(10);
    expect(lamp).toEqual(stars);
    expect(frames).toBe(stars.length);
    offStars();
    offLamp();
  });

  it('stops asking for frames once nothing is listening', () => {
    const off = onBackgroundTick(() => {});
    vi.advanceTimersByTime(500);
    off();
    vi.advanceTimersByTime(500);
    const after = frames;
    vi.advanceTimersByTime(2000);
    expect(frames).toBe(after);
    // And starts again for the next one.
    const seen: number[] = [];
    const again = onBackgroundTick(now => seen.push(now));
    vi.advanceTimersByTime(300);
    expect(seen.length).toBeGreaterThan(0);
    again();
  });

  it('keeps going when one piece of the background breaks', () => {
    const seen: number[] = [];
    const offBroken = onBackgroundTick(() => { throw new Error('broken'); });
    const off = onBackgroundTick(now => seen.push(now));
    vi.advanceTimersByTime(600);
    expect(seen.length).toBeGreaterThanOrEqual(4);
    offBroken();
    off();
  });

  it('lets one piece stop from inside its own tick without skipping the others', () => {
    const seen: string[] = [];
    const offA = onBackgroundTick(() => { seen.push('a'); offA(); });
    const offB = onBackgroundTick(() => seen.push('b'));
    vi.advanceTimersByTime(300);
    expect(seen.filter(x => x === 'a')).toEqual(['a']);
    expect(seen.filter(x => x === 'b').length).toBeGreaterThanOrEqual(2);
    offB();
  });
});
