import { addDays, differenceInCalendarDays, format, isValid, parseISO } from 'date-fns';
import { weekEndingFor, type WeekEnd } from './unemployment';

/**
 * The things Preamp reminds you of, each of which can be turned off in
 * Settings. Unset is on: a reminder is only quiet once you've said so.
 */
export type ReminderKind = 'hours' | 'flagged' | 'latePay' | 'conferences' | 'certify';
export type Reminders = Partial<Record<ReminderKind, boolean>>;

export const REMINDER_LABELS: Record<ReminderKind, { label: string; description: string }> = {
  hours: { label: 'Log hours', description: 'A shift that has passed with no hours on it' },
  flagged: { label: 'Check later', description: 'Shifts you flagged to look at again' },
  latePay: { label: 'Late pay', description: 'Work whose pay is due or past due' },
  conferences: { label: 'Conferences', description: 'Coming up, or their new dates to look up' },
  certify: { label: 'Unemployment certification', description: 'When your next certification opens, until you do it' },
};
export const REMINDER_ORDER: ReminderKind[] = ['hours', 'flagged', 'latePay', 'conferences', 'certify'];

export const reminderOn = (reminders: Reminders | undefined, kind: ReminderKind) => reminders?.[kind] !== false;

/** Settings as stored: only true or false kept, for the kinds there are. */
export function cleanReminders(raw: unknown): Reminders {
  if (!raw || typeof raw !== 'object') return {};
  const out: Reminders = {};
  for (const kind of REMINDER_ORDER) {
    const v = (raw as Record<string, unknown>)[kind];
    if (typeof v === 'boolean') out[kind] = v;
  }
  return out;
}

/**
 * Certifying for unemployment: the state wants an update on a schedule,
 * every two weeks in most places. Kept with your synced settings: how often,
 * and when the next one comes up.
 */
export interface CertifySchedule {
  /** Days between certifications: 14 for every two weeks, 7 for every week. */
  every: 7 | 14;
  /** The day the next one comes up, YYYY-MM-DD. Its window is worked out from it (certifyWindow). */
  next: string;
  /** The due dates you've said you certified, oldest first (owner, 2026-12-07: "idk where the data is going"). */
  done?: string[];
  /** The confirmation number the state gave for one, by its day in `done` (owner, 2026-12-20). */
  codes?: Record<string, string>;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (v: unknown): v is string => typeof v === 'string' && ISO.test(v) && isValid(parseISO(v));
const iso = (d: Date) => format(d, 'yyyy-MM-dd');

export function cleanCertify(raw: unknown): CertifySchedule | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const { every, next, done, codes } = raw as Record<string, unknown>;
  if (!isDay(next)) return undefined;
  const days = Array.isArray(done) ? [...new Set(done.filter(isDay))].sort().slice(-52) : [];
  // Only for days on the record: a number with nothing to show it on is dropped.
  const kept: Record<string, string> = {};
  if (codes && typeof codes === 'object') {
    for (const day of days) {
      const code = cleanCode((codes as Record<string, unknown>)[day]);
      if (code) kept[day] = code;
    }
  }
  return { every: every === 7 ? 7 : 14, next, ...(days.length ? { done: days } : {}), ...(Object.keys(kept).length ? { codes: kept } : {}) };
}

/** A confirmation number as kept: EDD's 16 digits without their spaces or dashes, anything else as typed. */
export function cleanCode(typed: unknown): string {
  if (typeof typed !== 'string') return '';
  const bare = typed.replace(/[\s\-\u2010-\u2015]/g, '');
  return /^\d{16}$/.test(bare) ? bare : typed.trim().replace(/\s+/g, ' ').slice(0, 60);
}

/** The same number to read: in fours when it's the usual 16 digits. */
export const showCode = (code: string) => (/^\d{16}$/.test(code) ? code.replace(/(\d{4})(?=\d)/g, '$1 ') : code);

/** A heads-up when it isn't 16 digits. It can still be saved. */
export function codeNote(typed: string): string | null {
  const code = cleanCode(typed);
  if (!code || /^\d{16}$/.test(code)) return null;
  const bare = code.replace(/[\s\-\u2010-\u2015]/g, '');
  return /^\d+$/.test(bare) ? `That's ${bare.length} digit${bare.length === 1 ? '' : 's'}, not the usual 16. You can still save it.` : "That isn't just 16 digits. You can still save it.";
}

/** Keep a confirmation number with the certification it's for. Left empty, it's taken off. */
export function setCertifyCode(schedule: CertifySchedule, day: string, typed: string): CertifySchedule {
  if (!schedule.done?.includes(day)) return schedule;
  const { codes: old, ...rest } = schedule;
  const codes = { ...old };
  const code = cleanCode(typed);
  if (code) codes[day] = code;
  else delete codes[day];
  return { ...rest, ...(Object.keys(codes).length ? { codes } : {}) };
}

/** A first schedule: due the day after this week ends, every two weeks. */
export function startCertify(today: string, weekEnd: WeekEnd = 6): CertifySchedule {
  return { every: 14, next: iso(addDays(parseISO(weekEndingFor(today, weekEnd)), 1)) };
}

