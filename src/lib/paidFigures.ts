import type { Employer, Income, Job } from './store';
import { samePaycheckGroups } from './samePaycheck';
import { proofKindOf } from './paymentProof';
import { knownGross, sharesByEstimate, wagesGross } from './unemployment';
import { MIN_TAKE_HOME, paidShiftIds, paidWork, shiftsPaidBy } from './payPeriods';
import { isSavingsPlanPayout } from './local8Benefits';
import { effectiveHoursWorked, jobPayBreakdown, netHoursWorked } from './payCalc';
import { withholdsNothing, type PayerProfile } from './payerProfile';
import { resolveEmployer } from './employerMatch';
import { typedGross } from './shiftGross';

const cents = (n: number) => Math.round(n * 100) / 100;

/**
 * What really came in for each shift, once its pay is in: shown in place of
 * the estimate (owner, 2026-12-04: the estimates show "until the net (check)
 * or pay stub (gross and net) come in"). The take-home is what landed; the
 * gross only comes off a pay stub (knownGross), never worked out. Each
 * paycheck once (its deposit and its stub are one), shared over the shifts it
 * paid (shiftsPaidBy) as their estimates are, else by hours, else evenly, as
 * a stub is on the claim. Two paychecks for the same days add up.
 *
 * Left to the estimate: a shift not paid in full (paidIds), a "Mark paid" tap
 * (your word, not money), pending money, a Local 8 savings-plan payout, and a
 * shift whose take-home so far is under MIN_TAKE_HOME of its estimated gross
 * with no stub to say so: a part payment, with more to come. A shift paid
 * partly with a stub and partly without has its take-home only: half a gross
 * isn't one.
 */
export function realShiftPay(
  jobs: Job[],
  income: Income[],
  employers: Employer[],
  payer: PayerProfile,
  paidIds: Set<string> = paidShiftIds(jobs, income, employers, payer),
): Map<string, { net: number; gross?: number; workedBack?: boolean }> {
  const money = income.filter(c => c.status === 'paid' && c.jobId && proofKindOf(c) !== 'marked'
    && !isSavingsPlanPayout(c.client, c.description) && Number(c.amount) > 0 && Number.isFinite(Number(c.amount)));
  const groups = samePaycheckGroups(money, { money: true }).map(({ first, repeats }) => {
    const all = [first, ...repeats];
    return { all, pay: all.find(c => knownGross(c, jobs) !== undefined) ?? first };
  });
  // Each paycheck once when working out the days it paid: its stub, not its deposit too.
  const dropped = new Set(groups.flatMap(g => g.all.filter(c => c !== g.pay).map(c => c.id)));
  const once = income.filter(i => !dropped.has(i.id));
  const known = paidWork(jobs, once, employers, payer);

  const sums = new Map<string, { net: number; gross: number; stubbed: boolean }>();
  for (const { pay } of groups) {
    const shifts = shiftsPaidBy(pay, jobs, once, employers, payer, known)
      .filter(j => j.status !== 'cancelled' && effectiveHoursWorked(j) > 0);
    if (shifts.length === 0) continue;
    const net = Number(pay.amount);
    const gross = knownGross(pay, jobs);
    const estimates = shifts.map(j => wagesGross(j, jobs, employers, payer));
    const estimate = estimates.reduce((x, y) => x + y, 0);
    const hours = shifts.map(j => netHoursWorked(j));
    const total = hours.reduce((x, y) => x + y, 0);
    const byEstimate = sharesByEstimate(shifts.map((_, i) => ({ gross: estimates[i], hours: hours[i] })));
    shifts.forEach((j, i) => {
      const share = byEstimate ? estimates[i] / estimate : total > 0 ? hours[i] / total : 1 / shifts.length;
      const sum = sums.get(j.id) ?? { net: 0, gross: 0, stubbed: true };
      sums.set(j.id, { net: sum.net + net * share, gross: sum.gross + (gross ?? 0) * share, stubbed: sum.stubbed && gross !== undefined });
    });
  }

  const out = new Map<string, { net: number; gross?: number; workedBack?: boolean }>();
  for (const j of jobs) {
    const sum = sums.get(j.id);
    if (!sum || !paidIds.has(j.id) || j.status === 'cancelled') continue;
    const estimate = wagesGross(j, jobs, employers, payer);
    if (!sum.stubbed && estimate > 0 && sum.net < MIN_TAKE_HOME * estimate) continue;
    // A gross you typed for the shift is its gross, whatever the stub or the deposit says.
    const typed = typedGross(j);
    if (typed !== undefined) { out.set(j.id, { net: cents(sum.net), gross: typed }); continue; }
    if (sum.stubbed) { out.set(j.id, { net: cents(sum.net), gross: cents(sum.gross) }); continue; }
    // No stub: the gross worked back from what landed, by the estimate's own
    // gross-to-take-home, as the claim does (depositPayForRated). The real
    // money moves it, not the estimate (owner, 2026-12-04: "let the real
    // world money facts overwrite the guesstimate"). A job that takes nothing
    // out (1099): what landed is the gross. A W-2 job whose estimate takes
    // nothing out (no taxes set up) can't be worked back: take-home only.
    const estNet = jobPayBreakdown(j, jobs, employers, payer).net;
    const none = withholdsNothing(resolveEmployer(j.client ?? '', employers), payer);
    const worked = none ? sum.net
      : estimate > 0 && estNet > 0 && Number.isFinite(estNet) && estNet < estimate * 0.99 ? sum.net * (estimate / estNet) : undefined;
    out.set(j.id, worked !== undefined ? { net: cents(sum.net), gross: cents(worked), workedBack: true } : { net: cents(sum.net) });
  }
  return out;
}

