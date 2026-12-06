import type { Job, Employer } from './store';
import { ratesForShift, withholdsNothing, EMPTY_PROFILE, type PayerProfile } from './payerProfile';
import { parseDayTimeline, POST_MEAL_MINIMUM_HOURS } from './dayTimeline';
import { parseISO, differenceInCalendarDays, startOfDay, startOfWeek, endOfWeek } from 'date-fns';
import { resolveEmployer } from './employerMatch';
import { contractFor } from './contracts';
import { localToday } from './today';
import { billedHours, billingStepHours, isLocal16Shift } from './local16';
import { callMinimum, callSpan, premiumWindow, shiftPremiums, splitSideMinimum, stepFor, type StartPremium } from './premiums';
import { sameShow } from './projectGrouping';
import { holidayTermsFor } from './holidayTerms';
import { callHolidayHours } from './holidays';
import { clockSpanHours, endAfterStart } from './clock';
import { roundHours } from './hoursFormat';

export interface OvertimeOptions {
  rule?: 'daily' | 'weekly' | 'none';
  otThresholdHours?: number;
  dtThresholdHours?: number;
  otMultiplier?: number;
  dtMultiplier?: number;
  /**
   * Hours actually worked (already net of meal deduction) that fall after the
   * employer's night-premium start time — e.g. a 10:30pm-3am call has 3 night
   * hours (midnight-3am). Never includes minimum-call padding: a minimum that
   * extends past midnight but wasn't actually worked stays at straight time.
   * These hours are pulled out of the normal OT ladder and billed flatly at
   * nightMultiplier — no stacking with daily OT/DT past that multiplier.
   */
  nightHours?: number;
  nightMultiplier?: number;
  /**
   * Union hours "break the hour": any part of an hour worked bills as a whole
   * one, so 6h06m pays 7. Applied to the billable total after the meal has come
   * out and the minimum call has been applied, which is the figure the contract
   * actually pays on.
   */
  roundUpToWholeHours?: boolean;
  /**
   * How paid time is counted, in hours, for contracts that don't break the
   * whole hour: any part of a step pays as the whole step, so 0.5 breaks the
   * half hour (the Civic Auditorium). Wins over roundUpToWholeHours, which is
   * a step of 1. Unset or 0 with it off pays to the minute.
   */
  billingStepHours?: number;
  /**
   * Worked hours that fell on a holiday whose contract pays extra on it, and
   * that extra as a share of the straight rate: 0.5 adds half time on top of
   * whatever each hour already pays, so 2× becomes 2.5×. Padding is never
   * worked, so never holiday hours.
   */
  holidayHours?: number;
  holidayExtra?: number;
  /** The holiday, for the breakdown: "Thanksgiving". */
  holidayName?: string;
  /**
   * How much of the night window is left when the shift ends — zero if it
   * ends outside it. The hour a shift's last minutes broke is worked time at
   * its end, so when that end is after midnight the rounded-up part is night
   * time too: 15 minutes past midnight bills a whole hour at the night rate.
   */
  nightLeftAtEnd?: number;
  /**
   * Straight-time hours owed by the minimum calls of a split day's sides —
   * a three-hour morning against a four-hour minimum owes one. Never worked,
   * so paid flat and never overtime, like any minimum-call padding.
   */
  minimumPaddingHours?: number;
  /**
   * Straight-time hours owed because the shift ended too soon after an
   * off-the-clock meal — see postMealShortfallHours. Paid flat, on top of the
   * ladder, because they were never worked and so can never be overtime.
   */
  postMealPaddingHours?: number;
  /**
   * A flat amount for the day instead of an hourly rate. It covers
   * dayRateHours of work and is paid in full however short the day was —
   * that is what makes it a day rate. Hours past it are overtime at the
   * hourly equivalent (dayRate / dayRateHours) times the overtime multiplier.
   */
  dayRate?: number;
  /** How many hours the day rate covers before overtime starts. Default 10. */
  dayRateHours?: number;
  /** Why the whole day pays dayMultiplier, for the breakdown: "6th day", "composite Sunday". */
  dayPremiumLabel?: string;
  /**
   * Premiums that run from the start of the call — an early call, a forced
   * call (see premiums.ts). They are the day's first hours, so they still
   * count towards overtime; each of those hours pays the higher of the
   * premium and its own overtime tier, never one stacked on the other.
   */
  premiums?: StartPremium[];
  /** Union dues as a percent of this day's gross (base/OT/DT/night/meal-penalty
   *  pay) — deducted here so every caller of calculateDayPay picks it up
   *  automatically. Does NOT apply a second time to weekly-OT-bonus or
   *  vacation-pay top-ups computed separately in calculateExpectedPay. */
  unionDuesPercent?: number;
  /** Estimated tax withholding as a percent of this day's gross, deducted
   *  after union dues (same base-and-order pattern) — this is a rough
   *  estimate only, not a real withholding calculation (that depends on
   *  filing status, state, YTD earnings, etc.), but it gets "expected pay"
   *  closer to what an actual W2 deposit looks like for reconciliation.
   *  1099/self-employed workers with no withholding should leave this unset. */
  estimatedTaxPercent?: number;
}

/**
 * A day's paid hours by what they were paid at. straight + overtime + double
 * + night are the hours worked (part hours paid whole, under union rules);
 * minimum is paid but never worked: a minimum call's padding, or the hours
 * owed after a meal. premiumDay is how many of the worked ones fell on a 6th
 * or 7th day, so at that day's rate or better, whatever tier they're in, and
 * holiday how many fell on a holiday that pays extra on top of their tier.
 */
export interface TierHours {
  straight: number;
  overtime: number;
  double: number;
  night: number;
  minimum: number;
  premiumDay: number;
  holiday: number;
}

/**
 * Calculate the pay for a single day's work, applying:
 * - Minimum hours (e.g. 5-hour minimum)
 * - Daily overtime (default 8-12hrs = 1.5x, 12+ = 2x) — only when overtimeOptions.rule is
 *   'daily' (the default, matching every employer that hasn't set an explicit rule).
 *   'weekly'/'none' employers bill straight time here; weekly OT is a separate additive
 *   bonus from calculateWeeklyOvertimeBonus, computed across that employer's whole week.
 * - Night premium (e.g. IATSE-style hours-after-midnight double time), carved out of
 *   the ladder above and billed flat — see OvertimeOptions.nightHours.
 * - Meal penalties: each = 1 hour at straight rate
 */
