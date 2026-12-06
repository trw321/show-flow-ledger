import type { Employer, Job } from '@/lib/store';
import type { TaxProfile } from '@/lib/taxEstimate';
import type { HolidayKey } from '@/lib/holidays';
import { isLocal16Shift } from '@/lib/local16';
import { contractRuleFor } from '@/lib/premiums';
import { SOCIAL_SECURITY_RATE, MEDICARE_RATE } from '@/lib/taxEstimate';

/**
 * Who sets which number.
 *
 * Rates were all living on the employer, which is why learning one kept
 * overwriting another: the same employer works under different contracts, and
 * two of these numbers were never the employer's to set in the first place.
 *
 *  - The RATE and the overtime terms are the contract's, so they live on the
 *    shift. Already do.
 *  - UNION DUES and VACATION are the LOCAL's. IA16 takes 3.5%, IA8 nearer 4%,
 *    whoever you happen to be working for that week. A contract can take
 *    its own (learned off its stubs), and that comes first. Dues, PAC and
 *    taxes all come off the whole gross, vacation included: a Local 8 stub
 *    took 3.5% dues and 1% PAC of $453.65 with its 4% vacation in it.
 *  - WITHHOLDING is the EMPLOYER's: each withholds by the W-4 you filed with
 *    it — exempt with one, a set percentage with another. Your own federal
 *    rate is what an employer without one of its own is assumed to take, and
 *    what the year-end estimate charges.
 *  - The 401k match, the night premium and the overtime rule are the
 *    employer's, and stay there.
 */

/** What a local takes, and what it pays on top. Read off your stubs. */
export interface LocalRates {
  /** "16", "8" — matched loosely, so "ia16", "IA 16" and "Local 16" agree. */
  local: string;
  unionDuesPercent?: number;
  /** PAC and any other union line beside the dues, as a percent of the gross. */
  pacPercent?: number;
  vacationPercent?: number;
  /** Year of Service training finished, as "2026:osha" keys (see yearOfService). */
  trainingDone?: string[];
}

/**
 * Terms you've told the app for one contract, by the name the dispatch gives
 * it ("2023-2028 BASIC ENTERTAINMENT"), or for an employer's own work when a
 * shift names no contract. Kept here rather than on the employer because the
 * same employer works under different contracts, and here they sync with you.
 */
export interface ContractRule {
  name: string;
  /**
   * A call that starts between midnight and 7 AM: the premium runs until
   * 8 AM, all day, or there is none. Unset means not asked yet, and no
   * premium is counted until it's answered.
   */
  earlyCall?: 'until7' | 'until8' | 'allDay' | 'none';
  /** Forced call: back with less than restHours off pays double time until they've been had. Unset: on for union work. */
  forcedCall?: boolean;
  restHours?: number;
  /** Minimum call on each side of a split day. Unset: 4 hours a side on union work. */
  splitMinimumHours?: number;
  /**
   * How the contract counts part hours, set by you: 1 breaks the hour, 0.5
   * the half hour, 0 pays to the minute. Unset: the usual (every Local 16
   * call breaks the hour, the Civic Auditorium the half hour, other work as
   * its employer is set).
   */
  billingStepHours?: 0 | 0.5 | 1;
  /**
   * Holidays this contract pays extra on, beyond any it comes with (the
   * Civic Auditorium comes with Thanksgiving). Learned from a pay stub that
   * paid holiday pay on one, or set by hand.
   */
  holidays?: HolidayKey[];
  /** What a holiday hour gets on top, as a share of the straight rate: 0.5 is half time. Unset: the contract's own, if it has one. */
  holidayExtra?: number;
  /**
   * What this contract's checks take for the union and pay as vacation, each
   * a percent of the whole gross (vacation in it), learned off its stubs or
   * set by hand. Ahead of the local's. Never taxes: those follow your settings.
   */
  unionDuesPercent?: number;
  pacPercent?: number;
  vacationPercent?: number;
  /** Stub suggestions turned down, each until more stubs than this say it (stubLearning). */
  dismissedSuggestions?: { field: string; atSamples: number }[];
}

/** Numbers that follow you rather than any employer or local. */
export interface PayerProfile {
  /** Filing status, dependents, state, exempt — see taxEstimate. */
  tax?: TaxProfile;
  locals: LocalRates[];
  contractRules?: ContractRule[];
}

export const EMPTY_PROFILE: PayerProfile = { locals: [] };

/** "ia16", "IA 16", "Local 16", "16" all name the same local. */
export function normaliseLocal(name?: string): string {
  if (!name) return '';
  const digits = name.match(/\d+/);
  return digits ? digits[0] : name.trim().toLowerCase();
}

/**
 * The local a shift's dues and vacation go to: the one it names, else its
 * employer's, else an employer typed as a local ("ia8"), else Local 16 for
 * a Local 16 dispatch, which shows only in its job number ("2026-4250").
 * Most Local 16 shifts name no local, so without that last step none of
 * them took Local 16's dues.
 */
