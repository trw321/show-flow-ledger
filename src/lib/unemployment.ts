import { addDays, addMonths, differenceInCalendarDays, differenceInMonths, format, isValid, parseISO } from 'date-fns';
import type { Employer, Income, Job } from './store';
import { MIN_TAKE_HOME, paidWork, shiftsPaidBy } from './payPeriods';
import { withholdsNothing } from './payerProfile';
import { isSavingsPlanPayout } from './local8Benefits';
import type { PayerProfile } from './payerProfile';
import { jobPayBreakdown, netHoursWorked } from './payCalc';
import { AUTO_MATCH_THRESHOLD, nameSimilarity, resolveEmployer } from './employerMatch';
import { roundHours } from './hoursFormat';
import { matchStubToShifts } from './stubMatching';
import { samePaycheckGroups } from './samePaycheck';
import { projectKeysFor } from './projectGrouping';
import { proofKindOf } from './paymentProof';
import { typedGross } from './shiftGross';

/**
 * What an unemployment claim asks of your work: for a stretch of dates the
 * state names, each week's employers, hours and gross pay, and each
 * employer's first and last day, hours and gross. Gross is the app's
 * estimate from your shifts, before taxes and dues, counted in the week the
 * work was done. Weeks are named by their last day: Saturday unless the
 * state counts them another way.
 */

/** The last day of a week, as Date.getDay() numbers it: 0 is Sunday, 6 Saturday. */
export type WeekEnd = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
/** A week's run, in words: "Sunday to Saturday". */
export const weekRun = (weekEnd: WeekEnd) => `${WEEKDAYS[(weekEnd + 1) % 7]} to ${WEEKDAYS[weekEnd]}`;

export interface ClaimLine {
  employer: string;
  hours: number;
  gross: number;
  /** It came from a pay stub, not from shifts on the calendar. */
  fromStub?: boolean;
  /** Its shifts are on the calendar, and a pay stub's figures for them stand in for the estimate. */
  perStub?: boolean;
  /** Some of its shifts have no rate, so the known gross of their payment is their pay (see checkPayForUnrated). */
  fromCheck?: boolean;
  /** Shifts with no rate and no stub: the take-home that came in for them counts (see netPayForUnpriced). Less than the gross. */
  fromNet?: boolean;
  /**
   * Money came in for these shifts with no stub: their gross is worked out
   * from what landed (see depositPayForRated), not the estimate.
   */
  fromDeposit?: boolean;
  /** Some of its shifts have a gross you typed: it counts over anything else. */
  fromTyped?: boolean;
  /** The calendar shifts in it, to change their gross from the claim. */
  shiftIds?: string[];
  /** The part of its gross that's still the app's estimate: no stub and no money behind it. */
  estimated?: number;
  /**
   * A pay stub covers these shifts and says this gross for them (its share
   * of the week), shown beside the estimate. Not counted: the estimate is,
   * unless "use the stub's pay" is on.
   */
  stubSays?: number;
  /** The pay stubs behind this line, and each one's part of it: the proof, to be looked at. */
  stubs?: LineStub[];
  /**
   * Its gross by the day it was paid (owner, 2026-12-05: the work week, the
   * pay week and the pay date are three things, and it's important to tell
   * them apart). The key is the pay date; '' is money with no pay date: an
   * estimate for shifts not paid yet, or a stub with no pay date on it.
   * "estimated" is the part of it that's still the app's estimate.
   */
  byPayDate?: Record<string, { gross: number; estimated: number }>;
}

/**
 * A pay stub's part in one week's line: counted (it stands in for work the
 * calendar doesn't have), pays (its pay stands in for the calendar's
 * estimate) or says (shown beside the estimate, not counted).
 */
export interface LineStub {
  id: string;
  role: 'counted' | 'pays' | 'says';
  hours: number;
  gross: number;
}

export interface ClaimWeek {
  /** The last day of the week, which names it. */
  weekEnding: string;
  /** The days of it inside the range: the whole week, unless the range cuts it. */
  start: string;
  end: string;
  /** The range starts or ends partway through it. */
  partial: boolean;
  /** One line an employer, in the order first worked that week. */
  lines: ClaimLine[];
  /** Days worked in it (paid time off isn't a day worked). */
  days: number;
  hours: number;
  gross: number;
  /** Paid time off in the week: in its gross, not its hours. */
  pto: number;
  /** The part of its gross that's still the app's estimate. */
  estimated: number;
  /** Some of it came from a pay stub. */
  fromStub: boolean;
}

export interface ClaimEmployer {
  name: string;
  /** The payroll company that issued the checks, when it isn't the employer itself. */
  paidBy?: string;
  firstDay: string;
  lastDay: string;
  /** Days worked (paid time off isn't a day worked). */
  days: number;
  /** First day to last day, both counted: how long you worked for them, start to finish. */
  spanDays: number;
  hours: number;
  gross: number;
  /** The part of its gross that's still the app's estimate: no stub and no money behind it. */
  estimated: number;
  /** Some of it came from pay stubs: its first and last day are then its stubs' pay periods. */
  fromStub?: boolean;
  /** What you've put in for the claim on its box (see ClaimEmployerInfo). */
  info?: ClaimEmployerInfo;
  /** Its first or last day is one you set, not the calendar's. */
  datesSet?: boolean;
  /** Pay stubs that cover shifts on the calendar, not counted: what they say, beside the estimate for those shifts. */
  stubSays?: { gross: number; hours: number; estimate: number; stubs: number };
  /** Other names linked to it (renamed, or typed another way): their work is counted here. */
  linked?: string[];
}

/**
 * An employer as the claim should show it, filled in on its box: the name
 * the state knows it by, its address and phone, a note, and the first and
 * last day you worked for them when that's outside the dates picked.
 * Keyed by the employer's name, ignoring case. Kept with your synced settings.
 */
export interface ClaimEmployerInfo {
  claimName?: string;
  /**
   * The other official names it pays under: payroll companies or employers
   * of record printed on its stubs (Theatrical Resources, paid through "Cast
   * & Crew Production Services"). A stub under one of them counts here,
   * unless two employers both list it.
   */
  payrollNames?: string[];
  address?: string;
  phone?: string;
  note?: string;
  firstDay?: string;
  lastDay?: string;
  /**
   * The same employer under another name (it was renamed, or typed another
   * way): everything under this name counts under that one on the claim.
   * The calendar's shifts and the stubs themselves are left as they are.
   */
  linkTo?: string;
}

/** The key an employer's claim details are kept under. */
export const claimEmployerKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();
/** Looser: without punctuation or "Inc"/"LLC", for telling a copy of a stub. */
const sameEmployerKey = (name: string) =>
  name.toLowerCase().replace(/[.,/&-]/g, ' ').replace(/\b(inc|llc|co|corp|ltd|company)\b/g, '').replace(/\s+/g, ' ').trim();

/** The name for the claim: the one you set, or the app's. */
export const claimNameOf = (e: Pick<ClaimEmployer, 'name' | 'info'>) => e.info?.claimName || e.name;

/** Small words in a company name that a stub or a calendar adds or leaves off. */
const PARTICLES = new Set(['inc', 'incorporated', 'llc', 'ltd', 'co', 'company', 'corp', 'corporation', 'the', 'of', 'and', 'a',
  'production', 'productions', 'prod']);
/** Words that say what kind of company, not which one. */
const KIND_WORDS = new Set([...PARTICLES, 'av', 'audio', 'visual', 'video', 'lighting', 'sound', 'staging', 'stage',
  'service', 'services', 'event', 'events', 'entertainment', 'group', 'labor', 'crew', 'technical', 'tech']);
const nameWords = (name: string) => name.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean);

/**
 * Probably the same employer under a longer name: every word of the shorter
 * one but "Inc", "Productions" and the like is in the longer one, and one of
 * them says which company, not only what kind. "Reliant AV Productions" is
 * probably "Reliant" (owner, 2026-12-04: "if nouns all match but particles
 * don't its probably a match"). Only probably: two companies can share a
 * word, so it's offered, never joined by itself.
 */
export function probablySameEmployer(longer: string, shorter: string): boolean {
  const words = nameWords(shorter).filter(w => !PARTICLES.has(w));
  if (!words.some(w => !KIND_WORDS.has(w))) return false;
  const theirs = new Set(nameWords(longer));
  return words.every(w => theirs.has(w));
}

/**
 * The other employers on the claim this one is probably the same as, for its
 * box to offer a link into: shown on the longer name's box only, so the pair
 * is offered once, into the plain name.
 */
export function probablySameAs(name: string, others: string[]): string[] {
  const mine = name.trim();
  const longer = (a: string, b: string) => a.length > b.length || (a.length === b.length && a.localeCompare(b) > 0);
  return others.map(o => o.trim()).filter(o => o && o.toLowerCase() !== mine.toLowerCase()
    && longer(mine, o) && probablySameEmployer(mine, o));
}

/**
 * An employer renamed on the claim (owner, 2026-12-04: "make the employer
 * editable"). Its stubs typed under the old name take the new one, its claim
 * details move to the new name, and the old name links to it, so the
 * calendar's shifts count there without being changed (their name picks
 * their pay rules). The name of another employer on the claim joins the two.
 * A new spelling of the same name ("RELIANT" to "Reliant") can't be linked to
 * itself: it's shown as the name on the claim instead.
 */
export function renameClaimEmployer(
  info: Record<string, ClaimEmployerInfo>, stubs: ClaimStub[], from: string, to: string, details: ClaimEmployerInfo = info[claimEmployerKey(from)] ?? {},
): { claimEmployers: Record<string, ClaimEmployerInfo>; claimStubs: ClaimStub[] } {
  const name = to.trim().replace(/\s+/g, ' ');
  const fromKey = claimEmployerKey(from);
  const toKey = claimEmployerKey(name);
  const next = { ...info };
  const keep = (k: string, v: ClaimEmployerInfo) => {
    const kept = Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined && x !== '' && !(Array.isArray(x) && x.length === 0))) as ClaimEmployerInfo;
    if (Object.keys(kept).length) next[k] = kept; else delete next[k];
  };
  if (!name || toKey === fromKey) {
    keep(fromKey, { ...details, claimName: name && name !== from.trim() ? name : undefined, linkTo: info[fromKey]?.linkTo });
    return { claimEmployers: next, claimStubs: stubs };
  }
  const { linkTo: _l, claimName: _c, ...moving } = details;
  const target = { ...(info[toKey] ?? {}) };
  // Already linked the other way: one into the other, not a loop.
  if (target.linkTo && claimEmployerKey(target.linkTo) === fromKey) delete target.linkTo;
  const payrollNames = cleanPayrollNames([...(target.payrollNames ?? []), ...(moving.payrollNames ?? [])]);
  // The employer it joins keeps what it has; the gaps come from this one.
  keep(toKey, { ...moving, ...Object.fromEntries(Object.entries(target).filter(([, x]) => x !== undefined)), payrollNames });
  next[fromKey] = { linkTo: name };
  // Names linked into the old one now go straight to the new one.
  for (const [k, v] of Object.entries(next)) {
    if (k === fromKey || !v.linkTo || claimEmployerKey(v.linkTo) !== fromKey) continue;
    keep(k, { ...v, linkTo: k === toKey ? undefined : name });
  }
  return {
    claimEmployers: next,
    claimStubs: stubs.map(s => (typeof s.employer === 'string' && claimEmployerKey(s.employer) === fromKey ? { ...s, employer: name } : s)),
  };
}


/**
 * A pay stub, summed up: who paid, the pay period, its hours and gross.
 * For work that isn't on the calendar, the stub stands in for it on the
 * claim. Kept with your synced settings.
 */
export interface ClaimStub {
  id: string;
  employer: string;
  /** The pay period, YYYY-MM-DD, both days included. */
  start: string;
  end: string;
  hours: number;
  gross: number;
  /** The days it lists hours for, when it itemizes them: what lets it go on the calendar. */
  days?: { date: string; hours: number }[];
  /** Its straight-time rate, when printed. */
  rate?: number;
  /**
   * Not averaged over its weeks: a bulk total (a year's earnings, say) that,
   * spread evenly, would put the same made-up amount in every week. It counts
   * under its employer and in the totals, in no one week.
   */
  noWeeks?: boolean;
  /** From before stubs were believed by default: its pay counted for the calendar's shifts. Now always so, unless useEstimate. */
  usePay?: boolean;
  /**
   * The calendar's estimate for the shifts it covers counts instead of the
   * stub's pay. A stub is believed unless you say otherwise: it's what was
   * actually paid, and the calendar only places it and checks it.
   */
  useEstimate?: boolean;
  /**
   * The calendar shifts this stub paid, when you've said which. Its
   * employer's other shifts in its dates count from the calendar, as their
   * own pay. Unset: every one of them, as before.
   */
  shiftIds?: string[];
  /** Looked at and tied to no shift: it paid work that isn't on the calendar (owner, 2026-12-06: "none of these"). */
  noShifts?: boolean;
  /** The pay date (check or deposit date), beside the pay period's dates worked. */
  paidOn?: string;
  /** The stub's own weeks, when it breaks its hours or pay down by week: where it counts. */
  weeks?: StubWeek[];
  /** A day in the claim week you said it counts in, whole: its pay period crosses weeks and it wasn't split by its days. */
  week?: string;
  /** Anything you wrote on it: what it was for, a check number. Never counted. */
  note?: string;
  /** Its take-home (net pay), when read: kept apart from the gross and never counted. */
  net?: number;
  /** The payroll service that issued it (Backstage Payroll Services): who the claim may know it by. */
  payrollCompany?: string;
  /** The show or production printed on it. */
  job?: string;
  /** Union dues paid on it, every line together, and each line (dues, PAC). Never counted in the claim. */
  dues?: number;
  duesLines?: { label: string; amount: number }[];
  /** Taxes taken from it, all together. Never counted in the claim. */
  tax?: number;
  /** Vacation pay on it, and its percent when its row prints one (4 for 0.0400). Part of the gross. */
  vacation?: number;
  vacationPercent?: number;
  /** Put on the claim from the pay stub on this calendar shift (its id). */
  fromShift?: string;
  /** Read off the stub photo on this payment (its id). */
  fromPayment?: string;
  /**
   * Its picture, as it was read (anything private painted out first): a
   * reference into the account's private stub storage, shown as its proof.
   * Never the image itself, which would fill the ledger.
   */
  photo?: string;
  createdAt: string;
}