export function calculateDayPay(
  actualHours: number,
  rate: number,
  minimumHours: number = 0,
  mealPenalties: number = 0,
  dayMultiplier: number = 1,
  meal?: {
    duration?: 0 | 30 | 45 | 60;
    onClock?: boolean;
    /**
     * Every off-the-clock meal minute for the whole day, when the day is made of
     * more than one shift. A single duration cannot express two meals — a 60 and
     * a 30 is 90 minutes, which is not one of the allowed durations — so callers
     * that aggregate a date supply the total and it wins over duration.
     */
    offClockMinutesTotal?: number;
  },
  overtimeOptions?: OvertimeOptions
): { billableHours: number; totalPay: number; breakdown: string[]; duesAmount: number; taxAmount: number; nightHours: number; tierHours: TierHours } {
  const otRule = overtimeOptions?.rule ?? 'daily';
  const otThreshold = overtimeOptions?.otThresholdHours ?? 8;
  const dtThreshold = overtimeOptions?.dtThresholdHours ?? 12;
  const otMultiplier = overtimeOptions?.otMultiplier ?? 1.5;
  const dtMultiplier = overtimeOptions?.dtMultiplier ?? 2.0;
  const nightMultiplier = overtimeOptions?.nightMultiplier ?? 2.0;

  // A meal off the clock deducts its duration from billable hours; on the
  // clock (paid straight through) never deducts, regardless of duration.
  // Zero duration means no meal was taken at all — see mealPenalties instead.
  const mealMinutes = meal?.duration ?? 0;
  const offClockMinutes = meal?.offClockMinutesTotal ?? ((mealMinutes > 0 && !meal?.onClock) ? mealMinutes : 0);
  const mealDeduction = offClockMinutes / 60;
  const adjustedHours = Math.max(0, actualHours - mealDeduction);
  const laddered = Math.max(adjustedHours, minimumHours);
  // Round after the meal and the minimum call, because that is the number the
  // contract pays on — rounding earlier would round a figure nobody bills.
  // A hair under, so 8 hours that arithmetic made 8.0000001 stay 8.
  const step = overtimeOptions?.billingStepHours ?? (overtimeOptions?.roundUpToWholeHours ? 1 : 0);
  const rounds = step > 0;
  const ceilHours = (h: number) => billedHours(h, step);
  const billableHours = rounds ? ceilHours(laddered) : laddered;
  // A premium day (6th/7th of the same employer) lifts the whole day's rate; it
  // does NOT compound with the overtime ladder. A 6th day is 1.5× straight
  // through and only the normal double time after 12 hours goes higher, so each
  // tier bills at whichever is greater — the day's premium or the tier's own
  // multiplier. Multiplying the two gave hours 8–12 of a 6th day 2.25×, which no
  // contract pays. Meal penalties do stack on top; a day premium does not.
  const tierRate = (tierMultiplier: number) => rate * Math.max(dayMultiplier, tierMultiplier);
  const effectiveRate = tierRate(1);
  const breakdown: string[] = [];

  if (billableHours !== laddered) {
    breakdown.push(`${roundHours(laddered)}h rounds up to ${roundHours(billableHours)}h (union hours)`);
  }

  if (offClockMinutes > 0) {
    breakdown.push(`${offClockMinutes}min meal off clock: ${roundHours(actualHours)}h − ${roundHours(mealDeduction)}h = ${roundHours(adjustedHours)}h`);
  } else if (mealMinutes > 0 && meal?.onClock) {
    breakdown.push(`${mealMinutes}min meal on clock (no deduction)`);
  }

  // Hours you were PAID for but did not work — the gap up to a minimum call —
  // are straight time. Overtime is for hours actually stood there: two hours
  // worked against a twelve-hour minimum is twelve hours of straight time, not
  // eight straight and four at time and a half. Only the worked hours go
  // through the ladder; the padding is added flat afterwards.
  //
  // A broken hour is not padding. Under "break the hour" the part hour IS
  // worked time, billed whole: 8h15m worked is nine hours worked, and the
  // ninth is overtime like the rest.
  const workedHours = Math.min(rounds ? ceilHours(adjustedHours) : adjustedHours, billableHours);
  const paddingHours = Math.max(0, billableHours - workedHours) + (overtimeOptions?.minimumPaddingHours ?? 0);
  // Night hours can never exceed what was actually worked — padding is never
  // night-eligible either, for the same reason. The broken hour sits at the
  // end of the shift, so it is night time when the shift ends in the night.
  const brokenHour = Math.max(0, workedHours - adjustedHours);
  const rawNight = overtimeOptions?.nightHours ?? 0;
  const nightHours = Math.max(0, Math.min(rawNight + (rawNight > 0 ? Math.min(brokenHour, overtimeOptions?.nightLeftAtEnd ?? 0) : 0), workedHours));
  const ladderHours = workedHours - nightHours;

  let pay = 0;
  // Which hours were paid at what: the same cuts the pay below is made on.
  const tierHours: TierHours = { straight: 0, overtime: 0, double: 0, night: 0, minimum: 0, premiumDay: 0, holiday: 0 };

  const dayRate = overtimeOptions?.dayRate ?? 0;
  if (dayRate > 0) {
    // Paid by the day: the rate is the floor, and only hours actually worked
    // past what it covers go to overtime. Minimum-call padding cannot push a
    // day-rate shift into overtime any more than it can an hourly one.
    const covers = overtimeOptions?.dayRateHours && overtimeOptions.dayRateHours > 0
      ? overtimeOptions.dayRateHours
      : 10;
    const hourlyEquivalent = dayRate / covers;
    const over = Math.max(0, workedHours - covers);
    const otPay = over * hourlyEquivalent * otMultiplier * Math.max(1, dayMultiplier);
    pay = dayRate * Math.max(1, dayMultiplier) + otPay;
    tierHours.straight = workedHours - over;
    tierHours.overtime = over;
    breakdown.push(`Day rate (covers ${roundHours(covers)}h) = $${(dayRate * Math.max(1, dayMultiplier)).toFixed(2)}`);
    if (over > 0) {
      breakdown.push(`${roundHours(over)}h past the day rate × $${(hourlyEquivalent * otMultiplier).toFixed(2)} = $${otPay.toFixed(2)}`);
    }
  } else if (otRule !== 'daily') {
    pay = ladderHours * effectiveRate;
    tierHours.straight = ladderHours;
    if (ladderHours > 0) breakdown.push(`${roundHours(ladderHours)}h × $${effectiveRate.toFixed(2)} = $${pay.toFixed(2)}`);
  } else if (ladderHours <= otThreshold) {
    pay = ladderHours * effectiveRate;
    tierHours.straight = ladderHours;
    if (ladderHours > 0) breakdown.push(`${roundHours(ladderHours)}h × $${effectiveRate.toFixed(2)} = $${pay.toFixed(2)}`);
  } else if (ladderHours <= dtThreshold) {
    const straightPay = otThreshold * effectiveRate;
    const otHours = ladderHours - otThreshold;
    const otRate = tierRate(otMultiplier);
    const otPay = otHours * otRate;
    pay = straightPay + otPay;
    tierHours.straight = otThreshold;
    tierHours.overtime = otHours;
    breakdown.push(`${roundHours(otThreshold)}h straight × ${effectiveRate.toFixed(2)} = ${straightPay.toFixed(2)}`);
    breakdown.push(`${roundHours(otHours)}h OT × ${otRate.toFixed(2)} = ${otPay.toFixed(2)}`);
  } else {
    const straightPay = otThreshold * effectiveRate;
    const otHours = dtThreshold - otThreshold;
    const otRate = tierRate(otMultiplier);
    const otPay = otHours * otRate;
    const dtHours = ladderHours - dtThreshold;
    const dtRate = tierRate(dtMultiplier);
    const dtPay = dtHours * dtRate;
    pay = straightPay + otPay + dtPay;
    tierHours.straight = otThreshold;
    tierHours.overtime = otHours;
    tierHours.double = dtHours;
    breakdown.push(`${roundHours(otThreshold)}h straight × ${effectiveRate.toFixed(2)} = ${straightPay.toFixed(2)}`);
    breakdown.push(`${roundHours(otHours)}h OT × ${otRate.toFixed(2)} = ${otPay.toFixed(2)}`);
    breakdown.push(`${roundHours(dtHours)}h DT × ${dtRate.toFixed(2)} = ${dtPay.toFixed(2)}`);
  }

  // Premiums from the start of the call. Those hours were already paid above
  // at their place on the ladder; what's added is the difference up to the
  // premium, so an hour that was overtime anyway isn't paid twice.
  const startPremiums = (overtimeOptions?.premiums ?? []).filter(p => p.hours > 0);
  if (startPremiums.length > 0 && ladderHours > 0 && !(dayRate > 0)) {
    const dayFloor = Math.max(dayMultiplier, 1);
    const tierAt = (at: number) => {
      if (otRule !== 'daily' || at < otThreshold) return dayFloor;
      return Math.max(dayMultiplier, at < dtThreshold ? otMultiplier : dtMultiplier);
    };
    const cuts = [0, ladderHours, otThreshold, dtThreshold, ...startPremiums.map(p => p.hours)]
      .filter(x => x >= 0 && x <= ladderHours);
    const points = [...new Set(cuts)].sort((a, b) => a - b);
    const added = new Map<string, { hours: number; multiplier: number; pay: number }>();
    for (let k = 0; k + 1 < points.length; k++) {
      const from = points[k];
      const span = points[k + 1] - from;
      const covering = startPremiums.filter(p => p.hours > from);
      if (covering.length === 0 || span <= 0) continue;
      const best = covering.reduce((a, b) => (b.multiplier > a.multiplier ? b : a));
      const lift = Math.max(dayMultiplier, best.multiplier) - tierAt(from);
      if (lift <= 0) continue;
      const entry = added.get(best.label) ?? { hours: 0, multiplier: Math.max(dayMultiplier, best.multiplier), pay: 0 };
      entry.hours += span;
      entry.pay += span * rate * lift;
      added.set(best.label, entry);
    }
    for (const [label, entry] of added) {
      pay += entry.pay;
      breakdown.push(`${roundHours(entry.hours)}h ${label}: paid at ${entry.multiplier}×, +$${entry.pay.toFixed(2)}`);
    }
  }

  if (paddingHours > 0 && !(overtimeOptions?.dayRate && overtimeOptions.dayRate > 0)) {
    const padPay = paddingHours * effectiveRate;
    pay += padPay;
    tierHours.minimum += paddingHours;
    breakdown.push(`${roundHours(paddingHours)}h minimum-call padding × $${effectiveRate.toFixed(2)} = $${padPay.toFixed(2)}`);
  }

  // A day rate already pays for every hour it covers, night ones included, so
  // the night premium only applies when the day is paid by the hour —
  // otherwise those hours would be paid twice.
  if (nightHours > 0 && !(overtimeOptions?.dayRate && overtimeOptions.dayRate > 0)) {
    const nightRate = tierRate(nightMultiplier);
    const nightPay = nightHours * nightRate;
    pay += nightPay;
    tierHours.night = nightHours;
    breakdown.push(`${roundHours(nightHours)}h after midnight × ${nightRate.toFixed(2)} = ${nightPay.toFixed(2)}`);
  }

  // A holiday adds a share of the straight rate to each hour worked on it, on
  // top of whatever that hour is paid: half time on 2× is 2.5×. Only hours
  // worked; padding was never worked. A day rate already covers the day.
  const holidayExtra = overtimeOptions?.holidayExtra ?? 0;
  const holidayHours = holidayExtra > 0 && !(dayRate > 0)
    ? Math.max(0, Math.min(overtimeOptions?.holidayHours ?? 0, workedHours))
    : 0;
  if (holidayHours > 0) {
    const holidayPay = holidayHours * rate * holidayExtra;
    pay += holidayPay;
    tierHours.holiday = holidayHours;
    breakdown.push(`${roundHours(holidayHours)}h on ${overtimeOptions?.holidayName ?? 'a holiday'}: +${holidayExtra}× × $${rate.toFixed(2)} = +$${holidayPay.toFixed(2)}`);
  }

  const postMealPadding = overtimeOptions?.postMealPaddingHours ?? 0;
  if (postMealPadding > 0) {
    const padPay = postMealPadding * rate;
    pay += padPay;
    tierHours.minimum += postMealPadding;
    breakdown.push(`${roundHours(postMealPadding)}h post-meal minimum × ${rate.toFixed(2)} = ${padPay.toFixed(2)}`);
  }

  if (mealPenalties > 0) {
    const mpPay = mealPenalties * rate;
    pay += mpPay;
    breakdown.push(`${mealPenalties} meal penalty × $${rate.toFixed(2)} = $${mpPay.toFixed(2)}`);
  }

  const duesPercent = overtimeOptions?.unionDuesPercent ?? 0;
  let duesAmount = 0;
  if (duesPercent > 0 && pay > 0) {
    duesAmount = pay * (duesPercent / 100);
    pay -= duesAmount;
    breakdown.push(`Union dues (${duesPercent}%): −$${duesAmount.toFixed(2)}`);
  }

  // Tax is charged on the wages, not on what is left after dues: dues aren't
  // taken out before tax (a Local 8 stub's FICA is 7.65% of its whole gross).
  const taxPercent = overtimeOptions?.estimatedTaxPercent ?? 0;
  let taxAmount = 0;
  if (taxPercent > 0 && pay > 0) {
    taxAmount = (pay + duesAmount) * (taxPercent / 100);
    pay -= taxAmount;
    breakdown.push(`Est. taxes (${taxPercent}%): −$${taxAmount.toFixed(2)}`);
  }

  if (minimumHours > 0 && actualHours < minimumHours) {
    breakdown.unshift(`${roundHours(actualHours)}h worked → ${roundHours(minimumHours)}h minimum applied`);
  }

  if (dayMultiplier > 1) {
    // Every hour of a 6th or 7th day is at its rate or better, straight ones included.
    tierHours.premiumDay = tierHours.straight + tierHours.overtime + tierHours.double + tierHours.night;
    breakdown.unshift(`Day multiplier: ${dayMultiplier}× (${overtimeOptions?.dayPremiumLabel ?? (dayMultiplier === 1.5 ? '6th day' : '7th day')})`);
  }

  return { billableHours: billableHours + (overtimeOptions?.minimumPaddingHours ?? 0), totalPay: pay, breakdown, duesAmount, taxAmount, nightHours, tierHours };
}

