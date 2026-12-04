import { addDays, format, isValid } from 'date-fns';

/** The days as the reader names them, in getDay() order. */
export const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

/** A plan as the reader gives it: what's saved, and what it says about the date. */
export interface ReadPlan {
  title: string;
  date: string;
  startTime?: string | null;
  endTime?: string | null;
  location?: string | null;
  notes?: string | null;
  /** The day name printed beside it ("THU"), if any. */
  weekday?: string | null;
  /** The source prints this exact date. False for a weekly schedule of day names only. */
  dateShown?: boolean | null;
}

const weekdayOf = (raw: unknown): number | undefined => {
  if (typeof raw !== 'string') return undefined;
  const i = WEEKDAYS.indexOf(raw.trim().slice(0, 3).toUpperCase() as Weekday);
  return i < 0 ? undefined : i;
};

/**
 * The dates of plans read off a weekly schedule, worked out here rather than
 * trusted from the reader. A poster of day names ("THU 5:30PM-7PM") has no
 * dates, and the reader's own date math put Thursday's class on a Monday and
 * Friday's on a Tuesday (Galaxy Grappling, 2026-12-04), differently each run.
 *
 * A plan with a printed day and no printed date goes on that day's next
 * occurrence, today included. If the reader gave the same day several weeks
 * (two Fridays), the first goes on the next Friday, the second on the one
 * after, and so on; plans the reader put on the same date stay together (two
 * classes on one Friday). A plan whose date is printed keeps it. Anything
 * without a day name is left as read.
 */
export function placePlansByWeekday<T extends ReadPlan>(plans: T[], today: Date = new Date()): T[] {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  // Per weekday, the reader's distinct dates in order: each one is a week.
  const weeks = new Map<number, string[]>();
  for (const p of plans) {
    const day = weekdayOf(p.weekday);
    if (day === undefined || p.dateShown === true) continue;
    const list = weeks.get(day) ?? [];
    const key = typeof p.date === 'string' ? p.date : '';
    if (!list.includes(key)) list.push(key);
    weeks.set(day, list);
  }
  for (const list of weeks.values()) list.sort();
  return plans.map(p => {
    const day = weekdayOf(p.weekday);
    if (day === undefined || p.dateShown === true) return p;
    const week = weeks.get(day)!.indexOf(typeof p.date === 'string' ? p.date : '');
    const first = addDays(start, (day - start.getDay() + 7) % 7);
    const date = addDays(first, 7 * Math.max(0, week));
    return isValid(date) ? { ...p, date: format(date, 'yyyy-MM-dd') } : p;
  });
}

/** A read plan cut to what a calendar plan saves: the reader's day hints dropped, blanks as undefined. */
export function planToSave(p: ReadPlan): { title: string; date: string; startTime?: string; endTime?: string; location?: string; notes?: string } {
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v : undefined);
  return {
    title: typeof p.title === 'string' ? p.title : '',
    date: typeof p.date === 'string' ? p.date : '',
    startTime: text(p.startTime), endTime: text(p.endTime), location: text(p.location), notes: text(p.notes),
  };
}