/** Sent on window to unfold the claim's list of pay stubs, so a stub's row can be shown in it. */
export const OPEN_STUB_LIST_EVENT = 'show-flow:open-stub-list';

/** One week of a stub, as it prints it: "Week ending 01/31 9.00 hrs $559.74". */
export interface StubWeek {
  start?: string;
  end: string;
  hours?: number;
  gross?: number;
}

/** One calendar shift a stub covers: its estimate, and its share of what the stub says. */
export interface CoveredShift {
  jobId: string;
  date: string;
  hours: number;
  rate?: number;
  estimate: number;
  /** Its part of the stub's gross, shared as the estimates are. */
  share: number;
}

/** A stub counted without being averaged over its weeks (see ClaimStub.noWeeks). */
export interface ClaimUnsplit {
  stubId: string;
  employer: string;
  /** The day it was paid, when known. */
  paidOn?: string;
  /** The part of its pay period inside the claim's dates. */
  start: string;
  end: string;
  hours: number;
  gross: number;
}

/**
 * What became of a stub on a claim. Nothing is counted twice:
 * - counted: the calendar had nothing for that employer in its pay period;
 * - calendar: the calendar has those shifts, and they count: at the app's
 *   estimate, or (with "use stub pay" on) with the stub's own gross and
 *   hours shared out over their weeks;
 * - duplicate: another stub has the same employer and pay period, and that
 *   one counts;
 * - overlap: another stub for the same employer covers some of the same
 *   days, and that one counts until the dates are put right.
 */
export interface StubUse {
  stub: ClaimStub;
  /** The employer it is under on the claim: the calendar's name for it when one matches. */
  employer: string;
  status: 'counted' | 'calendar' | 'duplicate' | 'overlap';
  /** The stub it repeats or overlaps. */
  matchedWith?: ClaimStub;
  /** Counted: status is 'counted'. */
  used: boolean;
  /** Shifts the calendar has for it instead, and what the app estimates they paid. */
  shifts: number;
  estimate: number;
  /** Those shifts, one by one. */
  covered?: CoveredShift[];
  /** Its pay stands in for their estimates: believed, as stubs are unless told otherwise. */
  usesPay?: boolean;
  /**
   * How far the stub is from the calendar's shifts in its pay period: its
   * gross less their estimate, its hours less theirs (when it has hours).
   * farOff when it's more than a little: hours the calendar doesn't have, or
   * a rate that isn't right.
   */
  check?: { gross: number; hours?: number; farOff: boolean };
  /** What put it in its weeks: its own weeks, the days it lists, the week you chose, its shifts on the calendar, or its pay period. */
  placedBy?: 'weeks' | 'days' | 'chosen' | 'shifts' | 'period' | 'oneDay';
  /** Its employer's shifts in its dates that you said it didn't pay: they count from the calendar. */
  left?: CoveredShift[];
  /**
   * When its hours fall well short of the calendar's in its dates: the shifts
   * its hours fit, to keep it to just those. Only a suggestion, and only when
   * one set of shifts fits clearly better than any other.
   */
  fits?: string[];
  /** The day it was paid: printed on it, else its payment's, else its shift's paycheck's. */
  paidOn?: string;
  /** Why its gross may be the take-home (see stubGrossDoubt): not believed over the calendar while it is. */
  doubt?: string;
}

export interface ClaimSummary {
  weeks: ClaimWeek[];
  employers: ClaimEmployer[];
  /**
   * Who you worked for longest, which a claim can ask. Two ways, since they
   * can be different employers: the longest stretch, first day to last
   * (more days worked breaks a tie), and the most days worked (more hours
   * breaks a tie).
   */
  longest?: { byStretch: string; byDays: string };
  hours: number;
  gross: number;
  /** The part of the gross that's still the app's estimate: no stub and no money behind it. */
  estimated: number;
  /** The pay stubs with pay periods in the range, and whether each was counted. */
  stubs: StubUse[];
  /** Stubs counted in the totals and under their employer, not in any week. */
  unsplit: ClaimUnsplit[];
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
/** A real YYYY-MM-DD day. A stored "Nov 5" isn't one and is left out. */
export const isClaimDay = (value: unknown): value is string =>
  typeof value === 'string' && ISO.test(value) && isValid(parseISO(value));

const iso = (d: Date) => format(d, 'yyyy-MM-dd');
const cents = (n: number) => Math.round(n * 100) / 100;

/** Money by pay date, to the cent, without what came to nothing (an estimate taken out for a stub's pay). */
function cleanPayDates(by: Record<string, { gross: number; estimated: number }>): Record<string, { gross: number; estimated: number }> {
  const out: Record<string, { gross: number; estimated: number }> = {};
  for (const [date, v] of Object.entries(by)) {
    const gross = cents(v.gross);
    if (Math.abs(gross) < 0.005) continue;
    out[date] = { gross, estimated: Math.max(0, cents(v.estimated)) };
  }
  return out;
}
export const claimMoney = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** The most hours one day's work comes to: a stub with no more than this, and no days listed, was one day. */
const ONE_DAY_HOURS = 16;

/** A money or hours figure as typed: "$1,234.50" is 1234.5. Not a number is NaN. */
export function readAmount(text: string): number {
  const t = text.replace(/[$,\s]/g, '');
  return t === '' ? NaN : Number(t);
}

/**
 * Two stubs for the same days that are two paychecks: paid on different
 * days (a check for the week, then another for the same week's overtime or
 * a correction). Without both pay dates there's no telling, and the same
 * days are taken as the same paycheck.
 */
export const otherCheck = (a: Partial<Pick<ClaimStub, 'paidOn'>>, b: Partial<Pick<ClaimStub, 'paidOn'>>) =>
  !!a.paidOn && !!b.paidOn && a.paidOn !== b.paidOn;

/**
 * Two stubs' pay periods share enough days to be the same paycheck, or part
 * of it: at least half the shorter one's days. Next weeks that share only the
 * day one ends and the other starts are two paychecks, each its own week
 * (Reliant, May 2026: May 11 - 17 and May 17 - 23; linking the two names
 * dropped the second, $1,400). A date that can't be read: any shared day.
 */
export function stubsOverlap(a: Pick<ClaimStub, 'start' | 'end'>, b: Pick<ClaimStub, 'start' | 'end'>): boolean {
  if (!(a.start <= b.end && b.start <= a.end)) return false;
  if (![a.start, a.end, b.start, b.end].every(isClaimDay)) return true;
  const days = (from: string, to: string) => differenceInCalendarDays(parseISO(to), parseISO(from)) + 1;
  const shared = days(a.start > b.start ? a.start : b.start, a.end < b.end ? a.end : b.end);
  const shorter = Math.min(days(a.start, a.end), days(b.start, b.end));
  return shorter <= 0 || shared * 2 >= shorter;
}

/**
 * Pay stubs that look like one paycheck saved under two employer names: the
 * same gross to the cent, pay periods that overlap, and names that aren't one
 * employer's (Jan 2026: $1,361.92 for Jan 25 - Feb 7 saved as "Cast & Crew
 * Productions" and as "COAST TO COAST PRODUCTION SUPPORT"). Only pointed out:
 * which name is right is on the stub, so neither is dropped. Each pair once.
 */
export function stubsSavedTwice(stubs: ClaimStub[]): [ClaimStub, ClaimStub][] {
  const ok = stubs.filter(s => isClaimDay(s.start) && isClaimDay(s.end) && s.end >= s.start && Number(s.gross) > 0 && typeof s.employer === 'string');
  const out: [ClaimStub, ClaimStub][] = [];
  for (let i = 0; i < ok.length; i++) {
    for (let j = i + 1; j < ok.length; j++) {
      const [a, b] = [ok[i], ok[j]];
      if (Math.round(a.gross * 100) !== Math.round(b.gross * 100)) continue;
      if (a.start > b.end || b.start > a.end) continue;
      if (sameEmployerKey(a.employer) === sameEmployerKey(b.employer)) continue;
      out.push([a, b]);
    }
  }
  return out;
}

/**
 * The stub already kept for the same employer and the same pay period, if
 * there is one: adding it again would only be a copy.
 */
export function sameStub(list: ClaimStub[], stub: Pick<ClaimStub, 'employer' | 'start' | 'end'> & Partial<Pick<ClaimStub, 'paidOn'>>, except?: string): ClaimStub | undefined {
  // "Live Nation Worldwide, Inc" and "…, Inc." are one employer.
  const key = sameEmployerKey(stub.employer);
  return list.find(o => o.id !== except && sameEmployerKey(o.employer) === key && o.start === stub.start && o.end === stub.end && !otherCheck(o, stub));
}


/** Employers' claim details as stored, made safe to read: text trimmed, days only if real. */
/** Payroll names as stored: text only, trimmed, each once (ignoring case), at most 10. None: undefined. */
export function cleanPayrollNames(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const x of raw) {
    if (typeof x !== 'string') continue;
    const name = x.trim().replace(/\s+/g, ' ');
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push(name);
    if (out.length >= 10) break;
  }
  return out.length ? out : undefined;
}

export function cleanClaimEmployers(raw: unknown): Record<string, ClaimEmployerInfo> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, ClaimEmployerInfo> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!value || typeof value !== 'object') continue;
    const v = value as Record<string, unknown>;
    const text = (x: unknown) => (typeof x === 'string' && x.trim() ? x.trim() : undefined);
    const info: ClaimEmployerInfo = {
      claimName: text(v.claimName), address: text(v.address), phone: text(v.phone), note: text(v.note),
      payrollNames: cleanPayrollNames(v.payrollNames),
      firstDay: isClaimDay(v.firstDay) ? v.firstDay : undefined,
      lastDay: isClaimDay(v.lastDay) ? v.lastDay : undefined,
      linkTo: text(v.linkTo) && claimEmployerKey(text(v.linkTo)!) !== claimEmployerKey(key) ? text(v.linkTo) : undefined,
    };
    if (info.firstDay && info.lastDay && info.lastDay < info.firstDay) [info.firstDay, info.lastDay] = [info.lastDay, info.firstDay];
    const kept = Object.fromEntries(Object.entries(info).filter(([, x]) => x !== undefined)) as ClaimEmployerInfo;
    if (Object.keys(kept).length > 0) out[claimEmployerKey(key)] = kept;
  }
  return out;
}

/** The claim's dates as stored: both real days, and a day of the week for its end (Saturday if not). */
export function cleanClaimRange(raw: unknown): { from: string; through: string; weekEnd: WeekEnd } | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  if (!isClaimDay(r.from) || !isClaimDay(r.through)) return undefined;
  const w = Number(r.weekEnd);
  return { from: r.from, through: r.through, weekEnd: (Number.isInteger(w) && w >= 0 && w <= 6 ? w : 6) as WeekEnd };
}

/** The weeks ticked off as checked: real days only, each once. */
export function cleanChecked(raw: unknown): string[] {
  return Array.isArray(raw) ? [...new Set(raw.filter(isClaimDay))].sort() : [];
}

/**
 * Shifts kept on the calendar but left off the claim, by id: each once. A
 * shift deleted "only from the claim" goes here, and comes back with Put back.
 */
export function cleanLeftOut(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((x): x is string => typeof x === 'string').map(x => x.trim()).filter(Boolean))];
}

/**
 * The days a stub lists hours for, made safe: real days inside its pay
 * period, hours above nothing, one entry a day (ST, OT and DT on a day added
 * together). Undefined when there are none.
 */
export function stubWeeks(raw: unknown, start: string, end: string): StubWeek[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: StubWeek[] = [];
  for (const w of raw) {
    if (!w || typeof w !== 'object') continue;
    const r = w as Record<string, unknown>;
    const wEnd = isClaimDay(r.end) ? r.end : isClaimDay(r.weekEnding) ? r.weekEnding : undefined;
    if (!wEnd) continue;
    // Within a week of the pay period, either side: a week printed for another stub isn't this one's.
    if (wEnd < iso(addDays(parseISO(start), -7)) || wEnd > iso(addDays(parseISO(end), 7))) continue;
    const hours = Number(r.hours);
    const gross = Number(r.gross);
    if (!(hours > 0) && !(gross > 0)) continue;
    out.push({
      end: wEnd,
      ...(isClaimDay(r.start) && r.start <= wEnd ? { start: r.start } : {}),
      ...(hours > 0 ? { hours: Math.round(hours * 1000) / 1000 } : {}),
      ...(gross > 0 ? { gross: cents(gross) } : {}),
    });
  }
  return out.length ? out.sort((a, b) => a.end.localeCompare(b.end)) : undefined;
}