/**
 * Calls in the order they happened: by date, then by start time, with a call
 * that has no start time after those that do. A day's calls used to keep the
 * order they were saved in, and each new one is saved on top, so a split day
 * read evening first.
 */
export function compareCalls(a: Job, b: Job): number {
  if (a.date !== b.date) return a.date.localeCompare(b.date);
  const start = (j: Job) => {
    const m = j.startTime ? parseTimeToMinutes(j.startTime) : NaN;
    return Number.isNaN(m) ? Infinity : m;
  };
  const gap = start(a) - start(b);
  return Number.isNaN(gap) ? 0 : gap;
}

export function parseTimeToMinutes(t: string): number {
  const m = t.match(/(\d{1,2}):?(\d{2})?\s*(am|pm|a|p)?/i);
  if (!m) return NaN;
  let h = parseInt(m[1]);
  const min = parseInt(m[2] || '0');
  const ap = (m[3] || '').toLowerCase();
  if (ap.startsWith('p') && h < 12) h += 12;
  if (ap.startsWith('a') && h === 12) h = 0;
  return h * 60 + min;
}

/**
 * A job's worked hours, falling back to the wall-clock duration between
 * startTime and endTime when hoursWorked was never explicitly set — e.g. a
 * shift imported/logged with both clock times but no separate hours entry.
 * Without this, every pay calculation (and the "needs hours" reminder) treats
 * that shift as 0 hours worked even though both times are right there.
 */
export function effectiveHoursWorked(job: Job): number {
  // Nothing on a day that has not happened counts — the whole shift is a plan
  // until it is worked, however much of it has been filled in.
  if (job.date > localToday()) return 0;
  // Hours filled in ahead of the day stay a plan after it too, until the
  // shift is confirmed. Entering a schedule early should not quietly become
  // a timesheet when the date rolls past.
  if (job.hoursPlanned) return 0;
  if (job.hoursWorked) return job.hoursWorked;
  // Clock times on their own are a schedule, never a record of work.
  if (!job.startTime || !job.endTime) return 0;
  return Math.max(0, clockSpanHours(job.startTime, job.endTime));
}

/**
 * Every off-the-clock minute a job's meals come to. A day can hold two meals on
 * independent terms — an hour off at lunch, half an hour on later — and only the
 * off-the-clock ones reduce the hours. The single place that knows this, so the
 * second meal cannot be forgotten by one caller and not another.
 */
export function offClockMealMinutes(job: Job): number {
  // A day entered as a run of calls derives its meals from the gaps, which can be
  // any length, so the timeline wins over the two fixed-duration meal fields.
  if (job.callTimeline) {
    const timeline = parseDayTimeline(job.callTimeline, job.callGapsOnClock ?? [], undefined, job.date);
    if (timeline) return timeline.offClockMinutes;
  }
  const first = job.mealDuration && !job.mealOnClock ? job.mealDuration : 0;
  const second = job.meal2Duration && !job.meal2OnClock ? job.meal2Duration : 0;
  const more = (job.extraMeals ?? []).reduce((sum, m) => sum + (m.onClock ? 0 : m.duration), 0);
  return first + second + more;
}

/**
 * Straight-time hours owed on top of the worked ones because a call ended too
 * soon after an off-the-clock meal. Only a day entered as calls can know this —
 * a single clocked figure cannot say when the meal was or what followed it.
 */
export function postMealPaddingHours(job: Job, employer?: Employer): number {
  const guaranteed = employer?.postMealMinimumHours ?? 0;
  if (!guaranteed || !job.callTimeline) return 0;
  const timeline = parseDayTimeline(job.callTimeline, job.callGapsOnClock ?? [], undefined, job.date);
  if (!timeline) return 0;
  // The timeline works to the IATSE-standard two hours; scale if the contract
  // guarantees something else.
  return timeline.postMealShortfallHours * (guaranteed / POST_MEAL_MINIMUM_HOURS);
}

/**
 * "Hours worked" as it should read anywhere it's shown as a standalone
 * number (Dashboard totals, job badges, exports) — effectiveHoursWorked()
 * minus an off-the-clock meal break, mirroring the deduction calculateDayPay
 * already applies internally for pay math. job.hoursWorked itself stays the
 * raw clocked span (unchanged, still what calculateDayPay/jobGross take as
 * input) — this is a display-only derivative, not a second place the
 * deduction gets applied to pay.
 */
export function netHoursWorked(job: Job): number {
  const raw = effectiveHoursWorked(job);
  return Math.max(0, raw - offClockMealMinutes(job) / 60);
}

