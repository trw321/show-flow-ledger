import type { Employer, Job } from './store';
import type { ContractRule, PayerProfile } from './payerProfile';
import { shiftContract } from './contracts';
import { billedHours, billingStepHours, isLocal16Shift, breakTheHourLabel } from './local16';
import { nameSimilarity, AUTO_MATCH_THRESHOLD } from './employerMatch';
import { clockMinutes, endAfterStart } from './clock';
import { roundHours } from './hoursFormat';
import { sameShow } from './projectGrouping';

/**
 * Premiums that start a call: the early-call premium and the forced call.
 *
 * Both run from the start of the call, so they are the day's first hours. Each
 * of those hours pays the higher of the premium and whatever overtime it would
 * have been anyway, never both on top of each other (see calculateDayPay).
 */

/** A call that starts from midnight up to this hour is an early call. */
export const EARLY_CALL_BEFORE_HOUR = 7;
/** An "until 8 AM" early-call premium stops here. */
export const EARLY_CALL_UNTIL_HOUR = 8;
/** Less time off than this between calls is a forced call. */
export const FORCED_CALL_REST_HOURS = 9;

export interface StartPremium {
  /** Hours from the start of the call. */
  hours: number;
  multiplier: number;
  /** For the pay breakdown: "forced call, 6h off". */
  label: string;
}

/** A call's clock times, in minutes from its own date's midnight. The end can run past the next midnight. */
export function callSpan(job: Pick<Job, 'startTime' | 'endTime'>): { start: number; end: number } | null {
  const start = clockMinutes(job.startTime);
  // A bare "8" to "5" is 8 AM to 5 PM: see clock.ts.
  const end = endAfterStart(start, job.endTime);
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  return { start, end };
}

// NaN for a missing date, which then never counts as a day before another.
const dayNumber = (date: string) => typeof date === 'string'
  ? Math.round(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) / 86_400_000)
  : NaN;

const normalName = (s: string) => (typeof s === 'string' ? s : '').toUpperCase().replace(/\s+/g, ' ').trim();

/** What a shift's terms are filed under: its contract's name, or its employer's when it names none. */
export function ruleKeyFor(job: Pick<Job, 'contract' | 'notes' | 'client'>, employer?: Pick<Employer, 'name'>): string {
  return normalName(shiftContract(job) ?? employer?.name ?? job.client ?? '');
}

export function contractRuleFor(job: Pick<Job, 'contract' | 'notes' | 'client'>, employer: Pick<Employer, 'name'> | undefined, payer?: PayerProfile): ContractRule | undefined {
  const key = ruleKeyFor(job, employer);
  return key ? payer?.contractRules?.find(r => normalName(r.name) === key) : undefined;
}

/** The profile with one contract's rule changed, ready to save. */
export function withContractRule(payer: PayerProfile, name: string, change: Partial<ContractRule>): PayerProfile {
  const key = normalName(name);
  const rules = payer.contractRules ?? [];
  const found = rules.find(r => normalName(r.name) === key);
  const next = found
    ? rules.map(r => (r === found ? { ...r, ...change } : r))
    : [...rules, { name: name.trim(), ...change }];
  return { ...payer, contractRules: next };
}

/**
 * How a shift counts its part hours: what you set for its contract, else
 * the usual (see billingStepHours).
 */
export function stepFor(job: Pick<Job, 'local' | 'jobNumber' | 'contract' | 'notes' | 'client' | 'venue'>, employer?: Employer, payer?: PayerProfile): number {
  return (payer ? contractRuleFor(job, employer, payer)?.billingStepHours : undefined) ?? billingStepHours(job, employer);
}

