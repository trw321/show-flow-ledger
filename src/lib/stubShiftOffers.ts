import { format, parseISO, subMonths } from 'date-fns';
import type { Job } from './store';
import { netHoursWorked } from './payCalc';
import { matchPaymentToProject, type MatchContext, type ProjectMatch } from './paymentMatch';
import { projectKeysFor } from './projectGrouping';
import { roundHours } from './hoursFormat';
import { claimEmployerOfShift, isClaimDay } from './unemployment';

/** What a read pay stub says, as far as the reader got. */
export interface StubForOffers {
  employer?: string;
  /** The payroll service printed on it (Backstage Payroll Services), which may be who the shifts list as payroll. */
  payrollCompany?: string;
  /** Its pay period, when read. */
  start?: string;
  end?: string;
  /** Its pay date, when read. */
  paidOn?: string;
  /** Its gross, when read: 0 or less is not read. */
  gross?: number;
  /** The days it lists hours for, when it itemises them. */
  days?: string[];
}

/** Where the shifts it paid are looked for. */
export interface OfferWindow {
  from: string;
  through: string;
  /** Its pay period, or the month before its date when it has no period. */
  by: 'period' | 'month';
  /** The day the timing is checked from: its pay date, else its last day. */
  date: string;
}

/** Calendar work a stub may have paid: one project's unpaid shifts. */
export interface StubShiftOffer {
  /** The project's key: the same one picked again is the same offer. */
  key: string;
  /** The show's name. */
  name: string;
  /** The name the claim lists these shifts under: the stub goes under it. */
  employer: string;
  /** Its unpaid worked shifts in the window, by date. */
  shifts: Job[];
  hours: number;
  /** The gross the app works out for those shifts. */
  estimate: number;
  match: ProjectMatch;
}

/**
 * Where to look: the stub's pay period when it has one, else the month
 * before its date (owner, 2026-12-06: a stub dated 8-5-26 should offer
 * "any project that falls within the month before").
 */
export function stubOfferWindow(stub: StubForOffers): OfferWindow | null {
  const { start, end, paidOn } = stub;
  if (isClaimDay(start) && isClaimDay(end) && start <= end) {
    return { from: start, through: end, by: 'period', date: isClaimDay(paidOn) && paidOn >= end ? paidOn : end };
  }
  const date = [paidOn, end, start].find(isClaimDay);
  if (!date) return null;
  return { from: format(subMonths(parseISO(date), 1), 'yyyy-MM-dd'), through: date, by: 'month', date };
}

/**
 * Projects a pay stub may have paid, best first: only shifts that were
 * worked, that no payment is matched to yet, and that no other stub already
 * stands for (owner, 2026-12-06: "should only offer up shifts with no
 * payments to match"). Each is scored the way a payment is matched to a
 * project (pay period, the days it lists, the amount, who paid, the timing),
 * so a stub's pay, once read, counts for or against. When it names an
 * employer and some projects are that employer's, only those are offered.
 */
export function stubShiftOffers(stub: StubForOffers, ctx: MatchContext & { taken?: Set<string> }, limit = 4): StubShiftOffer[] {
  const w = stubOfferWindow(stub);
  if (!w) return [];
  const keys = projectKeysFor(ctx.allJobs, ctx.employers);
  const groups = new Map<string, Job[]>();
  for (const job of ctx.allJobs) {
    if (job.status === 'cancelled' || !isClaimDay(job.date) || job.date < w.from || job.date > w.through) continue;
    if (ctx.paidJobIds.has(job.id) || ctx.taken?.has(job.id)) continue;
    if (netHoursWorked(job) <= 0) continue;
    const key = keys.get(job.id) ?? job.id;
    groups.set(key, [...(groups.get(key) ?? []), job]);
  }
  const period = w.by === 'period' ? { start: w.from, end: w.through } : undefined;
  const gross = Number(stub.gross);
  const offers: StubShiftOffer[] = [...groups].map(([key, shifts]) => {
    shifts.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
    // Scored as from the employer and as from its payroll company: the better counts.
    const payers = [...new Set([stub.employer?.trim(), stub.payrollCompany?.trim()].filter(Boolean))] as string[];
    const match = (payers.length ? payers : [undefined]).map(payer => matchPaymentToProject({
      amount: gross > 0 ? gross : 0,
      date: w.date,
      payer,
      hoursOn: stub.days?.length ? stub.days : undefined,
      period,
    }, shifts, ctx)).sort((a, b) => b.percent - a.percent)[0];
    return {
      key,
      name: shifts[0].name?.trim() || shifts[0].client?.trim() || 'A show',
      employer: claimEmployerOfShift(shifts[0], ctx.employers),
      shifts,
      hours: roundHours(shifts.reduce((t, j) => t + (j.pto ? 0 : netHoursWorked(j)), 0)),
      estimate: Math.round(match.expectedGross * 100) / 100,
      match,
    };
  });
  const theirs = offers.filter(o => o.match.parts.some(p => p.label === 'Payer' && p.points > 0));
  const shown = theirs.length > 0 ? theirs : offers;
  const lastDay = (o: StubShiftOffer) => o.shifts[o.shifts.length - 1].date;
  return shown.sort((a, b) => b.match.percent - a.match.percent || lastDay(b).localeCompare(lastDay(a))).slice(0, limit);
}