// status never auto-transitions off "upcoming"/"in-progress" as the date
// passes — it only becomes "completed" once hours are logged. This flags
// that gap wherever a job's status is displayed, without changing the
// stored status itself. Shared so every status display (calendar, exports,
// the shift dialog) agrees on what "overdue" means instead of only some of
// them catching it.
export function isOverdueUpcoming(job: Job): boolean {
  const todayStr = localToday();
  return (job.status === 'upcoming' || job.status === 'in-progress') && job.date < todayStr && effectiveHoursWorked(job) === 0;
}

/**
 * A single job's gross pay (base + OT/DT + night premium + meal penalties +
 * weekly OT bonus, before dues/tax/vacation) and net pay (after union dues
 * and estimated tax are deducted, vacation pay added on top) — the one
 * canonical version of this calculation that used to be copy-pasted
 * separately in Dashboard, CalendarPage, and the Excel export, which made
 * the union-dues feature require four separate edits to land everywhere.
 * New callers should use this instead of adding a fifth local copy.
 */
export function jobPayBreakdown(
  job: Job,
  allJobs: Job[],
  employers: Employer[] = [],
  payer: PayerProfile = EMPTY_PROFILE,
  /**
   * asWorked: only the working hours so far, to the minute: no minimum call,
   * no part hour paid whole. What the live counter ticks on while the day is
   * still going, since a rounded or minimum figure only moves once an hour.
   */
  opts: { asWorked?: boolean } = {},
): { gross: number; net: number; dues: number; tax: number; vacation: number; retirementMatch: number } {
  const hours = effectiveHoursWorked(job);
  if (!hours) return { gross: 0, net: 0, dues: 0, tax: 0, vacation: 0, retirementMatch: 0 };
  const rate = job.hourlyRate
    ?? (job.dayRate ? job.dayRate / (job.dayRateHours ?? 10) : 0);

  // Paid time off is paid, not worked: its hours at straight time, and
  // nothing a worked day earns on top. Dues and withholding come out of it
  // like any wages; vacation and a retirement match are on work.
  if (job.pto) {
    const ptoEmployer = resolveEmployer(job.client, employers);
    const ptoRates = ratesForShift(job, ptoEmployer, payer);
    const r = calculateDayPay(hours, rate, 0, 0, 1, undefined, {
      rule: 'none', unionDuesPercent: ptoRates.unionDuesPercent, estimatedTaxPercent: ptoRates.estimatedTaxPercent,
    });
    return { gross: r.totalPay + r.duesAmount + r.taxAmount, net: r.totalPay, dues: r.duesAmount, tax: r.taxAmount, vacation: 0, retirementMatch: 0 };
  }

  const { dayResult, employer, rates } = shiftDay(job, allJobs, employers, payer, opts, hours, rate);
  // This shift's part of its day.
  const { totalPay, duesAmount, taxAmount } = dayResult;
  const weeklyBonus = employer ? calculateWeeklyOvertimeBonus(job, allJobs, employer) : 0;
  // totalPay already has dues+tax deducted — add them back to get gross-before-deductions.
  const gross = totalPay + duesAmount + taxAmount + weeklyBonus;
  const netBeforeVacation = totalPay + weeklyBonus;
  const vacationPercent = rates.vacationPercent ?? 0;
  // Vacation is a percentage of GROSS — 8% of what the work earned, before
  // dues and tax come off it. Taking it off the net understated it by however
  // much had already been deducted, which for 3.5% dues plus any tax is not a
  // rounding difference.
  const vacation = vacationPercent > 0 ? gross * (vacationPercent / 100) : 0;
  // Vacation is wages too: dues, PAC and tax come off it as off the rest
  // (owner, 2026-12-06: 3.5% dues and 1% PAC of $453.65, its 4% vacation in it).
  const vacationDues = vacation * ((rates.unionDuesPercent ?? 0) / 100);
  const vacationTax = vacation * ((rates.estimatedTaxPercent ?? 0) / 100);
  const net = netBeforeVacation + vacation - vacationDues - vacationTax;
  // A retirement match is owed to the plan, not to you, so it is reported
  // beside the pay rather than inside it — a missing one should be visible
  // without ever being counted as take-home.
  const retirementMatch = employer?.retirementMatchPercent
    ? gross * (employer.retirementMatchPercent / 100)
    : 0;
  // Deductions come back out individually so a pay stub can be reconciled
  // line by line, not just on the totals.
  return { gross, net, dues: duesAmount + vacationDues, tax: taxAmount + vacationTax, vacation, retirementMatch };
}

/**
 * A shift's hours by what they were paid at: its part of its day, cut the same
 * way its pay is. PTO is paid, not worked, so it is counted on its own.
 * Under a weekly overtime rule, the hours past the week's threshold move from
 * straight time to overtime, as the pay does.
 */
export function jobHoursBreakdown(
  job: Job,
  allJobs: Job[],
  employers: Employer[] = [],
  payer: PayerProfile = EMPTY_PROFILE,
): TierHours & { pto: number } {
  const none = { straight: 0, overtime: 0, double: 0, night: 0, minimum: 0, premiumDay: 0, holiday: 0, pto: 0 };
  const hours = effectiveHoursWorked(job);
  if (!hours) return none;
  if (job.pto) return { ...none, pto: netHoursWorked(job) };
  const rate = job.hourlyRate
    ?? (job.dayRate ? job.dayRate / (job.dayRateHours ?? 10) : 0);
  const { dayResult, employer } = shiftDay(job, allJobs, employers, payer, {}, hours, rate);
  const out = { ...dayResult.tierHours, pto: 0 };
  const weekly = Math.min(out.straight, employer ? weeklyOvertimeHours(job, allJobs, employer) : 0);
  out.straight -= weekly;
  out.overtime += weekly;
  return out;
}

/** What a shift is paid out of its day: its pay, its deductions, its hours by tier. */
type DayCut = { totalPay: number; duesAmount: number; taxAmount: number; tierHours: TierHours };

/** The part of a day that a later call added on top of the calls before it. */
function dayCutMinus(through: DayCut, before: DayCut): DayCut {
  const t = through.tierHours;
  const b = before.tierHours;
  return {
    totalPay: through.totalPay - before.totalPay,
    duesAmount: through.duesAmount - before.duesAmount,
    taxAmount: through.taxAmount - before.taxAmount,
    tierHours: {
      straight: t.straight - b.straight,
      overtime: t.overtime - b.overtime,
      double: t.double - b.double,
      night: t.night - b.night,
      minimum: t.minimum - b.minimum,
      premiumDay: t.premiumDay - b.premiumDay,
      holiday: t.holiday - b.holiday,
    },
  };
}

/**
 * The day a shift is part of, paid: on a split day both calls climb one
 * ladder, and each call is paid what it adds to the day in the order they
 * were worked. jobPayBreakdown and jobHoursBreakdown both start here, so a
 * shift's hours and its pay are always cut the same way.
 */
function shiftDay(
  job: Job,
  allJobs: Job[],
  employers: Employer[],
  payer: PayerProfile,
  opts: { asWorked?: boolean },
  hours: number,
  rate: number,
): { dayResult: DayCut; employer: Employer | undefined; rates: ReturnType<typeof ratesForShift> } {
  // A split day is ONE day. Both halves share the same overtime ladder, so the
  // evening call carries on from where the morning left off — five hours and
  // five hours is a ten-hour day with two of them at time and a half, not two
  // five-hour days at straight time. Only the same show's calls: another job
  // the same day is its own day (see dayCallsOf).
  const dayShifts = dayCallsOf(job, allJobs);
  const isSplitDay = dayShifts.length > 1;
  const employer = resolveEmployer(job.client, employers);
  const rates = ratesForShift(job, employer, payer);
  let oneCall = false;
  if (!isSplitDay) return { dayResult: priceDay([job], false), employer, rates };

  // Each call is paid what it adds to the day, in the order they were worked:
  // the day up to and including it, less the day before it. The morning is
  // paid as the morning, and the overtime and the night premium land on the
  // call that worked them. Cut by hours instead, a night call's premium was
  // spread over the morning, so neither call showed what it earned. The
  // parts still add up to the day.
  // Calls that touch (a load-out the minute the show call ends) are one call:
  // one minimum, one part hour rounded at its end. Cut partway through one,
  // the part so far is left open: no minimum and no rounding until it ends.
  const ordered = orderCalls(dayShifts);
  const calls = continuousCalls(dayShifts);
  const callOf = new Map(calls.flatMap((c, n) => c.map(j => [j.id, n] as const)));
  oneCall = calls.length === 1;
  const openAt = (k: number) => k > 0 && k < ordered.length && callOf.get(ordered[k].id) === callOf.get(ordered[k - 1].id);
  const at = ordered.findIndex(j => j.id === job.id);
  const through = priceDay(ordered.slice(0, at + 1), true, openAt(at + 1));
  return { dayResult: at === 0 ? through : dayCutMinus(through, priceDay(ordered.slice(0, at), true, openAt(at))), employer, rates };

  /** The calls given, priced as one day. `split` says the day is a split, even when only its first call is given. */
  function priceDay(sides: Job[], split: boolean, open = false): DayCut {
    return priceSides(job, sides, split, allJobs, employer, payer, opts, hours, rate, rates, { oneCall, open });
  }
}

