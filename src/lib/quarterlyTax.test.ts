import { describe, it, expect } from 'vitest';
import type { Employer, Expense, Invoice, Job } from './store';
import { EMPTY_PROFILE, type PayerProfile } from './payerProfile';
import { cleanTaxPayments, nextQuarter, quarterlyTax, taxQuarters } from './quarterlyTax';
import { expenseKind, mileageExpense, mileRate } from './expenseKinds';
import { taxSoFar } from './taxSoFar';

const employers = [
  { id: 'a', name: 'Side Gig LLC', workerStatus: '1099', createdAt: 'x' },
  { id: 'b', name: 'Big Union Co', workerStatus: 'w2', createdAt: 'x' },
] as Employer[];
const job = (id: string, client: string, date: string, dayRate = 1000) =>
  ({ id, name: id, client, venue: '', date, dayRate, hoursWorked: 10, status: 'completed', createdAt: 'x' }) as unknown as Job;
const cost = (category: string, amount: number, date = '2026-10-02', jobId?: string) =>
  ({ id: category + amount, category, amount, date, jobId, description: 'x', createdAt: 'x' }) as Expense;
const payer = { ...EMPTY_PROFILE, tax: { federalEffectivePercent: 10 } } as PayerProfile;
const base = { jobs: [job('g', 'Side Gig LLC', '2026-10-01')], employers, expenses: [] as Expense[], payer, today: '2026-12-22' };

describe('quarterly due dates', () => {
  it('finds the next one, across the new year and on the day itself', () => {
    expect(nextQuarter('2026-12-22')).toMatchObject({ year: 2026, quarter: 4, due: '2027-01-15' });
    expect(nextQuarter('2027-01-15')).toMatchObject({ year: 2026, quarter: 4 });
    expect(nextQuarter('2027-01-16')).toMatchObject({ year: 2027, quarter: 1, due: '2027-04-15' });
  });
  it('moves past weekends and holidays', () => {
    // Jan 15, 2028 is a Saturday, and that Monday is Martin Luther King Jr. Day.
    expect(taxQuarters(2027)[3].due).toBe('2028-01-18');
    // Apr 15, 2028 is a Saturday, and Emancipation Day is kept that Monday.
    expect(taxQuarters(2028)[0].due).toBe('2028-04-18');
    expect(taxQuarters(2025)[1].due).toBe('2025-06-16');
  });
});

describe('quarterlyTax', () => {
  it('taxes 1099 profit only: self-employment on 92.35%, plus the federal rate', () => {
    const t = quarterlyTax({ ...base, jobs: [...base.jobs, job('w', 'Big Union Co', '2026-10-03', 5000)] });
    expect(t.earned).toBe(1000);
    expect(t.selfEmployment).toBeCloseTo(1000 * 0.9235 * 0.153, 1);
    expect(t.federal).toBeCloseTo(100, 2);
    expect(t.toPay).toBeCloseTo(241.3, 1);
  });
  it('takes off meals by half, not entertainment or a W2 job’s costs, and gas only without mileage', () => {
    const jobs = [...base.jobs, job('w', 'Big Union Co', '2026-10-03')];
    expect(quarterlyTax({ ...base, jobs, expenses: [cost('Meals', 100), cost('Entertainment', 80), cost('Tools', 40, '2026-10-02', 'w'), cost('Fuel', 30)] }).deducted).toBe(80);
    const drove = quarterlyTax({ ...base, expenses: [cost('Mileage', 76), cost('Fuel', 30)] });
    expect(drove.deducted).toBe(76);
    expect(drove.notes.map(n => n.name)).toContain('Fuel');
  });
  it('counts what an invoice bills beyond your own shifts, once', () => {
    const invoices = [{ id: 'i', number: '1', client: 'c', issueDate: '2026-11-01', status: 'sent', createdAt: 'x', lines: [
      { description: 'my shift', amount: 1000, jobId: 'g' }, { description: 'mic rental', amount: 200 }, { description: 'Jamie', amount: 300, jobId: 'g', crewShiftId: 'c1' },
    ] }] as Invoice[];
    expect(quarterlyTax({ ...base, invoices }).earned).toBe(1500);
  });
  it('takes off payments for that tax year, and never goes below nothing', () => {
    const t = quarterlyTax({ ...base, taxPayments: [{ id: '1', date: '2026-06-01', amount: 200, year: 2026 }, { id: '2', date: '2026-01-10', amount: 999, year: 2025 }] });
    expect(t.toPay).toBeCloseTo(41.3, 1);
    expect(quarterlyTax({ ...base, expenses: [cost('Tools', 5000)] }).toPay).toBe(0);
  });
  it('copes with dates and amounts that are not real', () => {
    const t = quarterlyTax({ ...base, jobs: [...base.jobs, job('bad', 'Side Gig LLC', 'Nov 5')], expenses: [cost('Tools', NaN), cost('Tools', 5, 'Nov 5'), { ...cost('Tools', 9), date: undefined as unknown as string }] });
    expect(t).toMatchObject({ earned: 1000, deducted: 0 });
    expect(cleanTaxPayments([null, { id: 'a' }, { id: 'b', date: '2026-01-01', amount: 5, year: 2026 }])).toHaveLength(1);
    expect(cleanTaxPayments('x')).toEqual([]);
  });
});

describe('mileage', () => {
  it('uses the rate for that day, which changed in July 2026', () => {
    expect(mileRate('2026-06-30')).toEqual({ rate: 0.725, known: true });
    expect(mileRate('2026-07-01')).toEqual({ rate: 0.76, known: true });
    expect(mileRate('2027-02-01').known).toBe(false);
    expect(mileageExpense(42, 'Moscone', '2026-12-01')).toMatchObject({ description: '42 miles · Moscone', amount: 31.92, category: 'Mileage' });
  });
  it('treats an unknown category as Other', () => expect(expenseKind('Snacks').name).toBe('Other'));
});

it('the year-end estimate follows the setting that all your work is 1099', () => {
  const all1099 = { ...EMPTY_PROFILE, tax: { checkTax: '1099' } } as PayerProfile;
  const t = taxSoFar([job('g', 'Someone New', '2026-10-01')], [], all1099, '2026');
  expect(t).toMatchObject({ w2: 0, selfEmployed: 1000 });
});