export function stubDays(raw: unknown, start: string, end: string): { date: string; hours: number }[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const byDay = new Map<string, number>();
  for (const d of raw) {
    if (!d || typeof d !== 'object') continue;
    const { date, hours } = d as Record<string, unknown>;
    const h = Number(hours);
    if (!isClaimDay(date) || date < start || date > end || !(h > 0)) continue;
    byDay.set(date, (byDay.get(date) ?? 0) + h);
  }
  const days = [...byDay].sort(([a], [b]) => a.localeCompare(b)).map(([date, hours]) => ({ date, hours: Math.round(hours * 1000) / 1000 }));
  return days.length ? days : undefined;
}

/**
 * Stubs as stored, made safe to read: no employer, a pay period that isn't
 * real dates, or neither hours nor pay, and it's left out. An end before the
 * start is the same days turned round.
 */
export function cleanStubs(raw: unknown): ClaimStub[] {
  if (!Array.isArray(raw)) return [];
  const out: ClaimStub[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const employer = typeof r.employer === 'string' ? r.employer.trim() : '';
    const hours = Number(r.hours);
    const gross = Number(r.gross);
    if (typeof r.id !== 'string' || !employer || !isClaimDay(r.start) || !isClaimDay(r.end)) continue;
    const h = Number.isFinite(hours) && hours > 0 ? hours : 0;
    const g = Number.isFinite(gross) && gross > 0 ? cents(gross) : 0;
    if (h === 0 && g === 0) continue;
    const [start, end] = r.start <= r.end ? [r.start, r.end] : [r.end, r.start];
    out.push({
      id: r.id, employer, start, end, hours: h, gross: g, createdAt: typeof r.createdAt === 'string' ? r.createdAt : '',
      ...(stubDays(r.days, start, end) ? { days: stubDays(r.days, start, end) } : {}),
      ...(Number(r.rate) > 0 ? { rate: Number(r.rate) } : {}),
      ...(r.noWeeks === true ? { noWeeks: true } : {}),
      ...(r.usePay === true ? { usePay: true } : {}),
      ...(r.useEstimate === true ? { useEstimate: true } : {}),
      ...(r.noShifts === true ? { noShifts: true } : {}),
      ...(Array.isArray(r.shiftIds) ? { shiftIds: (r.shiftIds as unknown[]).filter((x): x is string => typeof x === 'string') } : {}),
      ...(isClaimDay(r.paidOn) ? { paidOn: r.paidOn } : {}),
      ...(stubWeeks(r.weeks, start, end) ? { weeks: stubWeeks(r.weeks, start, end) } : {}),
      ...(isClaimDay(r.week) ? { week: r.week } : {}),
      ...(typeof r.note === 'string' && r.note.trim() ? { note: r.note.trim() } : {}),
      ...(Number(r.net) > 0 && Number.isFinite(Number(r.net)) ? { net: cents(Number(r.net)) } : {}),
      ...(typeof r.payrollCompany === 'string' && r.payrollCompany.trim() ? { payrollCompany: r.payrollCompany.trim() } : {}),
      ...(typeof r.job === 'string' && r.job.trim() ? { job: r.job.trim() } : {}),
      ...(Number(r.dues) > 0 && Number.isFinite(Number(r.dues)) ? { dues: cents(Number(r.dues)) } : {}),
      ...(Array.isArray(r.duesLines) ? (() => {
        const lines = (r.duesLines as unknown[]).flatMap(l => {
          const o = l as Record<string, unknown> | null;
          return o && typeof o.label === 'string' && Number(o.amount) > 0 && Number.isFinite(Number(o.amount)) ? [{ label: o.label, amount: cents(Number(o.amount)) }] : [];
        });
        return lines.length > 0 ? { duesLines: lines } : {};
      })() : {}),
      ...(Number(r.tax) > 0 && Number.isFinite(Number(r.tax)) ? { tax: cents(Number(r.tax)) } : {}),
      ...(Number(r.vacation) > 0 && Number.isFinite(Number(r.vacation)) ? { vacation: cents(Number(r.vacation)) } : {}),
      ...(Number(r.vacationPercent) > 0 && Number(r.vacationPercent) < 100 ? { vacationPercent: Number(r.vacationPercent) } : {}),
      ...(typeof r.fromShift === 'string' ? { fromShift: r.fromShift } : {}),
      ...(typeof r.fromPayment === 'string' ? { fromPayment: r.fromPayment } : {}),
      // A stored reference only (see stubStorage): never an image kept inline.
      ...(typeof r.photo === 'string' && r.photo.startsWith('storage:') ? { photo: r.photo } : {}),
    });
  }
  return out;
}

/** The last day of the week a day is in: the next Saturday, or whichever day weeks end on. */
export function weekEndingFor(day: string, weekEnd: WeekEnd = 6): string {
  const d = parseISO(day);
  return iso(addDays(d, (weekEnd - d.getDay() + 7) % 7));
}

/** The employer a shift counts under on the claim: its own name where the client matches one. */
export const claimEmployerOf = (job: Job, employers: Employer[]) => employerOf(job, employers).name;

/**
 * An employer the app couldn't name: a shift saved as "Unknown", "N/A",
 * "TBD", or with no employer at all. A claim needs who you worked for, so
 * these are shown with what the shift says, to be put right.
 */
export function isUnclearEmployer(name: string): boolean {
  return /^(unknown|no employer named|n\/?a|tbd|none|\?+|-+)$/i.test(name.trim()) || name.trim() === '';
}

/** Words a company's name ends in that say nothing about which company it is. */
const COMPANY_WORDS = /\b(llc|inc|incorporated|corp|corporation|co|company|ltd|lp|llp|group|management|services|service|productions?|usa)\b\.?/gi;

/**
 * Who a shift the app couldn't name was most likely for, from what's written
 * on it (its notes, name and venue), among the employers you've worked for:
 * "Worked for island creative" is ISLAND CREATIVE MANAGEMENT LLC. Undefined
 * when nothing on it names one.
 */