/** shiftDay's day, priced over the calls given. */
function priceSides(
  job: Job,
  calls: Job[],
  isSplitDay: boolean,
  allJobs: Job[],
  employer: Employer | undefined,
  payer: PayerProfile,
  opts: { asWorked?: boolean },
  hours: number,
  rate: number,
  rates: ReturnType<typeof ratesForShift>,
  /** oneCall: every call of the day touches the next, so it's one call. open: the last call carries on past the ones given. */
  shape: { oneCall?: boolean; open?: boolean } = {},
): DayCut {
  const dayShifts = calls;
  // Each side of a split carries its own minimum call — usually four hours a
  // side on union work, five under some contracts (see splitSideMinimum) — so
  // a short morning bills its minimum rather than the hours stood there. The
  // working hours on both sides climb one ladder; what a short side is owed
  // beyond them is minimum padding, never worked, paid flat at straight time.
  // Calls that touch are one call, and a day that's all one call has the
  // shift's own minimum, not a split side's.
  const sideMinimum = (j: Job) => (opts.asWorked ? 0 : shape.oneCall ? callMinimum(j, employer) : splitSideMinimum(j, employer, payer));
  // Each side of a split is its own call, so each breaks the hour on its own:
  // 11:30 PM to 12:15 AM is an hour on that side, whatever the other side was.
  // (Or the half hour, at the Civic Auditorium: see billingStepHours.)
  const step = opts.asWorked ? 0 : stepFor(job, employer, payer);
  const split = isSplitDay ? splitDayHours(dayShifts, step, shape.open) : null;
  const dayHours = split ? split.clocked : hours;
  // Dues follow the local, tax follows you, and only what is left is the
  // employer's to say (rates, from shiftDay). See payerProfile for why.
  const dayMult = dayMultiplierFor(job, employer, allJobs);
  const dayMealMinutes = isSplitDay
    ? dayShifts.reduce((sum, j) => sum + offClockMealMinutes(j), 0)
    : offClockMealMinutes(job);
  const dayPenalties = isSplitDay
    ? dayShifts.reduce((sum, j) => sum + (j.mealPenalties ?? 0), 0)
    : (job.mealPenalties ?? 0);
  const sides = isSplitDay ? dayShifts : [job];
  // A broken hour falls at the end of its call: on a split, the last call's
  // part hour is already rounded per side, so its night share is added here.
  const { hours: dayNightHours, leftAtEnd: dayNightLeft } = dayNight(sides, split, employer, payer);
  const holiday = dayHoliday(sides, step, employer, payer);

  // On a split each side's minimum is settled as padding; applying the
  // shift's own minimum again here would floor the whole day at it.
  const dayMinimum = isSplitDay || opts.asWorked ? 0 : callMinimum(job, employer);
  const dayResult = calculateDayPay(dayHours, rate, dayMinimum, dayPenalties, dayMult, { duration: job.mealDuration, onClock: job.mealOnClock, offClockMinutesTotal: dayMealMinutes }, {
    rule: employer?.overtimeRule ?? 'daily',
    otThresholdHours: employer?.dailyOvertimeThresholdHours,
    dtThresholdHours: employer?.dailyDoubletimeThresholdHours,
    otMultiplier: employer?.overtimeMultiplier,
    // A call still going (cut where the next part carries on) isn't rounded yet.
    billingStepHours: shape.open ? 0 : step,
    holidayHours: holiday.hours,
    holidayExtra: holiday.extra,
    holidayName: holiday.name,
    postMealPaddingHours: opts.asWorked ? 0 : postMealPaddingHours(job, employer),
    // The shift's own day rate, if it has one — the employer's is only where a
    // new shift starts from. On a split day the whole day is one day rate.
    dayRate: job.dayRate,
    dayRateHours: job.dayRateHours ?? employer?.dayRateHours,
    dtMultiplier: employer?.doubletimeMultiplier,
    nightHours: dayNightHours,
    nightLeftAtEnd: dayNightLeft,
    minimumPaddingHours: isSplitDay && !opts.asWorked ? splitMinimumPadding(dayShifts, sideMinimum, step, shape.open) : 0,
    nightMultiplier: employer?.nightPremiumMultiplier,
    dayPremiumLabel: dayPremiumLabel(job, employer, allJobs),
    // The day's first call is where an early or forced call starts.
    premiums: shiftPremiums(firstCall(sides), allJobs, employer, payer),
    unionDuesPercent: rates.unionDuesPercent,
    estimatedTaxPercent: rates.estimatedTaxPercent,
  });
  return dayResult;
}

/**
 * What a shift is paid on top for holiday hours, as the app counts it: its
 * holiday hours (jobHoursBreakdown) at the straight rate times its contract's
 * holiday extra (½ at the Civic Auditorium). Part of its gross already; this
 * is that part on its own, to set beside a pay stub's holiday line.
 */
export function jobHolidayPay(job: Job, allJobs: Job[], employers: Employer[] = [], payer: PayerProfile = EMPTY_PROFILE): number {
  if (job.pto || job.dayRate) return 0;
  const hours = jobHoursBreakdown(job, allJobs, employers, payer).holiday;
  if (!(hours > 0)) return 0;
  const terms = holidayTermsFor(job, resolveEmployer(job.client, employers), payer);
  return hours * (job.hourlyRate ?? 0) * (terms?.extra ?? 0);
}

/** Net pay only — see jobPayBreakdown for gross+net together. */
export function jobGross(job: Job, allJobs: Job[], employers: Employer[] = [], payer?: PayerProfile): number {
  return jobPayBreakdown(job, allJobs, employers, payer).net;
}

/**
 * Hours of a shift [startTime, endTime) that fall at/after nightStartHour
 * (default midnight) — i.e. the hours actually worked past the one night-
 * premium boundary this shift runs into. Returns 0 if the shift never
 * crosses that boundary (including one that starts already past it with no
 * earlier crossing — e.g. a 1am-5am call isn't treated as "past midnight"
 * since nothing here crossed into a new day; set a custom nightStartHour if
 * that distinction matters for a given contract).
 * nightEndHour, if given, caps the window (e.g. 0-6 = midnight to 6am);
 * otherwise the window runs to the end of the shift.
 */
export function calculateNightHours(
  startTime: string,
  endTime: string,
  nightStartHour: number = 0,
  nightEndHour?: number
): number {
  const s = parseTimeToMinutes(startTime);
  // Past 1440 when the shift crosses midnight; a bare "5" after an "8" is 5 PM.
  const e = endAfterStart(s, endTime);
  if (isNaN(s) || isNaN(e)) return 0;

  let windowStart = nightStartHour * 60;
  while (windowStart <= s) windowStart += 24 * 60;
  if (windowStart > e) return 0;

  const windowEnd = nightEndHour !== undefined
    ? windowStart + (((nightEndHour - nightStartHour + 24) % 24) || 24) * 60
    : e;

  const overlapEnd = Math.min(e, windowEnd);
  return Math.max(0, Math.round(((overlapEnd - windowStart) / 60) * 100) / 100);
}

/**
 * Hours of the night window still to run when a shift ends, on the same
 * reading of the clock as calculateNightHours — zero if it ends outside the
 * window. Bounds how much of a broken hour is night time; see
 * OvertimeOptions.nightLeftAtEnd.
 */
export function nightLeftAtEnd(
  startTime: string,
  endTime: string,
  nightStartHour: number = 0,
  nightEndHour?: number
): number {
  const s = parseTimeToMinutes(startTime);
  const e = endAfterStart(s, endTime);
  if (isNaN(s) || isNaN(e)) return 0;
  let windowStart = nightStartHour * 60;
  while (windowStart <= s) windowStart += 24 * 60;
  if (windowStart >= e) return 0;
  if (nightEndHour === undefined) return Infinity;
  const windowEnd = windowStart + (((nightEndHour - nightStartHour + 24) % 24) || 24) * 60;
  return Math.max(0, (windowEnd - e) / 60);
}

/**
 * When a call's night hours stop: the premium window its contract sets (see
 * premiumWindow), as an hour of the morning, undefined for the end of the
 * call, or null for no premium at all.
 */
