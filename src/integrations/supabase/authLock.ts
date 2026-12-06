import { navigatorLock, NavigatorLockAcquireTimeoutError, type LockFunc } from '@supabase/supabase-js';

/**
 * The sign-in's lock, taken by one call at a time inside this tab.
 *
 * Supabase guards the saved sign-in with a browser lock that every tab
 * shares. Each auth call queues for it on its own (and every database read is
 * one: it asks for the token first), and a call that waits more than five
 * seconds takes the lock by force. Opening the app fires a dozen of them at
 * once. If the one holding the lock is slow — a token refresh on a weak
 * signal — they all reach five seconds together and take it from one
 * another, and each one robbed fails with "Lock was stolen by another
 * request". Those were the crash reports from the claim page on 2026-12-04.
 *
 * So calls from this tab line up here first and only the one at the front asks
 * the browser. They wait as long as the one ahead takes, as Supabase's own
 * queue inside a tab already does; the five seconds and the forced take-over
 * still apply between tabs, which is what they are for.
 */
export function tabQueuedLock(crossTab: LockFunc): LockFunc {
  const lastInLine = new Map<string, Promise<void>>();

  return <R>(name: string, acquireTimeout: number, fn: () => Promise<R>): Promise<R> => {
    const ahead = lastInLine.get(name);
    // 0 means "only if it's free right now" (the background token check). A
    // call already waiting here means it isn't, and that check expects this error.
    if (acquireTimeout === 0 && ahead) {
      return Promise.reject(new NavigatorLockAcquireTimeoutError(`Lock "${name}" is in use in this tab`));
    }
    const mine = (ahead ?? Promise.resolve()).then(() => crossTab(name, acquireTimeout, fn));
    const done = mine.then(() => undefined, () => undefined);
    lastInLine.set(name, done);
    void done.then(() => {
      if (lastInLine.get(name) === done) lastInLine.delete(name);
    });
    return mine;
  };
}

/** Without Web Locks Supabase uses no lock at all; this does the same, past the line. */
const noBrowserLock: LockFunc = (_name, _timeout, fn) => fn();

export const authLock: LockFunc = tabQueuedLock(
  typeof globalThis.navigator !== 'undefined' && globalThis.navigator.locks ? navigatorLock : noBrowserLock,
);