/**
 * The days you can certify on. It opens the day after the weeks it covers
 * end, and every two weeks it stays open for two more: EDD showed the owner
 * Dec 20, 2026 to Jan 3, 2027 for the weeks through Dec 19. Nothing is known
 * about a window for weekly states, so there the day itself is the last one.
 */
export function certifyWindow(schedule: CertifySchedule, weekEnd: WeekEnd = 6): { opens: string; closes: string } {
  const opens = addDays(parseISO(certifyPeriod(schedule, weekEnd).through), 1);
  return { opens: iso(opens), closes: schedule.every === 14 ? iso(addDays(opens, 14)) : schedule.next };
}

/**
 * Where the next certification stands. `days` counts to the opening while it
 * isn't open, then to its last day (0 on that day), then how many days late
 * it is. Preamp says so from the day before it opens.
 */
export interface CertifyStatus {
  state: 'before' | 'open' | 'late';
  days: number;
  opens: string;
  closes: string;
  remind: boolean;
}
export function certifyStatus(schedule: CertifySchedule, today: string, weekEnd: WeekEnd = 6): CertifyStatus {
  const { opens, closes } = certifyWindow(schedule, weekEnd);
  const away = (day: string) => differenceInCalendarDays(parseISO(day), parseISO(today));
  if (today < opens) return { state: 'before', days: away(opens), opens, closes, remind: away(opens) <= 1 };
  if (today <= closes) return { state: 'open', days: away(closes), opens, closes, remind: true };
  return { state: 'late', days: -away(closes), opens, closes, remind: true };
}

/**
 * Certified: the next one is a cycle on. Done late, windows that have closed
 * since are passed over, so a missed one doesn't leave it in the past. One
 * that's still open isn't: it needs certifying too.
 */
export function afterCertifying(schedule: CertifySchedule, today: string, weekEnd: WeekEnd = 6): CertifySchedule {
  // Already done for this one: a second tap changes nothing (it used to push
  // the due date two more weeks out every time).
  if (certifiedAlready(schedule, today, weekEnd)) return schedule;
  const later = (s: CertifySchedule): CertifySchedule => ({ ...s, next: iso(addDays(parseISO(s.next), s.every)) });
  let next = later(schedule);
  while (certifyWindow(next, weekEnd).closes < today) next = later(next);
  const done = [...new Set([...(schedule.done ?? []), schedule.next])].sort().slice(-52);
  return { ...next, done };
}

/**
 * Nothing to certify until the next one opens. Asking the record instead left
 * the button off for good after the first tap (found 2026-12-20).
 */
export function certifiedAlready(schedule: CertifySchedule, today: string, weekEnd: WeekEnd = 6): boolean {
  return today < certifyWindow(schedule, weekEnd).opens;
}

/** Undo the last "I certified": that due date is the next one again. Its confirmation number goes with it, the others stay. */
export function undoCertifying(schedule: CertifySchedule): CertifySchedule {
  const done = schedule.done ?? [];
  const last = done[done.length - 1];
  if (!last) return schedule;
  const rest = done.slice(0, -1);
  const codes = { ...schedule.codes };
  delete codes[last];
  return { every: schedule.every, next: last, ...(rest.length ? { done: rest } : {}), ...(Object.keys(codes).length ? { codes } : {}) };
}

/**
 * The weeks a certification due on a day covers: the `every` days ending on
 * the last full week before it. Shown, with their work, so you can check
 * them against what the state asks for.
 */
export function certifyPeriod(schedule: CertifySchedule, weekEnd: WeekEnd = 6): { from: string; through: string } {
  const dayBefore = iso(addDays(parseISO(schedule.next), -1));
  const ending = weekEndingFor(dayBefore, weekEnd);
  const through = ending === dayBefore ? ending : iso(addDays(parseISO(ending), -7));
  return { from: iso(addDays(parseISO(through), 1 - schedule.every)), through };
}

/**
 * The certification as an event for your phone's calendar: one alert at 9 AM
 * on each due date, repeating with the schedule, so the phone gives one
 * small nudge (just a buzz in silent mode) even with the app closed. Local
 * time, wherever the phone is. Added again after a change, the same UID lets
 * the calendar treat it as the same event where it can.
 */
export function certifyCalendar(schedule: CertifySchedule, stamp: Date, link: string): string {
  const utc = stamp.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Show Flow//Certify reminder//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    'UID:certify-reminder@show-flow',
    `DTSTAMP:${utc}`,
    `DTSTART:${schedule.next.replace(/-/g, '')}T090000`,
    'DURATION:PT15M',
    `RRULE:FREQ=WEEKLY;INTERVAL=${schedule.every / 7}`,
    'SUMMARY:Certify for unemployment',
    'DESCRIPTION:Your hours and pay for the weeks are in Show Flow\\, under Benefits > Unemployment claim.',
    `URL:${link}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'DESCRIPTION:Certify for unemployment',
    'TRIGGER:PT0M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.join('\r\n') + '\r\n';
}

/** "opens in 5 days", "opens tomorrow", "open, due in 14 days", "open, due today", "3 days late". */
export function certifyText({ state, days }: Pick<CertifyStatus, 'state' | 'days'>): string {
  const when = days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`;
  if (state === 'before') return `opens ${when}`;
  if (state === 'open') return `open, due ${when}`;
  return `${days} day${days === 1 ? '' : 's'} late`;
}