export function nightWindowEnd(job: Job, employer?: Employer, payer?: PayerProfile): number | undefined | null {
  return premiumWindow(job, employer, payer).endHour;
}

/** One shift's night hours, after the worked-or-padding confirmation, and how much night is left when it ends. */
function shiftNight(job: Job, employer?: Employer, payer?: PayerProfile): { hours: number; leftAtEnd: number } {
  if (!(employer?.nightPremiumEnabled ?? true) || !job.startTime || !job.endTime) return { hours: 0, leftAtEnd: 0 };
  // Night and early morning are one premium: it stops where the contract says.
  const end = nightWindowEnd(job, employer, payer);
  if (end === null) return { hours: 0, leftAtEnd: 0 };
  const start = employer?.nightPremiumStartHour ?? 0;
  const raw = calculateNightHours(job.startTime, job.endTime, start, end);
  const hours = resolveConfirmedNightHours(raw, job.nightPremiumConfirmed, job.nightPremiumActualHours);
  // Hours confirmed as padding rather than worked earn no broken hour either.
  return { hours, leftAtEnd: hours > 0 ? nightLeftAtEnd(job.startTime, job.endTime, start, end) : 0 };
}

/** The day's first call: the one that starts earliest. */
function firstCall(sides: Job[]): Job {
  const times = callTimesOf(sides);
  const start = (j: Job) => {
    const m = times.get(j.id)?.start ?? (j.startTime ? parseTimeToMinutes(j.startTime) : NaN);
    return Number.isNaN(m) ? Infinity : m;
  };
  return sides.reduce((earliest, j) => (start(j) < start(earliest) ? j : earliest), sides[0]);
}

/** The day's last call: the one that starts latest. */
function lastCall(sides: Job[]): Job {
  const times = callTimesOf(sides);
  const start = (j: Job) => {
    const m = times.get(j.id)?.start ?? (j.startTime ? parseTimeToMinutes(j.startTime) : NaN);
    return Number.isNaN(m) ? -1 : m;
  };
  return sides.reduce((latest, j) => (start(j) > start(latest) ? j : latest), sides[0]);
}

/**
 * The minimum-call hours a split day's sides are owed beyond what they
 * worked. Each side carries its own minimum, but the hours that fill it were
 * never worked, so they are paid flat rather than climbing the day's ladder.
 */
function splitMinimumPadding(sides: Job[], minimumOf: (j: Job) => number, step = 0, open = false): number {
  // Calls that touch owe one minimum between them; one still going owes none yet.
  const calls = continuousCalls(sides);
  return calls.reduce((sum, c, n) => (open && n === calls.length - 1 ? sum : sum + Math.max(0, minimumOf(c[0]) - callWorkingHours(c, step))), 0);
}

/** A call's working hours, its touching parts together, rounded up once at its end. */
function callWorkingHours(call: Job[], step: number): number {
  return billedHours(call.reduce((sum, j) => sum + sideWorkingHours(j, 0), 0), step);
}

const MINUTES_IN_DAY = 1440;
// NaN for a date that isn't one (missing, or "Nov 5"), so it is never next to
// another day. A missing date used to throw and take every estimate with it.
const dayIndex = (date: string) => typeof date === 'string'
  ? Math.round(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) / 86_400_000)
  : NaN;

/**
 * The call this one carries straight on from: the same show, ending past
 * midnight the minute this one starts. A load-out at 1 AM after a show call
 * that ran to 1 AM is that night's work, whether it's dated the show's day or
 * the next.
 */
function carriesOnFrom(job: Job, near: Job[]): Job | undefined {
  const span = callSpan(job);
  if (!span) return undefined;
  return near.find(o => {
    if (o.id === job.id || !sameShow(o, job)) return false;
    const os = callSpan(o);
    if (!os || os.end < MINUTES_IN_DAY || os.end - MINUTES_IN_DAY !== span.start) return false;
    const back = dayIndex(job.date) - dayIndex(o.date);
    return back === 1 || (back === 0 && os.start > span.start);
  });
}

/**
 * The calls paid as one day with this one: the same show for the same
 * employer, on the same date, or carrying straight on from that date's night.
 * They climb one overtime ladder. Another job is its own day, with its own
 * ladder and minimum, even for the same employer, though it can still make
 * the next call a forced call (owner, 2026-11-29).
 */
export function dayCallsOf(job: Job, allJobs: Job[]): Job[] {
  if (job.pto || !(effectiveHoursWorked(job) > 0) || !allJobs.some(j => j.id === job.id)) return [job];
  const near = allJobs
    .map(j => (j.id === job.id ? job : j))
    .filter(o => o.id === job.id || (!o.pto && effectiveHoursWorked(o) > 0 && sameShow(o, job)
      && (o.date === job.date || Math.abs(dayIndex(o.date) - dayIndex(job.date)) === 1)));
  const dateOf = (j: Job) => carriesOnFrom(j, near)?.date ?? j.date;
  const date = dateOf(job);
  return near.filter(o => dateOf(o) === date);
}

/**
 * Each call's start and end on its day, in minutes from the day's first
 * midnight: a call dated the next day, or a 1 AM call that carries on from
 * the night before it, sits after the calls it follows.
 */
function callTimesOf(sides: Job[]): Map<string, { start: number; end: number }> {
  const days = sides.map(s => dayIndex(s.date)).filter(Number.isFinite);
  const base = days.length ? Math.min(...days) : NaN;
  const out = new Map<string, { start: number; end: number }>();
  for (const j of sides) {
    const span = callSpan(j);
    if (!span) continue;
    const d = dayIndex(j.date);
    const shift = Number.isFinite(base) && Number.isFinite(d) ? (d - base) * MINUTES_IN_DAY : 0;
    out.set(j.id, { start: span.start + shift, end: span.end + shift });
  }
  for (const j of sides) {
    const t = out.get(j.id);
    if (!t || t.start >= MINUTES_IN_DAY) continue;
    const before = sides.some(o => {
      const ot = o.id === j.id ? undefined : out.get(o.id);
      return !!ot && ot.start > t.start && ot.end >= MINUTES_IN_DAY && ot.end - MINUTES_IN_DAY === t.start;
    });
    if (before) out.set(j.id, { start: t.start + MINUTES_IN_DAY, end: t.end + MINUTES_IN_DAY });
  }
  return out;
}

/** A day's calls in the order they were worked. */
export function orderCalls(sides: Job[]): Job[] {
  const times = callTimesOf(sides);
  const at = (j: Job) => {
    const m = times.get(j.id)?.start ?? (j.startTime ? parseTimeToMinutes(j.startTime) : NaN);
    return Number.isNaN(m) ? Infinity : m;
  };
  return [...sides].sort((a, b) => {
    const gap = at(a) - at(b);
    return (Number.isNaN(gap) ? 0 : gap) || a.id.localeCompare(b.id);
  });
}

/**
 * A day's calls as the calls they really were: one that starts the minute
 * the one before it ends carries straight on, so the two are one call.
 */
export function continuousCalls(sides: Job[]): Job[][] {
  const times = callTimesOf(sides);
  const calls: Job[][] = [];
  let end = -Infinity;
  for (const j of orderCalls(sides)) {
    const t = times.get(j.id);
    // Touching: it starts the minute the call before it ends. Two calls over
    // the same hours aren't one call carrying on (one is usually a copy).
    if (calls.length > 0 && t && t.start === end) {
      calls[calls.length - 1].push(j);
      end = Math.max(end, t.end);
    } else {
      calls.push([j]);
      end = t ? t.end : -Infinity;
    }
  }
  return calls;
}

/**
 * A day's premium (night) hours, each call taken whole: a show call and the
 * load-out straight after it are one span past midnight. A part hour at the
 * end of the day's last call is added here on a split (see splitDayHours).
 * A call with night hours set by hand keeps them, part by part.
 */
function dayNight(sides: Job[], split: { lastBroken: number } | null, employer?: Employer, payer?: PayerProfile): { hours: number; leftAtEnd: number } {
  const calls = continuousCalls(sides);
  const night = (c: Job[]) => (c.length === 1 || c.some(j => j.nightPremiumActualHours != null)
    ? c.reduce((acc, j) => { const n = shiftNight(j, employer, payer); return { hours: acc.hours + n.hours, leftAtEnd: n.leftAtEnd }; }, { hours: 0, leftAtEnd: 0 })
    : shiftNight({ ...c[0], endTime: c[c.length - 1].endTime, nightPremiumConfirmed: undefined, nightPremiumActualHours: undefined }, employer, payer));
  const last = night(calls[calls.length - 1]);
  const hours = calls.reduce((sum, c) => sum + night(c).hours, 0) + (split && last.hours > 0 ? Math.min(split.lastBroken, last.leftAtEnd) : 0);
  return { hours, leftAtEnd: split ? 0 : last.leftAtEnd };
}

