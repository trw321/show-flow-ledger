import { addDays, format, isValid, parseISO } from 'date-fns';
import type { Employer, Job } from './store';
import type { ClaimStub } from './unemployment';
import { AUTO_MATCH_THRESHOLD, nameSimilarity, resolveEmployer } from './employerMatch';

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

const sameEmployer = (a: string | undefined, b: string | undefined) =>
  !!a && !!b && (a.trim().toLowerCase() === b.trim().toLowerCase() || nameSimilarity(a, b) >= AUTO_MATCH_THRESHOLD);

/** The days a stub covers on the calendar: the days it lists, else its pay period. */
function stubDays(stub: ClaimStub): string[] {
  if (stub.days?.length) return stub.days.map(d => d.date).filter(d => ISO_DAY.test(d));
  if (!ISO_DAY.test(stub.start ?? '') || !ISO_DAY.test(stub.end ?? '') || !isValid(parseISO(stub.start))) return [];
  const all: string[] = [];
  for (let d = stub.start; d <= stub.end && all.length <= 31; d = format(addDays(parseISO(d), 1), 'yyyy-MM-dd')) all.push(d);
  return all;
}

/**
 * Past pay stubs to draw on the calendar, by day. Each stub shows once:
 *
 * - One whose employer has a shift in its dates is already on the calendar
 *   as that shift, and a bulk stub over a month long would cover the month,
 *   so neither is drawn.
 * - The same stub saved twice (once under the employer and once under its
 *   payroll company, or with a longer period typed the second time) is the
 *   same pay over the same days: drawn once, the one with a photo first.
 * - Two stubs from one employer whose periods overlap don't stack on the
 *   days they share: the first keeps those days.
 *
 * Marks only: nothing here adds to the calendar's pay or changes a stub.
 */
export function calendarStubsByDate(stubs: ClaimStub[], jobs: Job[]): Map<string, ClaimStub[]> {
  const out = new Map<string, ClaimStub[]>();
  const span = (s: ClaimStub) => (s.end ?? '').localeCompare(s.start ?? '');
  const ordered = [...stubs].sort((a, b) =>
    Number(!!b.photo) - Number(!!a.photo)
    || Number(!!b.days?.length) - Number(!!a.days?.length)
    || span(a) - span(b)
    || (a.start ?? '').localeCompare(b.start ?? ''));
  const drawn: ClaimStub[] = [];
  for (const stub of ordered) {
    const days = stubDays(stub);
    if (days.length === 0 || days.length > 31) continue;
    const onCalendar = jobs.some(j => j.status !== 'cancelled' && j.date >= stub.start && j.date <= stub.end && sameEmployer(j.client, stub.employer))
      // Linked to shifts you picked: it's on those shift cards (claimStubsByShift).
      || !!stub.shiftIds?.some(id => jobs.some(j => j.id === id && j.status !== 'cancelled'));
    if (onCalendar) continue;
    const repeat = drawn.some(o => Math.abs((o.gross ?? NaN) - (stub.gross ?? NaN)) < 0.01 && o.start <= stub.end && stub.start <= o.end);
    if (repeat) continue;
    let placed = false;
    for (const d of days) {
      const here = out.get(d) ?? [];
      if (here.some(o => sameEmployer(o.employer, stub.employer))) continue;
      out.set(d, [...here, stub]);
      placed = true;
    }
    if (placed) drawn.push(stub);
  }
  return out;
}

/**
 * The claim pay stub on each calendar shift it paid, so the shift card can
 * show it (owner, 2026-12-06: "the pay stubs still need to be linked or
 * matched to a shift card"). The shifts picked for a stub are certain and
 * come first; a stub with none picked has its employer's shifts in its pay
 * period, as the claim counts them. A bulk stub over a month long marks no
 * shift. Marks only: nothing here changes pay.
 */
export function claimStubsByShift(stubs: ClaimStub[], jobs: Job[], employers: Employer[] = []): Map<string, ClaimStub> {
  const out = new Map<string, ClaimStub>();
  const live = new Set(jobs.filter(j => j.status !== 'cancelled').map(j => j.id));
  for (const stub of stubs) for (const id of stub.shiftIds ?? []) if (live.has(id) && !out.has(id)) out.set(id, stub);
  const isTheirs = (j: Job, name: string) => sameEmployer(j.client, name)
    || sameEmployer(resolveEmployer(j.client, employers)?.name, name)
    || sameEmployer(j.payrollCompany ?? resolveEmployer(j.client, employers)?.payrollCompany, name);
  for (const stub of stubs) {
    if (stub.shiftIds?.length || stub.noShifts) continue;
    const days = stubDays(stub);
    if (days.length === 0 || days.length > 31) continue;
    for (const j of jobs) {
      if (j.status === 'cancelled' || out.has(j.id) || j.date < stub.start || j.date > stub.end) continue;
      if (isTheirs(j, stub.employer)) out.set(j.id, stub);
    }
  }
  return out;
}
