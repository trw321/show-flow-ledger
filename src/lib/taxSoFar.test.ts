import { describe, it, expect } from 'vitest';
import { taxSoFar } from './taxSoFar';
import { jobPayBreakdown } from './payCalc';
import { EMPTY_PROFILE } from './payerProfile';
import type { Employer, Job } from './store';

const shift = (id: string, over: Partial<Job> = {}): Job => ({
  id, name: 'Load in', client: 'Odeum', venue: '', date: '2026-03-02', status: 'completed', notes: '',
  has6th7thDayRule: false, createdAt: 'x', hourlyRate: 50, startTime: '9:00 AM', endTime: '5:00 PM', hoursWorked: 8, ...over,
} as Job);
const employers = [
  { id: 'e1', name: 'Odeum', createdAt: 'x' },
  { id: 'e2', name: 'Side Gig LLC', workerStatus: '1099', createdAt: 'x' },
] as unknown as Employer[];

describe("the year's tax so far", () => {
  it('adds W2 and 1099 work up with the pay the calendar shows', () => {
    const jobs = [shift('a'), shift('b', { client: 'Side Gig LLC', date: '2026-04-01' })];
    const t = taxSoFar(jobs, employers, EMPTY_PROFILE, '2026');
    const pay = (j: Job) => { const b = jobPayBreakdown(j, jobs, employers, EMPTY_PROFILE); return b.gross + b.vacation; };
    expect(t.w2).toBeCloseTo(pay(jobs[0]));
    expect(t.selfEmployed).toBeCloseTo(pay(jobs[1]));
    expect(t.shifts).toBe(2);
    expect(t.hours).toBe(16);
    expect(t.estimate.selfEmployment).toBeGreaterThan(0);
  });

  it('leaves out other years, cancelled shifts and dates that are not dates', () => {
    const jobs = [
      shift('a'),
      shift('old', { date: '2025-12-30' }),
      shift('off', { status: 'cancelled' }),
      shift('bad', { date: 'Nov 5' }),
      shift('none', { date: undefined as unknown as string }),
    ];
    const t = taxSoFar(jobs, employers, EMPTY_PROFILE, '2026');
    expect(t.shifts).toBe(1);
    expect(t.hours).toBe(8);
  });
});