/** One side's working hours: after its meals, and rounded up by its step when it breaks the hour or half hour. */
function sideWorkingHours(j: Job, step: number): number {
  const net = Math.max(0, effectiveHoursWorked(j) - offClockMealMinutes(j) / 60);
  return billedHours(net, step);
}

/**
 * A split day's hours for calculateDayPay: each side's working hours, rounded
 * on its own when the calls break the hour, with the day's meals put back on
 * (calculateDayPay takes them off again). And how much of the last call's
 * figure is its broken part hour, for the night premium.
 */
function splitDayHours(sides: Job[], step: number, open = false): { clocked: number; lastBroken: number } {
  // Rounded call by call, and calls that touch are one call. One still going
  // isn't rounded yet: its part hour comes at its end.
  const calls = continuousCalls(sides);
  const lastN = calls.length - 1;
  const working = calls.reduce((sum, c, n) => sum + callWorkingHours(c, open && n === lastN ? 0 : step), 0);
  const meals = sides.reduce((sum, j) => sum + offClockMealMinutes(j), 0) / 60;
  const lastBroken = open ? 0 : callWorkingHours(calls[lastN], step) - callWorkingHours(calls[lastN], 0);
  return { clocked: working + meals, lastBroken };
}

/**
 * A day's hours on a holiday that pays extra under its calls' contract (only
 * the Civic Auditorium's so far: see bgca.ts), each call's paid working hours
 * counted on its own, and what the holiday adds as a share of the straight
 * rate. Nothing for every other contract.
 */
export function dayHoliday(sides: Job[], step: number, employer?: Employer, payer?: PayerProfile): { hours: number; extra: number; name?: string } {
  let hours = 0;
  let extra = 0;
  let name: string | undefined;
  for (const j of sides) {
    const terms = holidayTermsFor(j, employer, payer);
    if (!terms) continue;
    const found = callHolidayHours(j, sideWorkingHours(j, step), terms.holidayOn);
    if (found.hours <= 0) continue;
    hours += found.hours;
    extra = Math.max(extra, terms.extra);
    name ??= found.name;
  }
  return { hours, extra, name };
}

/**
 * Applies the worked-vs-padding confirmation to a computed night-hours count.
 * nightPremiumActualHours (an exact split — e.g. only 1.5 of 3 calculated
 * night hours were actually worked, the rest was unworked minimum-call
 * padding) takes precedence when set. Otherwise falls back to the simpler
 * all-or-nothing nightPremiumConfirmed flag.
 */
export function resolveConfirmedNightHours(
  rawNightHours: number,
  confirmed: boolean | undefined,
  actualHours: number | undefined
): number {
  if (actualHours !== undefined) return Math.max(0, Math.min(actualHours, rawNightHours));
  return confirmed === false ? 0 : rawNightHours;
}

/**
 * How many consecutive calendar days (including entryDate) have been worked
 * in a row for the given client, counting backward from entryDate. Returns 0
 * if entryDate itself has no worked hours logged for that client. Used both
 * for the 6th/7th day pay multiplier and for flagging the pattern to the user
 * even when it does not pay. Given a payroll company, days count across every
 * employer paid through it, which is how some contracts count them.
 */
export function getConsecutiveDayStreak(
  entryDate: string,
  client: string,
  allJobs: Job[],
  payrollCompany?: string,
): number {
  const targetDate = startOfDay(parseISO(entryDate));
  const sameRun = (j: Job) => {
    const actual = payrollCompany ? (j.payrollCompany ?? j.client) : j.client;
    const target = payrollCompany ?? client;
    return String(actual ?? '').toLowerCase() === String(target ?? '').toLowerCase();
  };

  // A day off, paid or not, breaks a run of days worked.
  const relevantJobs = allJobs.filter(
    j => sameRun(j) && !j.pto && typeof j.date === 'string' && effectiveHoursWorked(j) > 0
  );

  const workDates = [...new Set(relevantJobs.map(j => j.date))]
    .map(d => startOfDay(parseISO(d)))
    .sort((a, b) => a.getTime() - b.getTime());

  const targetIdx = workDates.findIndex(d => d.getTime() === targetDate.getTime());
  if (targetIdx < 0) return 0;

  let consecutiveDays = 1;
  for (let i = targetIdx - 1; i >= 0; i--) {
    const diff = differenceInCalendarDays(workDates[i + 1], workDates[i]);
    if (diff === 1) {
      consecutiveDays++;
    } else {
      break;
    }
  }

  return consecutiveDays;
}

/** Which day in a row this shift is, counted the way its employer's contract counts them. */
export function dayInARow(job: Job, employer: Employer | undefined, allJobs: Job[]): number {
  // Local 16 counts the days across a payroll company, and so does any
  // contract that says so.
  const byPayroll = isLocal16Shift(job) || contractFor(employer)?.countDaysByPayrollCompany;
  return getConsecutiveDayStreak(
    job.date, job.client, allJobs,
    byPayroll ? (job.payrollCompany || job.client) : undefined,
  );
}

/** Whether a shift's 6th and 7th days in a row pay extra: every Local 16 call does, like breaking the hour. */
export function paysSixthSeventh(job: Job, employer: Employer | undefined): boolean {
  return isLocal16Shift(job) || !!job.has6th7thDayRule || !!employer?.sixthSeventhDayRule;
}

/**
 * What the 6th and 7th days in a row pay: 1.5×, then 2×. Built in for Local
 * 16; other work when its employer's terms say so. The shift can also carry
 * the rule itself, as old ones may.
 */
function streakMultiplier(job: Job, employer: Employer | undefined, allJobs: Job[]): number {
  if (!paysSixthSeventh(job, employer)) return 1;
  const days = dayInARow(job, employer, allJobs);
  if (days >= 7) return 2;
  if (days >= 6) return 1.5;
  return 1;
}

/** A composite team call pays a Saturday at time and a half all day, a Sunday at double. */
export function compositeWeekendMultiplier(job: Job): number {
  if (!job.compositeTeam) return 1;
  const day = parseISO(job.date);
  if (Number.isNaN(day.getTime())) return 1;
  return day.getDay() === 0 ? 2 : day.getDay() === 6 ? 1.5 : 1;
}

/**
 * What the whole day pays, at the least: the 6th or 7th day in a row, or a
 * composite weekend, whichever is more. The two don't multiply: a 7th day that
 * is also a composite Sunday is double time, not quadruple. Overtime past it
 * goes higher only where its own tier already does, as on any premium day.
 */
export function dayMultiplierFor(job: Job, employer: Employer | undefined, allJobs: Job[]): number {
  return Math.max(streakMultiplier(job, employer, allJobs), compositeWeekendMultiplier(job));
}

/** Why a day pays its premium, for the breakdown. */
export function dayPremiumLabel(job: Job, employer: Employer | undefined, allJobs: Job[]): string | undefined {
  const weekend = compositeWeekendMultiplier(job);
  const streak = streakMultiplier(job, employer, allJobs);
  if (weekend > 1 && weekend >= streak) return weekend === 2 ? 'composite Sunday' : 'composite Saturday';
  if (streak > 1) return streak === 2 ? '7th day' : '6th day';
  return undefined;
}

/**
 * Additive weekly-overtime bonus for a single job, only meaningful when its
 * Employer profile has overtimeRule === 'weekly' (e.g. a Pennsylvania-style
 * contract that pays OT after 40 total hours in a week, with no daily OT).
 * Sums that employer's hoursWorked across the same Sunday-start week (in
 * date order) and pays this job's share of hours above the threshold at
 * (overtimeMultiplier - 1) extra — on top of the straight-time total
 * calculateDayPay already returned for 'weekly'-rule jobs.
 */
export function calculateWeeklyOvertimeBonus(job: Job, allJobs: Job[], employer: Employer): number {
  if (employer.overtimeRule !== 'weekly') return 0;
  const rate = job.hourlyRate ?? employer.defaultHourlyRate ?? 0;
  if (rate <= 0) return 0;
  const otHoursForThisJob = weeklyOvertimeHours(job, allJobs, employer);
  if (otHoursForThisJob <= 0) return 0;
  const otMultiplier = employer.overtimeMultiplier ?? 1.5;
  return otHoursForThisJob * rate * (otMultiplier - 1);
}

