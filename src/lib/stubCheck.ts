import { format, parseISO, isValid } from 'date-fns';
import type { Employer, Job } from './store';
import type { PayerProfile } from './payerProfile';
import type { StubParsed } from './stubMatching';
import type { PayExplanation } from './payExplain';
import { AUTO_MATCH_THRESHOLD, nameSimilarity } from './employerMatch';
import { jobHoursBreakdown, netHoursWorked, offClockMealMinutes } from './payCalc';
import { roundHours } from './hoursFormat';

/**
 * A pay stub, checked against the shifts it pays: the date range, who paid
 * it, the hours (day by day when the stub lists them), the rate, gross and
 * take-home. Then the likely reasons for anything that's off, most likely
 * first (the owner, 2026-11-29: "cross check the parameters of date range,
 * payroll co, hours, and try to figure out miscalculations with guesses lined
 * up").
 */

export type CheckState = 'ok' | 'off' | 'unknown';

export interface StubCheckLine {
  key: 'dates' | 'payroll' | 'hours' | 'rate' | 'gross' | 'net';
  label: string;
  state: CheckState;
  text: string;
}

export interface StubDay {
  date: string;
  /** What the stub paid that day, and as what ("ST 5 · OT 2"). */
  stub?: number;
  types?: string;
  /** The calendar's shifts that day: worked, and what the app pays them as. */
  worked: number;
  paid: number;
  state: CheckState;
}

export interface StubGuess {
  short: string;
  text: string;
  /** What it does to take-home, when known. Positive: the stub paid more. */
  effect?: number;
}

export interface StubCheck {
  lines: StubCheckLine[];
  days: StubDay[];
  guesses: StubGuess[];
  /** "Everything agrees", or what's off and the likeliest reason. */
  headline: string;
}

