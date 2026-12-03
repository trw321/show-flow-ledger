import type { Income, Job } from './store';
import { samePaycheckGroups } from './samePaycheck';
import { proofKindOf } from './paymentProof';
import { knownGross } from './unemployment';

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