export function suggestEmployer(job: Partial<Pick<Job, 'notes' | 'name' | 'venue'>>, known: string[]): string | undefined {
  const text = ` ${[job.notes, job.name, job.venue].filter(Boolean).join(' ').toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;
  let best: { name: string; length: number } | undefined;
  for (const name of known) {
    if (isUnclearEmployer(name)) continue;
    const core = name.toLowerCase().replace(COMPANY_WORDS, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
    if (core.length < 3) continue;
    // Its first two words, or its one: enough to know it, short of the legal tail.
    const words = core.split(' ').slice(0, 2).join(' ');
    if (text.includes(` ${words} `) && (!best || words.length > best.length)) best = { name, length: words.length };
  }
  return best?.name;
}

/** The employer a shift is for, by its own name where the client matches one, and who paid. */
function employerOf(job: Job, employers: Employer[]): { name: string; paidBy?: string } {
  const client = job.client?.trim();
  if (!client) return { name: 'No employer named' };
  const employer = resolveEmployer(client, employers);
  const name = employer?.name ?? client;
  const paidBy = (job.payrollCompany ?? employer?.payrollCompany)?.trim();
  return { name, paidBy: paidBy && paidBy.toLowerCase() !== name.toLowerCase() ? paidBy : undefined };
}

/** The name the claim lists a shift's work under: a stub that paid it goes under the same one. */
export const claimEmployerOfShift = (job: Job, employers: Employer[]): string => employerOf(job, employers).name;

/** A pay stub read on a calendar shift that the claim doesn't have yet. */
export interface ShiftStubOffClaim {
  /** The shift it was added to. */
  jobId: string;
  /** The claim stub it would be: under the shift's employer, paying the shifts the calendar matches it to. */
  stub: Omit<ClaimStub, 'id' | 'createdAt'>;
}

/**
 * Pay stubs on calendar shifts that aren't on the claim, so they can be
 * added to it (owner, 2026-12-01: shift data should link to unemployment
 * too). Only one in the claim's dates, with a pay period and a gross; not one
 * the claim already has for the same pay period and gross, to the cent,
 * whatever name it's under; and the same stub on two shifts is one.
 *
 * It goes under the employer the claim lists the shift by, paying the shifts
 * the calendar matches it to. The days it lists hours for come too, but only
 * when each is a day those shifts were worked: a stub that prints a whole
 * week under its last day would put the pay in the wrong claim week.
 */
/** Which shift's stub a claim stub is, for leaving it off once you've taken it off. */
export const claimShiftStubKey = (jobId: string, stub: Pick<ClaimStub, 'start' | 'end' | 'gross'>) =>
  `${jobId}|${stub.start}|${stub.end}|${Math.round((Number(stub.gross) || 0) * 100)}`;

/**
 * An employer taken off the claim: its pay stubs deleted, and its shifts
 * left off the claim, never off the calendar. A stub that came from a shift
 * is kept off, or it would come straight back.
 */
export function claimWithoutEmployer(
  prefs: { claimStubs: ClaimStub[]; claimLeftOut: string[]; claimShiftSkipped?: string[] }, stubIds: string[], shiftIds: string[],
): { claimStubs: ClaimStub[]; claimLeftOut: string[]; claimShiftSkipped: string[] } {
  const ids = new Set(stubIds);
  const gone = prefs.claimStubs.filter(s => ids.has(s.id));
  return {
    claimStubs: prefs.claimStubs.filter(s => !ids.has(s.id)),
    claimLeftOut: [...new Set([...prefs.claimLeftOut, ...shiftIds])],
    claimShiftSkipped: [...new Set([...(prefs.claimShiftSkipped ?? []), ...gone.filter(s => s.fromShift).map(s => claimShiftStubKey(s.fromShift!, s))])],
  };
}

export function shiftStubsOffClaim(jobs: Job[], employers: Employer[], claimStubs: ClaimStub[], from: string, through: string): ShiftStubOffClaim[] {
  const key = (start: string, end: string, gross: number) => `${start}|${end}|${Math.round(gross * 100)}`;
  const seen = new Set(claimStubs.map(s => key(s.start, s.end, Number(s.gross) || 0)));
  // Its claim copy, whatever period it has now: a period put right later isn't a new stub.
  const fromShifts = new Set(claimStubs.map(s => s.fromShift).filter(Boolean));
  const out: ShiftStubOffClaim[] = [];
  for (const job of jobs) {
    const p = job.stubParsed;
    if (!p || job.status === 'cancelled' || fromShifts.has(job.id)) continue;
    const start = p.payPeriodStart;
    const end = p.payPeriodEnd;
    const gross = Number(p.grossPay);
    if (!isClaimDay(start) || !isClaimDay(end) || end < start || !(gross > 0)) continue;
    if (end < from || start > through) continue;
    const k = key(start, end, gross);
    if (seen.has(k)) continue;
    seen.add(k);
    const matched = (matchStubToShifts(p, jobs)?.jobs ?? []).filter(j => j.status !== 'cancelled');
    const covers = matched.length > 0 ? matched : [job];
    const workedOn = new Set(covers.map(j => j.date));
    const listed = (p.hoursBreakdown ?? []).filter(b => isClaimDay(b.date) && b.date >= start && b.date <= end && Number(b.hours) > 0);
    const byDay = new Map<string, number>();
    for (const b of listed) byDay.set(b.date, (byDay.get(b.date) ?? 0) + Number(b.hours));
    const daysFit = byDay.size > 0 && [...byDay.keys()].every(d => workedOn.has(d));
    const listedHours = listed.reduce((t, b) => t + Number(b.hours), 0);
    const hours = Number(p.totalHours) > 0 ? Number(p.totalHours) : listedHours;
    out.push({
      jobId: job.id,
      stub: {
        employer: employerOf(job, employers).name,
        start, end,
        hours: roundHours(hours),
        gross: cents(gross),
        ...(Number(p.netPay) > 0 ? { net: cents(Number(p.netPay)) } : {}),
        fromShift: job.id,
        shiftIds: covers.map(j => j.id),
        ...(daysFit ? { days: [...byDay].sort((a, b) => a[0].localeCompare(b[0])).map(([date, h]) => ({ date, hours: roundHours(h) })) } : {}),
        // No photo of its own: the claim's proof shows the stub photo on a shift it pays.
        ...(Number(p.hourlyRate) > 0 ? { rate: Number(p.hourlyRate) } : {}),
      },
    });
  }
  return out.sort((a, b) => a.stub.start.localeCompare(b.stub.start));
}

const EMPTY: ClaimSummary = { weeks: [], employers: [], hours: 0, gross: 0, estimated: 0, stubs: [], unsplit: [] };

/**
 * How long you worked for an employer, first day to last, both counted, in
 * the years and months a claim asks for, and the days left over.
 */
export function yearsMonths(firstDay: string, lastDay: string): { years: number; months: number; days: number } {
  const start = parseISO(firstDay);
  const after = addDays(parseISO(lastDay), 1);
  const total = differenceInMonths(after, start);
  return { years: Math.floor(total / 12), months: total % 12, days: differenceInCalendarDays(after, addMonths(start, total)) };
}

/** "1 year, 3 months", "0 years, 4 months", or "0 years, 0 months (12 days)" under a month. */
export function howLongText(firstDay: string, lastDay: string): string {
  const { years, months, days } = yearsMonths(firstDay, lastDay);
  const ym = `${years} year${years === 1 ? '' : 's'}, ${months} month${months === 1 ? '' : 's'}`;
  return years === 0 && months === 0 ? `${ym} (${days} day${days === 1 ? '' : 's'})` : ym;
}
/**
 * An employer's average hours a week (owner, 2026-12-07). Two ways, since a
 * claim form's "hours per week" can mean either: over the weeks you worked
 * for them, and over every week from their first work week to their last
 * (weeks with none count as 0). Weeks with no hours or a bad date are skipped.
 */
export function weeklyHours(weeks: { weekEnding: string; hours: number }[]): { worked: number; weeksWorked: number; overall: number; spanWeeks: number } | null {
  const real = weeks.filter(w => isClaimDay(w.weekEnding) && Number.isFinite(w.hours) && w.hours > 0);
  if (real.length === 0) return null;
  const total = real.reduce((n, w) => n + w.hours, 0);
  const ends = real.map(w => w.weekEnding).sort();
  const spanWeeks = Math.round(differenceInCalendarDays(parseISO(ends[ends.length - 1]), parseISO(ends[0])) / 7) + 1;
  const weeksWorked = new Set(ends).size;
  const one = (n: number) => Math.round(n * 10) / 10;
  return { worked: one(total / weeksWorked), weeksWorked, overall: one(total / spanWeeks), spanWeeks };
}

/** Past this many weeks the range is a typo, not a claim. */
const MAX_WEEKS = 600;

/**
 * The shifts a stub's hours fit, when they fall well short of the calendar's
 * in its dates: "13 h" against Sep 19's 11.5 and Portola's 10, 9, 10 and 9 h
 * days is Sep 19. Whole days are matched, not single calls: a check pays
 * days, and a split day's calls go together. The set of days whose hours come
 * closest, within 15% (at least 1.5 h), and only when no other set comes as
 * close: otherwise it's yours to say. Undefined when the hours aren't short,
 * or nothing fits.
 */
export function shiftsStubFits(stub: Pick<ClaimStub, 'hours'>, shifts: Pick<CoveredShift, 'jobId' | 'date' | 'hours'>[]): string[] | undefined {
  const days = new Map<string, { hours: number; ids: string[] }>();
  for (const x of shifts) {
    const day = days.get(x.date) ?? { hours: 0, ids: [] };
    day.hours += x.hours;
    day.ids.push(x.jobId);
    days.set(x.date, day);
  }
  const units = [...days.values()];
  const total = units.reduce((t, d) => t + d.hours, 0);
  if (!(stub.hours > 0) || units.length < 2 || units.length > 14) return undefined;
  const slack = Math.max(1.5, 0.15 * stub.hours);
  if (total - stub.hours <= slack) return undefined;
  let best: { mask: number; off: number } | undefined;
  let tie = false;
  for (let mask = 1; mask < (1 << units.length) - 1; mask++) {
    let hours = 0;
    for (let i = 0; i < units.length; i++) if (mask & (1 << i)) hours += units[i].hours;
    const off = Math.abs(hours - stub.hours);
    if (!best || off < best.off - 0.01) { best = { mask, off }; tie = false; } else if (Math.abs(off - best.off) <= 0.01) tie = true;
  }
  if (!best || tie || best.off > slack) return undefined;
  return units.filter((_, i) => best!.mask & (1 << i)).flatMap(d => d.ids);
}

/**
 * A "Mark paid" tap: your word at the estimate, never money. Sharing a real
 * paycheck over its shifts, a guess doesn't hold any of them. It used to: the
 * days it was given stayed with it, and the check paid only the day it was
 * put on (Palace of Fine Arts, Oct 16 2026: the night call kept its estimate
 * on top of the stub's gross, $868.14 for $584.17).
 */
const isGuess = (i: Income) => proofKindOf(i) === 'marked';

/**
 * The day each shift was paid: the date of the paycheck that paid it, the
 * last one when it came in parts. A deposit and the stub for the same pay
 * are one paycheck, dated by the earlier (the check date, not the day the
 * bank showed it). A "Mark paid" counts, on the day you said it was paid.
 * A Local 8 savings-plan payout never paid a shift.
 */
export function shiftPayDates(jobs: Job[], income: Income[], employers: Employer[], payer: PayerProfile): Map<string, string> {
  const out = new Map<string, string>();
  const dated = income.filter(c => c.status === 'paid' && c.jobId && isClaimDay(c.date) && !isSavingsPlanPayout(c.client, c.description));
  if (dated.length === 0) return out;
  // A "Mark paid" stands for its project's pay until a real record of that
  // project's pay comes in, then the real one's date counts. Project by
  // project: one real check anywhere in the ledger used to drop every Mark
  // paid, and their shifts read "not paid yet" (2026-12-06).
  const keys = projectKeysFor(jobs, employers);
  const projectOf = (c: Income) => keys.get(c.jobId ?? '') ?? c.jobId ?? '';
  const realIn = new Set(dated.filter(c => c.matchProof?.kind !== 'marked').map(projectOf));
  const paid = dated.filter(c => c.matchProof?.kind !== 'marked' || !realIn.has(projectOf(c)));
  const groups = samePaycheckGroups(paid);
  const dropped = new Set(groups.flatMap(g => g.repeats.map(c => c.id)));
  const once = income.filter(i => !dropped.has(i.id));
  const shared = paidWork(jobs, once, employers, payer);
  for (const { first, repeats } of groups) {
    const date = [first, ...repeats].map(c => c.date).filter(isClaimDay).sort()[0];
    for (const j of shiftsPaidBy(first, jobs, once, employers, payer, shared)) {
      const was = out.get(j.id);
      if (!was || date > was) out.set(j.id, date);
    }
  }
  return out;
}

/**
 * Everything worked from `from` through `through`, both included: every week
 * in the range (a week with no work is there with nothing in it, so none gets
 * skipped), and every employer. Shifts that were cancelled, are still a plan,
 * or have a date that isn't one are left out.
 *
 * A pay stub counts where the calendar has nothing for its employer in its
 * pay period: its hours and gross are spread evenly over the period's days,
 * so a two-week stub puts half in each week. Where the calendar does have
 * those shifts, they count as they are, and the stub sits beside them to
 * check. With useStubPay on, the stub's own gross and hours (what was
 * actually paid) take the place of the app's estimate for them instead,
 * shared out as the shifts are: an option, since it evens the stub's pay
 * over the shifts rather than keeping each shift's own figure. Either way
 * nothing is counted twice.
 */

/**
 * A payment's gross, only when it's known: typed in as the gross, or read as
 * the gross off its stub. A payment's amount is the take-home that landed,
 * never the gross, so it's never used for one: the claim asks for gross pay,
 * and net standing in for it under-reports every week it touches.
 */
export function knownGross(payment: Income, jobs?: Job[]): number | undefined {
  const typed = payment.matchProof?.typed;
  if (typed?.as === 'gross' && Number(typed.gross) > 0 && Number.isFinite(Number(typed.gross))) return cents(Number(typed.gross));
  const amount = Number(payment.amount);
  const read = Number(payment.matchProof?.read?.gross);
  // A gross under what landed was misread: nothing is added to make take-home.
  if (read > 0 && Number.isFinite(read) && read + 0.005 >= amount) return cents(read);
  // A stub photo added on its shift keeps its figures on the shift: its
  // gross, when its take-home is this payment (Stanford, Sep 2026: $925.83
  // gross on the shift, its $718.52 payment with no gross of its own).
  const stub = jobs && payment.jobId ? jobs.find(j => j.id === payment.jobId)?.stubParsed : undefined;
  if (stub) {
    const { gross, net } = settleGrossNet(Number(stub.grossPay), Number(stub.netPay) > 0 ? Number(stub.netPay) : undefined);
    if (gross > 0 && net !== undefined && Math.abs(net - amount) < 0.005) return gross;
  }
  return undefined;
}

/**
 * A shift's gross wages as a pay stub prints them: the app's gross, plus the
 * vacation pay (fringe) that comes in the same check. The app keeps vacation
 * apart from its gross elsewhere; a claim asks for wages, and a stub's gross
 * has it in (Yerba Buena, Sep 2026: 16 h at $57.39 + 8% = $991.68 gross).
 */
export function wagesGross(job: Job, jobs: Job[], employers: Employer[], payer: PayerProfile): number {
  // A gross you typed for it is what it was paid (shiftGross).
  const typed = typedGross(job);
  if (typed !== undefined) return typed;
  const b = jobPayBreakdown(job, jobs, employers, payer);
  return b.gross + b.vacation;
}

/**
 * Whether a stub's pay is shared over its shifts as their estimates are:
 * only when every shift worked has one. A shift with hours and no rate would
 * get none of it, so then it goes by hours (Bristol Riverside, Jun 2026: the
 * Jun 28 shift had no rate, and the stub's $287.75 all went on Jun 27).
 */
export function sharesByEstimate(shifts: { gross: number; hours: number }[]): boolean {
  return shifts.some(x => x.gross > 0) && shifts.every(x => x.gross > 0 || x.hours <= 0);
}

/**
 * Gross from the pay stubs of the payments for your shifts (knownGross: read
 * off the stub, or typed as the gross). A stub is what was really paid, so it
 * takes the place of the app's estimate, rate or no rate; without a stub the
 * estimate stands. One paycheck counts once: a deposit and the stub for the
 * same pay are one (samePaycheckGroups), the stub's gross counted. Shared over
 * the shifts it paid as their estimates are, else by hours, else evenly. A
 * Local 8 savings-plan payout is never pay for a shift.
 */
export function checkPayFromStubs(jobs: Job[], income: Income[], employers: Employer[], payer: PayerProfile): Map<string, number> {
  const out = new Map<string, number>();
  const paid = income.filter(c => c.status === 'paid' && c.jobId && !isSavingsPlanPayout(c.client, c.description));
  const groups = samePaycheckGroups(paid, { money: true }).map(({ first, repeats }) => {
    const all = [first, ...repeats];
    return { all, check: all.find(c => knownGross(c, jobs) !== undefined) };
  });
  // Each paycheck once when working out what it paid: its stub, not its deposit too.
  const dropped = new Set(groups.flatMap(g => g.all.filter(c => c !== (g.check ?? g.all[0])).map(c => c.id)));
  const once = income.filter(i => !dropped.has(i.id) && !isGuess(i));
  // Worked out once for every paycheck, not again for each (4 s on a year's checks).
  const shared = groups.some(g => g.check) ? paidWork(jobs, once, employers, payer) : undefined;
  for (const { check } of groups) {
    if (!check) continue;
    const gross = knownGross(check, jobs)!;
    const shifts = shiftsPaidBy(check, jobs, once, employers, payer, shared).filter(j => j.status !== 'cancelled');
    if (shifts.length === 0) continue;
    const estimates = shifts.map(j => wagesGross(j, jobs, employers, payer));
    const estimate = estimates.reduce((x, y) => x + y, 0);
    const hours = shifts.map(j => netHoursWorked(j));
    const total = hours.reduce((x, y) => x + y, 0);
    const byEstimate = sharesByEstimate(shifts.map((_, i) => ({ gross: estimates[i], hours: hours[i] })));
    shifts.forEach((j, i) => {
      const share = byEstimate ? estimates[i] / estimate : total > 0 ? hours[i] / total : 1 / shifts.length;
      out.set(j.id, cents((out.get(j.id) ?? 0) + gross * share));
    });
  }
  return out;
}

/**
 * What came in for shifts the app can't price (no rate) and no stub covers:
 * the payment's amount, shared by hours. It's take-home, so less than the
 * gross, but nearer than the $0 an estimate with no rate comes to (Elliott
 * Lewis, Apr 30 2026: 10 h, no rate, a $445.30 deposit typed in). Only when
 * none of the shifts it paid has an estimate: a shift with a rate keeps its
 * estimated gross, and a stub's gross always wins.
 */
export function netPayForUnpriced(jobs: Job[], income: Income[], employers: Employer[], payer: PayerProfile, checkPay: Map<string, number>): Map<string, number> {
  const out = new Map<string, number>();
  // A "Mark paid" tap is your word at the estimate, not money.
  const paid = income.filter(c => c.status === 'paid' && c.jobId && c.matchProof?.kind !== 'marked' && !isSavingsPlanPayout(c.client, c.description));
  const groups = samePaycheckGroups(paid, { money: true });
  const dropped = new Set(groups.flatMap(g => g.repeats.map(c => c.id)));
  const once = income.filter(i => !dropped.has(i.id) && !isGuess(i));
  const shared = groups.length > 0 ? paidWork(jobs, once, employers, payer) : undefined;
  for (const { first, repeats } of groups) {
    if ([first, ...repeats].some(c => knownGross(c, jobs) !== undefined)) continue;
    const amount = Number(first.amount);
    if (!(amount > 0) || !Number.isFinite(amount)) continue;
    const shifts = shiftsPaidBy(first, jobs, once, employers, payer, shared).filter(j => j.status !== 'cancelled');
    if (shifts.length === 0 || shifts.some(j => checkPay.has(j.id) || wagesGross(j, jobs, employers, payer) > 0)) continue;
    const hours = shifts.map(j => netHoursWorked(j));
    const total = hours.reduce((x, y) => x + y, 0);
    shifts.forEach((j, i) => out.set(j.id, cents((out.get(j.id) ?? 0) + amount * (total > 0 ? hours[i] / total : 1 / shifts.length))));
  }
  return out;
}

/**
 * Money that came in for rated shifts with no stub: their gross worked out
 * from what landed, by the estimate's own take-home share (gross over
 * take-home), so the real money moves the claim, not the estimate (owner,
 * 2026-12-03: "overwrite with the real world money numbers"). A $650
 * deposit where the estimate was $800 gross, $640 take-home, is $812.50
 * gross. Shared over the shifts it paid as their estimates are. A stub's
 * gross always wins; a "Mark paid" tap isn't money; shifts with no rate are
 * netPayForUnpriced's.
 *
 * Left to the estimate: a part payment (under MIN_TAKE_HOME of the
 * estimate's gross), and a W-2 job whose estimate takes nothing out (no tax
 * or dues set up), since its take-home can't be turned back into a gross and
 * counting it as one would shortchange the claim. A 1099 or exempt job takes
 * nothing out for real: its deposit is its gross.
 */
export function depositPayForRated(jobs: Job[], income: Income[], employers: Employer[], payer: PayerProfile, checkPay: Map<string, number>): Map<string, number> {
  const out = new Map<string, number>();
  const paid = income.filter(c => c.status === 'paid' && c.jobId && c.matchProof?.kind !== 'marked' && !isSavingsPlanPayout(c.client, c.description));
  const groups = samePaycheckGroups(paid, { money: true });
  const dropped = new Set(groups.flatMap(g => g.repeats.map(c => c.id)));
  const once = income.filter(i => !dropped.has(i.id) && !isGuess(i));
  const shared = groups.length > 0 ? paidWork(jobs, once, employers, payer) : undefined;
  for (const { first, repeats } of groups) {
    if ([first, ...repeats].some(c => knownGross(c, jobs) !== undefined)) continue;
    const amount = Number(first.amount);
    if (!(amount > 0) || !Number.isFinite(amount)) continue;
    const shifts = shiftsPaidBy(first, jobs, once, employers, payer, shared).filter(j => j.status !== 'cancelled');
    if (shifts.length === 0 || shifts.some(j => checkPay.has(j.id))) continue;
    const gross = shifts.map(j => wagesGross(j, jobs, employers, payer));
    if (gross.some(g => !(g > 0))) continue;
    const estGross = gross.reduce((x, y) => x + y, 0);
    const estNet = shifts.reduce((t, j) => t + jobPayBreakdown(j, jobs, employers, payer).net, 0);
    if (!(estNet > 0) || !Number.isFinite(estNet)) continue;
    if (amount < MIN_TAKE_HOME * estGross) continue;
    const withholds = shifts.some(j => !withholdsNothing(resolveEmployer(j.client ?? '', employers), payer));
    if (withholds && estNet >= estGross * 0.99) continue;
    const worked = amount * (estGross / estNet);
    shifts.forEach((j, i) => out.set(j.id, cents((out.get(j.id) ?? 0) + worked * (gross[i] / estGross))));
  }
  return out;
}

/**
 * Gross and net as read off a stub, put right: the bigger one is the gross
 * (nothing is taken out to make the take-home bigger), so a pair read the
 * wrong way round is turned back.
 */
export function settleGrossNet(gross: number, net?: number): { gross: number; net?: number } {
  const g = Number.isFinite(gross) && gross > 0 ? cents(gross) : 0;
  const n = net !== undefined && Number.isFinite(net) && net > 0 ? cents(net) : undefined;
  if (g > 0 && n !== undefined && n > g) return { gross: n, net: g };
  return n !== undefined ? { gross: g, net: n } : { gross: g };
}

/**
 * Why a stub's gross may really be its take-home, or nothing when it looks
 * right: the same as its net, or less than its hours at its straight rate
 * (overtime only adds to that). Said on the stub, so the right figure can be
 * put in; the claim needs the gross.
 */
export function grossDoubt(stub: { gross: number; net?: number; hours: number; rate?: number }): string | undefined {
  if (!(stub.gross > 0)) return undefined;
  if (stub.net && Math.abs(stub.gross - stub.net) < 0.005) {
    return `Its gross is the same as its take-home (${claimMoney(stub.net)}): the gross may have been read as the net. Check the stub.`;
  }
  const floor = stub.rate && stub.hours > 0 ? stub.rate * stub.hours : 0;
  // A take-home under it says the gross isn't the take-home: the rate or
  // hours were read a little off (Bristol Riverside, Jun 2026: $287.75 gross,
  // $241.69 net, read as 12.75 h at $23; 12.5 h at $23.02 is $287.75).
  const netUnder = stub.net !== undefined && stub.net > 0 && stub.net + 0.005 < stub.gross;
  if (floor > 0 && stub.gross + 1 < floor && !netUnder) {
    return `${roundHours(stub.hours)} h at ${claimMoney(stub.rate!)} is ${claimMoney(floor)}, more than this gross of ${claimMoney(stub.gross)}: that may be the take-home. Check the stub's gross.`;
  }
  return undefined;
}