/**
 * What came in for some shifts, the pay stub first. A paycheck with its stub
 * (its gross read off it, or typed as the gross) counts its gross and its
 * take-home from that stub. One with only a deposit, a check or an amount
 * typed by hand counts its take-home only (jobs: a stub read onto its shift counts too, see knownGross): there's no gross to go by, so the
 * estimate stands for that. The same paycheck recorded more than once (the
 * deposit and the stub photo) counts once. A "Mark paid" tap isn't money.
 */
export function paidFigures(payments: Income[], jobs?: Job[]): {
  /** Take-home that came in, every paycheck once. */
  landed: number;
  /** Gross on the stubs, and the take-home of those same paychecks. */
  stubGross: number;
  stubNet: number;
  stubs: number;
  /** Take-home of the paychecks with no stub. */
  netOnly: number;
  paychecks: number;
} {
  const real = payments.filter(i => i.status === 'paid' && proofKindOf(i) !== 'marked');
  let stubGross = 0;
  let stubNet = 0;
  let stubs = 0;
  let netOnly = 0;
  const groups = samePaycheckGroups(real, { money: true });
  for (const { first, repeats } of groups) {
    const withStub = [first, ...repeats].find(p => knownGross(p, jobs) !== undefined);
    if (withStub) {
      stubGross += knownGross(withStub, jobs)!;
      stubNet += Number(withStub.amount) || 0;
      stubs++;
    } else {
      netOnly += Number(first.amount) || 0;
    }
  }
  const round = (n: number) => Math.round(n * 100) / 100;
  return { landed: round(stubNet + netOnly), stubGross: round(stubGross), stubNet: round(stubNet), stubs, netOnly: round(netOnly), paychecks: groups.length };
}

/** Within this of the estimate, it was right. */
export const ESTIMATE_CLOSE = 25;

/**
 * What paid work really came to, beside the estimate, like for like: the
 * stubs' gross when every paycheck has its stub, else the take-home that
 * landed. And how the estimate did (owner, 2026-12-03): low, more came in
 * (palm up, a low five); high, less came in (a high five); within $25 (hang
 * loose). No paycheck, or nothing in: null. view 'net': the take-home
 * always, for a calendar showing take-home.
 */
export function realVsEstimate(paid: ReturnType<typeof paidFigures>, estimate: { gross: number; net: number }, view?: 'gross' | 'net'): {
  amount: number;
  basis: 'gross' | 'net';
  estimate: number;
  /** amount less the estimate. */
  off: number;
  mark?: '🫴' | '✋' | '🤙';
  /** The mark in words. */
  said?: string;
} | null {
  if (paid.paychecks === 0) return null;
  const basis = paid.stubs === paid.paychecks && view !== 'net' ? 'gross' : 'net';
  const amount = basis === 'gross' ? paid.stubGross : paid.landed;
  if (!(amount > 0) || !Number.isFinite(amount)) return null;
  const est = Number.isFinite(estimate[basis]) ? Math.round(estimate[basis] * 100) / 100 : 0;
  const off = Math.round((amount - est) * 100) / 100;
  if (!(est > 0)) return { amount, basis, estimate: est, off };
  const close = Math.abs(off) <= ESTIMATE_CLOSE;
  return {
    amount, basis, estimate: est, off,
    mark: close ? '🤙' : off > 0 ? '🫴' : '✋',
    said: close ? 'on the estimate' : off > 0 ? 'the estimate was low' : 'the estimate was high',
  };
}
