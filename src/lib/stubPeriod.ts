import { differenceInCalendarDays, format, parseISO } from 'date-fns';
import { claimDay } from './unemployment';

/** A pay period longer than a week: one that would be averaged over several. */
export const multiWeek = (start: string, end: string) => {
  const days = differenceInCalendarDays(parseISO(end), parseISO(start)) + 1;
  return Number.isFinite(days) && days > 7;
};

/** "Mar 1 – Mar 14, 2026", or "Dec 28, 2025 – Jan 10, 2026" across a year. */
export function periodText(start: string, end: string) {
  return start.slice(0, 4) === end.slice(0, 4)
    ? `${format(parseISO(start), 'MMM d')} – ${claimDay(end, false)}`
    : `${claimDay(start, false)} – ${claimDay(end, false)}`;
}

export type ClaimRange = { from: string; through: string };

/**
 * Why a stub is outside the claim's dates, in words, or '' when it isn't
 * (owner, 2026-12-06: "uploads out of bounds need to be more easily known its
 * for this reason"): "Worked May 8 – May 14, 2024, before your claim's
 * Jul 1, 2025 – Sep 30, 2026."
 */
export function outsideClaim(start: string | undefined, end: string | undefined, range: ClaimRange | undefined): string {
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  if (!range || !iso.test(range.from) || !iso.test(range.through)) return '';
  const s = typeof start === 'string' && iso.test(start) ? start : undefined;
  const e = typeof end === 'string' && iso.test(end) ? end : undefined;
  const first = s ?? e, last = e ?? s;
  if (!first || !last) return '';
  const side = last < range.from ? 'before' : first > range.through ? 'after' : '';
  if (!side) return '';
  const worked = first === last ? claimDay(first, false) : periodText(first, last);
  return `Worked ${worked}, ${side} your claim's ${periodText(range.from, range.through)}. Wrong dates? Fix them (pencil).`;
}
