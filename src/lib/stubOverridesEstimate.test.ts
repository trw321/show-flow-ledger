import { describe, it, expect } from 'vitest';
import { claimSummary, type ClaimStub } from './unemployment';
import { EMPTY_PROFILE } from './payerProfile';
import type { Job } from './store';

// Owner, 2026-12-06: "pay stubs with the real world data ... should override,
// not accumulate". Two stubs read with the wrong pay period were counted on
// top of the estimates for the shifts they paid. Shaped like the real records,
// with made-up names.
const theatre = 'SAMPLE THEATRE, LLC';
const av = 'SAMPLE AV - dba TECH';
const shift = (over: Partial<Job>): Job => ({
  status: 'completed', startTime: '08:00 AM', endTime: '07:00 PM', createdAt: '2026-01-01T00:00:00Z', ...over,
} as Job);
const jobs = [
  shift({ id: 'mon', date: '2026-02-02', name: 'GALA', client: theatre, hoursWorked: 11, hourlyRate: 55.88,
    // Its own stub, read off the shift card: the same paycheck as the claim's.
    stubParsed: { netPay: 862.63, grossPay: 1086.3, totalHours: 15, payPeriodStart: '2026-11-20', payPeriodEnd: '2026-12-02' } as Job['stubParsed'] }),
  shift({ id: 'tue', date: '2026-02-03', name: 'GALA', client: theatre, startTime: '10:00 PM', endTime: '01:00 AM', hoursWorked: 3.5, hourlyRate: 55.88 }),
  shift({ id: 'later', date: '2026-02-17', name: 'GALA', client: theatre, hoursWorked: 8, hourlyRate: 55.88 }),
  shift({ id: 'thu', date: '2026-05-07', name: 'BREAKOUTS', client: av, startTime: '08:00 AM', endTime: '02:00 PM', hoursWorked: 6, hourlyRate: 55.72 }),
  shift({ id: 'junk', date: 'Nov 5' as never, name: 'GALA', client: theatre, hoursWorked: 4, stubParsed: { grossPay: 'abc' } as never }),
];
const read = (s: Partial<ClaimStub>): ClaimStub => ({ id: 'x', employer: theatre, start: '', end: '', hours: 0, gross: 0, ...s } as ClaimStub);
const run = (stubs: ClaimStub[]) => {
  const s = claimSummary(jobs, [], EMPTY_PROFILE, '2025-07-01', '2026-09-30', 6, stubs);
  return Object.fromEntries(s.employers.map(e => [e.name, Math.round(e.gross * 100) / 100]));
};

describe('a pay stub replaces the estimate of the shifts it paid', () => {
  it('a stub linked to its shift, its period read a day off, counts once', () => {
    const totals = run([read({ id: 'av', employer: av, start: '2026-05-08', end: '2026-05-14', hours: 6, gross: 481.42, shiftIds: ['thu'] })]);
    expect(totals[av]).toBe(481.42);
  });

  it('a stub with the same gross as a shift\'s own stub is that paycheck, with the show\'s other days that week', () => {
    const totals = run([read({ id: 'th', start: '2026-02-08', end: '2026-02-08', paidOn: '2026-02-13', hours: 13, gross: 1086.3 })]);
    // The Feb 2 - 3 estimates are out; the later week's shift still counts.
    expect(totals[theatre]).toBeCloseTo(1086.3 + estimateFor(['later']), 2);
    expect(estimateFor(['mon', 'tue'])).toBeGreaterThan(0);
  });

  it('a different gross, or no stub on the shift, is its own money as before', () => {
    const totals = run([read({ id: 'th', start: '2026-02-08', end: '2026-02-08', hours: 13, gross: 999 })]);
    expect(totals[theatre]).toBeCloseTo(run([])[theatre] + 999, 2);
  });
});

/** The estimates of just these shifts. */
function estimateFor(ids: string[]): number {
  const s = claimSummary(jobs.filter(j => ids.includes(j.id)), [], EMPTY_PROFILE, '2025-07-01', '2026-09-30', 6, []);
  return s.employers.reduce((t, e) => t + e.gross, 0);
}
