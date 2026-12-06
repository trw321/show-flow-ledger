import { describe, it, expect } from 'vitest';
import { outsideClaim } from './stubPeriod';
import { nearestOutsidePeriod, outsideText } from './stubShiftOffers';
import type { Job } from './store';

const range = { from: '2025-07-01', through: '2026-09-30' };

describe('why a stub is outside the claim', () => {
  it('says the stub dates, the side, and the claim dates', () => {
    const why = outsideClaim('2024-05-08', '2024-05-14', range);
    expect(why).toContain('May 8');
    expect(why).toContain('before your claim');
    expect(why).toContain('Jul 1, 2025');
    expect(outsideClaim('2026-10-04', '2026-10-10', range)).toContain('after your claim');
  });
  it('is empty inside, overlapping, or with messy values', () => {
    expect(outsideClaim('2026-05-08', '2026-05-14', range)).toBe('');
    expect(outsideClaim('2025-06-28', '2025-07-04', range)).toBe('');
    expect(outsideClaim('Nov 5', undefined, range)).toBe('');
    expect(outsideClaim('2024-05-08', '2024-05-14', undefined)).toBe('');
    expect(outsideClaim('2024-05-08', '2024-05-14', { from: 'Nov 5', through: '' })).toBe('');
  });
});

describe('the nearest shift outside a stub pay period', () => {
  const shift = (over: Partial<Job>): Job => ({
    id: over.id ?? 'a', date: '2026-05-07', name: 'TEMPORAL - BREAKOUTS', client: 'CREATIVE TECHNOLOGY- dba AVTS',
    status: 'completed', startTime: '08:00', endTime: '14:00', hoursWorked: 6, ...over,
  } as Job);
  const ctx = (jobs: Job[], paid: string[] = []) => ({ allJobs: jobs, employers: [], paidJobIds: new Set(paid) });
  const stub = { employer: 'Creative Technology Group Inc.', start: '2026-05-08', end: '2026-05-14' };

  it('finds the May 7 shift a day before a May 8 – 14 period', () => {
    const near = nearestOutsidePeriod(stub, ctx([shift({})]));
    expect(near?.job.date).toBe('2026-05-07');
    expect(near?.days).toBe(-1);
    expect(near?.paid).toBe(false);
    expect(outsideText(near!.days)).toBe('a day before it');
    expect(outsideText(3)).toBe('3 days after it');
  });
  it('says when a payment already covers it', () => {
    expect(nearestOutsidePeriod(stub, ctx([shift({})], ['a']))?.paid).toBe(true);
  });
  it('nothing for shifts far off, inside the period, cancelled, or with no period read', () => {
    expect(nearestOutsidePeriod(stub, ctx([shift({ date: '2026-04-01' })]))).toBeUndefined();
    expect(nearestOutsidePeriod(stub, ctx([shift({ date: '2026-05-10' })]))).toBeUndefined();
    expect(nearestOutsidePeriod(stub, ctx([shift({ status: 'cancelled' })]))).toBeUndefined();
    expect(nearestOutsidePeriod({ employer: 'X', paidOn: '2026-05-22' }, ctx([shift({})]))).toBeUndefined();
    expect(nearestOutsidePeriod(stub, ctx([shift({ date: 'Nov 5' as never })]))).toBeUndefined();
  });
});