/**
 * A stub's gross that may really be its take-home: grossDoubt's reasons, or
 * the same amount to the cent as a payment that came in for its pay period.
 * A payment's amount is what landed, so a gross equal to one is the net
 * (Yerba Buena, Sep 2026: saved as $818.67, the Sep 25 deposit's amount).
 */
export function stubGrossDoubt(stub: ClaimStub, income: Income[] = []): string | undefined {
  const own = grossDoubt(stub);
  if (own) return own;
  if (!(stub.gross > 0)) return undefined;
  const until = iso(addDays(parseISO(stub.paidOn && isClaimDay(stub.paidOn) ? stub.paidOn : stub.end), 21));
  const landed = income.find(i => i.status === 'paid' && Math.round(Number(i.amount) * 100) === Math.round(stub.gross * 100)
    && isClaimDay(i.date) && i.date >= stub.start && i.date <= until);
  return landed
    ? `Its gross is the same as the ${claimMoney(stub.gross)} that came in on ${format(parseISO(landed.date), "MMM d, yyyy")}: that's the take-home, not the gross. Check the stub.`
    : undefined;
}

export function claimSummary(
  jobs: Job[],
  employers: Employer[],
  payer: PayerProfile,
  from: string,
  through: string,
  weekEnd: WeekEnd = 6,
  stubs: ClaimStub[] = [],
  info: Record<string, ClaimEmployerInfo> = {},
  useStubPay = false,
  /** Payments: a shift a payment's stub paid counts that stub's gross (checkPayFromStubs). */
  income: Income[] = [],
): ClaimSummary {
  if (!isClaimDay(from) || !isClaimDay(through) || through < from) return EMPTY;

  const weeks = new Map<string, ClaimWeek>();
  const lastEnding = weekEndingFor(through, weekEnd);
  for (let ending = weekEndingFor(from, weekEnd); ending <= lastEnding && weeks.size < MAX_WEEKS; ending = iso(addDays(parseISO(ending), 7))) {
    const first = iso(addDays(parseISO(ending), -6));
    const start = first < from ? from : first;
    const end = ending > through ? through : ending;
    weeks.set(ending, { weekEnding: ending, start, end, partial: start !== first || end !== ending, lines: [], days: 0, hours: 0, gross: 0, pto: 0, estimated: 0, fromStub: false });
  }

  const byEmployer = new Map<string, Omit<ClaimEmployer, 'spanDays' | 'estimated'> & { worked: Set<string> }>();
  const weekDays = new Map<string, Set<string>>();
  // A name linked to another (renamed, or typed another way) counts as that
  // one. Followed a few steps, so a chain of renames ends up in one place.
  const linkedInto = new Map<string, Set<string>>();
  const linkedName = (own: string): string => {
    let name = own;
    for (let i = 0; i < 5; i++) {
      const to = info[claimEmployerKey(name)]?.linkTo;
      if (!to || claimEmployerKey(to) === claimEmployerKey(name)) break;
      name = to;
    }
    if (name !== own) {
      const k = name.toLowerCase();
      linkedInto.set(k, (linkedInto.get(k) ?? new Set<string>()).add(own));
    }
    return name;
  };
  const checkPay = income.length > 0 ? checkPayFromStubs(jobs, income, employers, payer) : new Map<string, number>();
  const netPay = income.length > 0 ? netPayForUnpriced(jobs, income, employers, payer, checkPay) : new Map<string, number>();
  const depositPay = income.length > 0 ? depositPayForRated(jobs, income, employers, payer, checkPay) : new Map<string, number>();
  /** What a shift counts from real money or a stub, if anything: else its estimate counts. */
  const provenPay = (id: string) => checkPay.get(id) ?? netPay.get(id) ?? depositPay.get(id);
  // When each piece of money was paid, beside the week it was earned in.
  const payDay = income.length > 0 ? shiftPayDates(jobs, income, employers, payer) : new Map<string, string>();
  /** A stub's pay date: printed on it, else its payment's, else its shift's paycheck's. '' when none is known. */
  const stubPaid = (stub: ClaimStub): string => {
    if (isClaimDay(stub.paidOn)) return stub.paidOn;
    const pay = stub.fromPayment ? income.find(i => i.id === stub.fromPayment) : undefined;
    if (pay && isClaimDay(pay.date)) return pay.date;
    return (stub.fromShift && payDay.get(stub.fromShift)) || '';
  };
  const notePay = (line: ClaimLine, date: string, gross: number, estimated: number) => {
    const by = (line.byPayDate ??= {});
    const cur = by[date] ?? { gross: 0, estimated: 0 };
    by[date] = { gross: cur.gross + gross, estimated: cur.estimated + estimated };
  };
  for (const job of jobs) {
    if (job.status === 'cancelled' || !isClaimDay(job.date) || job.date < from || job.date > through) continue;
    const week = weeks.get(weekEndingFor(job.date, weekEnd));
    if (!week) continue;
    const estimate = wagesGross(job, jobs, employers, payer);
    // A gross you typed for the shift counts over a stub's share or what landed.
    const typed = typedGross(job);
    const fromCheck = typed === undefined ? checkPay.get(job.id) : undefined;
    const fromNet = typed === undefined && fromCheck === undefined ? netPay.get(job.id) : undefined;
    const fromDeposit = typed === undefined && fromCheck === undefined && fromNet === undefined ? depositPay.get(job.id) : undefined;
    const gross = typed ?? fromCheck ?? fromNet ?? fromDeposit ?? estimate;
    const proven = typed !== undefined || provenPay(job.id) !== undefined;
    const hours = job.pto ? 0 : netHoursWorked(job);
    // Nothing worked or paid: a plan, not work.
    if (gross <= 0 && hours <= 0) continue;
    const own = employerOf(job, employers);
    const name = linkedName(own.name);
    const paidBy = own.paidBy && own.paidBy.toLowerCase() !== name.toLowerCase() ? own.paidBy : undefined;

    // One line an employer a week, however its name was typed ("Odeum", "odeum").
    let line = week.lines.find(l => !l.fromStub && l.employer.toLowerCase() === name.toLowerCase());
    if (!line) week.lines.push(line = { employer: name, hours: 0, gross: 0 });
    if (fromCheck) line.fromCheck = true;
    if (fromNet) line.fromNet = true;
    if (fromDeposit) line.fromDeposit = true;
    if (typed !== undefined) line.fromTyped = true;
    (line.shiftIds ??= []).push(job.id);
    if (!proven) line.estimated = (line.estimated ?? 0) + gross;
    notePay(line, payDay.get(job.id) ?? '', gross, proven ? 0 : gross);
    line.hours += hours;
    line.gross += gross;
    week.hours += hours;
    week.gross += gross;
    if (job.pto) week.pto += gross;
    else weekDays.set(week.weekEnding, (weekDays.get(week.weekEnding) ?? new Set<string>()).add(job.date));

    const id = name.toLowerCase();
    const e = byEmployer.get(id) ?? { name, paidBy, firstDay: job.date, lastDay: job.date, days: 0, hours: 0, gross: 0, worked: new Set<string>() };
    if (!e.paidBy && paidBy) e.paidBy = paidBy;
    if (job.date < e.firstDay) e.firstDay = job.date;
    if (job.date > e.lastDay) e.lastDay = job.date;
    if (!job.pto) e.worked.add(job.date);
    e.hours += hours;
    e.gross += gross;
    byEmployer.set(id, e);
  }

  // The employers the calendar knows, as it spells them: a stub typed another
  // way ("Blackpoint" for "BLACKPOINT PRODUCTION INC.") goes under theirs.
  // Linked names too: "Live Nation Worldwide, Inc" finds "LIVE NATION", that
  // "LIVE NATION / MASONIC" is linked into.
  const calendarNames = [...new Set(jobs.filter(j => j.status !== 'cancelled' && j.client?.trim())
    .flatMap(j => { const own = employerOf(j, employers).name; return [own, linkedName(own)]; }))];
  const stubNames = new Map<string, string>();
  // Payroll names you've given an employer: a stub printed with one goes
  // under that employer. A name two employers both list is left alone.
  const payrollOwners = new Map<string, { name: string; owners: Set<string> }>();
  for (const [key, v] of Object.entries(info)) {
    for (const p of v.payrollNames ?? []) {
      const k = sameEmployerKey(p);
      if (!k) continue;
      const cur = payrollOwners.get(k) ?? { name: p, owners: new Set<string>() };
      cur.owners.add(key);
      payrollOwners.set(k, cur);
    }
  }
  const byPayrollName = (typed: string): string | undefined => {
    let best: { owner: string; score: number } | undefined;
    for (const [k, { name, owners }] of payrollOwners) {
      if (owners.size !== 1) continue;
      // As typed, so "Cast & Crew Productions" on a stub finds "Cast & Crew Production Services".
      const score = sameEmployerKey(typed) === k ? 1 : nameSimilarity(typed, name);
      if (score >= AUTO_MATCH_THRESHOLD && (!best || score > best.score)) best = { owner: [...owners][0], score };
    }
    if (!best) return undefined;
    // Its name as the calendar or its stubs spell it.
    return calendarNames.find(n => claimEmployerKey(n) === best!.owner)
      ?? stubs.find(s => typeof s.employer === 'string' && claimEmployerKey(s.employer) === best!.owner)?.employer;
  };
  const stubEmployer = (typed: string): string => {
    const owner = byPayrollName(typed);
    if (owner && claimEmployerKey(owner) !== claimEmployerKey(typed)) return linkedName(owner);
    const { name } = employerOf({ client: typed } as Job, employers);
    if (calendarNames.some(n => n.toLowerCase() === name.toLowerCase())) return linkedName(name);
    let best: { name: string; score: number } | undefined;
    for (const n of calendarNames) {
      const score = nameSimilarity(name, n);
      if (score >= AUTO_MATCH_THRESHOLD && (!best || score > best.score)) best = { name: n, score };
    }
    if (best) return linkedName(best.name);
    // Not on the calendar: stubs spelled a little differently ("Inc", "Inc.") are one employer.
    const k = sameEmployerKey(name);
    if (!stubNames.has(k)) stubNames.set(k, name);
    return linkedName(stubNames.get(k)!);
  };
  const unsplit: ClaimUnsplit[] = [];

  const stubUses: StubUse[] = [];
  /** Shifts a stub's pay already stands for, and that stub: another stub can't pay them again. */
  const paidByStub = new Map<string, ClaimStub>();
  // Shifts you said a stub didn't pay, and the ones its hours fit: added to its use after.
  const stubExtras = new Map<string, Pick<StubUse, 'left' | 'fits'>>();
  /** Stubs already counted, by employer: a later one on the same days isn't. */
  const countedStubs = new Map<string, ClaimStub[]>();

  /** The claim week a stretch of days counts in: the one holding most of them, and on a tie the later. */
  const weekOfStretch = (start: string, end: string): string => {
    const days = new Map<string, number>();
    for (let d = start; d <= end && days.size < 60; d = iso(addDays(parseISO(d), 1))) {
      const k = weekEndingFor(d, weekEnd);
      days.set(k, (days.get(k) ?? 0) + 1);
    }
    return [...days].sort((x, y) => y[1] - x[1] || y[0].localeCompare(x[0]))[0]?.[0] ?? weekEndingFor(end, weekEnd);
  };

  /**
   * Where a stub's pay goes, week by week (only the weeks in the claim), and
   * what put it there. In order:
   * - its own weeks, when it prints them;
   * - the days it lists hours for;
   * - the week you put it in;
   * - the calendar's shifts it covers (as much of it as their hours
   *   account for), and the rest of it over its pay period;
   * - its pay period: whole in the week with most of its days when it's a
   *   week or less (an hour worked once isn't 0.857 h and 0.143 h), shared
   *   by its days in the dates when it's longer.
   */
  const placeStub = (stub: ClaimStub, covered: { date: string; hours: number; gross: number }[] = []) => {
    const out = new Map<string, { gross: number; hours: number }>();
    const put = (ending: string, gross: number, hours: number) => {
      if (!weeks.has(ending)) return;
      const cur = out.get(ending) ?? { gross: 0, hours: 0 };
      out.set(ending, { gross: cur.gross + gross, hours: cur.hours + hours });
    };
    if (stub.weeks?.length) {
      const allGross = stub.weeks.every(w => (w.gross ?? 0) > 0);
      const sumGross = allGross ? stub.weeks.reduce((t, w) => t + (w.gross ?? 0), 0) : 0;
      const sumHours = stub.weeks.reduce((t, w) => t + (w.hours ?? 0), 0);
      for (const w of stub.weeks) {
        const share = sumGross > 0 ? (w.gross ?? 0) / sumGross : sumHours > 0 ? (w.hours ?? 0) / sumHours : 1 / stub.weeks.length;
        const hShare = sumHours > 0 ? (w.hours ?? 0) / sumHours : share;
        put(weekOfStretch(w.start ?? iso(addDays(parseISO(w.end), -6)), w.end), stub.gross * share, stub.hours > 0 ? stub.hours * hShare : (w.hours ?? 0));
      }
      return { out, by: 'weeks' as const };
    }
    const dayHours = (stub.days ?? []).reduce((t, d) => t + d.hours, 0);
    if (dayHours > 0) {
      for (const d of stub.days!) put(weekEndingFor(d.date, weekEnd), (stub.gross * d.hours) / dayHours, stub.hours > 0 ? (stub.hours * d.hours) / dayHours : d.hours);
      return { out, by: 'days' as const };
    }
    const chosen = stub.week ? weekEndingFor(stub.week, weekEnd) : undefined;
    if (chosen && weeks.has(chosen)) {
      put(chosen, stub.gross, stub.hours);
      return { out, by: 'chosen' as const };
    }
    let rest = 1;
    if (covered.length > 0) {
      const calHours = covered.reduce((t, x) => t + x.hours, 0);
      const estimate = covered.reduce((t, x) => t + x.gross, 0);
      // The part of the stub its shifts on the calendar account for, by hours.
      const part = stub.hours > 0 && calHours > 0 ? Math.min(1, calHours / stub.hours) : 1;
      const byEstimate = sharesByEstimate(covered);
      for (const x of covered) {
        if (x.date < from || x.date > through) continue;
        const share = byEstimate ? x.gross / estimate : calHours > 0 ? x.hours / calHours : 1 / covered.length;
        const hShare = calHours > 0 ? x.hours / calHours : share;
        put(weekEndingFor(x.date, weekEnd), stub.gross * part * share, stub.hours > 0 ? stub.hours * part * hShare : x.hours);
      }
      rest = 1 - part;
      if (rest < 0.0001) return { out, by: 'shifts' as const };
    }
    const total = differenceInCalendarDays(parseISO(stub.end), parseISO(stub.start)) + 1;
    // Hours that fit in one day were worked on one day, not a slice of every
    // day of a two-week period: whole in the week with most of the days it
    // could have been, the ones up to its pay date when that's inside the
    // period. Its proof says so, and the week can be picked.
    const hoursLeft = (stub.hours > 0 ? stub.hours : stub.rate ? stub.gross / stub.rate : 0) * rest;
    const oneDay = covered.length === 0 && total > 7 && hoursLeft > 0 && hoursLeft <= ONE_DAY_HOURS;
    if (oneDay) {
      const lastPossible = stub.paidOn && stub.paidOn >= stub.start && stub.paidOn < stub.end ? stub.paidOn : stub.end;
      put(weekOfStretch(stub.start, lastPossible), stub.gross * rest, stub.hours * rest);
      return { out, by: 'oneDay' as const };
    }
    if (total <= 7) {
      put(weekOfStretch(stub.start, stub.end), stub.gross * rest, stub.hours * rest);
    } else {
      const first = stub.start < from ? from : stub.start;
      const last = stub.end > through ? through : stub.end;
      for (let d = first; d <= last; d = iso(addDays(parseISO(d), 1))) {
        put(weekEndingFor(d, weekEnd), (stub.gross * rest) / total, (stub.hours * rest) / total);
      }
    }
    return { out, by: covered.length > 0 ? 'shifts' as const : 'period' as const };
  };

  /** A stub's part of a week: on the employer's calendar line when its pay stands in for those shifts, else a line of its own. */
  const addToWeek = (stub: ClaimStub, name: string, ending: string, gross: number, hours: number, role: 'counted' | 'pays') => {
    const week = weeks.get(ending);
    if (!week) return;
    const id = name.toLowerCase();
    let line = role === 'pays' ? week.lines.find(l => !l.fromStub && l.employer.toLowerCase() === id) : undefined;
    if (line) line.perStub = true;
    else {
      line = week.lines.find(l => l.fromStub && l.employer.toLowerCase() === id);
      if (!line) week.lines.push(line = { employer: name, hours: 0, gross: 0, fromStub: true });
    }
    line.hours += hours;
    line.gross += gross;
    notePay(line, stubPaid(stub), gross, 0);
    (line.stubs ??= []).push({ id: stub.id, role, hours, gross });
    week.hours += hours;
    week.gross += gross;
  };

  for (const stub of stubs) {
    if (!isClaimDay(stub.start) || !isClaimDay(stub.end) || stub.end < from || stub.start > through) continue;
    const name = stubEmployer(stub.employer);
    const id = name.toLowerCase();
    // The calendar first: its shifts for this employer in the stub's pay
    // period, or just the ones you've said it paid.
    // By the name the shift counts under, so a linked name's shifts are found
    // (OAR, "LIVE NATION / MASONIC" linked into "LIVE NATION": its stub was
    // counted on top of the shifts it paid).
    // Shifts you said it paid count as its shifts even when its pay period was
    // read wrong (owner, 2026-12-06: a Creative Technology stub linked to a
    // May 7 shift, read as May 8 - 14, was counted on top of that shift).
    const linked = new Set(Array.isArray(stub.shiftIds) ? stub.shiftIds : []);
    const live = (j: Job) => j.status !== 'cancelled' && isClaimDay(j.date);
    const ofName = (j: Job) => linkedName(employerOf(j, employers).name).toLowerCase() === id;
    let inDates = jobs.filter(j => live(j) && ((j.date >= stub.start && j.date <= stub.end && ofName(j)) || linked.has(j.id)));
    // Nothing in its dates and none picked: the shift whose own stub reads the
    // same gross, to the cent, is this paycheck, with its show's other days
    // that week (Broadway, Feb 2026: read as Feb 8 alone, it was counted on
    // top of the Feb 2 - 3 shifts it paid).
    if (inDates.length === 0 && linked.size === 0 && stub.gross > 0) {
      const twins = jobs.filter(j => live(j) && ofName(j) && j.date <= (isClaimDay(stub.paidOn) && stub.paidOn > stub.end ? stub.paidOn : stub.end)
        && differenceInCalendarDays(parseISO(stub.end), parseISO(j.date)) <= 60
        && Math.abs(Number(j.stubParsed?.grossPay) - stub.gross) < 0.01);
      if (twins.length > 0) {
        const keys = projectKeysFor(jobs, employers);
        const same = new Set(twins.map(t => `${keys.get(t.id) ?? t.id}|${weekEndingFor(t.date, weekEnd)}`));
        inDates = jobs.filter(j => live(j) && ofName(j) && same.has(`${keys.get(j.id) ?? j.id}|${weekEndingFor(j.date, weekEnd)}`));
      }
    }
    const paidShift = (j: Job) => !stub.shiftIds || stub.shiftIds.includes(j.id);
    const shifts = inDates.filter(paidShift);
    const asCovered = (j: Job): CoveredShift => ({
      jobId: j.id, date: j.date, hours: roundHours(j.pto ? 0 : netHoursWorked(j)), estimate: cents(wagesGross(j, jobs, employers, payer)), share: 0,
      ...(Number(j.hourlyRate) > 0 ? { rate: Number(j.hourlyRate) } : {}),
    });
    const left = inDates.filter(j => !paidShift(j)).map(asCovered).filter(c => c.hours > 0 || c.estimate > 0);
    const fits = stub.shiftIds ? undefined : shiftsStubFits(stub, inDates.map(asCovered).filter(c => c.hours > 0));
    if (left.length > 0 || fits) stubExtras.set(stub.id, { ...(left.length > 0 ? { left } : {}), ...(fits ? { fits } : {}) });
    // gross: the estimate, to compare with; counted: what its line has for it (a payment's stub, else the estimate).
    const workedAll = shifts.map(j => {
      const gross = wagesGross(j, jobs, employers, payer);
      // What its line has for it: a gross you typed, else real money or a stub, else the estimate.
      const typed = typedGross(j);
      return { job: j, date: j.date, hours: j.pto ? 0 : netHoursWorked(j), gross, counted: typed ?? provenPay(j.id) ?? gross, guessed: typed === undefined && provenPay(j.id) === undefined };
    })
      .filter(x => x.hours > 0 || x.counted > 0)
      .sort((x, y) => x.date.localeCompare(y.date));
    // A shift another stub's pay already stands for isn't paid twice.
    const worked = workedAll.filter(x => !paidByStub.has(x.job.id));
    if (workedAll.length > 0 && worked.length === 0) {
      const first = paidByStub.get(workedAll[0].job.id)!;
      if (!otherCheck(first, stub) || stub.useEstimate || !(stub.gross > 0)) {
        stubUses.push({ stub, employer: name, status: 'overlap', matchedWith: first, used: false, shifts: 0, estimate: 0 });
        continue;
      }
      // Another paycheck for the same shifts, paid another day: its pay is
      // added to theirs (their estimates are already out).
      const e = byEmployer.get(id) ?? { name, firstDay: workedAll[0].date, lastDay: workedAll[workedAll.length - 1].date, days: 0, hours: 0, gross: 0, worked: new Set<string>() };
      const { out, by } = placeStub(stub, workedAll);
      for (const [ending, v] of out) {
        addToWeek(stub, name, ending, v.gross, v.hours, 'pays');
        e.gross += v.gross;
        e.hours += v.hours;
      }
      byEmployer.set(id, e);
      stubUses.push({ stub, employer: name, status: 'calendar', used: false, shifts: workedAll.length, estimate: 0, usesPay: true, placedBy: by });
      continue;
    }
    if (worked.length > 0) {
      const estimate = worked.reduce((t, x) => t + x.gross, 0);
      const workedHours = worked.reduce((t, x) => t + x.hours, 0);
      // Believed, unless you've said the calendar's estimate is right instead,
      // or its gross may be the take-home: then the estimate counts, beside it.
      const doubt = stubGrossDoubt(stub, income);
      // A stub with no gross read yet can't stand in for its shifts' pay: it
      // would count them as $0. Their estimate counts until the gross is in.
      const usesPay = !doubt && stub.gross > 0 && (useStubPay || !stub.useEstimate);
      // Each shift's part of the stub: as their estimates are, else their hours, else evenly.
      const byEstimate = sharesByEstimate(worked);
      const part = (x: { gross: number; hours: number }) =>
        byEstimate ? x.gross / estimate : workedHours > 0 ? x.hours / workedHours : 1 / worked.length;
      const covered: CoveredShift[] = worked.map(x => ({
        jobId: x.job.id, date: x.date, hours: roundHours(x.hours), estimate: cents(x.gross), share: cents(stub.gross * part(x)),
        ...(Number(x.job.hourlyRate) > 0 ? { rate: Number(x.job.hourlyRate) } : {}),
      }));
      // How far the stub is from the calendar: more than a little is worth a look.
      const grossOff = stub.gross - estimate;
      const hoursOff = stub.hours > 0 ? stub.hours - workedHours : undefined;
      const farOff = Math.abs(grossOff) > Math.max(25, 0.15 * Math.max(stub.gross, estimate))
        || (hoursOff !== undefined && Math.abs(hoursOff) >= 1 && Math.abs(hoursOff) > 0.15 * stub.hours);
      const check = { gross: cents(grossOff), ...(hoursOff !== undefined ? { hours: roundHours(hoursOff) } : {}), farOff };

      if (!usesPay) {
        stubUses.push({ stub, employer: name, status: 'calendar', used: false, shifts: worked.length, estimate: cents(estimate), covered, check });
        // Not counted, but shown under its employer: what the stub says for
        // each week, by the week's share of its shifts, beside the estimate.
        const perWeek = new Map<string, { gross: number; hours: number; n: number }>();
        for (const x of worked) {
          if (x.date < from || x.date > through) continue;
          const k = weekEndingFor(x.date, weekEnd);
          const cur = perWeek.get(k) ?? { gross: 0, hours: 0, n: 0 };
          perWeek.set(k, { gross: cur.gross + x.gross, hours: cur.hours + x.hours, n: cur.n + 1 });
        }
        const share = (w: { gross: number; hours: number; n: number }) =>
          byEstimate ? w.gross / estimate : workedHours > 0 ? w.hours / workedHours : w.n / worked.length;
        const said = { gross: 0, hours: 0, estimate: 0 };
        for (const [ending, w] of perWeek) {
          const line = weeks.get(ending)?.lines.find(l => !l.fromStub && l.employer.toLowerCase() === id);
          if (!line) continue;
          line.stubSays = (line.stubSays ?? 0) + stub.gross * share(w);
          (line.stubs ??= []).push({ id: stub.id, role: 'says', hours: stub.hours * share(w), gross: stub.gross * share(w) });
          said.gross += stub.gross * share(w);
          said.hours += stub.hours * share(w);
          said.estimate += w.gross;
        }
        const e = byEmployer.get(id);
        if (e && perWeek.size > 0) {
          const cur = e.stubSays ?? { gross: 0, hours: 0, estimate: 0, stubs: 0 };
          e.stubSays = { gross: cur.gross + said.gross, hours: cur.hours + said.hours, estimate: cur.estimate + said.estimate, stubs: cur.stubs + 1 };
        }
        continue;
      }

      // Believed: the estimates of the shifts it covers come out, and the
      // stub's own pay goes where it says it was earned.
      for (const x of worked) paidByStub.set(x.job.id, stub);
      const e = byEmployer.get(id) ?? { name, firstDay: worked[0].date, lastDay: worked[worked.length - 1].date, days: 0, hours: 0, gross: 0, worked: new Set<string>() };
      for (const x of worked) {
        if (x.date < from || x.date > through) continue;
        const week = weeks.get(weekEndingFor(x.date, weekEnd));
        const line = week?.lines.find(l => !l.fromStub && l.employer.toLowerCase() === id);
        if (!week || !line) continue;
        line.gross -= x.counted;
        if (x.guessed) line.estimated = (line.estimated ?? 0) - x.counted;
        notePay(line, payDay.get(x.job.id) ?? '', -x.counted, x.guessed ? -x.counted : 0);
        line.hours -= x.hours;
        line.perStub = true;
        week.gross -= x.counted;
        week.hours -= x.hours;
        e.gross -= x.counted;
        e.hours -= x.hours;
      }
      const { out, by } = placeStub(stub, worked);
      for (const [ending, v] of out) {
        addToWeek(stub, name, ending, v.gross, v.hours, 'pays');
        e.gross += v.gross;
        e.hours += v.hours;
      }
      byEmployer.set(id, e);
      stubUses.push({ stub, employer: name, status: 'calendar', used: false, shifts: worked.length, estimate: cents(estimate), covered, usesPay: true, check, placedBy: by });
      continue;
    }
    // Already counted: the same pay period again, or some of its days.
    const before = countedStubs.get(id) ?? [];
    const same = before.find(o => o.start === stub.start && o.end === stub.end && !otherCheck(o, stub));
    const overlapping = same ?? before.find(o => stubsOverlap(o, stub) && !otherCheck(o, stub));
    if (overlapping) {
      stubUses.push({ stub, employer: name, status: same ? 'duplicate' : 'overlap', matchedWith: overlapping, used: false, shifts: 0, estimate: 0 });
      continue;
    }
    countedStubs.set(id, [...before, stub]);
    // Nothing on the calendar: the stub stands in for the work.
    const total = differenceInCalendarDays(parseISO(stub.end), parseISO(stub.start)) + 1;
    const first = stub.start < from ? from : stub.start;
    const last = stub.end > through ? through : stub.end;
    if (stub.noWeeks) {
      stubUses.push({ stub, employer: name, status: 'counted', used: true, shifts: 0, estimate: 0 });
      // Not averaged: the part of it inside the dates, under its employer and in no week.
      const share = (differenceInCalendarDays(parseISO(last), parseISO(first)) + 1) / total;
      const piece = { stubId: stub.id, employer: name, start: first, end: last, hours: stub.hours * share, gross: stub.gross * share, ...(stubPaid(stub) ? { paidOn: stubPaid(stub) } : {}) };
      unsplit.push(piece);
      const e = byEmployer.get(id) ?? { name, firstDay: first, lastDay: last, days: 0, hours: 0, gross: 0, worked: new Set<string>() };
      if (first < e.firstDay) e.firstDay = first;
      if (last > e.lastDay) e.lastDay = last;
      e.hours += piece.hours;
      e.gross += piece.gross;
      e.fromStub = true;
      byEmployer.set(id, e);
      continue;
    }
    const { out, by } = placeStub(stub);
    stubUses.push({ stub, employer: name, status: 'counted', used: true, shifts: 0, estimate: 0, placedBy: by });
    let inHours = 0;
    let inGross = 0;
    for (const [ending, v] of out) {
      addToWeek(stub, name, ending, v.gross, v.hours, 'counted');
      inHours += v.hours;
      inGross += v.gross;
    }
    const e = byEmployer.get(id) ?? { name, firstDay: first, lastDay: last, days: 0, hours: 0, gross: 0, worked: new Set<string>() };
    if (first < e.firstDay) e.firstDay = first;
    if (last > e.lastDay) e.lastDay = last;
    e.hours += inHours;
    e.gross += inGross;
    e.fromStub = true;
    byEmployer.set(id, e);
  }

  for (const use of stubUses) {
    Object.assign(use, stubExtras.get(use.stub.id) ?? {});
    const paid = stubPaid(use.stub);
    if (paid) use.paidOn = paid;
  }

  // Every line under the employer's one spelling, the one its box shows.
  const spelling = (n: string) => byEmployer.get(n.toLowerCase())?.name ?? n;
  const weekList = [...weeks.values()].map(w => ({
    ...w,
    days: weekDays.get(w.weekEnding)?.size ?? 0,
    hours: roundHours(w.hours),
    gross: cents(w.gross),
    pto: cents(w.pto),
    fromStub: w.lines.some(l => l.fromStub),
    estimated: cents(w.lines.reduce((t, l) => t + Math.max(0, l.estimated ?? 0), 0)),
    lines: w.lines.map(l => ({
      ...l, employer: spelling(l.employer), hours: roundHours(l.hours), gross: cents(l.gross),
      ...(l.estimated !== undefined ? (l.estimated > 0.005 ? { estimated: cents(l.estimated) } : { estimated: undefined }) : {}),
      ...(l.stubSays != null ? { stubSays: cents(l.stubSays) } : {}),
      ...(l.stubs ? { stubs: l.stubs.map(x => ({ ...x, hours: roundHours(x.hours), gross: cents(x.gross) })) } : {}),
      ...(l.byPayDate ? { byPayDate: cleanPayDates(l.byPayDate) } : {}),
    })),
  }));
  // The most recent employer first: the order claim forms ask in.
  const employerList = [...byEmployer.values()]
    .map(({ worked, ...e }) => {
      // A first or last day you set on its box stands: your time with them
      // can start or end outside the dates picked.
      const set = info[claimEmployerKey(e.name)];
      const firstDay = set?.firstDay ?? e.firstDay;
      const lastDay = set?.lastDay && set.lastDay >= firstDay ? set.lastDay : e.lastDay;
      return {
        ...e,
        firstDay,
        lastDay,
        ...(set ? { info: set } : {}),
        ...(set?.firstDay || set?.lastDay ? { datesSet: true } : {}),
        days: worked.size,
        spanDays: differenceInCalendarDays(parseISO(lastDay), parseISO(firstDay)) + 1,
        hours: roundHours(e.hours),
        gross: cents(e.gross),
        estimated: cents(weekList.reduce((t, w) => t + w.lines.filter(l => l.employer.toLowerCase() === e.name.toLowerCase()).reduce((s, l) => s + (l.estimated ?? 0), 0), 0)),
        ...(e.stubSays ? { stubSays: { gross: cents(e.stubSays.gross), hours: roundHours(e.stubSays.hours), estimate: cents(e.stubSays.estimate), stubs: e.stubSays.stubs } } : {}),
        // "SF JAZZ" and "sf jazz" linked are one name: unlinked together, so shown once.
        ...(linkedInto.has(e.name.toLowerCase()) ? { linked: [...new Map([...linkedInto.get(e.name.toLowerCase())!].reverse().map(n => [claimEmployerKey(n), n])).values()].sort() } : {}),
      };
    })
    .sort((a, b) => b.lastDay.localeCompare(a.lastDay) || a.name.localeCompare(b.name));
  const best = (score: (e: ClaimEmployer) => number[]) => [...employerList].sort((a, b) => {
    const x = score(a);
    const y = score(b);
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return y[i] - x[i];
    return a.name.localeCompare(b.name);
  })[0]?.name;
  const longest = employerList.length > 0
    ? { byStretch: best(e => [e.spanDays, e.days, e.hours])!, byDays: best(e => [e.days, e.hours, e.spanDays])! }
    : undefined;
  const unsplitList = unsplit.map(u => ({ ...u, employer: spelling(u.employer), hours: roundHours(u.hours), gross: cents(u.gross) }));
  for (const u of stubUses) {
    const d = stubGrossDoubt(u.stub, income);
    if (d) u.doubt = d;
  }
  return {
    weeks: weekList,
    employers: employerList,
    longest,
    // Every week, and what isn't in any one week.
    hours: roundHours(weekList.reduce((s, w) => s + w.hours, 0) + unsplitList.reduce((s, u) => s + u.hours, 0)),
    gross: cents(weekList.reduce((s, w) => s + w.gross, 0) + unsplitList.reduce((s, u) => s + u.gross, 0)),
    estimated: cents(weekList.reduce((s, w) => s + w.estimated, 0)),
    stubs: stubUses,
    unsplit: unsplitList,
  };
}

