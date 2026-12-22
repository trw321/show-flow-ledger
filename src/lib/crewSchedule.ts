import { addDays, format, isValid, parseISO } from 'date-fns';
import type { CrewMember, CrewShift } from './store';
import { calcHours } from './hoursMatching';
import { clockMinutes } from './clock';

/** Asking your crew if they can work, and catching anyone booked twice (owner, 2026-12-22). */

export type CrewAnswer = 'asked' | 'yes' | 'no';
export const ANSWER_EMOJI: Record<CrewAnswer, string> = { asked: '⏳', yes: '✅', no: '❌' };

export function cleanCrewAnswers(raw: unknown): Record<string, CrewAnswer> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw).filter((e): e is [string, CrewAnswer] => e[1] === 'asked' || e[1] === 'yes' || e[1] === 'no'));
}

type Times = Pick<CrewShift, 'date' | 'startTime' | 'endTime'>;

/** Minutes from the start of the first shift's day, or null when its times can't be read. */
function span(s: Times, dayOffset: number): [number, number] | null {
  if (!s.startTime || !s.endTime) return null;
  const start = clockMinutes(s.startTime);
  const hours = calcHours(s.startTime, s.endTime);
  if (!Number.isFinite(start) || !(hours > 0)) return null;
  return [dayOffset * 1440 + start, dayOffset * 1440 + start + hours * 60];
}

/**
 * Two bookings one person can't do both of: their hours overlap, an overnight
 * into the next morning included. On one day with a time missing, they might,
 * so that counts too.
 */
export function shiftsClash(a: Times, b: Times): boolean {
  const da = parseISO(a.date ?? ''), db = parseISO(b.date ?? '');
  if (!isValid(da) || !isValid(db)) return false;
  const apart = Math.round((db.getTime() - da.getTime()) / 864e5);
  if (Math.abs(apart) > 1) return false;
  const sa = span(a, 0), sb = span(b, apart);
  if (!sa || !sb) return apart === 0;
  return sa[0] < sb[1] && sb[0] < sa[1];
}

/** Every booking that clashes with another of the same person's. */
export function clashingShifts(shifts: CrewShift[]): Set<string> {
  const out = new Set<string>();
  const byPerson = new Map<string, CrewShift[]>();
  for (const s of shifts) byPerson.set(s.crewId, [...(byPerson.get(s.crewId) ?? []), s]);
  for (const list of byPerson.values()) {
    list.sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
    for (let i = 0; i < list.length; i++) {
      for (let k = i + 1; k < list.length; k++) {
        if (isValid(parseISO(list[i].date)) && list[k].date > format(addDays(parseISO(list[i].date), 1), 'yyyy-MM-dd')) break;
        if (shiftsClash(list[i], list[k])) { out.add(list[i].id); out.add(list[k].id); }
      }
    }
  }
  return out;
}

/** The text asking someone to work. It never says what they're paid. */
export function askText(member: Pick<CrewMember, 'name'>, shifts: CrewShift[], jobs: { id: string; name?: string; venue?: string }[]): string {
  const lines = [...shifts].sort((a, b) => a.date.localeCompare(b.date)).map(s => {
    const job = s.jobId ? jobs.find(j => j.id === s.jobId) : undefined;
    const d = parseISO(s.date);
    const where = s.place || job?.venue;
    return [
      isValid(d) ? format(d, 'EEE MMM d') : s.date,
      s.startTime && s.endTime ? `${s.startTime} to ${s.endTime}` : s.startTime ? `${s.startTime} call` : '',
      [job?.name, where].filter(Boolean).join(' at '),
    ].filter(Boolean).join(', ');
  });
  return `Hi ${member.name.trim().split(/\s+/)[0]}, can you work ${lines.length === 1 ? 'this' : 'these'}?\n${lines.map(l => `• ${l}`).join('\n')}\nReply YES or NO${lines.length === 1 ? '' : ' for each'}. Thanks!`;
}

/** Opens Messages with the text filled in, ready for you to send. The "?&" is what both iPhone and Android take. */
export const smsLink = (phone: string, text: string) => `sms:${phone.replace(/[^\d+]/g, '')}?&body=${encodeURIComponent(text)}`;