const HOURS_AGREE = 0.25;
const round2 = (n: number) => Math.round(n * 100) / 100;
const usd = (n: number) => `$${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const signedUsd = (n: number) => `${n < 0 ? '−' : '+'}${usd(n)}`;
const h = (n: number) => `${roundHours(n)}h`;
const day = (iso: string) => {
  const d = parseISO(iso);
  return isValid(d) ? format(d, 'EEE MMM d') : iso;
};
const isDay = (s?: string): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

/** A shift's hours as the app pays them: working hours by tier, and any minimum padding. */
function appPaidHours(job: Job, allJobs: Job[], employers: Employer[], payer: PayerProfile): number {
  const t = jobHoursBreakdown(job, allJobs, employers, payer);
  return t.straight + t.overtime + t.double + t.night + t.minimum;
}

export function checkStub({ stub, job, covers, allJobs, employers, payer, explanation }: {
  stub: StubParsed;
  /** The shift the stub is on. */
  job: Job;
  /** The shifts it pays (see matchStubToShifts); this one when nothing matched. */
  covers: Job[];
  allJobs: Job[];
  employers: Employer[];
  payer: PayerProfile;
  /** The estimate beside it (see explainPay), when there is one. */
  explanation?: PayExplanation | null;
}): StubCheck {
  const lines: StubCheckLine[] = [];
  const wrongStub: StubGuess[] = [];
  const guesses: StubGuess[] = [];
  const shifts = covers.length > 0 ? covers : [job];
  const rates = [...new Set(shifts.map(j => j.hourlyRate ?? 0).filter(r => r > 0))];
  const rate = rates.length === 1 ? rates[0] : (job.hourlyRate ?? 0);

  // ── Date range ──
  const start = isDay(stub.payPeriodStart) ? stub.payPeriodStart : undefined;
  const end = isDay(stub.payPeriodEnd) ? stub.payPeriodEnd : undefined;
  const listed = [...new Set((stub.hoursBreakdown ?? []).map(b => b.date).filter(isDay))].sort();
  const from = start ?? listed[0];
  const to = end ?? listed[listed.length - 1];
  if (!from || !to) {
    lines.push({ key: 'dates', label: 'Dates', state: 'unknown', text: "The stub doesn't print a pay period" });
  } else {
    const inside = (d: string) => (listed.length > 0 && !start && !end ? listed.includes(d) : d >= from && d <= to);
    const period = from === to ? day(from) : `${day(from)} – ${day(to)}`;
    const coveredDays = [...new Set(shifts.filter(j => inside(j.date)).map(j => j.date))].sort();
    if (inside(job.date)) {
      lines.push({ key: 'dates', label: 'Dates', state: 'ok', text: `${period} · covers ${coveredDays.map(day).join(', ')}` });
    } else {
      lines.push({ key: 'dates', label: 'Dates', state: 'off', text: `${period} · this shift (${day(job.date)}) isn't in it` });
      wrongStub.push({
        short: 'another week',
        text: `This shift (${day(job.date)}) isn't in the stub's pay period, ${period}. The stub is likely for another week: attach it to a shift in ${period}.`,
      });
    }
  }

  // ── Payroll company ──
  const payerName = stub.employer?.trim();
  if (!payerName) {
    lines.push({ key: 'payroll', label: 'Payroll co.', state: 'unknown', text: "The stub doesn't name who paid it" });
  } else {
    const byPayroll = job.payrollCompany ? nameSimilarity(payerName, job.payrollCompany) : 0;
    const byEmployer = nameSimilarity(payerName, job.client ?? '');
    if (Math.max(byPayroll, byEmployer) >= AUTO_MATCH_THRESHOLD) {
      lines.push({ key: 'payroll', label: 'Payroll co.', state: 'ok', text: `${payerName} · the shift's ${byPayroll >= byEmployer ? 'payroll company' : 'employer'}` });
    } else {
      const shiftSays = job.payrollCompany || job.client || 'nothing';
      lines.push({ key: 'payroll', label: 'Payroll co.', state: 'off', text: `${payerName} · the shift says ${shiftSays}` });
      wrongStub.push({
        short: 'another job',
        text: `The stub is from ${payerName}, and this shift's payroll company is ${shiftSays}. Either the stub is for another job, or the shift's payroll company is wrong.`,
      });
    }
  }

  // ── Hours, in all and day by day ──
  const worked = round2(shifts.reduce((s, j) => s + netHoursWorked(j), 0));
  const paid = round2(shifts.reduce((s, j) => s + appPaidHours(j, allJobs, employers, payer), 0));
  const stubHours = stub.totalHours ?? undefined;
  const agrees = (a: number, b: number) => Math.abs(a - b) <= HOURS_AGREE;
  const both = paid > worked + 0.01 ? `${h(worked)} worked, the app pays ${h(paid)}` : `${h(worked)} worked`;
  // Some stubs put the whole week's hours under one date, the week's end (or
  // start), not the days worked: that's a total, not a day to check.
  const weekUnderOne = listed.length === 1 && (listed[0] === end || listed[0] === start) && shifts.some(j => j.date !== listed[0]);
  const underOne = weekUnderOne ? ` (it lists them all under ${day(listed[0])}, not by day)` : '';
  if (stubHours == null) {
    lines.push({ key: 'hours', label: 'Hours', state: 'unknown', text: `The stub doesn't print total hours · shifts ${both}` });
  } else {
    lines.push({ key: 'hours', label: 'Hours', state: agrees(stubHours, worked) || agrees(stubHours, paid) ? 'ok' : 'off', text: `Stub ${h(stubHours)}${underOne} · shifts ${both}` });
  }

  const days: StubDay[] = [];
  if (listed.length > 0 && !weekUnderOne) {
    const perDay = new Map<string, { hours: number; types: Map<string, number> }>();
    for (const b of stub.hoursBreakdown ?? []) {
      if (!isDay(b.date) || !(b.hours > 0)) continue;
      const d = perDay.get(b.date) ?? { hours: 0, types: new Map() };
      d.hours += b.hours;
      d.types.set(b.type, (d.types.get(b.type) ?? 0) + b.hours);
      perDay.set(b.date, d);
    }
    const inPeriod = shifts.filter(j => !from || !to || (j.date >= from && j.date <= to));
    const dates = [...new Set([...perDay.keys(), ...inPeriod.map(j => j.date)])].sort();
    const rounded: string[] = [];
    for (const date of dates) {
      const s = perDay.get(date);
      const onDay = inPeriod.filter(j => j.date === date);
      const w = round2(onDay.reduce((sum, j) => sum + netHoursWorked(j), 0));
      const p = round2(onDay.reduce((sum, j) => sum + appPaidHours(j, allJobs, employers, payer), 0));
      const types = s ? [...s.types].map(([t, n]) => `${t} ${roundHours(n)}`).join(' · ') : undefined;
      const state: CheckState = !s ? 'off' : onDay.length === 0 ? 'off' : agrees(s.hours, w) || agrees(s.hours, p) ? 'ok' : 'off';
      days.push({ date, stub: s ? round2(s.hours) : undefined, types, worked: w, paid: p, state });
      if (s && onDay.length === 0) {
        guesses.push({ short: 'a missing shift', text: `The stub pays ${day(date)} (${h(s.hours)}), and the calendar has no shift that day for it. A call missing from the calendar?`, effect: round2(s.hours * rate) });
      } else if (!s && onDay.length > 0) {
        guesses.push({ short: 'a day not on the stub', text: `${day(date)} is on the calendar (${h(w)}) but not on the stub: paid on another check, or not paid yet?`, effect: -round2(p * rate) });
      } else if (s && !agrees(s.hours, p)) {
        const meal = onDay.reduce((sum, j) => sum + (j.mealOnClock && j.mealDuration ? j.mealDuration : 0), 0) / 60;
        const offMeal = onDay.reduce((sum, j) => sum + offClockMealMinutes(j), 0) / 60;
        if (agrees(s.hours, w) && p > w) rounded.push(`${day(date)}: stub ${h(s.hours)}, worked ${h(w)}, the app pays ${h(p)}`);
        else if (meal > 0 && agrees(s.hours, w - meal)) guesses.push({ short: 'a meal off the clock', text: `${day(date)}: the stub paid ${h(s.hours)}, ${h(meal)} less than worked. The shift has its meal on the clock: was it off the clock?`, effect: -round2(meal * rate) });
        else if (offMeal > 0 && agrees(s.hours, w + offMeal)) guesses.push({ short: 'a meal paid', text: `${day(date)}: the stub paid ${h(s.hours)}, ${h(offMeal)} more than worked. The shift has its meal off the clock: was it paid?`, effect: round2(offMeal * rate) });
        else guesses.push({ short: 'the hours that day', text: `${day(date)}: the stub paid ${h(s.hours)}, the shifts come to ${h(w)} worked${p > w + 0.01 ? ` (${h(p)} paid by the app)` : ''}. Check the times on the shift.`, effect: round2((s.hours - p) * rate) });
      }
    }
    // Paid as worked where the app rounds up: the contract may not break the hour.
    if (rounded.length > 0) {
      const hourReason = explanation?.reasons.find(r => r.short === 'breaking the hour');
      if (!hourReason) {
        guesses.push({ short: 'breaking the hour', text: `The stub paid the hours as worked where the app rounds part hours up (${rounded.join('; ')}). This contract may not break the hour: set it in the shift's Pay rules.` });
      }
    }
  }

  // ── Rate ──
  if (stub.hourlyRate == null) {
    lines.push({ key: 'rate', label: 'Rate', state: 'unknown', text: `The stub doesn't print a rate · the shift has ${rate ? usd(rate) : 'none'}` });
  } else {
    const ok = rates.length > 0 && rates.every(r => Math.abs(r - stub.hourlyRate!) < 0.01);
    lines.push({ key: 'rate', label: 'Rate', state: ok ? 'ok' : 'off', text: ok ? `${usd(stub.hourlyRate)} an hour` : `Stub ${usd(stub.hourlyRate)} · the shift${rates.length > 1 ? 's have' : ' has'} ${rates.map(usd).join(', ') || 'none'}` });
  }

  // ── Gross and take-home, beside the estimate ──
  for (const label of ['Gross', 'Net'] as const) {
    const l = explanation?.lines.find(x => x.label === label);
    const key = label === 'Gross' ? 'gross' : 'net';
    const name = label === 'Gross' ? 'Gross' : 'Take-home';
    if (!l || l.actual == null) {
      lines.push({ key, label: name, state: 'unknown', text: `Not on the stub${l ? ` · estimate ${usd(l.estimated)}` : ''}` });
    } else {
      lines.push({ key, label: name, state: l.status === 'match' ? 'ok' : 'off', text: `Stub ${usd(l.actual)} · estimate ${usd(l.estimated)}${l.status === 'match' ? '' : ` (${signedUsd(l.actual - l.estimated)})`}` });
    }
  }

  // ── The likely reasons, most likely first ──
  // A stub for another week or another job makes every other difference
  // meaningless, so those come first. Then the estimate's own reasons and
  // what the days show, biggest first, with breaking the hour leading when it
  // explains the gap (see explainPay).
  const fromEstimate = (explanation?.reasons ?? []).filter(r => !(days.length > 0 && r.short === 'no breakdown'));
  const seen = new Set<string>();
  const merged = [...fromEstimate.map(r => ({ short: r.short, text: r.text, effect: r.effect })), ...guesses]
    .filter(g => (seen.has(g.text) ? false : (seen.add(g.text), true)));
  const pinned = merged.filter(g => g.short === 'breaking the hour' && g.effect != null);
  const rest = merged.filter(g => !pinned.includes(g)).sort((a, b) => Math.abs(b.effect ?? 0) - Math.abs(a.effect ?? 0));
  const ordered = [...wrongStub, ...pinned, ...rest];

  const off = lines.filter(l => l.state === 'off');
  const headline = off.length === 0
    ? (lines.some(l => l.state === 'ok') ? 'Everything the stub shows agrees' : 'Not enough on the stub to check')
    : `${off.map(l => l.label.toLowerCase()).join(', ')} ${off.length === 1 ? "doesn't" : "don't"} agree${ordered[0] ? `. Most likely: ${ordered[0].short}` : ''}`;

  return { lines, days, guesses: ordered, headline: headline.charAt(0).toUpperCase() + headline.slice(1) };
}