/** What to show on a shift about its part hours, or null when they're paid to the minute as usual. */
export function roundingLabel(job: Pick<Job, 'local' | 'jobNumber' | 'contract' | 'notes' | 'client' | 'venue'>, employer?: Employer, payer?: PayerProfile): string | null {
  const set = payer ? contractRuleFor(job, employer, payer)?.billingStepHours : undefined;
  if (set == null) return breakTheHourLabel(job, employer);
  const under = shiftContract(job) ?? employer?.name ?? job.client ?? '';
  return `${under} · ${set === 1 ? 'breaks the hour' : set === 0.5 ? 'breaks the half hour' : 'paid to the minute'}`;
}

/** Union work: a Local 16 dispatch, a local named on the shift or its employer, or a contract named. */
export function isUnionShift(job: Pick<Job, 'local' | 'jobNumber' | 'contract' | 'notes'>, employer?: Pick<Employer, 'unionLocal'>): boolean {
  return isLocal16Shift(job) || !!job.local?.trim() || !!employer?.unionLocal?.trim() || !!shiftContract(job);
}

/** Whether a call starts between midnight and 7 AM. */
export function isEarlyCall(job: Pick<Job, 'startTime' | 'endTime'>): boolean {
  // Only the start matters, so a call saved before its end is known still counts.
  const start = clockMinutes(job.startTime);
  return !Number.isNaN(start) && start < EARLY_CALL_BEFORE_HOUR * 60;
}

/** Premium hours stop here when the contract hasn't said: the earliest any of them stop. */
export const LEAST_PREMIUM_END_HOUR = 7;

/** When an "until" early-call premium stops, by the contract's choice. */
export const earlyCallUntilHour = (rule?: ContractRule['earlyCall']) => (rule === 'until7' ? 7 : EARLY_CALL_UNTIL_HOUR);

/** "until 8 AM", "all day": the premium in words. */
export const earlyCallWords = (rule?: ContractRule['earlyCall']) =>
  rule === 'allDay' ? 'all day' : rule === 'until7' || rule === 'until8' ? `until ${earlyCallUntilHour(rule)} AM` : 'none';

/**
 * Hours of an early call at the premium: until 7 or 8 AM, or the whole call.
 * Where the call breaks the hour, so do its premium hours: there's no such
 * thing as an hour and a half of premium, so a 6:30 start with premium until
 * 8 is two hours of it, 6:30 to 8:30. Where it breaks the half hour, half
 * hours are counted the same way.
 */
export function earlyCallHours(job: Pick<Job, 'startTime' | 'endTime'>, rule?: ContractRule['earlyCall'], breaksHour = false): number {
  if (rule !== 'allDay' && rule !== 'until7' && rule !== 'until8') return 0;
  return premiumStartHours(job, rule === 'allDay' ? undefined : earlyCallUntilHour(rule), breaksHour ? 1 : 0);
}

/**
 * earlyCallHours by the hour premium stops: undefined runs to the end of the
 * call. `step` is how the call's time is paid (see billingStepHours): 1
 * breaks the hour, 0.5 the half hour, 0 pays to the minute.
 */
export function premiumStartHours(job: Pick<Job, 'startTime' | 'endTime'>, untilHour: number | undefined, step: number): number {
  const span = callSpan(job);
  if (!span || span.start >= EARLY_CALL_BEFORE_HOUR * 60) return 0;
  const length = (span.end - span.start) / 60;
  if (untilHour === undefined) return length;
  const raw = Math.max(0, Math.min(span.end, untilHour * 60) - span.start) / 60;
  return step > 0 ? Math.min(billedHours(raw, step), billedHours(length, step)) : raw;
}

/**
 * Premium hours, night and early morning alike: from midnight until 7 AM,
 * until 8 AM, or to the end of the call, as the call's contract says (or
 * none). `endHour` is when they stop: an hour of the morning, undefined for
 * the end of the call, null for none.
 *
 * Until the contract has been answered they're counted until the employer's
 * own end hour, or 7 AM, the least of them, so an estimate never comes out
 * above the pay, and the shift asks (`set` false).
 */
