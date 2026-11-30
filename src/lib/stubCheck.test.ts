import { describe, it, expect } from 'vitest';
import { checkStub } from './stubCheck';
import { explainPay } from './payExplain';
import { EMPTY_PROFILE } from './payerProfile';
import type { Job } from './store';
import type { StubParsed } from './stubMatching';

const shift = (id: string, over: Partial<Job> = {}): Job => ({
  id, name: 'STANFORD-BRANDI CARLILE', client: 'BLACKPOINT PRODUCTION INC.', payrollCompany: 'BLACKPOINT PRODUCTION INC.',
  venue: '', date: '2026-09-19', status: 'completed', notes: '', has6th7thDayRule: false, createdAt: 'x',
  jobNumber: '2026-2917', hourlyRate: 50, startTime: '9:00 AM', endTime: '5:00 PM', hoursWorked: 8, ...over,
} as Job);
const check = (stub: StubParsed, job: Job, covers: Job[] = [job], all: Job[] = covers) =>
  checkStub({ stub, job, covers, allJobs: all, employers: [], payer: EMPTY_PROFILE, explanation: explainPay({ stub, jobs: covers, allJobs: all, employers: [], payer: EMPTY_PROFILE }) });
const state = (c: ReturnType<typeof checkStub>, key: string) => c.lines.find(l => l.key === key)?.state;

