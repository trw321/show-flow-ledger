import { jobPayBreakdown, netHoursWorked } from '@/lib/payCalc';
import { resolveEmployer } from '@/lib/employerMatch';
import { estimateYearFromEarnings, type TaxEstimate } from '@/lib/taxEstimate';
import { withholdsNothing, type PayerProfile } from '@/lib/payerProfile';
import type { Employer, Job } from '@/lib/store';

export interface TaxSoFar {
  year: string;
  /** Wages from W2 employers so far, vacation included. */
  w2: number;
  /** Pay from 1099 work so far. */
  selfEmployed: number;
  hours: number;
  shifts: number;
  /** W2 employers with a W-4 that withholds no federal tax. */
  exemptAt: string[];
  estimate: TaxEstimate;
}

/**
 * The year's tax so far, from the shifts worked: what W2 checks withhold as
 * they go, and what is left for tax time — all of the tax on 1099 work,
 * self-employment tax included, and whatever federal a W2 employer did not
 * take. Each employer withholds by its own W-4, so that is added up shift by
 * shift, with the same pay figures the calendar shows.
 *
 * It was on the Money page, which is gone; Settings' tax section shows it now.
 */
export function taxSoFar(jobs: Job[], employers: Employer[], payer: PayerProfile, year = String(new Date().getFullYear())): TaxSoFar {
  let w2 = 0;
  let selfEmployed = 0;
  let federalWithheld = 0;
  let stateOwed = 0;
  let stateDisabilityOwed = 0;
  let hours = 0;
  let shifts = 0;
  const exemptAt = new Set<string>();
  for (const job of jobs) {
    if (typeof job.date !== 'string' || !job.date.startsWith(year) || job.status === 'cancelled') continue;
    const b = jobPayBreakdown(job, jobs, employers, payer);
    if (!(b.gross > 0)) continue;
    // Vacation is wages too.
    const earned = b.gross + b.vacation;
    hours += netHoursWorked(job);
    shifts += 1;
    const employer = resolveEmployer(job.client, employers);
    const employerTax = employer?.taxProfiles?.find(profile => profile.taxYear === Number(year));
    stateOwed += earned * ((employerTax?.stateTaxPercent ?? payer.tax?.stateTaxPercent ?? 0) / 100);
    stateDisabilityOwed += earned * ((employerTax?.stateDisabilityPercent ?? payer.tax?.stateDisabilityPercent ?? 0) / 100);
    if (employer?.workerStatus === '1099') {
      selfEmployed += earned;
    } else {
      w2 += earned;
      federalWithheld += b.tax;
      if (withholdsNothing(employer, payer, Number(year))) exemptAt.add(employer?.name ?? job.client);
    }
  }
  const estimate = estimateYearFromEarnings(
    w2,
    selfEmployed,
    { ...(payer.tax ?? {}), stateTaxPercent: 0, stateDisabilityPercent: 0 },
    Number(year),
    federalWithheld,
  );
  estimate.state = stateOwed;
  estimate.stateDisability = stateDisabilityOwed;
  estimate.totalOwed += stateOwed + stateDisabilityOwed;
  estimate.stillOwed += stateOwed + stateDisabilityOwed;
  return { year, w2, selfEmployed, hours, shifts, exemptAt: [...exemptAt], estimate };
}