export function shiftLocal(job: Pick<Job, 'local' | 'client' | 'jobNumber'>, employer?: Pick<Employer, 'unionLocal'>): string | undefined {
  const named = job.local?.trim() || employer?.unionLocal?.trim();
  if (named) return named;
  const typedAsLocal = job.client?.trim().match(/^(?:ia|iatse|local)\s*#?\s*(\d+)$/i);
  if (typedAsLocal) return typedAsLocal[1];
  return isLocal16Shift(job) ? '16' : undefined;
}

export function findLocalRates(profile: PayerProfile, localName?: string): LocalRates | undefined {
  const key = normaliseLocal(localName);
  if (!key) return undefined;
  return profile.locals.find(l => normaliseLocal(l.local) === key);
}

/**
 * No federal income tax comes out of this employer's checks: 1099 work, or a
 * W-4 filed exempt with it. Exempt used to be one switch for every employer,
 * and an employer with no answer of its own still follows that switch.
 */
export function withholdsNothing(employer: Employer | undefined, profile?: PayerProfile, taxYear?: number): boolean {
  if (isTen99(employer, profile)) return true;
  const employerTax = taxYear === undefined
    ? undefined
    : employer?.taxProfiles?.find(item => item.taxYear === taxYear);
  if (employerTax?.w4Exempt !== undefined) return employerTax.w4Exempt;
  return employer?.w4Exempt ?? (profile?.tax?.checkTax === 'exempt' ? true : undefined) ?? profile?.tax?.federalExempt ?? false;
}

/** 1099 work: the employer says so, or your settings say all your work is unless the employer says W2. */
export function isTen99(employer: Employer | undefined, profile?: PayerProfile): boolean {
  if (employer?.workerStatus) return employer.workerStatus === '1099';
  return profile?.tax?.checkTax === '1099';
}

/** Social Security and Medicare, which every W2 check takes by law. */
export const FICA_PERCENT = Math.round((SOCIAL_SECURITY_RATE + MEDICARE_RATE) * 10000) / 100;

/**
 * What comes off a check for tax, as a percent of its gross, by your tax
 * settings (owner, 2026-12-06: "follow the tax rules laid out in settings"):
 * - standard (the default): Social Security and Medicare, federal at the
 *   employer's own withholding or your federal rate, and your state, state
 *   disability and local rates. Blank rates take nothing (the smaller amount);
 * - your own: the one percent you set, for every tax together;
 * - exempt: the same with no federal income tax (a W-4 filed exempt);
 * - 1099: nothing.
 * An employer's own answer (1099, exempt, its own %) is more particular than
 * yours, so it wins.
 */
export function checkTaxPercent(employer: Employer | undefined, profile: PayerProfile, taxYear?: number): number {
  if (isTen99(employer, profile)) return 0;
  const tax = profile.tax ?? {};
  const employerTax = taxYear === undefined ? undefined : employer?.taxProfiles?.find(item => item.taxYear === taxYear);
  const own = employerTax?.federalWithholdingPercent ?? employer?.estimatedTaxPercent;
  if (tax.checkTax === 'custom' && own === undefined && employer?.w4Exempt === undefined && employerTax?.w4Exempt === undefined) {
    return Math.max(0, Number(tax.customCheckTaxPercent) || 0);
  }
  // Before there were settings (no tax section at all), only federal was taken.
  if (!profile.tax) return withholdsNothing(employer, profile, taxYear) ? 0 : own ?? 0;
  const federal = withholdsNothing(employer, profile, taxYear) ? 0 : own ?? tax.federalEffectivePercent ?? 0;
  const pct = (n: unknown) => (Number(n) > 0 ? Number(n) : 0);
  return Math.round((FICA_PERCENT + pct(federal) + pct(tax.stateTaxPercent) + pct(tax.stateDisabilityPercent) + pct(tax.localTaxPercent)) * 1000) / 1000;
}

/**
 * The percentages to apply to one shift, from whichever source owns each.
 *
 * The employer is still consulted last for dues and vacation so that ledgers
 * built before locals existed keep calculating the same way — nothing has to
 * be re-entered for old shifts to stay right.
 */
export function ratesForShift(
  job: Job,
  employer: Employer | undefined,
  profile: PayerProfile,
): { unionDuesPercent?: number; estimatedTaxPercent?: number; vacationPercent?: number } {
  const fromLocal = findLocalRates(profile, shiftLocal(job, employer));
  const fromContract = contractRuleFor(job, employer, profile);
  const taxYear = Number(String(job.date).slice(0, 4));
  const dues = fromContract?.unionDuesPercent ?? fromLocal?.unionDuesPercent ?? employer?.unionDuesPercent;
  const pac = fromContract?.pacPercent ?? fromLocal?.pacPercent;
  const tax = checkTaxPercent(employer, profile, Number.isFinite(taxYear) ? taxYear : undefined);
  return {
    // Every union line together: dues and PAC.
    unionDuesPercent: dues === undefined && pac === undefined ? undefined : Math.round(((dues ?? 0) + (pac ?? 0)) * 1000) / 1000,
    vacationPercent: fromContract?.vacationPercent ?? fromLocal?.vacationPercent ?? employer?.vacationPercent,
    estimatedTaxPercent: tax > 0 ? tax : (employer?.workerStatus === '1099' || withholdsNothing(employer, profile, taxYear) ? 0 : undefined),
  };
}
