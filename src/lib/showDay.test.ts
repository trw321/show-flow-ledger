import { describe, it, expect } from 'vitest';
import { continuousCalls, dayCallsOf, jobHoursBreakdown, jobPayBreakdown, orderCalls } from './payCalc';
import { EMPTY_PROFILE } from './payerProfile';
import { forcedCallFor } from './premiums';
import type { Job } from './store';

// The owner, 2026-11-29: "calls that touch? if its the same show, yes [one
// call]; if its a different job, it would still count for the forced calls
// but not for OT."
const shift = (id: string, over: Partial<Job> = {}): Job => ({
  id, name: 'STANFORD-BRANDI CARLILE', client: 'BLACKPOINT PRODUCTION INC.', venue: '', date: '2026-09-19', status: 'completed',
  notes: '', has6th7thDayRule: false, createdAt: 'x', jobNumber: '2026-2917', hourlyRate: 50,
  contract: '2023-2028 BASIC ENTERTAINMENT', ...over,
} as Job);
const day = (jobs: Job[]) => jobs.reduce((sum, j) => sum + jobPayBreakdown(j, jobs, [], EMPTY_PROFILE).gross, 0);

describe('calls of one show that touch are one call', () => {
  const show = shift('show', { startTime: '6:30 PM', endTime: '1:00 AM', hoursWorked: 6.5 });
  const oneCall = shift('one', { startTime: '6:30 PM', endTime: '3:00 AM', hoursWorked: 8.5 });

  it('a load-out the minute the show call ends pays as one call to its end', () => {
    const loadOut = shift('out', { startTime: '1:00 AM', endTime: '3:00 AM', hoursWorked: 2 });
    expect(day([show, loadOut])).toBeCloseTo(day([oneCall]), 2);
  });

  it('whether the load-out is dated the show\'s day or the next', () => {
    const nextDay = shift('out', { date: '2026-09-20', startTime: '1:00 AM', endTime: '3:00 AM', hoursWorked: 2 });
    expect(day([show, nextDay])).toBeCloseTo(day([oneCall]), 2);
    expect(dayCallsOf(nextDay, [show, nextDay]).map(j => j.id).sort()).toEqual(['out', 'show']);
    expect(forcedCallFor(nextDay, [show, nextDay])).toBeNull();
  });

  it('is never padded on both sides', () => {
    // 3h and 1h back to back: one 4h call, not two calls padded to 4h each.
    const a = shift('a', { startTime: '6:00 PM', endTime: '9:00 PM', hoursWorked: 3 });
    const b = shift('b', { startTime: '9:00 PM', endTime: '10:00 PM', hoursWorked: 1 });
    const whole = shift('w', { startTime: '6:00 PM', endTime: '10:00 PM', hoursWorked: 4 });
    expect(day([a, b])).toBeCloseTo(day([whole]), 2);
    expect(day([a, b])).toBeCloseTo(4 * 50, 2);
  });

  it('rounds the part hour once, at the end, and leaves the first part as worked', () => {
    const a = shift('a', { startTime: '6:00 PM', endTime: '9:15 PM', hoursWorked: 3.25 });
    const b = shift('b', { startTime: '9:15 PM', endTime: '10:00 PM', hoursWorked: 0.75 });
    expect(jobPayBreakdown(a, [a, b], [], EMPTY_PROFILE).gross).toBeCloseTo(3.25 * 50, 2);
    expect(day([a, b])).toBeCloseTo(4 * 50, 2);
  });

  it('puts a 1 AM load-out dated the show\'s day after the show, not before the morning', () => {
    const morning = shift('am', { startTime: '9:00 AM', endTime: '2:00 PM', hoursWorked: 5 });
    const loadOut = shift('out', { startTime: '1:00 AM', endTime: '3:00 AM', hoursWorked: 2 });
    expect(orderCalls([loadOut, morning, show]).map(j => j.id)).toEqual(['am', 'show', 'out']);
    expect(continuousCalls([loadOut, morning, show]).map(c => c.map(j => j.id))).toEqual([['am'], ['show', 'out']]);
  });

  it('keeps a split with a gap as two calls, each with its minimum', () => {
    const front = shift('f', { startTime: '1:00 PM', endTime: '3:00 PM', hoursWorked: 2 });
    const back = shift('b', { startTime: '10:00 PM', endTime: '11:00 PM', hoursWorked: 1 });
    // 4 on the front and 4 on the back.
    expect(day([front, back])).toBeCloseTo(8 * 50, 2);
  });
});

