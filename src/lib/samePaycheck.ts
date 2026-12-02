import { differenceInCalendarDays, parseISO } from 'date-fns';
import type { Income } from './store';

/**
 * How far apart two records of one paycheck can be dated: a check is dated
 * the day it's written, the bank lists it the day it clears, a stub the pay
 * date. OAR (2026-08): the check's photo said Aug 21, the bank's list Aug 22,
 * and both were counted, so the project read as paid $917.22 for $561.60.
 */
export const SAME_PAYCHECK_DAYS = 5;

type Pay = Pick<Income, 'amount' | 'date' | 'jobId'> & Partial<Pick<Income, 'proofRef' | 'matchProof' | 'paymentMethod'>>;

const isDay = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(parseISO(d).getTime());

/** What a record is proof of: a check, a deposit, a stub, a statement line… */
const kindOf = (p: Pay) => p.matchProof?.kind ?? (p.paymentMethod === 'check' ? 'check' : undefined);

/**
 * The same paycheck recorded again: the same amount to the cent, on the same
 * shift, dated within a few days. A stub, the check it came with and the
 * deposit of that check are one paycheck. Two photos of the same kind (two
 * checks photographed) are two paychecks, and so is the same amount on two
 * shifts (a flat $240 a day, paid day by day).
 */
export function isSamePaycheck(a: Pay, b: Pay): boolean {
  if (Math.round(a.amount * 100) !== Math.round(b.amount * 100)) return false;
  if ((a.jobId ?? '') !== (b.jobId ?? '')) return false;
  if (a.proofRef && b.proofRef && kindOf(a) === kindOf(b)) return a.date === b.date && a.proofRef === b.proofRef;
  if (a.date === b.date) return true;
  if (!isDay(a.date) || !isDay(b.date)) return false;
  return Math.abs(differenceInCalendarDays(parseISO(a.date), parseISO(b.date))) <= SAME_PAYCHECK_DAYS;
}

/**
 * Payments as paychecks: each paycheck once, however many ways it was
 * recorded, the record with a photo shown first. Counting money, a "Mark
 * paid" tap stands for it only until a real record comes in: then it's left
 * out (listed, it still shows, so it can be undone).
 */
export function samePaycheckGroups<P extends Pay>(payments: P[], { money = false } = {}): { first: P; repeats: P[] }[] {
  const real = payments.filter(p => p.matchProof?.kind !== 'marked');
  const list = money && real.length > 0 ? real : payments;
  const groups: { first: P; repeats: P[] }[] = [];
  const sorted = [...list].sort((x, y) => x.date.localeCompare(y.date));
  for (const p of sorted) {
    const g = groups.find(x => [x.first, ...x.repeats].some(o => isSamePaycheck(o, p)));
    if (!g) { groups.push({ first: p, repeats: [] }); continue; }
    // The one with its photo is the one to show.
    if (p.proofRef && !g.first.proofRef) { g.repeats.push(g.first); g.first = p; }
    else g.repeats.push(p);
  }
  return groups;
}