/**
 * The orders the lists can be put in: by hours, low to high or high to low,
 * or by time, oldest first ("🦖 to now") or most recent first.
 */
export type ClaimSort = 'recent' | 'oldest' | 'fewHours' | 'mostHours';

/**
 * How the claim's money is put together (owner, 2026-12-05): by the week the
 * work was done (what a weekly claim asks), by the week it was paid, or by
 * the day it was paid. Three different things, kept apart.
 */
export type ClaimWeeksBy = 'work' | 'payWeek' | 'payDate';

/** One employer's money in a pay group: when it was paid, and the work it was for. */
export interface PayLine {
  employer: string;
  gross: number;
  /** The hours that pay was for: each work week's hours, shared by its gross. */
  hours: number;
  /** The part of it still the app's estimate. */
  estimated: number;
  /** The days it was paid, oldest first. */
  payDates: string[];
  /** The work weeks it was for, by their last day, oldest first. */
  workWeeks: string[];
  /** Work in no week (a long stub not split by week): its dates. */
  spans: { start: string; end: string }[];
}

/** The claim's money gathered by when it was paid. */
export interface PayGroup {
  /** The pay week's last day, or the pay date itself. '' gathers the money with no pay date yet. */
  key: string;
  lines: PayLine[];
  gross: number;
  hours: number;
  estimated: number;
}