describe('two calls over the same hours', () => {
  it('are not one call (one is usually a copy)', () => {
    const a = shift('a', { startTime: '6:30 PM', endTime: '1:00 AM', hoursWorked: 6.5 });
    const b = shift('b', { startTime: '06:30 PM', endTime: '01:00 AM', hoursWorked: 6.5 });
    expect(continuousCalls([a, b]).length).toBe(2);
  });
});

describe('another job the same day', () => {
  const morning = shift('a', { name: 'LOAD IN', jobNumber: '2026-1111', startTime: '8:00 AM', endTime: '4:00 PM', hoursWorked: 8 });
  const evening = shift('b', { name: 'GALA', jobNumber: '2026-2222', startTime: '6:00 PM', endTime: '10:00 PM', hoursWorked: 4 });

  it('is its own day: it doesn\'t climb the first job\'s overtime ladder', () => {
    expect(dayCallsOf(evening, [morning, evening]).map(j => j.id)).toEqual(['b']);
    expect(jobHoursBreakdown(evening, [morning, evening], [], EMPTY_PROFILE).overtime).toBe(0);
    expect(jobPayBreakdown(morning, [morning, evening], [], EMPTY_PROFILE).gross).toBeCloseTo(8 * 50, 2);
  });

  it('still counts for a forced call', () => {
    expect(forcedCallFor(evening, [morning, evening])).toMatchObject({ restHours: 2 });
  });

  it('touching it is still another job, not one call', () => {
    const next = shift('c', { name: 'GALA', jobNumber: '2026-2222', startTime: '4:00 PM', endTime: '6:00 PM', hoursWorked: 2 });
    expect(continuousCalls(dayCallsOf(next, [morning, next])).length).toBe(1);
    expect(dayCallsOf(next, [morning, next]).map(j => j.id)).toEqual(['c']);
  });
});

describe('the same show\'s calls on one day', () => {
  it('still share one overtime ladder', () => {
    const am = shift('am', { startTime: '9:00 AM', endTime: '2:00 PM', hoursWorked: 5 });
    const pm = shift('pm', { startTime: '4:00 PM', endTime: '9:00 PM', hoursWorked: 5 });
    // 10 hours: 8 straight, 2 at time and a half.
    expect(day([am, pm])).toBeCloseTo(8 * 50 + 2 * 75, 2);
  });
});

describe('a shift of the same show with a bad date', () => {
  // Real ledgers carry these ("Nov 5", or none at all). One used to throw
  // and take every estimate on the show with it.
  it('is left out of the day instead of breaking it', () => {
    const am = shift('am', { startTime: '9:00 AM', endTime: '5:00 PM', hoursWorked: 8 });
    const noDate = shift('none', { date: undefined as unknown as string, startTime: '6:00 PM', endTime: '8:00 PM', hoursWorked: 2 });
    const typed = shift('typed', { date: 'Nov 5', startTime: '6:00 PM', endTime: '8:00 PM', hoursWorked: 2 });
    expect(dayCallsOf(am, [am, noDate, typed]).map(j => j.id)).toEqual(['am']);
    expect(jobPayBreakdown(am, [am, noDate, typed], [], EMPTY_PROFILE).gross).toBeCloseTo(8 * 50, 2);
  });
});