describe('a pay stub checked against its shifts', () => {
  const job = shift('a');
  const good: StubParsed = { employer: 'Blackpoint Production Inc', payPeriodStart: '2026-09-14', payPeriodEnd: '2026-09-20', totalHours: 8, hourlyRate: 50, grossPay: 400, netPay: 400 };

  it('says so when everything agrees', () => {
    const c = check(good, job);
    expect(c.lines.map(l => l.state)).toEqual(['ok', 'ok', 'ok', 'ok', 'ok', 'ok']);
    expect(c.headline).toBe('Everything the stub shows agrees');
    expect(c.lines[0].text).toMatch(/Mon Sep 14 – Sun Sep 20 · covers Sat Sep 19/);
    expect(c.lines[1].text).toMatch(/the shift's payroll company/);
  });

  it('puts "another week" first when the shift is outside the pay period', () => {
    const c = check({ ...good, payPeriodStart: '2026-09-21', payPeriodEnd: '2026-09-27', grossPay: 380 }, job);
    expect(state(c, 'dates')).toBe('off');
    expect(c.guesses[0].short).toBe('another week');
    expect(c.headline).toMatch(/^Dates, gross.*Most likely: another week/);
  });

  it('puts "another job" first when someone else paid it', () => {
    const c = check({ ...good, employer: 'ENTERTAINMENT PARTNERS', grossPay: 380 }, job);
    expect(state(c, 'payroll')).toBe('off');
    expect(c.guesses[0].short).toBe('another job');
    expect(c.guesses[0].text).toMatch(/ENTERTAINMENT PARTNERS.*BLACKPOINT PRODUCTION INC\./);
  });

  it('checks hours against both the hours worked and what the app pays', () => {
    // 6.5h worked, which Local 16 pays as 7h: a stub with either agrees.
    const night = shift('n', { startTime: '6:30 PM', endTime: '1:00 AM', hoursWorked: 6.5 });
    expect(state(check({ ...good, totalHours: 6.5, grossPay: undefined, netPay: undefined }, night), 'hours')).toBe('ok');
    expect(state(check({ ...good, totalHours: 7, grossPay: undefined, netPay: undefined }, night), 'hours')).toBe('ok');
    expect(state(check({ ...good, totalHours: 9, grossPay: undefined, netPay: undefined }, night), 'hours')).toBe('off');
  });
});

describe('day by day, when the stub lists its days', () => {
  const base: StubParsed = { employer: 'BLACKPOINT PRODUCTION INC.', payPeriodStart: '2026-09-14', payPeriodEnd: '2026-09-20' };

  it('suggests the contract may not break the hour when a day is paid as worked', () => {
    const night = shift('n', { startTime: '6:30 PM', endTime: '1:00 AM', hoursWorked: 6.5 });
    const c = check({ ...base, hoursBreakdown: [{ date: '2026-09-19', hours: 6.5, type: 'ST' }] }, night);
    expect(c.days).toEqual([expect.objectContaining({ date: '2026-09-19', stub: 6.5, worked: 6.5, paid: 7, state: 'ok' })]);
    const g = c.guesses.find(x => x.short === 'breaking the hour');
    expect(g?.text).toMatch(/Sat Sep 19: stub 6.5h, worked 6.5h, the app pays 7h.*may not break the hour/);
  });

  it('finds a day paid with no shift on the calendar', () => {
    const job = shift('a');
    const c = check({ ...base, hoursBreakdown: [{ date: '2026-09-19', hours: 8, type: 'ST' }, { date: '2026-09-20', hours: 4, type: 'ST' }] }, job);
    const g = c.guesses.find(x => x.short === 'a missing shift');
    expect(g).toMatchObject({ effect: 200 });
    expect(g?.text).toMatch(/Sun Sep 20 \(4h\)/);
    expect(c.days.find(d => d.date === '2026-09-20')?.state).toBe('off');
  });

  it('finds a shift in the period the stub left out', () => {
    const a = shift('a');
    const b = shift('b', { date: '2026-09-18' });
    const c = check({ ...base, hoursBreakdown: [{ date: '2026-09-19', hours: 8, type: 'ST' }] }, a, [a, b], [a, b]);
    expect(c.guesses.some(g => g.short === 'a day not on the stub' && /Fri Sep 18/.test(g.text))).toBe(true);
  });

  it('asks about the meal when a day is short by its on-the-clock meal', () => {
    const job = shift('a', { mealDuration: 30, mealOnClock: true });
    const c = check({ ...base, hoursBreakdown: [{ date: '2026-09-19', hours: 7.5, type: 'ST' }] }, job);
    expect(c.guesses.find(g => g.short === 'a meal off the clock')).toMatchObject({ effect: -25 });
  });

  it('shows what each day was paid as', () => {
    const job = shift('a', { startTime: '9:00 AM', endTime: '7:00 PM', hoursWorked: 10 });
    const c = check({ ...base, hoursBreakdown: [{ date: '2026-09-19', hours: 8, type: 'ST' }, { date: '2026-09-19', hours: 2, type: 'OT' }] }, job);
    expect(c.days[0]).toMatchObject({ stub: 10, types: 'ST 8 · OT 2', state: 'ok' });
  });
});

describe('a stub that lists the week under one date', () => {
  // Black Point's Sep 14–20 stub: every hour under Sep 20, the week's end, for work on Sep 19.
  it("reads it as the week's total, not a missing shift on that date", () => {
    const am = shift('am', { startTime: '9:00 AM', endTime: '2:00 PM', hoursWorked: 5 });
    const pm = shift('pm', { startTime: '06:30 PM', endTime: '01:00 AM', hoursWorked: 6.5, mealDuration: 30, mealOnClock: true });
    const stub: StubParsed = { employer: 'BLACK POINT PRODUCTIONS', payPeriodStart: '2026-09-14', payPeriodEnd: '2026-09-20', totalHours: 12, hourlyRate: 57.39,
      hoursBreakdown: [{ date: '2026-09-20', type: 'ST', hours: 8 }, { date: '2026-09-20', type: 'OT', hours: 1 }, { date: '2026-09-20', type: 'OT', hours: 1 }, { date: '2026-09-20', type: 'ST', hours: 2 }] };
    const c = check(stub, pm, [am, pm], [am, pm]);
    expect(c.days).toEqual([]);
    expect(c.guesses.some(g => g.short === 'a missing shift' || g.short === 'a day not on the stub')).toBe(false);
    expect(c.lines.find(l => l.key === 'hours')?.text).toBe('Stub 12h (it lists them all under Sun Sep 20, not by day) · shifts 11.5h worked, the app pays 12h');
  });
});

describe('a stub read badly', () => {
  it('says what it can\'t check rather than guessing', () => {
    const job = shift('a', { date: 'Nov 5' });
    const c = check({ payPeriodStart: 'Nov 1', payPeriodEnd: undefined, hoursBreakdown: [{ date: 'Nov 5', hours: 8, type: 'ST' }] }, job);
    expect(state(c, 'dates')).toBe('unknown');
    expect(state(c, 'payroll')).toBe('unknown');
    expect(state(c, 'hours')).toBe('unknown');
    expect(c.days).toEqual([]);
    expect(c.headline).toBe('Not enough on the stub to check');
  });
});
