import { addDays, format, getDay, parseISO } from 'date-fns';
import type { Employer, Expense, Invoice, Job, PayOut } from './store';
import { jobPayBreakdown } from './payCalc';
import { resolveEmployer } from './employerMatch';
import { isTen99, type PayerProfile } from './payerProfile';
import { estimateTaxForYear } from './taxEstimate';
import { expenseKind } from './expenseKinds';

/**
 * Estimated tax on 1099 work, for the next of the IRS's four due dates.
 *
 * Each payment catches the year up: the tax on all of the year's 1099 profit
 * through the end of that period, less what you've marked paid. Stagehand
 * income comes in lumps, so a flat quarter of a guess at the year would be
 * wrong every time.
 */

/** A payment you made to the IRS or your state, toward one tax year. */
export interface TaxPayment { id: string; date: string; amount: number; year: number }

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const cents = (n: number) => Math.round(n * 100) / 100;
const iso = (d: Date) => format(d, 'yyyy-MM-dd');

export function cleanTaxPayments(raw: unknown): TaxPayment[] {
  return Array.isArray(raw)
    ? raw.filter((p): p is TaxPayment => !!p && typeof p.id === 'string' && typeof p.date === 'string' && Number.isFinite(p.amount) && Number.isFinite(p.year))
    : [];
}

/** Moved on past weekends, Martin Luther King Jr. Day and DC's Emancipation Day, as the IRS does. */
function businessDay(day: string): string {
  let d = parseISO(day);
  const off = (x: Date) => {
    const wd = getDay(x), m = x.getMonth(), n = x.getDate();
    if (wd === 0 || wd === 6) return true;
    if (m === 0 && wd === 1 && n >= 15 && n <= 21) return true;
    // April 16, seen on the Friday or Monday beside it at a weekend.
    return m === 3 && (n === 16 || (n === 15 && wd === 5) || (n === 17 && wd === 1));
  };
  while (off(d)) d = addDays(d, 1);
  return iso(d);
}

export interface TaxQuarter { year: number; quarter: 1 | 2 | 3 | 4; from: string; through: string; due: string }

/** The four periods. They aren't equal: the second is two months, the last is four. */
export function taxQuarters(year: number): TaxQuarter[] {
  return [
    { year, quarter: 1, from: `${year}-01-01`, through: `${year}-03-31`, due: businessDay(`${year}-04-15`) },
    { year, quarter: 2, from: `${year}-04-01`, through: `${year}-05-31`, due: businessDay(`${year}-06-15`) },
    { year, quarter: 3, from: `${year}-06-01`, through: `${year}-08-31`, due: businessDay(`${year}-09-15`) },
    { year, quarter: 4, from: `${year}-09-01`, through: `${year}-12-31`, due: businessDay(`${year + 1}-01-15`) },
  ];
}

/** The next payment due, today's included. */
export function nextQuarter(today: string): TaxQuarter {
  const year = Number(today.slice(0, 4));
  return [...taxQuarters(year - 1), ...taxQuarters(year)].find(q => q.due >= today)!;
}

export interface QuarterlyTax extends TaxQuarter {
  /** 1099 income from January 1 through the period's end, or today if that's sooner. */
  earned: number;
  /** Expenses and crew pay taken off it. */
  deducted: number;
  profit: number;
  selfEmployment: number;
  federal: number;
  state: number;
  tax: number;
  paid: number;
  toPay: number;
  /** Kinds spent on this year that count in part or not at all, and why. */
  notes: { name: string; why: string }[];
}

export function quarterlyTax({ jobs, employers, expenses, payouts = [], invoices = [], payer, taxPayments = [], today }: {
  jobs: Job[];
  employers: Employer[];
  expenses: Expense[];
  payouts?: PayOut[];
  invoices?: Invoice[];
  payer: PayerProfile;
  taxPayments?: TaxPayment[];
  today: string;
}): QuarterlyTax {
  const q = nextQuarter(today);
  const from = `${q.year}-01-01`;
  const through = q.through < today ? q.through : today;
  const inRange = (date: unknown) => typeof date === 'string' && ISO.test(date) && date >= from && date <= through;
  const ten99 = (job: Job) => isTen99(resolveEmployer(job.client, employers), payer);

  let earned = 0;
  let w2 = 0;
  for (const job of jobs) {
    if (job.status === 'cancelled' || !inRange(job.date)) continue;
    const { gross } = jobPayBreakdown(job, jobs, employers, payer);
    if (!(gross > 0)) continue;
    if (ten99(job)) earned += gross; else w2 += gross;
  }
  // Billed on top of your own shifts: crew, gear, anything typed in.
  for (const v of invoices) {
    if (v.status === 'draft' || !inRange(v.issueDate)) continue;
    for (const l of v.lines ?? []) if (l.crewShiftId || !l.jobId) earned += Number(l.amount) || 0;
  }

  const spent = expenses.filter(e => {
    if (!inRange(e.date) || !(Number(e.amount) > 0)) return false;
    // An expense on a W2 job doesn't come off 1099 income.
    const job = e.jobId ? jobs.find(j => j.id === e.jobId) : undefined;
    return !job || ten99(job);
  });
  // The rate per mile already covers gas.
  const drove = spent.some(e => e.category === 'Mileage');
  const notes = new Map<string, string>();
  let deducted = 0;
  for (const e of spent) {
    const kind = expenseKind(e.category);
    const gasTwice = drove && kind.name === 'Fuel';
    const why = gasTwice ? 'not counted: the mileage rate covers gas' : kind.why;
    if (why) notes.set(kind.name, why);
    deducted += Number(e.amount) * (gasTwice ? 0 : kind.share);
  }
  for (const p of payouts) if (inRange(p.date)) deducted += Number(p.amount) || 0;

  const profit = Math.max(0, earned - deducted);
  // What the 1099 work adds to the year's tax, over the wages alone.
  const withWork = estimateTaxForYear(w2, 0, payer.tax ?? {}, profit, q.year);
  const wagesOnly = estimateTaxForYear(w2, 0, payer.tax ?? {}, 0, q.year);
  const selfEmployment = withWork.selfEmployment;
  const federal = withWork.federal - wagesOnly.federal;
  const state = withWork.state - wagesOnly.state;
  const tax = selfEmployment + federal + state;
  const paid = taxPayments.filter(p => p.year === q.year).reduce((sum, p) => sum + p.amount, 0);
  return {
    ...q, earned: cents(earned), deducted: cents(deducted), profit: cents(profit),
    selfEmployment: cents(selfEmployment), federal: cents(federal), state: cents(state), tax: cents(tax),
    paid: cents(paid), toPay: cents(Math.max(0, tax - paid)),
    notes: [...notes].map(([name, why]) => ({ name, why })),
  };
}
