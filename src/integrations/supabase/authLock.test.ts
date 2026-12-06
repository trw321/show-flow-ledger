import { describe, expect, it, vi } from 'vitest';
import type { LockFunc } from '@supabase/supabase-js';
import { tabQueuedLock } from './authLock';

/** A stand-in for the browser's lock that notes how many calls asked it at once. */
function fakeBrowserLock() {
  const asked: Array<{ name: string; timeout: number }> = [];
  let inside = 0;
  let mostInside = 0;
  const lock: LockFunc = async (name, timeout, fn) => {
    asked.push({ name, timeout });
    inside++;
    mostInside = Math.max(mostInside, inside);
    try {
      return await fn();
    } finally {
      inside--;
    }
  };
  return { lock, asked, mostInside: () => mostInside };
}

function deferred<T = void>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const flush = () => new Promise(r => setTimeout(r, 0));

describe('tabQueuedLock', () => {
  it('asks the browser one call at a time, in the order they came', async () => {
    const browser = fakeBrowserLock();
    const lock = tabQueuedLock(browser.lock);
    const order: number[] = [];
    // The burst when the app opens: a dozen calls before any of them has the lock.
    const calls = Array.from({ length: 12 }, (_, i) => lock('auth', 5000, async () => {
      order.push(i);
      await flush();
      return i;
    }));
    expect(await Promise.all(calls)).toEqual(order);
    expect(order).toEqual([...Array(12).keys()]);
    expect(browser.mostInside()).toBe(1);
    expect(browser.asked.every(a => a.timeout === 5000)).toBe(true);
  });

  it('lets the ones behind a slow call wait for it instead of failing', async () => {
    vi.useFakeTimers();
    try {
      const browser = fakeBrowserLock();
      const lock = tabQueuedLock(browser.lock);
      const slowRefresh = deferred<string>();
      const first = lock('auth', 5000, () => slowRefresh.promise);
      const behind = [1, 2, 3].map(i => lock('auth', 5000, async () => `call ${i}`));
      await vi.advanceTimersByTimeAsync(20_000);
      // Still only the slow one has asked the browser: nobody behind it gave up.
      expect(browser.asked).toHaveLength(1);
      slowRefresh.resolve('refreshed');
      expect(await first).toBe('refreshed');
      expect(await Promise.all(behind)).toEqual(['call 1', 'call 2', 'call 3']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('hands a failure to its own caller and goes on to the next', async () => {
    const lock = tabQueuedLock(fakeBrowserLock().lock);
    const failing = lock('auth', 5000, async () => { throw new Error('network'); });
    const next = lock('auth', 5000, async () => 'ok');
    await expect(failing).rejects.toThrow('network');
    expect(await next).toBe('ok');
  });

  it('passes a lock the browser itself refused back to the caller, and goes on', async () => {
    let refuse = true;
    const refusing: LockFunc = async (_name, _timeout, fn) => {
      if (refuse) { refuse = false; throw new DOMException('Lock was stolen by another request', 'AbortError'); }
      return fn();
    };
    const lock = tabQueuedLock(refusing);
    await expect(lock('auth', 5000, async () => 'never')).rejects.toThrow('stolen');
    expect(await lock('auth', 5000, async () => 'ok')).toBe('ok');
  });

  it('says "not free" at once to a now-or-never call while another is in line', async () => {
    const browser = fakeBrowserLock();
    const lock = tabQueuedLock(browser.lock);
    const holder = deferred();
    const held = lock('auth', 5000, () => holder.promise);
    const tick = vi.fn(async () => 'ran');
    // The background token check: it skips this round when it sees this error.
    await expect(lock('auth', 0, tick)).rejects.toMatchObject({ isAcquireTimeout: true });
    expect(tick).not.toHaveBeenCalled();
    holder.resolve();
    await held;
    await flush();
    // With nobody in line it asks the browser, still as now-or-never.
    expect(await lock('auth', 0, tick)).toBe('ran');
    expect(browser.asked.at(-1)).toEqual({ name: 'auth', timeout: 0 });
  });

  it('keeps separate lines for separate locks', async () => {
    const lock = tabQueuedLock(fakeBrowserLock().lock);
    const holder = deferred();
    const held = lock('a', 5000, () => holder.promise);
    expect(await lock('b', 5000, async () => 'b ran')).toBe('b ran');
    holder.resolve();
    await held;
  });
});
