import { describe, it, expect } from 'vitest';
import type { Income, Job } from './store';
import { expectedPay, markedPaidPayment, stubPaidPayment } from './markPaid';
import { paidShiftIds } from './payPeriods';

const shift = (id: string, date: string, extra: Partial<Job> = {}): Job => ({
  id, name: 'TEST Gala', client: 'Odeum Hall', venue: 'Hall', date,
  status: 'completed', hoursWorked: 10, hourlyRate: 50, has6th7thDayRule: false, notes: '', createdAt: 'x', ...extra,
} as Job);

const jobs = [shift('a', '2026-07-14'), shift('b', '2026-07-15')];
const TODAY = '2026-12-06';
const asIncome = (p: ReturnType<typeof markedPaidPayment>, id = 'p'): Income => ({ ...p, id, createdAt: 'x' });

describe("Mark paid's payment", () => {
  it('covers exactly the shifts given, on the day given', () => {
    const p = markedPaidPayment(jobs, 900, '2026-08-05');
    expect(p).toMatchObject({ jobId: 'a', client: 'Odeum Hall', description: 'Marked paid', amount: 900, date: '2026-08-05', status: 'paid', enteredByHand: true });
    expect(p.matchProof).toMatchObject({ kind: 'marked', covers: ['a', 'b'] });
    expect([...paidShiftIds(jobs, [asIncome(p)], [])].sort()).toEqual(['a', 'b']);
  });
});

describe('a pay stub picked as what paid some shifts (2026-12-06)', () => {
  it('with nothing but its pay date read, is Mark paid at their expected take-home', () => {
    const p = stubPaidPayment(jobs, { employer: 'ODEUM HALL', paidOn: '2026-08-05', gross: 0 }, jobs, [], undefined, TODAY)!;
    expect(p.matchProof).toMatchObject({ kind: 'marked', covers: ['a', 'b'] });
    expect(p.amount).toBe(expectedPay(jobs, jobs, []).net);
    expect(p.amount).toBeGreaterThan(0);
    expect(p.date).toBe('2026-08-05');
    // Both shifts read as paid on the calendar.
    expect([...paidShiftIds(jobs, [asIncome(p)], [])].sort()).toEqual(['a', 'b']);
  });

  it('with its take-home read, is that, as the stub with its photo', () => {
    const p = stubPaidPayment(jobs, { employer: 'ODEUM HALL', paidOn: '2026-08-05', gross: 1100, net: 812.34, photo: 'stubs/x.jpg' }, jobs, [], undefined, TODAY)!;
    expect(p).toMatchObject({ amount: 812.34, description: 'Pay stub', client: 'ODEUM HALL', proofRef: 'stubs/x.jpg', status: 'paid' });
    expect(p.enteredByHand).toBeUndefined();
    expect(p.matchProof).toMatchObject({ kind: 'stub', covers: ['a', 'b'], read: { amount: 812.34, gross: 1100, date: '2026-08-05' } });
  });

  it('with only its gross read, takes the share of it the shifts keep as take-home', () => {
    const e = expectedPay(jobs, jobs, []);
    const p = stubPaidPayment(jobs, { employer: 'Odeum Hall', paidOn: '2026-08-05', gross: 2000 }, jobs, [], undefined, TODAY)!;
    expect(p.matchProof?.kind).toBe('marked');
    expect(p.amount).toBeCloseTo(2000 * (e.net / e.gross), 2);
  });

  it('marks nothing without a pay date that has come, without shifts, or with nothing to go on', () => {
    expect(stubPaidPayment(jobs, { employer: 'X' }, jobs, [], undefined, TODAY)).toBeNull();
    expect(stubPaidPayment(jobs, { employer: 'X', paidOn: 'Aug 5' }, jobs, [], undefined, TODAY)).toBeNull();
    expect(stubPaidPayment(jobs, { employer: 'X', paidOn: '2026-12-20' }, jobs, [], undefined, TODAY)).toBeNull();
    expect(stubPaidPayment([], { employer: 'X', paidOn: '2026-08-05' }, jobs, [], undefined, TODAY)).toBeNull();
    const noRate = [shift('z', '2026-07-14', { hourlyRate: 0, hoursWorked: 0 })];
    expect(stubPaidPayment(noRate, { employer: 'X', paidOn: '2026-08-05' }, noRate, [], undefined, TODAY)).toBeNull();
  });

  it('copes with junk read into its numbers', () => {
    const p = stubPaidPayment(jobs, { employer: '', paidOn: '2026-08-05', gross: NaN, net: 'abc' as unknown as number }, jobs, [], undefined, TODAY)!;
    expect(p.matchProof?.kind).toBe('marked');
    expect(p.client).toBe('Odeum Hall');
    expect(Number.isFinite(p.amount)).toBe(true);
  });
});