/** This shift's hours past a weekly overtime threshold: see calculateWeeklyOvertimeBonus. */
export function weeklyOvertimeHours(job: Job, allJobs: Job[], employer: Employer): number {
  if (employer.overtimeRule !== 'weekly') return 0;
  const hours = effectiveHoursWorked(job);
  if (hours <= 0) return 0;
  const threshold = employer.weeklyOvertimeThresholdHours ?? 40;

  const jobDate = startOfDay(parseISO(job.date));
  const weekStart = startOfWeek(jobDate, { weekStartsOn: 0 });
  const weekEnd = endOfWeek(jobDate, { weekStartsOn: 0 });

  const weekJobs = allJobs
    .filter(j => (j.client ?? '').toLowerCase() === (job.client ?? '').toLowerCase() && effectiveHoursWorked(j) > 0)
    .filter(j => {
      const d = startOfDay(parseISO(j.date));
      return d >= weekStart && d <= weekEnd;
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));

  let cumulativeBefore = 0;
  for (const j of weekJobs) {
    if (j.id === job.id) break;
    cumulativeBefore += effectiveHoursWorked(j);
  }

  const cumulativeAfter = cumulativeBefore + hours;
  return Math.max(0, Math.min(hours, cumulativeAfter - threshold));
}

/**
 * Calculate expected pay for a set of jobs (with hours worked).
 */
export function calculateExpectedPay(
  jobs: Job[],
  referenceJob: Job,
  allJobs: Job[],
  employer?: Employer,
  payer?: PayerProfile,
): { total: number; details: { date: string; hours: number; pay: number; breakdown: string[] }[] } {
  const details: { date: string; hours: number; pay: number; breakdown: string[] }[] = [];
  let total = 0;

  const overtimeOptions: OvertimeOptions = {
    rule: employer?.overtimeRule ?? 'daily',
    otThresholdHours: employer?.dailyOvertimeThresholdHours ?? 8,
    dtThresholdHours: employer?.dailyDoubletimeThresholdHours ?? 12,
    otMultiplier: employer?.overtimeMultiplier ?? 1.5,
    dtMultiplier: employer?.doubletimeMultiplier ?? 2.0,
    nightMultiplier: employer?.nightPremiumMultiplier ?? 2.0,
    billingStepHours: stepFor(referenceJob, employer, payer),
    unionDuesPercent: employer?.unionDuesPercent,
    // A 1099 employer withholds nothing, so nothing comes off what it sends;
    // neither does one whose W-4 says exempt.
    estimatedTaxPercent: withholdsNothing(employer) ? 0 : employer?.estimatedTaxPercent,
  };

  // Group by day: a show's calls on one date (see dayCallsOf). Another job
  // the same day is its own day, the same as in a shift's own pay.
  const byDate = new Map<string, { date: string; hours: number; mealPenalties: number; rate: number; offClockMealMinutes: number; postMealPadding: number; dayRate?: number; dayRateHours?: number; mealDuration?: 0 | 30 | 45 | 60; mealOnClock?: boolean; sides: Job[] }>();
  const dayKeyOf = (job: Job) => {
    const day = dayCallsOf(job, allJobs);
    return { key: day.map(j => j.id).sort().join('|'), date: firstCall(day).date };
  };
  let ptoPay = 0;
  for (const job of jobs) {
    const hours = effectiveHoursWorked(job);
    if (hours <= 0) continue;
    const rate = job.hourlyRate || referenceJob.hourlyRate || 0;
    if (job.pto) {
      // Paid time off: straight time, after dues and withholding, and kept out
      // of the day groups and the vacation base — see jobPayBreakdown.
      const r = calculateDayPay(hours, rate, 0, 0, 1, undefined, { rule: 'none', unionDuesPercent: overtimeOptions.unionDuesPercent, estimatedTaxPercent: overtimeOptions.estimatedTaxPercent });
      ptoPay += r.totalPay;
      details.push({ date: job.date, hours, pay: r.totalPay, breakdown: [`PTO ${roundHours(hours)}h × $${rate.toFixed(2)}`, ...r.breakdown] });
      continue;
    }
    const day = dayKeyOf(job);
    const existing = byDate.get(day.key) || { date: day.date, hours: 0, mealPenalties: 0, rate, offClockMealMinutes: 0, postMealPadding: 0, mealDuration: job.mealDuration, mealOnClock: job.mealOnClock, sides: [] };
    existing.hours += hours;
    existing.sides.push(job);
    existing.mealPenalties += job.mealPenalties || 0;
    existing.rate = rate;
    // Each shift on the date brings its own meal. This used to overwrite, so a
    // two-in/two-out day with two walk aways only ever lost one of them.
    existing.offClockMealMinutes += offClockMealMinutes(job);
    existing.postMealPadding += postMealPaddingHours(job, employer);
    // One day rate covers the whole day, however many shifts it is split into.
    if (job.dayRate && !existing.dayRate) {
      existing.dayRate = job.dayRate;
      existing.dayRateHours = job.dayRateHours ?? employer?.dayRateHours;
    }
    if (job.mealDuration !== undefined) { existing.mealDuration = job.mealDuration; existing.mealOnClock = job.mealOnClock; }
    byDate.set(day.key, existing);
  }

  for (const [key, { date, hours, mealPenalties, rate, offClockMealMinutes, postMealPadding, mealDuration, mealOnClock, sides }] of byDate.entries()) {
    const representative = sides[0] ?? referenceJob;
    const dayMultiplier = dayMultiplierFor({ ...representative, date }, employer, allJobs);
    // Every call's night hours count. This used to keep only the last call
    // seen, so a split day's after-midnight time could lose its premium
    // entirely depending on which call happened to be listed last.
    // A split day settles each side's minimum as padding, and breaks each
    // side's hour on its own, the same as the per-shift figure does, so the
    // two can never disagree about one day.
    const isSplit = sides.length > 1;
    const step = overtimeOptions.billingStepHours ?? 0;
    const split = isSplit ? splitDayHours(sides, step) : null;
    const holiday = dayHoliday(sides, step, employer, payer);
    const { hours: nightHours, leftAtEnd: nightLeft } = dayNight(sides, split, employer, payer);
    const dayMinimum = isSplit ? 0 : callMinimum({ ...sides[0], minimumHours: sides[0].minimumHours ?? referenceJob.minimumHours }, employer);
    // Calls that all touch are one call, with the shift's own minimum.
    const oneCall = continuousCalls(sides).length === 1;
    const sideMinimum = (j: Job) => {
      const withRef = { ...j, minimumHours: j.minimumHours ?? referenceJob.minimumHours };
      return oneCall ? callMinimum(withRef, employer) : splitSideMinimum(withRef, employer, payer);
    };
    const dayEntry = byDate.get(key);
    const result = calculateDayPay(split ? split.clocked : hours, rate, dayMinimum, mealPenalties, dayMultiplier, { duration: mealDuration, onClock: mealOnClock, offClockMinutesTotal: offClockMealMinutes }, { ...overtimeOptions, nightHours, nightLeftAtEnd: nightLeft, minimumPaddingHours: isSplit ? splitMinimumPadding(sides, sideMinimum, step) : 0, holidayHours: holiday.hours, holidayExtra: holiday.extra, holidayName: holiday.name, postMealPaddingHours: postMealPadding, dayRate: dayEntry?.dayRate, dayRateHours: dayEntry?.dayRateHours, premiums: shiftPremiums({ ...firstCall(sides), date }, allJobs, employer, payer) });
    total += result.totalPay;
    details.push({ date, hours, pay: result.totalPay, breakdown: result.breakdown });
  }

  if (employer?.overtimeRule === 'weekly') {
    for (const job of jobs) {
      const bonus = calculateWeeklyOvertimeBonus(job, allJobs, employer);
      if (bonus > 0) {
        total += bonus;
        details.push({ date: job.date, hours: 0, pay: bonus, breakdown: [`Weekly OT bonus (>${employer.weeklyOvertimeThresholdHours ?? 40}h/wk)`] });
      }
    }
  }

  // Vacation pay: configurable per-employer percent of gross earnings
  const vacationPercent = employer?.vacationPercent ?? 0;
  if (vacationPercent > 0 && total > 0) {
    const vacPay = total * (vacationPercent / 100);
    total += vacPay;
    details.push({
      date: '',
      hours: 0,
      pay: vacPay,
      breakdown: [`Vacation pay (${vacationPercent}% of gross) = $${vacPay.toFixed(2)}`],
    });
  }

  // After vacation, which is earned on work and not on time off.
  total += ptoPay;

  return { total, details };
}