/**
 * The claim's money by the week it was paid in, or by the day: every line of
 * every work week split by its pay dates (see ClaimLine.byPayDate), and the
 * stubs not split by week by theirs. Money with no pay date yet (shifts not
 * paid, a stub with no date) is one group of its own, last. A pay week can
 * fall after the claim's dates: it's pay for work inside them.
 */
export function claimPayGroups(summary: Pick<ClaimSummary, 'weeks' | 'unsplit'>, by: 'payWeek' | 'payDate', weekEnd: WeekEnd = 6): PayGroup[] {
  const groups = new Map<string, Map<string, PayLine>>();
  const add = (date: string, employer: string, gross: number, hours: number, estimated: number, workWeek?: string, span?: { start: string; end: string }) => {
    const key = !isClaimDay(date) ? '' : by === 'payWeek' ? weekEndingFor(date, weekEnd) : date;
    const lines = groups.get(key) ?? new Map<string, PayLine>();
    groups.set(key, lines);
    const id = employer.trim().toLowerCase();
    const line = lines.get(id) ?? { employer, gross: 0, hours: 0, estimated: 0, payDates: [], workWeeks: [], spans: [] };
    line.gross += gross;
    line.hours += hours;
    line.estimated += estimated;
    if (isClaimDay(date) && !line.payDates.includes(date)) line.payDates.push(date);
    if (workWeek && !line.workWeeks.includes(workWeek)) line.workWeeks.push(workWeek);
    if (span) line.spans.push(span);
    lines.set(id, line);
  };
  for (const w of summary.weeks) {
    for (const l of w.lines) {
      const parts = l.byPayDate && Object.keys(l.byPayDate).length > 0 ? l.byPayDate : { '': { gross: l.gross, estimated: l.estimated ?? 0 } };
      const total = Object.values(parts).reduce((t, v) => t + Math.max(0, v.gross), 0);
      for (const [date, v] of Object.entries(parts)) {
        add(date, l.employer, v.gross, total > 0 ? (l.hours * Math.max(0, v.gross)) / total : 0, v.estimated, w.weekEnding);
      }
    }
  }
  for (const u of summary.unsplit) add(u.paidOn ?? '', u.employer, u.gross, u.hours, 0, undefined, { start: u.start, end: u.end });
  return [...groups]
    .map(([key, lines]) => {
      const list = [...lines.values()]
        .map(l => ({ ...l, gross: cents(l.gross), hours: roundHours(l.hours), estimated: cents(Math.max(0, l.estimated)), payDates: [...l.payDates].sort(), workWeeks: [...l.workWeeks].sort() }))
        .filter(l => Math.abs(l.gross) >= 0.005);
      return {
        key, lines: list,
        gross: cents(list.reduce((t, l) => t + l.gross, 0)),
        hours: roundHours(list.reduce((t, l) => t + l.hours, 0)),
        estimated: cents(list.reduce((t, l) => t + l.estimated, 0)),
      };
    })
    .filter(g => g.lines.length > 0)
    .sort((a, b) => (a.key === '' ? 1 : b.key === '' ? -1 : a.key.localeCompare(b.key)));
}