export function premiumWindow(job: Job, employer?: Employer, payer?: PayerProfile): { endHour: number | undefined | null; set: boolean } {
  const saved = contractRuleFor(job, employer, payer)?.earlyCall;
  if (saved === 'none') return { endHour: null, set: true };
  if (saved === 'allDay') return { endHour: undefined, set: true };
  if (saved === 'until7' || saved === 'until8') return { endHour: earlyCallUntilHour(saved), set: true };
  return { endHour: employer?.nightPremiumEndHour ?? LEAST_PREMIUM_END_HOUR, set: false };
}

/** "until 7 AM", "to the end of the call": when premium hours stop, in words. */
export const premiumEndWords = (endHour: number | undefined | null) =>
  endHour === null ? 'no premium' : endHour === undefined ? 'to the end of the call' : `until ${endHour} AM`;

/** A split day's side with no minimum of its own gets this on union work. */
export const SPLIT_SIDE_MINIMUM_HOURS = 4;
/** A head call's minimum: the offer names the position ("T ELEC HEAD", "V1 HEAD VIDEO"). */
export const HEAD_CALL_MINIMUM_HOURS = 8;

const DEPARTMENT = '(?:ELEC(?:TRICS?|TRICIAN)?|AUDIO|VIDEO|LIGHT(?:ING)?|LX|PROPS?|CARP(?:ENTER)?|RIGG(?:ER|ING)?|SOUND|A\\/?V|WARDROBE|CAMERA|FLY(?:MAN)?|STAGE)';
const HEAD_POSITION = new RegExp(`\\b(?:[A-Z]\\d?\\s+)?${DEPARTMENT}\\s+HEAD\\b|\\b(?:[A-Z]\\d\\s+)?HEAD\\s+${DEPARTMENT}\\b`, 'i');

/** The head position an offer names, as written ("T ELEC HEAD"), or nothing. */
export function headCallIn(job: Pick<Job, 'role' | 'notes'>): string | undefined {
  for (const text of [job.role, job.notes]) {
    const found = text?.match(HEAD_POSITION)?.[0];
    if (found) return found.trim().toUpperCase();
  }
  return undefined;
}

/**
 * The minimum call on a day that isn't split: the shift's own, else 8 hours
 * when a union offer says it's a head call. Splits have their own (see
 * splitSideMinimum); a split is never 8 hours a side.
 */
export function callMinimum(job: Job, employer?: Employer): number {
  if (job.minimumHours != null) return job.minimumHours;
  return isUnionShift(job, employer) && headCallIn(job) ? HEAD_CALL_MINIMUM_HOURS : 0;
}

/**
 * The minimum call a side of a split day is owed: its own, else its
 * contract's split minimum (Palace of Fine Arts is 5 a side), else the usual
 * 4 on the front and 4 on the back for union work. Non-union work has none
 * unless the shift says.
 */
export function splitSideMinimum(job: Job, employer?: Employer, payer?: PayerProfile): number {
  if (job.minimumHours != null) return job.minimumHours;
  const rule = contractRuleFor(job, employer, payer);
  if (rule?.splitMinimumHours != null) return rule.splitMinimumHours;
  return isUnionShift(job, employer) ? SPLIT_SIDE_MINIMUM_HOURS : 0;
}

/** Who booked the work: the local for union calls ("16"), else the employer. */
function bookedBy(job: Job): string | null {
  if (isLocal16Shift(job)) return '16';
  const local = job.local?.match(/\d+/)?.[0] ?? job.local?.trim().toLowerCase();
  return local || null;
}

/**
 * The same booking agent offered both calls: the same local (every Local 16
 * dispatch counts, whichever employer it's for), or the same employer.
 */
const sameBooker = (a: Job, b: Job) => {
  const booker = bookedBy(a);
  if (booker && booker === bookedBy(b)) return true;
  return (!!a.jobNumber && a.jobNumber === b.jobNumber) || nameSimilarity(a.client ?? '', b.client ?? '') >= AUTO_MATCH_THRESHOLD;
};

