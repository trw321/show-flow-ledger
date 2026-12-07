import { differenceInCalendarDays, parseISO } from 'date-fns';
import type { Employer, Job } from './store';
import type { ClaimStub } from './unemployment';
import { AUTO_MATCH_THRESHOLD, nameSimilarity, resolveEmployer } from './employerMatch';

/**
 * Tying official pay stubs to the shifts they paid (owner, 2026-12-06).
 *
 * There are three records of the same work: the job as offered (date, hours,
 * rate, payroll), the money that came in for it, and the official stub. A
 * stub is tied to shifts only by your tap, and a tie says nothing about
 * whether the money landed: "the check could have gotten lost".
 *
 * A stub's shifts are the ones worked inside its printed pay period. The
 * search is never widened to fit: a shift a few days outside means the
 * period was probably misread, and the fix is correcting the period.
 */

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (d: unknown): d is string => typeof d === 'string' && ISO_DAY.test(d) && !Number.isNaN(parseISO(d).getTime());
const norm = (s: string | undefined) => (s ?? '').trim().toLowerCase();
const same = (a: string | undefined, b: string | undefined) =>
  !!norm(a) && !!norm(b) && (norm(a) === norm(b) || nameSimilarity(a!, b!) >= AUTO_MATCH_THRESHOLD);

/** Over a month: a bulk stub (a year's total and the like), never tied shift by shift. */
const MAX_DAYS = 31;

/** The names a shift is paid under: its client, the employer it resolves to, and that employer's payroll company. */
function shiftNames(job: Job, employers: Employer[]): string[] {
  const emp = resolveEmployer(job.client, employers);
  return [job.client, emp?.name, job.payrollCompany, emp?.payrollCompany].filter((n): n is string => !!norm(n));
}

/**
 * Who has paid for whom, learned from the ties you've made: a stub's employer
 * (and payroll company) against the client of each shift it's tied to. Read
 * fresh from the ties every time, so untying one forgets it and a payroll
 * company that changes clients is followed (owner: "be aware changes may happen").
 */
export function learnedPayers(stubs: ClaimStub[], jobs: Job[]): Map<string, Set<string>> {
  const byId = new Map(jobs.map(j => [j.id, j]));
  const out = new Map<string, Set<string>>();
  for (const s of stubs) {
    for (const id of s.shiftIds ?? []) {
      const client = norm(byId.get(id)?.client);
      if (!client) continue;
      for (const payer of [s.employer, s.payrollCompany].map(norm).filter(Boolean)) {
        out.set(payer, (out.get(payer) ?? new Set()).add(client));
      }
    }
  }
  return out;
}

/** The stub is from this shift's employer: by name, by payroll company, or because you've tied that pair before. */
export function stubIsTheirs(stub: Pick<ClaimStub, 'employer' | 'payrollCompany'>, job: Job, employers: Employer[], learned?: Map<string, Set<string>>): boolean {
  const payers = [stub.employer, stub.payrollCompany].filter((n): n is string => !!norm(n));
  const names = shiftNames(job, employers);
  if (payers.some(p => names.some(n => same(p, n)))) return true;
  const client = norm(job.client);
  return !!client && payers.some(p => learned?.get(norm(p))?.has(client));
}

/** The stub's printed pay period holds this day. */
export const periodHolds = (stub: Pick<ClaimStub, 'start' | 'end'>, date: string) =>
  isDay(stub.start) && isDay(stub.end) && isDay(date) && date >= stub.start && date <= stub.end;

export interface StubToSort {
  stub: ClaimStub;
  /** Its employer's shifts in its period: offered ticked. */
  theirs: Job[];
  /** Other shifts worked in its period (another name on the calendar, a payroll company): offered unticked. */
  others: Job[];
  /** None of theirs in the period, but one just outside: the period may be misread. */
  outside?: { job: Job; days: number };
}

/**
 * Stubs not yet tied to any shift, with the shifts their printed period
 * holds. Not bulk stubs, not ones you said paid no shift, and never a shift
 * another stub is already tied to. Ones with a likely match come first.
 */
export function stubsToSort(stubs: ClaimStub[], jobs: Job[], employers: Employer[], today: string, only?: Set<string>): StubToSort[] {
  const tied = new Set(stubs.flatMap(s => s.shiftIds ?? []));
  const learned = learnedPayers(stubs, jobs);
  const worked = jobs.filter(j => j.status !== 'cancelled' && isDay(j.date) && j.date <= today && !tied.has(j.id));
  const out: StubToSort[] = [];
  for (const stub of stubs) {
    if (only && !only.has(stub.id)) continue;
    if (stub.shiftIds?.length || stub.noShifts || stub.noWeeks) continue;
    if (!isDay(stub.start) || !isDay(stub.end) || stub.end < stub.start) continue;
    if (differenceInCalendarDays(parseISO(stub.end), parseISO(stub.start)) >= MAX_DAYS) continue;
    const inPeriod = worked.filter(j => periodHolds(stub, j.date)).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
    const theirs = inPeriod.filter(j => stubIsTheirs(stub, j, employers, learned));
    const others = inPeriod.filter(j => !theirs.includes(j));
    let outside: StubToSort['outside'];
    if (theirs.length === 0) {
      const near = worked
        .filter(j => !periodHolds(stub, j.date) && stubIsTheirs(stub, j, employers, learned))
        .map(j => ({ job: j, days: j.date < stub.start ? differenceInCalendarDays(parseISO(j.date), parseISO(stub.start)) : differenceInCalendarDays(parseISO(j.date), parseISO(stub.end)) }))
        .filter(n => Math.abs(n.days) <= 7)
        .sort((a, b) => Math.abs(a.days) - Math.abs(b.days));
      outside = near[0];
    }
    out.push({ stub, theirs, others, ...(outside ? { outside } : {}) });
  }
  const rank = (s: StubToSort) => (s.theirs.length ? 0 : s.outside ? 1 : s.others.length ? 2 : 3);
  return out.sort((a, b) => rank(a) - rank(b) || b.stub.end.localeCompare(a.stub.end));
}

/** A stub tied to these shifts (or, with none, marked as paying no calendar shift). */
export function tieStub(stubs: ClaimStub[], stubId: string, shiftIds: string[]): ClaimStub[] {
  return stubs.map(s => {
    if (s.id !== stubId) return s;
    const { shiftIds: _s, noShifts: _n, ...rest } = s;
    return shiftIds.length ? { ...rest, shiftIds: [...new Set(shiftIds)] } : { ...rest, noShifts: true };
  });
}

/** Untied: back to being sorted. */
export function untieStub(stubs: ClaimStub[], stubId: string): ClaimStub[] {
  return stubs.map(s => {
    if (s.id !== stubId) return s;
    const { shiftIds: _s, noShifts: _n, ...rest } = s;
    return rest;
  });
}

/** One shift off a stub's ties; the last one off leaves it to be sorted again. */
export function untieShift(stubs: ClaimStub[], stubId: string, jobId: string): ClaimStub[] {
  return stubs.map(s => {
    if (s.id !== stubId) return s;
    const left = (s.shiftIds ?? []).filter(id => id !== jobId);
    const { shiftIds: _s, ...rest } = s;
    return left.length ? { ...rest, shiftIds: left } : rest;
  });
}

/** "5 days before its period", "a day after its period". */
export function outsidePeriodText(days: number): string {
  const n = Math.abs(days);
  return `${n === 1 ? 'a day' : `${n} days`} ${days < 0 ? 'before' : 'after'} its pay period`;
}