/** Pay groups in the order picked; the money with no pay date yet stays last. */
export function sortPayGroups(groups: PayGroup[], sort: ClaimSort): PayGroup[] {
  const recent = (a: PayGroup, b: PayGroup) => b.key.localeCompare(a.key);
  return [...groups].sort((a, b) =>
    a.key === '' ? 1 : b.key === '' ? -1
    : sort === 'oldest' ? a.key.localeCompare(b.key)
    : sort === 'fewHours' ? a.hours - b.hours || recent(a, b)
    : sort === 'mostHours' ? b.hours - a.hours || recent(a, b)
    : recent(a, b));
}


/** Weeks in an order. Weeks with the same hours go most recent first. */
export function sortWeeks(weeks: ClaimWeek[], sort: ClaimSort): ClaimWeek[] {
  const recent = (a: ClaimWeek, b: ClaimWeek) => b.weekEnding.localeCompare(a.weekEnding);
  return [...weeks].sort((a, b) =>
    sort === 'oldest' ? a.weekEnding.localeCompare(b.weekEnding)
    : sort === 'fewHours' ? a.hours - b.hours || recent(a, b)
    : sort === 'mostHours' ? b.hours - a.hours || recent(a, b)
    : recent(a, b));
}

/**
 * Employers in an order: most recent by their last day, oldest by their
 * first. Employers with the same hours go most recent first.
 */
export function sortEmployers(list: ClaimEmployer[], sort: ClaimSort): ClaimEmployer[] {
  const recent = (a: ClaimEmployer, b: ClaimEmployer) => b.lastDay.localeCompare(a.lastDay) || a.name.localeCompare(b.name);
  return [...list].sort((a, b) =>
    sort === 'oldest' ? a.firstDay.localeCompare(b.firstDay) || a.name.localeCompare(b.name)
    : sort === 'fewHours' ? a.hours - b.hours || recent(a, b)
    : sort === 'mostHours' ? b.hours - a.hours || recent(a, b)
    : recent(a, b));
}

/** Money as a claim form takes it: "$1,234.50". */
/**
 * What to say when stubs were just added: which employer each went under,
 * and any that fall outside the claim's dates, so aren't under one yet.
 */
export function stubsAddedText(added: ClaimStub[], uses: StubUse[]): string {
  if (added.length === 0) return 'Nothing new to add';
  const under = new Map<string, number>();
  let outside = 0;
  for (const s of added) {
    const use = uses.find(u => u.stub.id === s.id);
    if (!use) { outside++; continue; }
    under.set(use.employer, (under.get(use.employer) ?? 0) + 1);
  }
  const stubs = (n: number) => `${n} pay stub${n === 1 ? '' : 's'}`;
  const out = added.length === 1 ? (under.size ? `Pay stub added to ${[...under.keys()][0]}` : 'Pay stub added')
    : under.size === 1 && outside === 0 ? `${stubs(added.length)} added to ${[...under.keys()][0]}`
    : `${stubs(added.length)} added${under.size ? `: ${[...under].map(([name, n]) => `${n} to ${name}`).join(', ')}` : ''}`;
  if (outside === 0) return out;
  const them = outside === 1 ? (added.length === 1 ? 'It is' : '1 is') : `${outside} are`;
  return `${out}. ${them} outside the claim's dates, so not under an employer here.`;
}

/** A day as a claim form shows it: "Sat, Oct 31, 2026". */
export const claimDay = (day: string, withWeekday = true) => format(parseISO(day), withWeekday ? 'EEE, MMM d, yyyy' : 'MMM d, yyyy');

/**
 * When a line's money was paid, in a few words: "paid May 15", or
 * "not paid yet" for estimates with no money in, or "no pay date" for real
 * money (a stub) that doesn't say. Both, when it's some of each.
 */
export function payDatesText(by: ClaimLine['byPayDate'], gross = 0, estimated = 0): string {
  const parts = by && Object.keys(by).length > 0 ? by : { '': { gross, estimated } };
  const dates = Object.keys(parts).filter(isClaimDay).sort();
  const none = parts[''];
  const noneText = none ? (none.estimated + 0.005 >= none.gross ? 'not paid yet' : 'no pay date') : '';
  const paid = dates.length === 0 ? '' : `paid ${shortDays(dates)}`;
  if (!paid) return noneText;
  return none ? `${paid} · ${claimMoney(none.gross)} ${noneText}` : paid;
}

/** Days in a few words: "May 15, May 22, 2026" in one year; across a new year, each in full. */
export function shortDays(dates: string[]): string {
  const days = [...new Set(dates.filter(isClaimDay))].sort();
  if (days.length === 0) return '';
  const oneYear = new Set(days.map(d => d.slice(0, 4))).size === 1;
  return oneYear ? `${days.map(d => format(parseISO(d), 'MMM d')).join(', ')}, ${days[0].slice(0, 4)}` : days.map(d => claimDay(d, false)).join(', ');
}

/** What a pay group is called: its pay week, its pay date, or none yet ("Not paid yet" when it's all estimate). */
export function payGroupLabel(key: string, by: 'payWeek' | 'payDate', allEstimate = false): { kind: string; day: string } {
  if (!isClaimDay(key)) return { kind: allEstimate ? 'Not paid yet' : 'No pay date yet', day: allEstimate ? 'Estimate, no money in' : 'Paid, the day not known' };
  return { kind: by === 'payWeek' ? 'Pay week ending' : 'Pay date', day: claimDay(key) };
}

/** The work a payment was for: "for work week ending May 9, 2026", or several, or a long stub's dates. */
export function workWeeksText(workWeeks: string[], spans: { start: string; end: string }[] = []): string {
  const parts: string[] = [];
  const weeks = workWeeks.filter(isClaimDay);
  if (weeks.length > 0) parts.push(`work week${weeks.length === 1 ? '' : 's'} ending ${shortDays(weeks)}`);
  for (const sp of spans) if (isClaimDay(sp.start) && isClaimDay(sp.end)) parts.push(`work ${claimDay(sp.start, false)} to ${claimDay(sp.end, false)}`);
  return parts.length ? `for ${parts.join('; ')}` : '';
}

/** The weeks as text to paste: one line a week, every employer in it. */
export function weeksAsText(weeks: ClaimWeek[]): string {
  return weeks.map(w => {
    const head = `Week ending ${claimDay(w.weekEnding)}${w.partial ? ` (${claimDay(w.start, false)} to ${claimDay(w.end, false)} only)` : ''}`;
    if (w.lines.length === 0) return `${head}: no work, 0 days, 0 hours, $0.00`;
    const parts = w.lines.map(l => `${l.employer}${l.fromStub ? ' (from pay stub)' : l.perStub ? ' (per pay stub)' : ''} ${l.hours} hours ${claimMoney(l.gross)}`);
    return `${head}: ${parts.join('; ')}. Total ${w.fromStub ? '' : `${w.days} day${w.days === 1 ? '' : 's'}, `}${w.hours} hours, ${claimMoney(w.gross)} gross${w.pto > 0 ? ` (includes ${claimMoney(w.pto)} PTO)` : ''}`;
  }).join('\n');
}

/** The employers as text to paste: who you worked for longest first, then one line each. */
export function employersAsText(list: ClaimEmployer[], longest?: ClaimSummary['longest']): string {
  const head = !longest ? []
    : longest.byStretch === longest.byDays ? [`Worked for longest: ${longest.byStretch}`]
    : [`Worked for longest, first day to last: ${longest.byStretch}`, `Most days worked: ${longest.byDays}`];
  const lines = list.map(e => `${e.name}${e.paidBy ? ` (paid by ${e.paidBy})` : ''}: first day ${claimDay(e.firstDay, false)}, last day ${claimDay(e.lastDay, false)} (${howLongText(e.firstDay, e.lastDay)}), ${e.days} day${e.days === 1 ? '' : 's'} worked, ${e.hours} hours, ${claimMoney(e.gross)} gross`);
  return [...head, ...(head.length ? [''] : []), ...lines].join('\n');
}

/**
 * A stub's days as shifts for the calendar: one a day, with that day's
 * hours, at its printed rate (or its gross over its hours). Only from days
 * the stub itself lists, never spread or guessed. Each is marked as from the
 * pay stub, and once on the calendar the stub matches them, so nothing
 * counts twice.
 */
export function stubShifts(stub: ClaimStub, now: string): Omit<Job, 'id' | 'createdAt'>[] {
  if (!stub.days?.length) return [];
  const rate = stub.rate && stub.rate > 0 ? stub.rate : stub.hours > 0 ? Math.round((stub.gross / stub.hours) * 100) / 100 : 0;
  const note = `From a pay stub: ${stub.employer}, ${claimDay(stub.start, false)} to ${claimDay(stub.end, false)}, ${stub.hours} h, ${claimMoney(stub.gross)} gross.`;
  return stub.days.map(d => ({
    name: `${stub.employer} (pay stub)`,
    client: stub.employer,
    venue: '',
    date: d.date,
    status: 'completed' as const,
    hoursWorked: d.hours,
    hourlyRate: rate,
    notes: note,
    modifiedAt: now,
  }));
}

/**
 * The amounts a claim line adds up, when it's more than one (owner,
 * 2026-12-06: two checks in one week total right, "but i want to see the
 * numbers that are added, to make sure in my records"): each pay date's,
 * else each pay stub's part. Empty when it's one amount.
 */
export function lineParts(line: Pick<ClaimLine, 'byPayDate' | 'stubs' | 'gross'>): { label: string; gross: number }[] {
  const by = line.byPayDate ?? {};
  const dated = Object.keys(by).filter(isClaimDay).sort();
  const keys = [...dated, ...(by[''] ? [''] : [])].filter(k => Math.abs(by[k].gross) >= 0.005);
  if (keys.length >= 2) {
    return keys.map(k => ({
      label: k ? `paid ${format(parseISO(k), 'MMM d')}` : by[k].estimated + 0.005 >= by[k].gross ? 'estimate' : 'no pay date',
      gross: cents(by[k].gross),
    }));
  }
  const stubs = (line.stubs ?? []).filter(s => s.role !== 'says' && s.gross > 0);
  if (stubs.length >= 2) return stubs.map((s, i) => ({ label: `stub ${i + 1}`, gross: cents(s.gross) }));
  return [];
}