export interface ForcedCall {
  /** Hours off between the last call and this one. */
  restHours: number;
  /** The call it came back from. */
  after: Job;
}

/**
 * Back for the same booking agent (the same local, or the same employer) with less than the rest owed since the last call
 * ended is a forced call. It pays double time until you've had the rest off
 * work: the whole day, however long it runs, since you're still working. The
 * next day's rest is counted from when this one ends, so it starts over.
 * Another job earlier the same day counts too (owner, 2026-11-29): only the
 * same show's calls that day are one split day. Carrying straight on from the
 * same show (a load-out the minute the show call ends) is one call, not a
 * return, so it's never a forced call.
 */
export function forcedCallFor(job: Job, allJobs: Job[], restHours = FORCED_CALL_REST_HOURS): ForcedCall | null {
  const span = callSpan(job);
  if (!span) return null;
  const day = dayNumber(job.date);
  const start = day * 1440 + span.start;
  let after: Job | undefined;
  let lastEnd = -Infinity;
  for (const other of allJobs) {
    if (other.id === job.id || other.date > job.date) continue;
    const back = day - dayNumber(other.date);
    if (!(back >= 0 && back <= 2)) continue;
    if (back === 0 && sameShow(other, job)) continue;
    if (other.status === 'cancelled' || other.pto || other.hoursPlanned || !sameBooker(other, job)) continue;
    const o = callSpan(other);
    if (!o) continue;
    const otherEnd = dayNumber(other.date) * 1440 + o.end;
    if (otherEnd > start || otherEnd <= lastEnd) continue;
    lastEnd = otherEnd;
    after = other;
  }
  if (!after) return null;
  const rest = (start - lastEnd) / 60;
  if (rest <= 0 && sameShow(after, job)) return null;
  if (rest >= restHours) return null;
  return { restHours: roundHours(rest), after };
}

const hoursText = (h: number) => `${roundHours(h)}h`;

/**
 * A forced call under this shift's rules (on for union work unless the
 * contract says otherwise), with the rest it came after. Whether it's
 * forfeited isn't asked here: the shift card shows it either way.
 */
export function forcedCallOf(job: Job, allJobs: Job[], employer?: Employer, payer?: PayerProfile): (ForcedCall & { rest: number }) | null {
  if (job.pto) return null;
  const rule = contractRuleFor(job, employer, payer);
  if (!(rule?.forcedCall ?? isUnionShift(job, employer))) return null;
  const rest = rule?.restHours ?? FORCED_CALL_REST_HOURS;
  const forced = forcedCallFor(job, allJobs, rest);
  return forced ? { ...forced, rest } : null;
}

/** The premiums a call starts with, for calculateDayPay. */
export function shiftPremiums(job: Job, allJobs: Job[], employer?: Employer, payer?: PayerProfile): StartPremium[] {
  if (job.pto) return [];
  const rule = contractRuleFor(job, employer, payer);
  const out: StartPremium[] = [];
  // A call that starts after midnight is premium hours, as the contract says,
  // or the least of them until it has.
  const window = premiumWindow(job, employer, payer);
  const early = window.endHour === null ? 0 : premiumStartHours(job, window.endHour, stepFor(job, employer, payer));
  if (early > 0) {
    out.push({
      hours: early,
      multiplier: employer?.nightPremiumMultiplier ?? 2,
      label: `early call, premium ${premiumEndWords(window.endHour)}${window.set ? '' : ' (contract not set)'}`,
    });
  }
  // A forced call you didn't report when it happened is forfeited: no double time.
  const forced = job.forcedCallForfeited ? null : forcedCallOf(job, allJobs, employer, payer);
  if (forced) {
    out.push({
      // Every hour of the day, until you're done.
      hours: Infinity,
      multiplier: employer?.doubletimeMultiplier ?? 2,
      label: `forced call (${hoursText(forced.restHours)} off, under ${forced.rest}h)`,
    });
  }
  return out;
}
