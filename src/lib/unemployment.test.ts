import { describe, it, expect } from 'vitest';
import type { Employer, Income, Job } from './store';
import { EMPTY_PROFILE } from './payerProfile';
import { stubPaidPayment } from './markPaid';
import { claimSummary, claimPayGroups, payDatesText, shiftPayDates, sortPayGroups, claimWithoutEmployer, renameClaimEmployer, stubsOverlap, probablySameEmployer, probablySameAs, grossDoubt, stubGrossDoubt, knownGross, settleGrossNet, cleanClaimEmployers, cleanLeftOut, cleanStubs, employersAsText, howLongText, isUnclearEmployer, readAmount, sameStub, shiftStubsOffClaim, sortEmployers, sortWeeks, stubDays, stubShifts, stubsAddedText, stubsSavedTwice, cleanPayrollNames, suggestEmployer, weekEndingFor, weekRun, weeksAsText, weeklyHours, yearsMonths, type ClaimStub, type StubUse } from './unemployment';

const job = (id: string, date: string, client: string, extra: Partial<Job> = {}): Job => ({
  id, name: 'TEST ' + id, client, date, startTime: '8:00 AM', endTime: '4:00 PM', hoursWorked: 8,
  status: 'completed', hourlyRate: 50, createdAt: 'x', ...extra,
} as Job);

/** A week's lines without the stubs behind them, or their pay dates (tested on their own). */
// The proof, the pay dates and the shift list are tested on their own.
const plain = <T extends { stubs?: unknown; byPayDate?: unknown; shiftIds?: unknown }>(lines: T[]) => lines.map(({ stubs: _, byPayDate: _p, shiftIds: _i, ...l }) => l);

const summary = (jobs: Job[], from: string, through: string, employers: Employer[] = []) =>
  claimSummary(jobs, employers, EMPTY_PROFILE, from, through);

describe('the weeks of a claim', () => {
  it('names each week by its Saturday', () => {
    expect(weekEndingFor('2026-10-25')).toBe('2026-10-31'); // a Sunday
    expect(weekEndingFor('2026-10-31')).toBe('2026-10-31'); // the Saturday itself
    expect(weekEndingFor('2026-11-01')).toBe('2026-11-07');
  });

  it('ends weeks on another day when the state counts them that way', () => {
    expect(weekEndingFor('2026-10-25', 0)).toBe('2026-10-25'); // a Sunday, weeks ending Sunday
    expect(weekEndingFor('2026-10-26', 0)).toBe('2026-11-01');
    expect(weekEndingFor('2026-10-30', 5)).toBe('2026-10-30'); // a Friday
    const s = claimSummary([job('a', '2026-10-25', 'Odeum')], [], EMPTY_PROFILE, '2026-10-19', '2026-11-01', 0);
    expect(s.weeks.map(w => [w.weekEnding, w.start, w.hours])).toEqual([['2026-10-25', '2026-10-19', 8], ['2026-11-01', '2026-10-26', 0]]);
    expect(weekRun(0)).toBe('Monday to Sunday');
    expect(weekRun(6)).toBe('Sunday to Saturday');
  });

  it('lists every week in the range, the ones with no work too', () => {
    const s = summary([job('a', '2026-10-06', 'Odeum')], '2026-10-01', '2026-10-31');
    expect(s.weeks.map(w => w.weekEnding)).toEqual(['2026-10-03', '2026-10-10', '2026-10-17', '2026-10-24', '2026-10-31']);
    expect(s.weeks.map(w => w.hours)).toEqual([0, 8, 0, 0, 0]);
    expect(plain(s.weeks[1].lines)).toEqual([{ employer: 'Odeum', hours: 8, gross: 400, estimated: 400 }]);
  });

  it('says when the range cuts a week short', () => {
    const s = summary([], '2025-07-01', '2026-09-30');
    expect(s.weeks[0]).toMatchObject({ weekEnding: '2025-07-05', start: '2025-07-01', end: '2025-07-05', partial: true });
    expect(s.weeks[s.weeks.length - 1]).toMatchObject({ weekEnding: '2026-10-03', start: '2026-09-27', end: '2026-09-30', partial: true });
    expect(s.weeks[1].partial).toBe(false);
  });

  it('splits a week by employer and adds it up', () => {
    const s = summary([job('a', '2026-10-05', 'Odeum'), job('b', '2026-10-06', 'PSS'), job('c', '2026-10-07', 'Odeum')], '2026-10-04', '2026-10-10');
    expect(s.weeks[0].lines.map(l => [l.employer, l.hours])).toEqual([['Odeum', 16], ['PSS', 8]]);
    expect(s.weeks[0].hours).toBe(24);
    expect(s.weeks[0].gross).toBe(s.weeks[0].lines.reduce((t, l) => t + l.gross, 0));
  });

  it('leaves out what was not worked, and what is not a date', () => {
    const s = summary([
      job('x', '2026-10-05', 'Odeum', { status: 'cancelled' }),
      job('p', '2026-10-06', 'Odeum', { hoursWorked: undefined, endTime: undefined, status: 'upcoming' }),
      job('bad', 'Oct 7', 'Odeum'),
      job('out', '2026-09-30', 'Odeum'),
    ], '2026-10-04', '2026-10-10');
    expect(s.hours).toBe(0);
    expect(s.employers).toEqual([]);
  });

  it('counts paid time off in the pay, not the hours', () => {
    const s = summary([job('t', '2026-10-05', 'Odeum', { pto: true })], '2026-10-04', '2026-10-10');
    expect(s.weeks[0].hours).toBe(0);
    expect(s.weeks[0].pto).toBeGreaterThan(0);
    expect(s.weeks[0].gross).toBe(s.weeks[0].pto);
    expect(s.employers[0].days).toBe(0);
  });

  it('is nothing for a range backwards or not dates', () => {
    expect(summary([job('a', '2026-10-05', 'Odeum')], '2026-10-10', '2026-10-01').weeks).toEqual([]);
    expect(summary([], 'July 1', '2026-10-01').weeks).toEqual([]);
  });
});

describe('the employers of a claim', () => {
  it('gives each one its first and last day, days, hours and pay, most recent first', () => {
    const s = summary([
      job('a', '2025-07-08', 'Odeum'), job('b', '2026-03-02', 'Odeum'), job('c', '2026-03-02', 'Odeum', { name: 'TEST evening' }),
      job('d', '2026-09-29', 'PSS'),
    ], '2025-07-01', '2026-09-30');
    expect(s.employers.map(e => [e.name, e.firstDay, e.lastDay, e.days, e.hours])).toEqual([
      ['PSS', '2026-09-29', '2026-09-29', 1, 8],
      ['Odeum', '2025-07-08', '2026-03-02', 2, 24],
    ]);
  });

  it('goes by the employer\'s own name, and says who paid', () => {
    const employers = [{ id: 'e1', name: 'Odeum Events', payrollCompany: 'Cast & Crew', overtimeRule: 'daily', createdAt: 'x' } as Employer];
    const s = summary([job('a', '2026-10-05', 'Odeum Events'), job('b', '2026-10-06', 'odeum events')], '2026-10-04', '2026-10-10', employers);
    expect(s.employers).toHaveLength(1);
    expect(s.employers[0]).toMatchObject({ name: 'Odeum Events', paidBy: 'Cast & Crew', days: 2 });
  });
});

describe('copying it out', () => {
  it('writes a line a week, and a line an employer', () => {
    const s = summary([job('a', '2026-10-05', 'Odeum')], '2026-10-01', '2026-10-10');
    const weeks = weeksAsText(s.weeks).split('\n');
    expect(weeks[0]).toBe('Week ending Sat, Oct 3, 2026 (Oct 1, 2026 to Oct 3, 2026 only): no work, 0 days, 0 hours, $0.00');
    expect(weeks[1]).toBe('Week ending Sat, Oct 10, 2026: Odeum 8 hours $400.00. Total 1 day, 8 hours, $400.00 gross');
    expect(employersAsText(s.employers, s.longest)).toBe('Worked for longest: Odeum\n\nOdeum: first day Oct 5, 2026, last day Oct 5, 2026 (0 years, 0 months (1 day)), 1 day worked, 8 hours, $400.00 gross');
  });
});

describe('who you worked for longest', () => {
  it('can be one employer by stretch and another by days worked', () => {
    // Odeum: two days, a year apart. PSS: five days in one week.
    const s = summary([
      job('o1', '2025-07-08', 'Odeum'), job('o2', '2026-07-08', 'Odeum'),
      ...['2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06'].map((d, i) => job('p' + i, d, 'PSS')),
    ], '2025-07-01', '2026-09-30');
    expect(s.longest).toEqual({ byStretch: 'Odeum', byDays: 'PSS' });
    expect(s.employers.find(e => e.name === 'Odeum')?.spanDays).toBe(366);
    expect(s.employers.find(e => e.name === 'PSS')?.spanDays).toBe(5);
    const text = employersAsText(s.employers, s.longest).split('\n');
    expect(text.slice(0, 2)).toEqual(['Worked for longest, first day to last: Odeum', 'Most days worked: PSS']);
  });

  it('breaks a tie on stretch by days worked', () => {
    const s = summary([
      job('a1', '2026-03-02', 'Odeum'), job('a2', '2026-03-09', 'Odeum'),
      job('b1', '2026-03-02', 'PSS'), job('b2', '2026-03-05', 'PSS'), job('b3', '2026-03-09', 'PSS'),
    ], '2026-03-01', '2026-03-31');
    expect(s.longest).toEqual({ byStretch: 'PSS', byDays: 'PSS' });
  });

  it('says how long in years and months', () => {
    expect(yearsMonths('2025-07-01', '2026-06-30')).toEqual({ years: 1, months: 0, days: 0 });
    expect(howLongText('2025-07-01', '2026-09-30')).toBe('1 year, 3 months');
    expect(howLongText('2026-03-02', '2026-07-01')).toBe('0 years, 4 months');
    expect(howLongText('2023-01-15', '2026-02-14')).toBe('3 years, 1 month');
    expect(howLongText('2026-03-02', '2026-03-13')).toBe('0 years, 0 months (12 days)');
  });

  it('is nobody with no work', () => {
    expect(summary([], '2026-03-01', '2026-03-31').longest).toBeUndefined();
  });
});

describe('putting the lists in order', () => {
  const s = summary([
    job('a', '2026-03-02', 'Odeum'), job('b', '2026-03-03', 'Odeum'), job('c', '2026-03-03', 'Odeum', { name: 'TEST evening' }),
    job('d', '2026-03-10', 'PSS'),
    job('e', '2026-03-16', 'Clair'), job('f', '2026-03-17', 'Clair'), job('g', '2026-03-18', 'Clair'),
  ], '2026-03-01', '2026-03-28');

  it('counts the days worked in each week, not the shifts', () => {
    expect(s.weeks.map(w => [w.weekEnding, w.days])).toEqual([['2026-03-07', 2], ['2026-03-14', 1], ['2026-03-21', 3], ['2026-03-28', 0]]);
  });

  it('orders the weeks by time either way, and by hours either way', () => {
    const order = (sort: Parameters<typeof sortWeeks>[1]) => sortWeeks(s.weeks, sort).map(w => w.weekEnding.slice(5));
    expect(order('recent')).toEqual(['03-28', '03-21', '03-14', '03-07']);
    expect(order('oldest')).toEqual(['03-07', '03-14', '03-21', '03-28']);
    // 0, 8, then two 24-hour weeks, the later first.
    expect(order('fewHours')).toEqual(['03-28', '03-14', '03-21', '03-07']);
    expect(order('mostHours')).toEqual(['03-21', '03-07', '03-14', '03-28']);
  });

  it('orders the employers the same ways', () => {
    const order = (sort: Parameters<typeof sortEmployers>[1]) => sortEmployers(s.employers, sort).map(e => e.name);
    expect(order('recent')).toEqual(['Clair', 'PSS', 'Odeum']);
    expect(order('oldest')).toEqual(['Odeum', 'PSS', 'Clair']);
    expect(order('fewHours')).toEqual(['PSS', 'Clair', 'Odeum']);
    expect(order('mostHours')).toEqual(['Clair', 'Odeum', 'PSS']);
  });
});

describe('pay stubs on a claim', () => {
  const stub = (id: string, employer: string, start: string, end: string, hours: number, gross: number): ClaimStub =>
    ({ id, employer, start, end, hours, gross, createdAt: 'x' });

  it('counts a stub where the calendar has nothing, spread evenly over its pay period', () => {
    // A two-week stub, Sunday Mar 1 to Saturday Mar 14: half in each week.
    const s = claimSummary([], [], EMPTY_PROFILE, '2026-03-01', '2026-03-14', 6, [stub('s1', 'Odeum', '2026-03-01', '2026-03-14', 80, 4000)]);
    expect(s.weeks.map(w => [w.weekEnding, w.hours, w.gross, w.fromStub])).toEqual([['2026-03-07', 40, 2000, true], ['2026-03-14', 40, 2000, true]]);
    expect(plain(s.weeks[0].lines)).toEqual([{ employer: 'Odeum', hours: 40, gross: 2000, fromStub: true }]);
    expect(s.employers[0]).toMatchObject({ name: 'Odeum', firstDay: '2026-03-01', lastDay: '2026-03-14', days: 0, hours: 80, gross: 4000, fromStub: true });
    expect(s.stubs).toEqual([{ stub: expect.objectContaining({ id: 's1' }), employer: 'Odeum', status: 'counted', used: true, shifts: 0, estimate: 0, placedBy: 'period' }]);
    expect(weeksAsText(s.weeks)[0]).toBeDefined();
    expect(weeksAsText(s.weeks).split('\n')[0]).toBe('Week ending Sat, Mar 7, 2026: Odeum (from pay stub) 40 hours $2,000.00. Total 40 hours, $2,000.00 gross');
  });

  it("leaves the calendar's shifts as they are, the stub beside them, when the estimate is asked for", () => {
    const s = claimSummary([job('a', '2026-03-03', 'Odeum')], [], EMPTY_PROFILE, '2026-03-01', '2026-03-14', 6, [{ ...stub('s1', 'Odeum', '2026-03-01', '2026-03-14', 80, 4000), useEstimate: true }]);
    expect(s.gross).toBe(400);
    // What the stub says is shown beside it, not counted.
    expect(plain(s.weeks[0].lines)).toEqual([{ employer: 'Odeum', hours: 8, gross: 400, estimated: 400, stubSays: 4000 }]);
    expect(s.employers[0]).toMatchObject({ gross: 400, stubSays: { gross: 4000, hours: 80, estimate: 400, stubs: 1 } });
    expect(s.stubs[0]).toMatchObject({ status: 'calendar', used: false, shifts: 1, estimate: 400 });
  });

  it("counts the shifts' estimate for a stub with no gross yet, not $0 (2026-12-06)", () => {
    // Hours read (or filled in from the shifts it paid), the gross not: it
    // once took the shifts' pay out and put $0 in.
    const s = claimSummary([job('a', '2026-03-03', 'Odeum')], [], EMPTY_PROFILE, '2026-03-01', '2026-03-14', 6,
      [{ ...stub('s1', 'Odeum', '2026-03-01', '2026-03-07', 8, 0), shiftIds: ['a'] }]);
    expect(s.gross).toBe(400);
    expect(s.stubs[0]).toMatchObject({ status: 'calendar', estimate: 400 });
    expect(s.stubs[0].usesPay).toBeFalsy();
    // The gross typed in later counts, as any stub's does.
    const typed = claimSummary([job('a', '2026-03-03', 'Odeum')], [], EMPTY_PROFILE, '2026-03-01', '2026-03-14', 6,
      [{ ...stub('s1', 'Odeum', '2026-03-01', '2026-03-07', 8, 450), shiftIds: ['a'] }]);
    expect(typed.gross).toBe(450);
  });

  it('counts shifts a picked stub marked paid once, paid on its pay date (2026-12-06)', () => {
    const jobs = [job('a', '2026-03-03', 'Odeum', { name: 'TEST Gala' }), job('b', '2026-03-04', 'Odeum', { name: 'TEST Gala' })];
    const st = { ...stub('s1', 'Odeum', '2026-03-03', '2026-03-04', 16, 0), shiftIds: ['a', 'b'], paidOn: '2026-03-12' };
    const paid = stubPaidPayment(jobs, st, jobs, [], EMPTY_PROFILE, '2026-12-06')!;
    const income: Income[] = [{ ...paid, id: 'p1', createdAt: 'x' }];
    const s = claimSummary(jobs, [], EMPTY_PROFILE, '2026-03-01', '2026-03-14', 6, [st], {}, false, income);
    expect(s.gross).toBe(800);
    expect(s.hours).toBe(16);
    expect([...shiftPayDates(jobs, income, [], EMPTY_PROFILE).values()]).toEqual(['2026-03-12', '2026-03-12']);
  });

  it('shows what a stub says week by week, by its shifts, under their employer', () => {
    const s = claimSummary([job('a', '2026-03-03', 'BLACKPOINT PRODUCTION INC.'), job('b', '2026-03-10', 'BLACKPOINT PRODUCTION INC.', { hoursWorked: 24 })], [], EMPTY_PROFILE, '2026-03-01', '2026-03-14', 6,
      [{ ...stub('s1', 'Blackpoint', '2026-03-01', '2026-03-14', 30, 1200), useEstimate: true }]);
    // Counted as estimated; the stub shared over the weeks as its shifts are.
    expect(s.gross).toBe(s.weeks[0].lines[0].gross + s.weeks[1].lines[0].gross);
    const [w1, w2] = s.weeks.map(w => w.lines[0]);
    expect(w1.employer).toBe('BLACKPOINT PRODUCTION INC.');
    expect(w1.stubSays! + w2.stubSays!).toBeCloseTo(1200, 2);
    expect(w2.stubSays!).toBeGreaterThan(w1.stubSays!);
    expect(s.employers).toHaveLength(1);
    expect(s.employers[0].stubSays).toMatchObject({ gross: 1200, hours: 30, stubs: 1 });
  });

  it("puts a stub under the calendar's employer however it was typed", () => {
    const s = claimSummary([job('a', '2026-03-03', 'ISLAND CREATIVE MANAGEMENT LLC')], [], EMPTY_PROFILE, '2026-03-01', '2026-03-28', 6,
      [stub('s1', 'Island Creative', '2026-03-15', '2026-03-21', 10, 700), stub('s2', 'RockForce Operations LLC', '2026-03-22', '2026-03-28', 1, 45)]);
    expect(s.employers.map(e => e.name)).toEqual(['RockForce Operations LLC', 'ISLAND CREATIVE MANAGEMENT LLC']);
    expect(s.employers[1]).toMatchObject({ gross: 1100, hours: 18, fromStub: true });
    expect(plain(s.weeks[2].lines)).toEqual([{ employer: 'ISLAND CREATIVE MANAGEMENT LLC', hours: 10, gross: 700, fromStub: true }]);
  });

  it("says nothing beside the line once the stub's pay is used", () => {
    const s = claimSummary([job('a', '2026-03-03', 'Odeum')], [], EMPTY_PROFILE, '2026-03-01', '2026-03-07', 6, [stub('s1', 'Odeum', '2026-03-01', '2026-03-07', 10, 900)], {}, true);
    expect(s.weeks[0].lines[0].stubSays).toBeUndefined();
    expect(s.employers[0].stubSays).toBeUndefined();
  });

  it("believes a stub: its pay, the part its shifts account for in their weeks, the rest over its pay period", () => {
    // One 8-hour shift on the calendar; the stub says 80 hours, $4,000.
    const s = claimSummary([job('a', '2026-03-03', 'Odeum')], [], EMPTY_PROFILE, '2026-03-01', '2026-03-14', 6, [stub('s1', 'Odeum', '2026-03-01', '2026-03-14', 80, 4000)]);
    expect(s.gross).toBe(4000);
    expect(s.hours).toBe(80);
    // 8 of its 80 hours are the shift's: $400 in its week. The other 72 h, $3,600, over the two weeks.
    expect(s.weeks.map(w => [w.hours, w.gross])).toEqual([[44, 2200], [36, 1800]]);
    expect(plain(s.weeks[0].lines)).toEqual([{ employer: 'Odeum', hours: 44, gross: 2200, perStub: true }]);
    expect(s.stubs[0]).toMatchObject({ status: 'calendar', usesPay: true, shifts: 1, estimate: 400, placedBy: 'shifts', check: { gross: 3600, hours: 72, farOff: true } });
  });

  it('says a stub close to the calendar is fine', () => {
    const s = claimSummary([job('a', '2026-03-03', 'Odeum')], [], EMPTY_PROFILE, '2026-03-01', '2026-03-07', 6, [stub('s1', 'Odeum', '2026-03-01', '2026-03-07', 8, 410)]);
    expect(s.stubs[0].check).toEqual({ gross: 10, hours: 0, farOff: false });
    expect(s.gross).toBe(410);
  });

  it('flags a stub whose pay is far from the calendar with the same hours: a rate off', () => {
    const s = claimSummary([job('a', '2026-03-03', 'Odeum', { hourlyRate: 30 })], [], EMPTY_PROFILE, '2026-03-01', '2026-03-07', 6, [stub('s1', 'Odeum', '2026-03-01', '2026-03-07', 8, 400)]);
    expect(s.stubs[0].check).toEqual({ gross: 160, hours: 0, farOff: true });
  });

  it("puts a stub's pay in the weeks it prints, believed over everything else", () => {
    const weekly: ClaimStub = { ...stub('s1', 'Odeum', '2026-03-01', '2026-03-14', 30, 1500), weeks: [{ end: '2026-03-07', hours: 10, gross: 500 }, { end: '2026-03-14', hours: 20, gross: 1000 }] };
    const s = claimSummary([job('a', '2026-03-10', 'Odeum')], [], EMPTY_PROFILE, '2026-03-01', '2026-03-14', 6, [weekly]);
    expect(s.weeks.map(w => [w.hours, w.gross])).toEqual([[10, 500], [20, 1000]]);
    expect(s.stubs[0].placedBy).toBe('weeks');
  });

  it('puts it by the days it lists, when it lists them', () => {
    const daily: ClaimStub = { ...stub('s1', 'Odeum', '2026-03-01', '2026-03-14', 0, 900), days: [{ date: '2026-03-02', hours: 4 }, { date: '2026-03-12', hours: 8 }] };
    const s = claimSummary([], [], EMPTY_PROFILE, '2026-03-01', '2026-03-14', 6, [daily]);
    expect(s.weeks.map(w => [w.hours, w.gross])).toEqual([[4, 300], [8, 600]]);
    expect(s.stubs[0].placedBy).toBe('days');
  });

  it('keeps what the stub reader read: its weeks and its pay date', () => {
    const [kept] = cleanStubs([{ ...stub('s1', 'Odeum', '2026-03-01', '2026-03-14', 30, 1500), paidOn: '2026-03-20', useEstimate: true,
      weeks: [{ end: '2026-03-07', hours: 10, gross: 500 }, { end: 'Mar 14', hours: 20 }, { end: '2026-06-01', hours: 5 }, { weekEnding: '2026-03-14', hours: 20, gross: 1000 }] }]);
    expect(kept).toMatchObject({ paidOn: '2026-03-20', useEstimate: true, weeks: [{ end: '2026-03-07', hours: 10, gross: 500 }, { end: '2026-03-14', hours: 20, gross: 1000 }] });
  });

  it('keeps the payroll company, show, dues, taxes and vacation read off a stub, and drops junk ones', () => {
    const [kept] = cleanStubs([{ ...stub('s1', 'TEST Productions', '2026-07-12', '2026-07-18', 8, 453.65),
      payrollCompany: ' TEST Payroll Services, Inc. ', job: 'TEST GAME', dues: 20.42, duesLines: [{ label: 'PAC', amount: 4.54 }, { label: 'Union Dues', amount: 15.88 }, { label: 'x', amount: 'abc' }, null],
      tax: 78.9, vacation: 17.45, vacationPercent: 4 }]);
    expect(kept).toMatchObject({ payrollCompany: 'TEST Payroll Services, Inc.', job: 'TEST GAME', dues: 20.42,
      duesLines: [{ label: 'PAC', amount: 4.54 }, { label: 'Union Dues', amount: 15.88 }], tax: 78.9, vacation: 17.45, vacationPercent: 4 });
    const [junk] = cleanStubs([{ ...stub('s2', 'TEST Co', '2026-07-12', '2026-07-18', 8, 400), payrollCompany: 5, dues: 'x', duesLines: 'x', tax: -3, vacationPercent: 400 }]);
    for (const k of ['payrollCompany', 'dues', 'duesLines', 'tax', 'vacationPercent']) expect(junk).not.toHaveProperty(k);
  });

  it("shares a stub's figures over its shifts' weeks by their estimate", () => {
    const s = claimSummary([job('a', '2026-03-03', 'Odeum'), job('b', '2026-03-10', 'Odeum')], [], EMPTY_PROFILE, '2026-03-01', '2026-03-14', 6,
      [stub('s1', 'Odeum', '2026-03-01', '2026-03-14', 20, 900)], {}, true);
    expect(s.weeks.map(w => [w.hours, w.gross])).toEqual([[10, 450], [10, 450]]);
  });

  it('still counts a stub for another employer the same weeks', () => {
    const s = claimSummary([job('a', '2026-03-03', 'PSS')], [], EMPTY_PROFILE, '2026-03-01', '2026-03-07', 6, [stub('s1', 'Odeum', '2026-03-01', '2026-03-07', 40, 2000)]);
    expect(s.weeks[0].lines.map(l => [l.employer, l.fromStub ?? false])).toEqual([['PSS', false], ['Odeum', true]]);
    expect(s.gross).toBe(2400);
  });

  it('counts only the part of a stub inside the dates', () => {
    // Ten days, four of them inside the range.
    const s = claimSummary([], [], EMPTY_PROFILE, '2026-03-07', '2026-03-10', 6, [stub('s1', 'Odeum', '2026-03-01', '2026-03-10', 50, 1000)]);
    expect(s.gross).toBe(400);
    expect(s.hours).toBe(20);
    expect(s.employers[0]).toMatchObject({ firstDay: '2026-03-07', lastDay: '2026-03-10' });
  });

  it('ignores a stub outside the dates', () => {
    const s = claimSummary([], [], EMPTY_PROFILE, '2026-03-01', '2026-03-07', 6, [stub('s1', 'Odeum', '2026-04-01', '2026-04-07', 40, 2000)]);
    expect(s.gross).toBe(0);
    expect(s.stubs).toEqual([]);
  });

  it('reads stored stubs safely', () => {
    const list = cleanStubs([
      { id: 'a', employer: ' Odeum ', start: '2026-03-14', end: '2026-03-01', hours: '80', gross: 4000.555 },
      { id: 'b', employer: '', start: '2026-03-01', end: '2026-03-07', hours: 8, gross: 400 },
      { id: 'c', employer: 'PSS', start: 'Mar 1', end: '2026-03-07', hours: 8, gross: 400 },
      { id: 'd', employer: 'PSS', start: '2026-03-01', end: '2026-03-07', hours: 0, gross: -5 },
      null, 'junk',
    ]);
    expect(list).toEqual([{ id: 'a', employer: 'Odeum', start: '2026-03-01', end: '2026-03-14', hours: 80, gross: 4000.56, createdAt: '' }]);
    expect(cleanStubs(undefined)).toEqual([]);
  });

  it('reads an amount the way it was typed', () => {
    expect([readAmount('$1,234.50'), readAmount(' 40 '), readAmount('')].map(n => (Number.isNaN(n) ? 'NaN' : n))).toEqual([1234.5, 40, 'NaN']);
  });
});

describe('probably the same employer: the main words match, the rest only says what kind (owner, 2026-12-04)', () => {
  it('matches when every word saying which company is in the longer name', () => {
    expect(probablySameEmployer('Reliant AV Productions', 'Reliant')).toBe(true);
    expect(probablySameEmployer('RELIANT A/V PRODUCTIONS, INC.', 'reliant')).toBe(true);
    expect(probablySameEmployer('Live Nation Worldwide, Inc', 'LIVE NATION')).toBe(true);
    expect(probablySameEmployer('GSW Arena LLC', 'GSW Arena')).toBe(true);
  });
  it("doesn't match on a kind-of-company word alone, part of a word, or a missing word", () => {
    expect(probablySameEmployer('Reliant AV Services', 'AV Services')).toBe(false);
    expect(probablySameEmployer('Sarena Events', 'Arena')).toBe(false);
    expect(probablySameEmployer('Bay Area Staging', 'Bay Area Lighting Co')).toBe(false);
    expect(probablySameEmployer('Reliant', '')).toBe(false);
  });
  it('offers the link on the longer name only, into the plain one', () => {
    const all = ['Reliant', 'Reliant AV Productions', 'Odeum', '  '];
    expect(probablySameAs('Reliant AV Productions', all)).toEqual(['Reliant']);
    expect(probablySameAs('Reliant', all)).toEqual([]);
    expect(probablySameAs('Odeum', all)).toEqual([]);
  });
});

describe('nothing counted twice', () => {
  const stub = (id: string, employer: string, start: string, end: string, gross: number): ClaimStub =>
    ({ id, employer, start, end, hours: 10, gross, createdAt: 'x' });

  it('counts the same stub once, and says which it repeats', () => {
    const s = claimSummary([], [], EMPTY_PROFILE, '2026-03-01', '2026-03-31', 6, [
      stub('a', 'Odeum', '2026-03-01', '2026-03-07', 500), stub('b', 'odeum ', '2026-03-01', '2026-03-07', 500),
    ]);
    expect(s.gross).toBe(500);
    expect(s.stubs.map(u => [u.stub.id, u.status, u.matchedWith?.id])).toEqual([['a', 'counted', undefined], ['b', 'duplicate', 'a']]);
  });

  it('counts one of two stubs whose days overlap, until the dates are put right', () => {
    const s = claimSummary([], [], EMPTY_PROFILE, '2026-03-01', '2026-03-31', 6, [
      stub('a', 'Odeum', '2026-03-01', '2026-03-14', 1000), stub('b', 'Odeum', '2026-03-08', '2026-03-21', 1000),
      stub('c', 'PSS', '2026-03-08', '2026-03-14', 300),
    ]);
    expect(s.gross).toBe(1300);
    expect(s.stubs.map(u => [u.stub.id, u.status])).toEqual([['a', 'counted'], ['b', 'overlap'], ['c', 'counted']]);
  });

  it('stubs that share only the edge day of next weeks are two paychecks', () => {
    expect(stubsOverlap({ start: '2026-05-11', end: '2026-05-17' }, { start: '2026-05-17', end: '2026-05-23' })).toBe(false);
    expect(stubsOverlap({ start: '2026-03-01', end: '2026-03-14' }, { start: '2026-03-08', end: '2026-03-21' })).toBe(true);
    expect(stubsOverlap({ start: '2026-03-01', end: '2026-03-14' }, { start: '2026-03-05', end: '2026-03-05' })).toBe(true);
    expect(stubsOverlap({ start: '2026-03-01', end: '2026-03-07' }, { start: '2026-03-08', end: '2026-03-14' })).toBe(false);
    // A date that can't be read: any shared day, as before.
    expect(stubsOverlap({ start: '2026-03-01', end: '2026-03-07' }, { start: '2026-03-07', end: 'Mar 9' })).toBe(true);
  });

  it('linking a name keeps every stub: Reliant AV Productions into Reliant (Dec 2026)', () => {
    const st = (id: string, employer: string, start: string, end: string, gross: number, hours: number, extra: Partial<ClaimStub> = {}) => ({ id, employer, start, end, gross, hours, createdAt: 'x', ...extra }) as ClaimStub;
    // As saved.
    const reliant = [
      st('1', 'Reliant', '2025-10-05', '2025-10-11', 175, 5), st('2', 'Reliant', '2025-11-16', '2025-11-22', 280, 8),
      st('3', 'Reliant', '2025-11-23', '2025-11-29', 560, 16), st('4', 'Reliant', '2025-12-21', '2025-12-27', 227.5, 6.5),
      st('5', 'Reliant', '2026-01-04', '2026-01-10', 122.5, 3.5), st('6', 'Reliant', '2026-05-03', '2026-05-09', 350, 10),
      st('av', 'Reliant AV Productions', '2026-05-11', '2026-05-17', 595, 17, { net: 496.7, paidOn: '2026-06-03' }),
      st('7', 'Reliant', '2026-05-17', '2026-05-23', 1400, 40), st('8', 'Reliant', '2026-05-24', '2026-05-30', 280, 8),
    ];
    const run = (info = {}) => claimSummary([], [], EMPTY_PROFILE, '2025-07-01', '2026-09-30', 6, reliant, info);
    expect(run().gross).toBe(3990);
    const linked = run({ 'reliant av productions': { linkTo: 'Reliant' } });
    expect(linked.employers).toHaveLength(1);
    expect(linked.employers[0]).toMatchObject({ name: 'Reliant', gross: 3990, linked: ['Reliant AV Productions'] });
    expect(linked.stubs.every(u => u.status === 'counted')).toBe(true);
    expect(linked.weeks.find(w => w.weekEnding === '2026-05-16')!.gross).toBe(595);
    expect(linked.weeks.find(w => w.weekEnding === '2026-05-23')!.gross).toBe(1400);
  });

  describe('an employer renamed or deleted on its box (Dec 2026)', () => {
    const st = (id: string, employer: string, start: string, end: string, gross: number, extra: Partial<ClaimStub> = {}) => ({ id, employer, start, end, gross, hours: 8, createdAt: 'x', ...extra }) as ClaimStub;
    const jobs = [job('j1', '2026-03-02', 'SF JAZZ'), job('j2', '2026-03-03', 'sf jazz'), job('o1', '2026-03-04', 'ODEUM')];
    const stubs = [st('s1', 'SF Jazz', '2026-04-05', '2026-04-11', 300), st('s2', 'Odeum', '2026-04-05', '2026-04-11', 200)];
    const run = (info: Record<string, object>, list = stubs, js = jobs) => claimSummary(js, [], EMPTY_PROFILE, '2026-01-01', '2026-06-30', 6, list, info);

    it('a new name: its shifts link to it untouched, its stubs and details go with it', () => {
      const before = run({ 'sf jazz': { address: '201 Franklin St', claimName: 'SFJAZZ' } });
      const jazz = before.employers.find(e => e.name === 'SF JAZZ')!;
      const r = renameClaimEmployer({ 'sf jazz': { address: '201 Franklin St', claimName: 'SFJAZZ' } }, stubs, 'SF JAZZ', '  SFJAZZ   Center ');
      expect(r.claimEmployers).toEqual({ 'sf jazz': { linkTo: 'SFJAZZ Center' }, 'sfjazz center': { address: '201 Franklin St' } });
      expect(r.claimStubs.map(s => s.employer)).toEqual(['SFJAZZ Center', 'Odeum']);
      const after = run(r.claimEmployers, r.claimStubs);
      const box = after.employers.find(e => e.name === 'SFJAZZ Center')!;
      expect(box).toMatchObject({ gross: jazz.gross, days: jazz.days, linked: ['SF JAZZ'], info: { address: '201 Franklin St' } });
      expect(after.employers.map(e => e.name).sort()).toEqual(['ODEUM', 'SFJAZZ Center']);
      expect(after.gross).toBe(before.gross);
    });

    it('the name of another employer on the claim joins the two; the one joined keeps its details', () => {
      const info = { 'sf jazz': { address: 'old', phone: '415', payrollNames: ['Cast & Crew'] }, odeum: { address: 'Odeum St', payrollNames: ['ADP'] } };
      // Their stubs in different weeks: one employer's two stubs in one week would read as one paycheck.
      const list = [stubs[0], { ...stubs[1], start: '2026-04-12', end: '2026-04-18' }];
      const r = renameClaimEmployer(info, list, 'SF JAZZ', 'odeum');
      expect(r.claimEmployers.odeum).toEqual({ address: 'Odeum St', phone: '415', payrollNames: ['ADP', 'Cast & Crew'] });
      const after = run(r.claimEmployers, r.claimStubs);
      expect(after.employers).toHaveLength(1);
      expect(after.gross).toBe(run(info, list).gross);
    });

    it('renamed to a name linked into it: one into the other, not a loop', () => {
      const info = { odeum: { linkTo: 'SF JAZZ' } };
      expect(run(info).employers.map(e => e.name)).toEqual(['SF JAZZ']);
      const r = renameClaimEmployer(info, stubs, 'SF JAZZ', 'Odeum');
      expect(r.claimEmployers).toEqual({ 'sf jazz': { linkTo: 'Odeum' } });
      expect(run(r.claimEmployers, r.claimStubs).employers.map(e => e.name.toLowerCase())).toEqual(['odeum']);
    });

    it('names linked into the old name go to the new one', () => {
      const r = renameClaimEmployer({ odeum: { linkTo: 'SF JAZZ', phone: '1' } }, stubs, 'SF JAZZ', 'SFJAZZ Center');
      expect(r.claimEmployers.odeum).toEqual({ linkTo: 'SFJAZZ Center', phone: '1' });
      expect(run(r.claimEmployers, r.claimStubs).employers.map(e => e.name)).toEqual(['SFJAZZ Center']);
    });

    it('the same name spelled another way is the name on the claim; empty changes nothing', () => {
      const same = renameClaimEmployer({ 'sf jazz': { phone: '1' } }, stubs, 'SF JAZZ', 'Sf Jazz');
      expect(same).toEqual({ claimEmployers: { 'sf jazz': { phone: '1', claimName: 'Sf Jazz' } }, claimStubs: stubs });
      expect(renameClaimEmployer({}, stubs, 'SF JAZZ', '  ', { phone: '2' })).toEqual({ claimEmployers: { 'sf jazz': { phone: '2' } }, claimStubs: stubs });
      expect(renameClaimEmployer({ 'sf jazz': { claimName: 'X' } }, stubs, 'SF JAZZ', 'SF JAZZ', {})).toEqual({ claimEmployers: {}, claimStubs: stubs });
    });

    it('deleted: its stubs go, its shifts are left off the claim, a shift stub stays off', () => {
      const list = [...stubs, st('s3', 'SF JAZZ', '2026-03-01', '2026-03-07', 900, { fromShift: 'j1' }), { id: 'junk' } as ClaimStub];
      const out = claimWithoutEmployer({ claimStubs: list, claimLeftOut: ['x', 'j2'] }, ['s1', 's3'], ['j1', 'j2']);
      expect(out.claimStubs.map(s => s.id)).toEqual(['s2', 'junk']);
      expect(out.claimLeftOut).toEqual(['x', 'j2', 'j1']);
      expect(out.claimShiftSkipped).toEqual(['j1|2026-03-01|2026-03-07|90000']);
      const left = new Set(out.claimLeftOut);
      expect(run({}, out.claimStubs, jobs.filter(j => !left.has(j.id))).employers.map(e => e.name)).toEqual(['ODEUM']);
    });
  });

  it('finds a stub already kept for the same employer and pay period', () => {
    const list = [stub('a', 'Odeum', '2026-03-01', '2026-03-07', 500)];
    expect(sameStub(list, { employer: ' ODEUM', start: '2026-03-01', end: '2026-03-07' })?.id).toBe('a');
    expect(sameStub(list, { employer: 'Odeum', start: '2026-03-01', end: '2026-03-08' })).toBeUndefined();
    expect(sameStub(list, { employer: 'Odeum', start: '2026-03-01', end: '2026-03-07' }, 'a')).toBeUndefined();
  });
});

describe('employers the app could not name', () => {
  it('knows one when it sees it', () => {
    expect(['Unknown', 'unknown ', 'N/A', 'TBD', '', '?', 'No employer named'].every(isUnclearEmployer)).toBe(true);
    expect(['Odeum', 'Unknown Mortal Orchestra Tour'].some(isUnclearEmployer)).toBe(false);
  });

  it('suggests who it was from what the shift says', () => {
    const known = ['ISLAND CREATIVE MANAGEMENT LLC', 'PRODUCTION SUPPORT SERVICES INC', 'odeum', 'Unknown'];
    expect(suggestEmployer({ notes: 'Worked for island creative, 7th day of pay period', name: 'moscone', venue: 'moscone' }, known)).toBe('ISLAND CREATIVE MANAGEMENT LLC');
    expect(suggestEmployer({ notes: 'odeum load out' }, known)).toBe('odeum');
    expect(suggestEmployer({ notes: 'show call', name: 'moscone' }, known)).toBeUndefined();
  });
});

describe('one employer however it was typed', () => {
  it('puts "Odeum" and "odeum" under one name, in every week', () => {
    const s = summary([job('a', '2026-10-05', 'Odeum'), job('b', '2026-10-06', 'odeum'), job('c', '2026-10-20', 'odeum')], '2026-10-04', '2026-10-24');
    expect(s.employers.map(e => e.name)).toEqual(['Odeum']);
    expect(s.weeks.map(w => w.lines.map(l => `${l.employer} ${l.hours}`))).toEqual([['Odeum 16'], [], ['Odeum 8']]);
  });
});

describe('a stub onto the calendar', () => {
  it('keeps only the days a stub lists inside its pay period, a line a day', () => {
    expect(stubDays([
      { date: '2026-10-27', hours: 8, type: 'ST' }, { date: '2026-10-27', hours: 2, type: 'OT' },
      { date: '2026-11-03', hours: 12.5, type: 'ST' },
      { date: '2026-12-01', hours: 8, type: 'ST' }, { date: 'Oct 28', hours: 8 }, { date: '2026-10-29', hours: 0 }, null,
    ], '2026-10-25', '2026-11-07')).toEqual([{ date: '2026-10-27', hours: 10 }, { date: '2026-11-03', hours: 12.5 }]);
    expect(stubDays(null, '2026-10-25', '2026-11-07')).toBeUndefined();
    expect(stubDays([{ date: 'Oct 28', hours: 8 }], '2026-10-25', '2026-11-07')).toBeUndefined();
  });

  it('makes a shift a listed day, at the printed rate, and none when no days are listed', () => {
    const stub: ClaimStub = { id: 's', employer: 'TEST Co', start: '2026-10-25', end: '2026-11-07', hours: 22.5, gross: 1234.5, days: [{ date: '2026-10-27', hours: 10 }, { date: '2026-11-03', hours: 12.5 }], createdAt: 'x' };
    const shifts = stubShifts(stub, 'now');
    expect(shifts.map(j => [j.date, j.hoursWorked, j.hourlyRate, j.client, j.status])).toEqual([
      ['2026-10-27', 10, 54.87, 'TEST Co', 'completed'], ['2026-11-03', 12.5, 54.87, 'TEST Co', 'completed'],
    ]);
    expect(shifts[0].notes).toBe('From a pay stub: TEST Co, Oct 25, 2026 to Nov 7, 2026, 22.5 h, $1,234.50 gross.');
    expect(stubShifts({ ...stub, rate: 50 }, 'now')[0].hourlyRate).toBe(50);
    expect(stubShifts({ ...stub, days: undefined }, 'now')).toEqual([]);
  });

  it('keeps days and rate when reading stored stubs', () => {
    const [s] = cleanStubs([{ id: 'a', employer: 'TEST Co', start: '2026-10-25', end: '2026-11-07', hours: 22.5, gross: 1234.5, rate: 50, days: [{ date: '2026-10-27', hours: 10 }, { date: 'junk', hours: 3 }] }]);
    expect(s.days).toEqual([{ date: '2026-10-27', hours: 10 }]);
    expect(s.rate).toBe(50);
  });

  it('once on the calendar, the stub matches its shifts and isn\'t counted again', () => {
    const stub: ClaimStub = { id: 's', employer: 'TEST Co', start: '2026-10-25', end: '2026-11-07', hours: 22.5, gross: 1234.5, days: [{ date: '2026-10-27', hours: 10 }], createdAt: 'x' };
    const jobs = stubShifts(stub, 'now').map((j, i) => ({ ...j, id: 'j' + i, createdAt: 'x' }) as Job);
    const s = claimSummary(jobs, [], EMPTY_PROFILE, '2026-10-01', '2026-11-30', 6, [stub]);
    expect(s.stubs[0].status).toBe('calendar');
    expect(s.weeks.filter(w => w.fromStub)).toEqual([]);
  });
});

describe('a bulk pay stub, not averaged over its weeks', () => {
  const bulk = (extra: Partial<ClaimStub> = {}): ClaimStub => ({ id: 'b', employer: 'Odeum Labor Services', start: '2025-07-01', end: '2026-09-30', hours: 255.46, gross: 10287.91, createdAt: 'x', ...extra });

  it('puts the same amount in every week when averaged, as before', () => {
    const s = claimSummary([], [], EMPTY_PROFILE, '2025-07-01', '2026-09-30', 6, [bulk()]);
    expect(s.weeks.filter(w => w.lines.length > 0).length).toBe(s.weeks.length);
    expect(s.unsplit).toEqual([]);
  });

  it('counts it under its employer and in the totals, in no week, when asked', () => {
    const s = claimSummary([job('a', '2026-03-03', 'Island')], [], EMPTY_PROFILE, '2025-07-01', '2026-09-30', 6, [bulk({ noWeeks: true })]);
    expect(s.weeks.flatMap(w => w.lines).map(l => l.employer)).toEqual(['Island']);
    expect(s.unsplit).toEqual([{ stubId: 'b', employer: 'Odeum Labor Services', start: '2025-07-01', end: '2026-09-30', hours: 255.46, gross: 10287.91 }]);
    expect(s.employers.find(e => e.name === 'Odeum Labor Services')).toMatchObject({ gross: 10287.91, hours: 255.46, fromStub: true, days: 0 });
    expect(s.gross).toBe(10687.91);
    expect(s.hours).toBe(263.46);
  });

  it('counts only the part inside the dates', () => {
    const s = claimSummary([], [], EMPTY_PROFILE, '2026-01-01', '2026-01-10', 6, [bulk({ start: '2026-01-01', end: '2026-01-20', hours: 20, gross: 2000, noWeeks: true })]);
    expect(s.unsplit[0]).toMatchObject({ start: '2026-01-01', end: '2026-01-10', hours: 10, gross: 1000 });
    expect(s.gross).toBe(1000);
  });

  it('keeps the choice when stored, and nothing else odd', () => {
    expect(cleanStubs([{ ...bulk(), noWeeks: true }, { ...bulk(), id: 'c', noWeeks: 'yes' }]).map(x => !!x.noWeeks)).toEqual([true, false]);
  });
});

describe('linking one employer to another', () => {
  it('counts a misspelled or renamed employer under the one it is linked to', () => {
    const jobs = [job('a', '2026-03-03', 'Odeum'), job('b', '2026-03-04', 'Odium'), job('c', '2026-03-10', 'Odeum Live')];
    const info = cleanClaimEmployers({ Odium: { linkTo: 'Odeum' }, 'odeum live': { linkTo: 'Odeum' } });
    const s = claimSummary(jobs, [], EMPTY_PROFILE, '2026-03-01', '2026-03-14', 6, [], info);
    expect(s.employers).toHaveLength(1);
    expect(s.employers[0]).toMatchObject({ name: 'Odeum', days: 3, hours: 24, gross: 1200, linked: ['Odeum Live', 'Odium'] });
    expect(plain(s.weeks[0].lines)).toEqual([{ employer: 'Odeum', hours: 16, gross: 800, estimated: 800 }]);
  });

  it('links a pay stub typed by hand the same way', () => {
    const stubs: ClaimStub[] = [{ id: 's', employer: 'Rock Force', start: '2026-03-08', end: '2026-03-14', hours: 5, gross: 250, createdAt: 'x' }];
    const s = claimSummary([job('a', '2026-03-03', 'RockForce Operations LLC')], [], EMPTY_PROFILE, '2026-03-01', '2026-03-14', 6, stubs,
      cleanClaimEmployers({ 'rock force': { linkTo: 'RockForce Operations LLC' } }));
    expect(s.employers.map(e => e.name)).toEqual(['RockForce Operations LLC']);
    expect(s.employers[0]).toMatchObject({ gross: 650, linked: ['Rock Force'] });
  });

  it('follows a chain of renames, and never loops', () => {
    const jobs = [job('a', '2026-03-03', 'A'), job('b', '2026-03-04', 'B'), job('c', '2026-03-05', 'C')];
    const chain = claimSummary(jobs, [], EMPTY_PROFILE, '2026-03-01', '2026-03-07', 6, [], cleanClaimEmployers({ a: { linkTo: 'B' }, b: { linkTo: 'C' } }));
    expect(chain.employers.map(e => e.name)).toEqual(['C']);
    const loop = claimSummary(jobs, [], EMPTY_PROFILE, '2026-03-01', '2026-03-07', 6, [], cleanClaimEmployers({ a: { linkTo: 'B' }, b: { linkTo: 'A' } }));
    expect(loop.gross).toBe(1200);
  });

  it('keeps a link when stored, but not one to itself', () => {
    expect(cleanClaimEmployers({ Odium: { linkTo: ' Odeum ' }, Odeum: { linkTo: 'odeum' } })).toEqual({ odium: { linkTo: 'Odeum' } });
  });
});

describe("one stub's pay for the calendar shifts it covers", () => {
  // Panotechnics, as on the calendar: four shifts at $30 for 8 hours, $240 each.
  const pano = (id: string, date: string) => job(id, date, 'Panotechnics', { hourlyRate: 30 });
  const shifts = [pano('a', '2026-08-16'), pano('b', '2026-08-17'), pano('c', '2026-08-18'), pano('d', '2026-08-29')];
  const stubs = (usePay: boolean): ClaimStub[] => [
    { id: 's1', employer: 'Panotechnics LLC', start: '2026-08-15', end: '2026-08-21', hours: 0, gross: 1050, createdAt: 'x', ...(usePay ? {} : { useEstimate: true }) },
    { id: 's2', employer: 'Panotechnics LLC', start: '2026-08-22', end: '2026-08-29', hours: 0, gross: 290, createdAt: 'x', ...(usePay ? {} : { useEstimate: true }) },
  ];

  it('counts the estimate, and shows each shift beside its part of the stub, until asked', () => {
    const s = claimSummary(shifts, [], EMPTY_PROFILE, '2026-08-01', '2026-08-31', 6, stubs(false));
    expect(s.employers[0]).toMatchObject({ name: 'Panotechnics', gross: 960, hours: 32 });
    expect(s.stubs[0].covered).toEqual([
      { jobId: 'a', date: '2026-08-16', hours: 8, rate: 30, estimate: 240, share: 350 },
      { jobId: 'b', date: '2026-08-17', hours: 8, rate: 30, estimate: 240, share: 350 },
      { jobId: 'c', date: '2026-08-18', hours: 8, rate: 30, estimate: 240, share: 350 },
    ]);
    expect(s.stubs[0].usesPay).toBeUndefined();
  });

  it("counts the stubs' pay instead, once, when each is asked to", () => {
    const s = claimSummary(shifts, [], EMPTY_PROFILE, '2026-08-01', '2026-08-31', 6, stubs(true));
    expect(s.employers[0]).toMatchObject({ name: 'Panotechnics', gross: 1340, hours: 32 });
    expect(s.gross).toBe(1340);
    expect(plain(s.weeks.find(w => w.weekEnding === '2026-08-22')!.lines)).toEqual([{ employer: 'Panotechnics', hours: 24, gross: 1050, perStub: true }]);
    expect(plain(s.weeks.find(w => w.weekEnding === '2026-08-29')!.lines)).toEqual([{ employer: 'Panotechnics', hours: 8, gross: 290, perStub: true }]);
    expect(s.stubs.map(u => u.usesPay)).toEqual([true, true]);
  });

  it("shares a stub by each shift's own estimate: a $40 rigging call more than a $30 one", () => {
    const mixed = [pano('a', '2026-08-16'), job('b', '2026-08-17', 'Panotechnics', { hourlyRate: 40 })];
    const s = claimSummary(mixed, [], EMPTY_PROFILE, '2026-08-01', '2026-08-31', 6, [{ ...stubs(true)[0], gross: 700 }]);
    expect(s.stubs[0].covered!.map(c => c.share)).toEqual([300, 400]);
    expect(s.gross).toBe(700);
  });

  it('never pays a shift twice from two stubs', () => {
    const twice: ClaimStub[] = [{ ...stubs(true)[0] }, { ...stubs(true)[0], id: 's3', start: '2026-08-16', end: '2026-08-18', gross: 999 }];
    const s = claimSummary(shifts.slice(0, 3), [], EMPTY_PROFILE, '2026-08-01', '2026-08-31', 6, twice);
    expect(s.gross).toBe(1050);
    expect(s.stubs.map(u => u.status)).toEqual(['calendar', 'overlap']);
    expect(s.stubs[1].matchedWith!.id).toBe('s1');
  });

  it('keeps the choice when stored', () => {
    expect(cleanStubs([{ ...stubs(false)[0] }, { ...stubs(true)[0], id: 'z', useEstimate: 1 }]).map(x => !!x.useEstimate)).toEqual([true, false]);
  });
});

describe("a stub's weeks, and the proof behind each", () => {
  // RockForce: one hour, on a Monday-to-Sunday pay week.
  const rock = (extra: Partial<ClaimStub> = {}): ClaimStub => ({ id: 'r1', employer: 'RockForce Operations LLC', start: '2026-07-13', end: '2026-07-19', hours: 1, gross: 45.73, createdAt: 'x', ...extra });

  it('puts a week-long stub whole in the claim week with most of its days, not 0.857 h and 0.143 h', () => {
    const s = claimSummary([], [], EMPTY_PROFILE, '2026-07-01', '2026-08-31', 6, [rock()]);
    const withWork = s.weeks.filter(w => w.lines.length > 0);
    expect(withWork.map(w => [w.weekEnding, w.hours, w.gross])).toEqual([['2026-07-18', 1, 45.73]]);
    expect(withWork[0].lines[0].stubs).toEqual([{ id: 'r1', role: 'counted', hours: 1, gross: 45.73 }]);
  });

  it('puts it whole in the week you choose', () => {
    const s = claimSummary([], [], EMPTY_PROFILE, '2026-07-01', '2026-08-31', 6, [rock({ week: '2026-07-19' })]);
    expect(s.weeks.filter(w => w.lines.length > 0).map(w => w.weekEnding)).toEqual(['2026-07-25']);
  });

  it('puts a longer stub of one day\'s hours whole in one week, the later on a tie', () => {
    const s = claimSummary([], [], EMPTY_PROFILE, '2026-07-01', '2026-08-31', 6, [rock({ start: '2026-07-27', end: '2026-08-07', hours: 10, gross: 732.8 })]);
    expect(s.weeks.filter(w => w.lines.length > 0).map(w => [w.weekEnding, w.hours, w.gross])).toEqual([['2026-08-08', 10, 732.8]]);
  });

  it('still shares a longer stub of many days\' hours by its days', () => {
    const s = claimSummary([], [], EMPTY_PROFILE, '2026-07-01', '2026-08-31', 6, [rock({ start: '2026-07-27', end: '2026-08-07', hours: 48, gross: 2400 })]);
    expect(s.weeks.filter(w => w.lines.length > 0).map(w => [w.weekEnding, w.hours, w.gross])).toEqual([['2026-08-01', 24, 1200], ['2026-08-08', 24, 1200]]);
  });

  it('keeps the week you chose when stored, and only a real day', () => {
    expect(cleanStubs([rock({ week: '2026-07-19' }), { ...rock(), id: 'z', week: 'Jul 19' }]).map(x => x.week)).toEqual(['2026-07-19', undefined]);
  });

  it('says which stub paid a line, and how', () => {
    const shift = job('a', '2026-03-03', 'Odeum');
    const said = claimSummary([shift], [], EMPTY_PROFILE, '2026-03-01', '2026-03-07', 6, [{ id: 's', employer: 'Odeum', start: '2026-03-01', end: '2026-03-07', hours: 8, gross: 500, useEstimate: true, createdAt: 'x' }]);
    expect(said.weeks[0].lines[0].stubs).toEqual([{ id: 's', role: 'says', hours: 8, gross: 500 }]);
    const paid = claimSummary([shift], [], EMPTY_PROFILE, '2026-03-01', '2026-03-07', 6, [{ id: 's', employer: 'Odeum', start: '2026-03-01', end: '2026-03-07', hours: 8, gross: 500, usePay: true, createdAt: 'x' }]);
    expect(paid.weeks[0].lines[0].stubs).toEqual([{ id: 's', role: 'pays', hours: 8, gross: 500 }]);
  });
});

describe('Coast to Coast, believed', () => {
  it('counts both stubs, $2,104.78, and says 11 hours of the first are not on the calendar', () => {
    const c2c = 'COAST TO COAST PRODUCTION SUPPORT';
    const jobs = [job('jan29', '2026-01-29', c2c, { hourlyRate: 58.92, hoursWorked: undefined, startTime: '08:00 AM', endTime: '05:00 PM' }), job('feb9', '2026-02-09', c2c, { hourlyRate: 58.92, hoursWorked: undefined, startTime: undefined, endTime: undefined })];
    const stubs: ClaimStub[] = [
      { id: 'c1', employer: c2c, start: '2026-01-25', end: '2026-02-07', hours: 20, gross: 1361.92, createdAt: 'x' },
      { id: 'c2', employer: c2c, start: '2026-02-01', end: '2026-02-14', hours: 11, gross: 742.86, createdAt: 'x' },
    ];
    const s = claimSummary(jobs, [], EMPTY_PROFILE, '2025-07-01', '2026-09-30', 6, stubs);
    expect(s.employers[0]).toMatchObject({ name: c2c, hours: 31, gross: 2104.78 });
    expect(s.stubs[0]).toMatchObject({ status: 'calendar', usesPay: true, check: { hours: 11, farOff: true } });
  });
});

describe('two checks for the same pay period', () => {
  // Hughston: checks 68998 and 69167 both for Oct 6–12, 2025, paid Oct 8 and Oct 16.
  const check = (id: string, gross: number, hours: number, paidOn?: string): ClaimStub =>
    ({ id, employer: 'Hughston Engineering, Inc.', start: '2025-10-06', end: '2025-10-12', hours, gross, createdAt: 'x', ...(paidOn ? { paidOn } : {}) });

  it('counts both when they were paid on different days', () => {
    const s = claimSummary([], [], EMPTY_PROFILE, '2025-10-01', '2025-10-31', 6, [check('a', 661.95, 11, '2025-10-08'), check('b', 1985.86, 31, '2025-10-16')]);
    expect(s.stubs.map(u => u.status)).toEqual(['counted', 'counted']);
    expect(s.gross).toBe(2647.81);
    expect(s.hours).toBe(42);
  });

  it('takes the same days and the same pay date, or no pay dates, as one paycheck', () => {
    const same = claimSummary([], [], EMPTY_PROFILE, '2025-10-01', '2025-10-31', 6, [check('a', 661.95, 11, '2025-10-08'), check('b', 661.95, 11, '2025-10-08')]);
    expect(same.stubs.map(u => u.status)).toEqual(['counted', 'duplicate']);
    const undated = claimSummary([], [], EMPTY_PROFILE, '2025-10-01', '2025-10-31', 6, [check('a', 661.95, 11), check('b', 1985.86, 31)]);
    expect(undated.stubs.map(u => u.status)).toEqual(['counted', 'duplicate']);
  });

  it('knows another check for the same days is not one already kept', () => {
    const kept = [check('a', 661.95, 11, '2025-10-08')];
    expect(sameStub(kept, { employer: 'Hughston Engineering, Inc.', start: '2025-10-06', end: '2025-10-12', paidOn: '2025-10-16' })).toBeUndefined();
    expect(sameStub(kept, { employer: 'Hughston Engineering, Inc.', start: '2025-10-06', end: '2025-10-12', paidOn: '2025-10-08' })?.id).toBe('a');
    expect(sameStub(kept, { employer: 'Hughston Engineering, Inc.', start: '2025-10-06', end: '2025-10-12' })?.id).toBe('a');
  });

  it('adds a second check to the calendar shifts the first already pays', () => {
    const shift = job('s', '2025-10-08', 'Hughston Engineering, Inc.', { hourlyRate: 55.72 });
    const s = claimSummary([shift], [], EMPTY_PROFILE, '2025-10-01', '2025-10-31', 6, [check('a', 661.95, 11, '2025-10-08'), check('b', 1985.86, 31, '2025-10-16')]);
    expect(s.stubs.map(u => [u.status, u.usesPay])).toEqual([['calendar', true], ['calendar', true]]);
    expect(s.gross).toBe(2647.81);
  });
});

describe('a stub kept between visits', () => {
  const base = { id: 's1', employer: 'Hughston', start: '2026-05-18', end: '2026-05-24', hours: 11, gross: 601.78, createdAt: 'x' };

  it('keeps its photo, as a stored reference', () => {
    expect(cleanStubs([{ ...base, photo: 'storage:user/claim-0-1.jpg' }])[0].photo).toBe('storage:user/claim-0-1.jpg');
  });

  it('keeps no image itself, or anything else in its place', () => {
    expect(cleanStubs([{ ...base, photo: 'data:image/jpeg;base64,AAAA' }])[0].photo).toBeUndefined();
    expect(cleanStubs([{ ...base, photo: 42 }])[0].photo).toBeUndefined();
  });

  it('keeps the note written on it', () => {
    expect(cleanStubs([{ ...base, note: '  check 1042  ' }])[0].note).toBe('check 1042');
    expect(cleanStubs([{ ...base, note: '   ' }])[0].note).toBeUndefined();
  });
});

describe('saying where new stubs went', () => {
  const stub = (id: string, employer: string): ClaimStub => ({ id, employer, start: '2026-10-05', end: '2026-10-11', hours: 8, gross: 400, createdAt: 'x' });
  const use = (s: ClaimStub, employer: string): StubUse => ({ stub: s, employer, status: 'counted', used: true, shifts: 0, estimate: 0 });

  it('names the employer one went under, as the claim calls it', () => {
    const a = stub('a', 'BLACKPOINT PRODUCTION');
    expect(stubsAddedText([a], [use(a, 'BLACKPOINT PRODUCTION INC.')])).toBe('Pay stub added to BLACKPOINT PRODUCTION INC.');
  });

  it('counts several under one employer', () => {
    const a = stub('a', 'Odeum'), b = stub('b', 'Odeum');
    expect(stubsAddedText([a, b], [use(a, 'Odeum'), use(b, 'Odeum')])).toBe('2 pay stubs added to Odeum');
  });

  it('lists each employer when they differ', () => {
    const a = stub('a', 'Odeum'), b = stub('b', 'Freeman'), c = stub('c', 'Odeum');
    expect(stubsAddedText([a, b, c], [use(a, 'Odeum'), use(b, 'Freeman'), use(c, 'Odeum')])).toBe('3 pay stubs added: 2 to Odeum, 1 to Freeman');
  });

  it("says when one is outside the claim's dates", () => {
    const a = stub('a', 'Odeum'), b = stub('b', 'Freeman');
    expect(stubsAddedText([a, b], [use(a, 'Odeum')])).toBe("2 pay stubs added: 1 to Odeum. 1 is outside the claim's dates, so not under an employer here.");
    expect(stubsAddedText([b], [])).toBe("Pay stub added. It is outside the claim's dates, so not under an employer here.");
  });

  it('has nothing to say for nothing', () => {
    expect(stubsAddedText([], [])).toBe('Nothing new to add');
  });
});

describe('shifts left off the claim', () => {
  it('keeps each shift id once, and nothing else', () => {
    expect(cleanLeftOut(['a', 'b', 'a', '', 42, null, ' c '])).toEqual(['a', 'b', 'c']);
    expect(cleanLeftOut(undefined)).toEqual([]);
    expect(cleanLeftOut('a')).toEqual([]);
  });
});

describe('a stub for one day, its pay period two weeks long', () => {
  // Philadelphia Theatre Company: Jul 20 - Aug 2, 8 h, $198, paid Jul 30, no days listed, nothing on the calendar.
  const one: ClaimStub = { id: 'pt', employer: 'Philadelphia Theatre Company', start: '2026-07-20', end: '2026-08-02', hours: 8, gross: 198, paidOn: '2026-07-30', createdAt: 'x' };
  const weeksOf = (s: ReturnType<typeof claimSummary>) => s.weeks.filter(w => w.lines.length).map(w => `${w.weekEnding} ${w.lines.map(l => `${l.hours}h $${l.gross}`).join(',')}`);

  it('counts whole in one week, not spread over fourteen days', () => {
    const s = claimSummary([], [], EMPTY_PROFILE, '2026-07-01', '2026-08-31', 6, [one]);
    // Worked by the pay date: Jul 20-25 is 6 of those days, Jul 26-30 is 5.
    expect(weeksOf(s)).toEqual(['2026-07-25 8h $198']);
    expect(s.stubs[0].placedBy).toBe('oneDay');
  });

  it('goes in the week you pick', () => {
    const s = claimSummary([], [], EMPTY_PROFILE, '2026-07-01', '2026-08-31', 6, [{ ...one, week: '2026-07-28' }]);
    expect(weeksOf(s)).toEqual(['2026-08-01 8h $198']);
  });

  it('still spreads a bulk stub with many days of hours', () => {
    const s = claimSummary([], [], EMPTY_PROFILE, '2026-07-01', '2026-08-31', 6, [{ ...one, hours: 60, gross: 1500 }]);
    expect(weeksOf(s).length).toBe(3);
  });
});

describe("a pay stub on a calendar shift, onto the claim", () => {
  // The real Black Point stub: Sep 14–20, $925.83, 12 h, every hour listed
  // under Sun Sep 20 for work on Sat Sep 19.
  const bp = { client: 'BLACKPOINT PRODUCTION INC.', payrollCompany: 'BLACKPOINT PRODUCTION INC.', name: 'STANFORD-BRANDI CARLILE', jobNumber: '2026-2917' };
  const stub = {
    employer: 'BLACK POINT PRODUCTIONS', payPeriodStart: '2026-09-14', payPeriodEnd: '2026-09-20', totalHours: 12, grossPay: 925.83, hourlyRate: 57.39,
    hoursBreakdown: [{ date: '2026-09-20', type: 'ST' as const, hours: 8 }, { date: '2026-09-20', type: 'OT' as const, hours: 4 }],
  };
  const am = job('am', '2026-09-19', bp.client, { ...bp, startTime: '9:00 AM', endTime: '2:00 PM', hoursWorked: 5 });
  const pm = job('pm', '2026-09-19', bp.client, { ...bp, startTime: '6:30 PM', endTime: '1:00 AM', hoursWorked: 6.5, stubParsed: stub, payStub: 'data:image/png;base64,xx' });

  it('is offered under the shift\'s employer, paying the shifts the calendar matches it to', () => {
    const [off, ...rest] = shiftStubsOffClaim([am, pm], [], [], '2025-07-01', '2026-09-30');
    expect(rest).toEqual([]);
    expect(off.jobId).toBe('pm');
    // It also says which shift it came from, so taking it off the claim keeps it off.
    expect(off.stub).toEqual({ employer: 'BLACKPOINT PRODUCTION INC.', start: '2026-09-14', end: '2026-09-20', hours: 12, gross: 925.83, fromShift: 'pm', shiftIds: ['am', 'pm'], rate: 57.39 });
  });

  it('leaves out days that aren\'t days the shifts were worked, so the pay stays in their week', () => {
    const [off] = shiftStubsOffClaim([am, pm], [], [], '2025-07-01', '2026-09-30');
    expect(off.stub.days).toBeUndefined();
    const s = claimSummary([am, pm], [], EMPTY_PROFILE, '2026-09-13', '2026-09-26', 6, [{ ...off.stub, id: 'x', createdAt: 'x' }]);
    expect(s.weeks.find(w => w.weekEnding === '2026-09-19')?.gross).toBeCloseTo(925.83, 2);
    expect(s.weeks.find(w => w.weekEnding === '2026-09-26')?.gross).toBe(0);
  });

  it('keeps the days when they are the days worked', () => {
    const byDay = job('d', '2026-09-19', bp.client, { ...bp, stubParsed: { ...stub, hoursBreakdown: [{ date: '2026-09-19', type: 'ST', hours: 8 }] } });
    expect(shiftStubsOffClaim([byDay], [], [], '2025-07-01', '2026-09-30')[0].stub.days).toEqual([{ date: '2026-09-19', hours: 8 }]);
  });

  it('is not offered when the claim has it already, under any name', () => {
    const onClaim: ClaimStub = { id: 'c', employer: 'BLACKPOINT PRODUCTION INC.', start: '2026-09-14', end: '2026-09-20', hours: 12, gross: 925.83, createdAt: 'x' };
    expect(shiftStubsOffClaim([am, pm], [], [onClaim], '2025-07-01', '2026-09-30')).toEqual([]);
  });

  it('is one stub when it is on two shifts', () => {
    const both = [{ ...am, stubParsed: stub }, pm];
    expect(shiftStubsOffClaim(both, [], [], '2025-07-01', '2026-09-30')).toHaveLength(1);
  });

  it('is not offered outside the claim\'s dates, without a pay period or gross, or on a cancelled shift', () => {
    expect(shiftStubsOffClaim([am, pm], [], [], '2026-10-01', '2026-12-31')).toEqual([]);
    const bare = job('b', '2026-02-21', 'METRO MEDIA', { stubParsed: { employer: 'UNION PAYROLL 01 PAYROLL' } });
    const typed = job('t', '2026-09-19', bp.client, { stubParsed: { ...stub, payPeriodStart: 'Sep 14' } });
    const off = job('o', '2026-09-19', bp.client, { status: 'cancelled', stubParsed: stub });
    expect(shiftStubsOffClaim([bare, typed, off], [], [], '2025-07-01', '2026-09-30')).toEqual([]);
  });

});

describe('a shift with no rate counts its payment: the gross when known, else the take-home marked NET', () => {
  // As it really was: Bristol Riverside, Jun 28, 1:30-7:30, no rate, with a
  // $241.64 payment linked. A payment's amount is the take-home: never taken
  // as gross, but counted as NET rather than $0 (owner, 2026-12-02: "not the
  // net one i have added, why?").
  const bristol = job('br', '2026-06-28', 'Bristol Riverside Theatre', { hourlyRate: undefined, hoursWorked: undefined, startTime: '01:30 PM', endTime: '07:30 PM' });
  const net = { id: 'c', jobId: 'br', client: 'BRISTOL RIVERSIDE THEATER COMPANY, INC.', description: 'Regular Pay', amount: 241.64, date: '2026-07-02', status: 'paid' as const, createdAt: 'x' } as Income;
  const withGross = (gross: number) => ({ ...net, matchProof: { kind: 'stub' as const, at: 'x', read: { amount: 241.64, gross } } }) as Income;
  const run = (jobs: Job[], income: Income[]) => claimSummary(jobs, [], EMPTY_PROFILE, '2026-06-01', '2026-07-31', 6, [], {}, false, income);
  const week = (s: ReturnType<typeof run>, end: string) => s.weeks.find(w => w.weekEnding === end)!;

  it('never takes the take-home as gross: it counts, marked NET', () => {
    expect(week(run([bristol], [net]), '2026-07-04').lines[0]).toMatchObject({ gross: 241.64, fromNet: true });
    expect(knownGross(net)).toBeUndefined();
  });

  it('counts the gross read off its stub, marked', () => {
    const line = week(run([bristol], [withGross(300)]), '2026-07-04').lines[0];
    expect(line).toMatchObject({ employer: 'Bristol Riverside Theatre', hours: 6, gross: 300, fromCheck: true });
  });

  it('counts a gross typed in as gross, not a net typed in', () => {
    const typed = (as: 'gross' | 'net') => ({ ...net, matchProof: { kind: 'manual' as const, at: 'x', typed: { as, gross: as === 'gross' ? 280 : undefined } } }) as Income;
    expect(week(run([bristol], [typed('gross')]), '2026-07-04').gross).toBe(280);
    expect(week(run([bristol], [typed('net')]), '2026-07-04').lines[0]).toMatchObject({ gross: 241.64, fromNet: true });
  });

  it('shares a known gross over the unrated days it paid, by hours', () => {
    const sat = job('sat', '2026-06-27', 'Bristol Riverside Theatre', { hourlyRate: undefined, hoursWorked: 12 });
    const s = run([sat, bristol], [withGross(360)]);
    expect(week(s, '2026-06-27').gross).toBeCloseTo(240, 2);
    expect(week(s, '2026-07-04').gross).toBeCloseTo(120, 2);
  });

  it('a stub beats the estimate on a rated shift too, and unpaid, unlinked, savings-plan or nonsense payments count nothing', () => {
    const rated = { ...bristol, hourlyRate: 50 };
    expect(week(run([rated], [net]), '2026-07-04').lines[0]).toMatchObject({ gross: 300 });
    expect(week(run([rated], [withGross(999)]), '2026-07-04').lines[0]).toMatchObject({ gross: 999, fromCheck: true });
    const g = withGross(300);
    // A gross read as nonsense: what came in still counts, as NET.
    expect(week(run([bristol], [withGross(NaN)]), '2026-07-04').lines[0]).toMatchObject({ gross: 241.64, fromNet: true });
    for (const bad of [{ ...g, status: 'pending' as const }, { ...g, jobId: undefined }, { ...g, description: 'Supplemental Savings Plan' }, { ...g, jobId: 'gone' }]) {
      expect(week(run([bristol], [bad as Income]), '2026-07-04').gross).toBe(0);
    }
  });

  it('copes with messy stored shifts beside it', () => {
    const messy = [bristol, job('bad', 'Nov 5', 'Bristol Riverside Theatre', { hourlyRate: undefined }), job('blank', '', 'Bristol Riverside Theatre', { hourlyRate: undefined })];
    expect(week(run(messy, [withGross(300)]), '2026-07-04').lines[0].gross).toBeGreaterThan(0);
  });
});

describe('gross and take-home are kept apart on stubs', () => {
  it('turns a pair read the wrong way round back', () => {
    expect(settleGrossNet(700, 900)).toEqual({ gross: 900, net: 700 });
    expect(settleGrossNet(900, 700)).toEqual({ gross: 900, net: 700 });
    expect(settleGrossNet(900)).toEqual({ gross: 900 });
    expect(settleGrossNet(NaN, NaN)).toEqual({ gross: 0 });
  });

  it('doubts a gross that is the take-home, or under the hours at the rate (Yerba Buena: 16 h at $51.79 saved as $818.67)', () => {
    expect(grossDoubt({ gross: 818.67, hours: 16, rate: 51.79 })).toMatch(/\$828\.64/);
    expect(grossDoubt({ gross: 600, net: 600, hours: 10 })).toMatch(/same as its take-home/);
    expect(grossDoubt({ gross: 900, net: 700, hours: 16, rate: 51.79 })).toBeUndefined();
    expect(grossDoubt({ gross: 0, hours: 0 })).toBeUndefined();
  });

  it('keeps a stored net apart, and a shift stub brings its net and its shift along', () => {
    const [s] = cleanStubs([{ id: 's', employer: 'YBCA', start: '2026-09-07', end: '2026-09-20', hours: 16, gross: 828.64, net: 'x', fromShift: 'j1', createdAt: '' }]);
    expect(s.net).toBeUndefined();
    expect(s.fromShift).toBe('j1');
    const j = job('j1', '2026-09-10', 'YBCA', { stubParsed: { payPeriodStart: '2026-09-07', payPeriodEnd: '2026-09-20', grossPay: 828.64, netPay: 640.12, totalHours: 16 } as Job['stubParsed'] });
    const [off] = shiftStubsOffClaim([j], [], [], '2026-09-01', '2026-09-30');
    expect(off.stub).toMatchObject({ gross: 828.64, net: 640.12, fromShift: 'j1' });
  });
});

describe('a stub from the payroll company pays the shifts under a linked name (OAR)', () => {
  // As stored: OAR's two calls on Aug 12, 2026 under "LIVE NATION / MASONIC",
  // linked into "LIVE NATION"; the stub "Live Nation Worldwide, Inc", saved
  // twice, once as "…, Inc.". It was counted on top of the shifts, twice.
  const oar = (id: string, start: string, end: string, h: number) =>
    job(id, '2026-08-12', 'LIVE NATION / MASONIC', { name: 'OAR', jobNumber: '2026-2626', startTime: start, endTime: end, hourlyRate: 41.6, hoursWorked: h });
  const jobs = [oar('oar1', '09:00 AM', '2p', 5), oar('oar2', '10:30 PM', '3:00 AM', 4.5), job('eoi', '2026-05-27', 'LIVE NATION', { hourlyRate: 55.72 })];
  const stub = (id: string, employer: string, hours: number) => ({ id, employer, start: '2026-08-09', end: '2026-08-15', hours, gross: 561.6, createdAt: 'x' });
  const info = { 'live nation / masonic': { linkTo: 'LIVE NATION' } };
  const run = (stubs: ReturnType<typeof stub>[]) => claimSummary(jobs, [], EMPTY_PROFILE, '2026-08-01', '2026-08-31', 6, stubs, info);

  it('counts the stub in place of the shifts, once', () => {
    const s = run([stub('a', 'Live Nation Worldwide, Inc', 9.5), stub('b', 'Live Nation Worldwide, Inc.', 10.5)]);
    const week = s.weeks.find(w => w.weekEnding === '2026-08-15')!;
    expect(week.gross).toBeCloseTo(561.6, 2);
    expect(week.lines.map(l => l.employer)).toEqual(['LIVE NATION']);
    expect(s.gross).toBeCloseTo(561.6, 2);
  });

  it('knows a stub spelled "Inc." is a copy of one spelled "Inc"', () => {
    expect(sameStub([stub('a', 'Live Nation Worldwide, Inc', 9.5)], stub('b', 'Live Nation Worldwide, Inc.', 10.5))?.id).toBe('a');
    expect(sameStub([stub('a', 'Live Nation Worldwide, Inc', 9.5)], stub('b', 'GSW Arena LLC', 9.5))).toBeUndefined();
  });

  it('keeps two copies of a stub for work not on the calendar to one', () => {
    const s = claimSummary([], [], EMPTY_PROFILE, '2026-08-01', '2026-08-31', 6, [stub('a', 'Acme Rigging, Inc', 8), stub('b', 'ACME RIGGING INC.', 8)]);
    expect(s.gross).toBeCloseTo(561.6, 2);
  });
});

describe('a stub gross that is really the take-home is not believed (Yerba Buena, Sep 2026)', () => {
  // As stored: two 8-to-5 days at $57.39 with an hour's lunch, a stub saved as
  // $818.67 for 16 h at $51.79, and a payment of $818.67 on its pay date.
  const yb = (id: string, date: string) => job(id, date, 'YBCA YERBA BUENA CENTER FOR THE ARTS', { startTime: '08:00 AM', endTime: '05:00 PM', hoursWorked: 9, mealDuration: 60, hourlyRate: 57.39 });
  const jobs = [yb('d1', '2026-09-10'), yb('d2', '2026-09-11')];
  const stub = { id: 'yb', employer: 'Yerba Buena Center for the Arts', start: '2026-09-07', end: '2026-09-20', hours: 16, gross: 818.67, rate: 51.79, paidOn: '2026-09-25', createdAt: 'x' };
  const paid = { id: 'p', jobId: 'd2', client: 'YERBA BUENA CTR', description: 'Earnings Statement for 09/25/2026', amount: 818.67, date: '2026-09-25', status: 'paid' as const, createdAt: 'x' } as Income;
  const run = (s: typeof stub, income: Income[] = []) => claimSummary(jobs, [], EMPTY_PROFILE, '2026-09-01', '2026-09-30', 6, [s], {}, false, income);

  it('counts the calendar estimate, and says why', () => {
    const s = run(stub, [paid]);
    expect(s.gross).toBeCloseTo(918.24, 2);
    expect(s.stubs[0].usesPay).toBeFalsy();
    expect(s.stubs[0].doubt).toMatch(/828.64/);
  });

  it('a gross the same as a payment that came in is the take-home', () => {
    const fine = { ...stub, gross: 818.67, rate: undefined };
    expect(stubGrossDoubt(fine, [paid])).toMatch(/take-home/);
    expect(stubGrossDoubt(fine, [{ ...paid, date: '2026-12-25' }])).toBeUndefined();
    expect(stubGrossDoubt(fine, [{ ...paid, status: 'pending' as const }])).toBeUndefined();
    expect(stubGrossDoubt(fine, [{ ...paid, date: 'Nov 5' }])).toBeUndefined();
  });

  it('believes a real gross', () => {
    const real = { ...stub, gross: 918.24 };
    const s = run(real, [paid]);
    expect(s.stubs[0].usesPay).toBe(true);
    expect(s.stubs[0].doubt).toBeUndefined();
    expect(s.gross).toBeCloseTo(918.24, 2);
  });
});

describe('the pay stub reigns over the estimate and the deposit, counted once (Yerba Buena, Sep 2026)', () => {
  // As it really is: two 8 AM to 5 PM days at $57.39, an hour's lunch off,
  // and the Sep 25 check: $818.67 landed, $991.68 gross on its stub.
  const base = { client: 'YBCA YERBA BUENA CENTER FOR THE ARTS', hourlyRate: 57.39, startTime: '08:00 AM', endTime: '05:00 PM', hoursWorked: 9, mealDuration: 60 as const, mealOnClock: false };
  const d1 = job('yb1', '2026-09-10', base.client, base);
  const d2 = job('yb2', '2026-09-11', base.client, base);
  const deposit = { id: 'dep', jobId: 'yb1', client: 'YERBA BUENA CTR', description: 'Direct deposit', amount: 818.67, date: '2026-09-25', status: 'paid' as const, createdAt: 'x' } as Income;
  const stubPay = { ...deposit, id: 'stub', description: 'Payroll Net Check', proofRef: 'p.jpg', matchProof: { kind: 'stub' as const, at: 'x', read: { amount: 818.67, gross: 991.68 } } } as Income;
  const run = (income: Income[], stubs: ClaimStub[] = []) => claimSummary([d1, d2], [], EMPTY_PROFILE, '2026-09-01', '2026-09-30', 6, stubs, {}, false, income);
  const sep12 = (s: ReturnType<typeof run>) => s.weeks.find(w => w.weekEnding === '2026-09-12')!;

  it('only a deposit: the estimate, never the take-home', () => {
    expect(sep12(run([deposit])).gross).toBeCloseTo(918.24, 2);
    expect(sep12(run([deposit])).lines[0].fromCheck).toBeUndefined();
  });

  it('a stub: its gross, before dues, in place of the estimate', () => {
    const line = sep12(run([stubPay])).lines[0];
    expect(line.gross).toBeCloseTo(991.68, 2);
    expect(line.fromCheck).toBe(true);
  });

  it('the deposit and the stub for the same pay count once', () => {
    expect(sep12(run([deposit, stubPay])).gross).toBeCloseTo(991.68, 2);
    expect(run([deposit, stubPay]).gross).toBeCloseTo(991.68, 2);
  });

  it('a stub on the claim too still counts once', () => {
    const onClaim: ClaimStub = { id: 'c', employer: 'Yerba Buena Center for the Arts', start: '2026-09-07', end: '2026-09-20', hours: 16, gross: 991.68, rate: 57.39, paidOn: '2026-09-25', createdAt: 'x' };
    const s = run([deposit, stubPay], [onClaim]);
    expect(s.gross).toBeCloseTo(991.68, 2);
  });

  it("a claim stub holding the take-home isn't believed: the check's stub counts", () => {
    const misread: ClaimStub = { id: 'c', employer: 'Yerba Buena Center for the Arts', start: '2026-09-07', end: '2026-09-20', hours: 16, gross: 818.67, rate: 51.79, paidOn: '2026-09-25', createdAt: 'x' };
    expect(run([stubPay], [misread]).gross).toBeCloseTo(991.68, 2);
  });

  it('8% vacation paid in the check is in the estimated gross, as on the stub', () => {
    const ybca = { id: 'e', name: base.client, vacationPercent: 8, createdAt: 'x' } as Employer;
    const s = claimSummary([d1, d2], [ybca], EMPTY_PROFILE, '2026-09-01', '2026-09-30', 6, [], {}, false, [deposit]);
    // 16 h x $57.39 = $918.24, + 8% = $991.70: the stub's $991.68 rounds the rate first.
    expect(s.gross).toBeCloseTo(991.7, 2);
  });

  it('a gross read under what landed is a misread, not a gross', () => {
    const low = { ...stubPay, matchProof: { kind: 'stub' as const, at: 'x', read: { amount: 818.67, gross: 518.67 } } } as Income;
    expect(knownGross(low)).toBeUndefined();
    expect(sep12(run([low])).gross).toBeCloseTo(918.24, 2);
  });
});

describe('Bristol Riverside, Jun 2026: a stub read a little off, a shift with no rate', () => {
  // Real records: Jun 27 at $23.02 for 6.5 h; Jun 28, 6 h with no rate yet.
  // The stub: $287.75 gross, $241.69 take-home, read as 12.75 h at $23
  // (12.5 h at $23.02 is $287.75).
  const payer = { locals: [{ local: '8', unionDuesPercent: 4 }] };
  const shifts = [
    job('a', '2026-06-27', 'Bristol Riverside Theatre', { startTime: '01:30 PM', endTime: '08:00 PM', hourlyRate: 23.02, hoursWorked: 6.5, local: 'ia8' }),
    job('b', '2026-06-28', 'Bristol Riverside Theatre', { startTime: '01:30 PM', endTime: '07:30 PM', hourlyRate: undefined, hoursWorked: undefined, local: 'ia8' }),
  ];
  const income = [{ id: 'p', jobId: 'b', client: 'BRISTOL RIVERSIDE THEATER COMPANY, INC.', description: 'Regular Pay', amount: 241.64, date: '2026-07-02', status: 'paid', proofRef: 'storage:x.jpg', createdAt: 'x', matchProof: { kind: 'stub', read: { date: '2026-07-02', amount: 241.64 } } }] as unknown as Income[];
  const stub: ClaimStub = { id: 's', employer: 'Bristol Riverside Theater Company, Inc.', start: '2026-06-22', end: '2026-06-28', hours: 12.75, gross: 287.75, net: 241.69, rate: 23, paidOn: '2026-07-02', fromPayment: 'p' } as ClaimStub;
  const run = (info = {}) => claimSummary(shifts, [], payer as never, '2026-06-01', '2026-07-31', 6, [stub], info, false, income);

  it("doesn't doubt a gross with a smaller take-home beside it", () => {
    expect(grossDoubt({ gross: 287.75, net: 241.69, hours: 12.75, rate: 23 })).toBeUndefined();
    // No take-home to go by: still asked about.
    expect(grossDoubt({ gross: 287.75, hours: 12.75, rate: 23 })).toMatch(/\$293\.25/);
  });

  it("counts the stub's gross, linked or not, shared by hours over both days", () => {
    for (const info of [{}, { 'bristol riverside theatre': { linkTo: 'Bristol Riverside Theater Company, Inc.' } }]) {
      const s = run(info);
      expect(s.gross).toBeCloseTo(287.75, 2);
      expect(s.employers).toHaveLength(1);
      const byWeek = Object.fromEntries(s.weeks.filter(w => w.hours > 0).map(w => [w.weekEnding, w.gross]));
      expect(byWeek['2026-07-04']).toBeGreaterThan(130);
      expect(byWeek['2026-06-27'] + byWeek['2026-07-04']).toBeCloseTo(287.75, 2);
    }
  });
});

describe('Elliott Lewis, Apr 2026: a shift with no rate and no stub, a deposit typed in', () => {
  const payer = { locals: [{ local: '8', unionDuesPercent: 4 }] };
  const unrated = job('a', '2026-04-30', 'Elliott Lewis', { hourlyRate: undefined, hoursWorked: 10, startTime: '8:00 AM', endTime: '6:00 PM' });
  const rated = job('b', '2026-09-28', 'Elliott Lewis', { hourlyRate: 50, hoursWorked: 4, startTime: '8:00 AM', endTime: '12:00 PM' });
  const deposit = (jobId: string, amount: number, extra: Partial<Income> = {}) => ({ id: 'p' + jobId, jobId, client: 'Elliott Lewis', description: 'Added by hand', amount, date: '2026-05-07', status: 'paid', createdAt: 'x', enteredByHand: true, matchProof: { kind: 'manual' }, ...extra }) as unknown as Income;
  const run = (income: Income[], jobs = [unrated, rated]) => claimSummary(jobs, [], payer as never, '2026-04-01', '2026-09-30', 6, [], {}, false, income);

  it('counts what came in, marked as take-home', () => {
    const s = run([deposit('a', 445.3)]);
    const line = s.weeks.find(w => w.weekEnding === '2026-05-02')!.lines[0];
    expect(line).toMatchObject({ gross: 445.3, hours: 10, fromNet: true });
    expect(s.gross).toBeCloseTo(645.3, 2);
  });

  it("keeps a rated shift's estimate when its estimate takes nothing out (no taxes set up)", () => {
    const s = run([deposit('b', 150, { date: '2026-10-05' })]);
    const line = s.weeks.find(w => w.weekEnding === '2026-10-03')!.lines[0];
    expect(line.gross).toBe(200);
    expect(line.fromNet).toBeUndefined();
  });

  it("uses a stub's gross over what came in", () => {
    const s = run([deposit('a', 445.3, { matchProof: { kind: 'stub', read: { amount: 445.3, gross: 520 } } } as Partial<Income>)]);
    const line = s.weeks.find(w => w.weekEnding === '2026-05-02')!.lines[0];
    expect(line).toMatchObject({ gross: 520, fromCheck: true });
    expect(line.fromNet).toBeUndefined();
  });

  it('leaves a pending payment out', () => {
    const s = run([deposit('a', 445.3, { status: 'pending' })]);
    expect(s.weeks.find(w => w.weekEnding === '2026-05-02')!.lines[0].gross).toBe(0);
  });
});

describe('real money replaces the estimate on the claim, and what is still estimate is counted (owner, 2026-12-03)', () => {
  // 8 h x $50 = $400 gross; 20% out, so $320 estimated take-home.
  const odeum = { id: 'e', name: 'Odeum', estimatedTaxPercent: 20, createdAt: 'x' } as Employer;
  const a = job('a', '2026-10-05', 'Odeum');
  const b = job('b', '2026-10-06', 'Odeum');
  const pay = (jobId: string, amount: number, extra: Partial<Income> = {}) => ({ id: 'p' + jobId + amount, jobId, client: 'Odeum', description: 'Deposit', amount, date: '2026-10-12', status: 'paid', createdAt: 'x', matchProof: { kind: 'deposit', at: 'x' }, ...extra }) as unknown as Income;
  const run = (income: Income[], jobs = [a], employers = [odeum]) => claimSummary(jobs, employers, EMPTY_PROFILE, '2026-10-04', '2026-10-10', 6, [], {}, false, income);
  const line = (s: ReturnType<typeof run>) => s.weeks[0].lines[0];

  it('a deposit with no stub sets the gross, worked back from what landed', () => {
    const s = run([pay('a', 350)]);
    // $350 x 400/320 = $437.50.
    expect(line(s)).toMatchObject({ gross: 437.5, fromDeposit: true });
    expect(line(s).estimated).toBeUndefined();
    expect(line(s).fromNet).toBeUndefined();
    expect(s.estimated).toBe(0);
    expect(s.employers[0].estimated).toBe(0);
  });

  it('an unpaid shift is the estimate, and says so', () => {
    const s = run([]);
    expect(line(s)).toMatchObject({ gross: 400, estimated: 400 });
    expect(s.estimated).toBe(400);
    expect(s.employers[0].estimated).toBe(400);
  });

  it('counts how much is still estimate when only some shifts are paid', () => {
    const s = run([pay('a', 320)], [a, b]);
    expect(s.gross).toBe(800);
    expect(line(s)).toMatchObject({ gross: 800, estimated: 400, fromDeposit: true });
    expect(s.estimated).toBe(400);
  });

  it('a stub still beats the deposit', () => {
    const s = run([pay('a', 350, { matchProof: { kind: 'stub', at: 'x', read: { amount: 350, gross: 450 } } } as Partial<Income>)]);
    expect(line(s)).toMatchObject({ gross: 450, fromCheck: true });
    expect(line(s).fromDeposit).toBeUndefined();
    expect(s.estimated).toBe(0);
  });

  it('a part payment, a "Mark paid" tap, a pending or nonsense amount keep the estimate', () => {
    for (const p of [pay('a', 200), pay('a', 320, { matchProof: { kind: 'marked', at: 'x' } } as Partial<Income>), pay('a', 320, { status: 'pending' } as Partial<Income>), pay('a', NaN), pay('a', 'abc' as unknown as number)]) {
      const s = run([p]);
      expect(line(s)).toMatchObject({ gross: 400, estimated: 400 });
      expect(line(s).fromDeposit).toBeUndefined();
    }
  });

  it('a 1099 job takes nothing out: its deposit is its gross', () => {
    const gig = { id: 'e', name: 'Odeum', workerStatus: '1099', createdAt: 'x' } as Employer;
    const s = run([pay('a', 380)], [a], [gig]);
    expect(line(s)).toMatchObject({ gross: 380, fromDeposit: true });
  });

  it('one deposit for two shifts is shared as their estimates are', () => {
    const long = job('b', '2026-10-06', 'Odeum', { hoursWorked: 4, endTime: '12:00 PM' });
    const s = run([pay('a', 480, { jobIds: ['a', 'b'] } as Partial<Income>)], [a, long]);
    // $480 x 600/480 = $600 over $400 + $200 estimated.
    expect(s.gross).toBeCloseTo(600, 2);
    expect(s.estimated).toBe(0);
  });
});

describe('stubsSavedTwice: one paycheck under two names', () => {
  // As saved, Jan-Feb 2026.
  const st = (id: string, employer: string, start: string, end: string, gross: number, hours = 0) => ({ id, employer, start, end, gross, hours, createdAt: 'x' }) as ClaimStub;
  const real = [
    st('f998', 'COAST TO COAST PRODUCTION SUPPORT', '2026-01-25', '2026-02-07', 1361.92, 20),
    st('353a', 'Cast & Crew Productions', '2026-01-25', '2026-02-07', 1361.92),
    st('3c22', 'Coast2Coast', '2026-01-27', '2026-01-31', 445.44, 10),
    st('53c4', 'COAST TO COAST PRODUCTION SUPPORT', '2026-02-01', '2026-02-14', 742.86, 11),
    st('7023', 'Cast & Crew Productions', '2026-02-01', '2026-02-14', 742.86),
    st('fc3b', 'Coast2Coast', '2026-02-03', '2026-02-09', 381.2, 6),
  ];
  it('finds the two Cast & Crew / Coast to Coast pairs, and nothing else', () => {
    expect(stubsSavedTwice(real).map(([a, b]) => [a.id, b.id])).toEqual([['f998', '353a'], ['53c4', '7023']]);
  });
  it("leaves alone the same employer's copy, different pay, other dates, and bad stored stubs", () => {
    expect(stubsSavedTwice([st('a', 'GSW Arena LLC', '2026-03-08', '2026-03-14', 500), st('b', 'GSW ARENA LLC', '2026-03-08', '2026-03-14', 500)])).toEqual([]);
    expect(stubsSavedTwice([st('a', 'A', '2026-03-08', '2026-03-14', 500), st('b', 'B', '2026-03-08', '2026-03-14', 500.01)])).toEqual([]);
    expect(stubsSavedTwice([st('a', 'A', '2026-03-08', '2026-03-14', 500), st('b', 'B', '2026-03-15', '2026-03-21', 500)])).toEqual([]);
    expect(stubsSavedTwice([st('a', 'A', 'Nov 5', '2026-03-14', 500), st('b', 'B', '2026-03-08', '2026-03-14', 500), { ...st('c', 'C', '2026-03-08', '2026-03-14', 0) }, { id: 'd', start: '2026-03-08', end: '2026-03-14', gross: 500 } as ClaimStub])).toEqual([]);
  });
});

describe('payroll names: one employer, paid under other official names', () => {
  // Theatrical Resources: its stubs say controlling employer Theatrical
  // Resources, payroll employer Cast & Crew Production Services.
  const tr = [job('tr1', '2026-01-31', 'THEATRICAL RESOURCES', { hourlyRate: 57.32, hoursWorked: 11 }), job('tr2', '2026-02-01', 'THEATRICAL RESOURCES', { hourlyRate: 57.32, hoursWorked: 11 })];
  const cc = { id: '353a', employer: 'Cast & Crew Productions', start: '2026-01-25', end: '2026-02-07', gross: 1361.92, hours: 0, createdAt: 'x' } as ClaimStub;
  const run = (info: Record<string, unknown>) => claimSummary(tr, [], EMPTY_PROFILE, '2026-01-01', '2026-02-28', 6, [cc], cleanClaimEmployers(info), false, []);

  it('keeps them as text, trimmed, each once, at most 10', () => {
    expect(cleanPayrollNames([' Cast & Crew  Production Services ', 'cast & crew production services', '', 5, null, 'Entertainment Partners'])).toEqual(['Cast & Crew Production Services', 'Entertainment Partners']);
    expect(cleanPayrollNames('Cast & Crew')).toBeUndefined();
    expect(cleanPayrollNames([])).toBeUndefined();
    expect(cleanPayrollNames(Array.from({ length: 15 }, (_, i) => 'P' + i))).toHaveLength(10);
    expect(cleanClaimEmployers({ 'theatrical resources': { payrollNames: ['Cast & Crew Production Services'] } })['theatrical resources'].payrollNames).toEqual(['Cast & Crew Production Services']);
  });

  it('counts a stub under a payroll name with its employer', () => {
    expect(run({}).employers.map(e => e.name).sort()).toEqual(['Cast & Crew Productions', 'THEATRICAL RESOURCES']);
    const s = run({ 'theatrical resources': { payrollNames: ['Cast & Crew Production Services'] } });
    expect(s.employers.map(e => e.name)).toEqual(['THEATRICAL RESOURCES']);
    expect(s.stubs[0]).toMatchObject({ employer: 'THEATRICAL RESOURCES', usesPay: true });
    expect(s.gross).toBeCloseTo(1361.92, 2);
  });

  it('leaves a payroll name two employers both list where it is', () => {
    const s = run({ 'theatrical resources': { payrollNames: ['Cast & Crew Production Services'] }, 'other show': { payrollNames: ['Cast & Crew Production Services'] } });
    expect(s.employers.map(e => e.name).sort()).toEqual(['Cast & Crew Productions', 'THEATRICAL RESOURCES']);
  });
});

describe('work week, pay week and pay date kept apart (owner, 2026-12-05)', () => {
  const st = (id: string, employer: string, start: string, end: string, gross: number, extra: Partial<ClaimStub> = {}) => ({ id, employer, start, end, gross, hours: 10, createdAt: 'x', ...extra }) as ClaimStub;
  const pay = (id: string, jobId: string, date: string, amount: number, extra: Partial<Income> = {}) =>
    ({ id, jobId, client: 'ODEUM', description: 'Check', amount, date, status: 'paid', createdAt: 'x', matchProof: { kind: 'stub', at: 'x', read: { amount, gross: amount + 100 } }, ...extra }) as Income;
  // Mon Mar 2 and Tue Mar 3 worked (week ending Sat Mar 7), and Tue Mar 10. Two checks: Fri Mar 13
  // and Fri Mar 20. A check pays the oldest work not paid yet, as on the calendar: the 20th's pays Mar 3.
  const jobs = [job('j1', '2026-03-02', 'ODEUM'), job('j2', '2026-03-03', 'ODEUM'), job('j3', '2026-03-10', 'ODEUM')];
  const income = [pay('i1', 'j1', '2026-03-13', 300), pay('i3', 'j3', '2026-03-20', 320)];
  const sumOf = (by: Record<string, { gross: number }> | undefined) => Math.round(Object.values(by ?? {}).reduce((t, v) => t + v.gross, 0) * 100) / 100;

  it("each shift's money keeps the day it was paid; not paid yet has none", () => {
    expect([...shiftPayDates(jobs, income, [], EMPTY_PROFILE)].sort()).toEqual([['j1', '2026-03-13'], ['j2', '2026-03-20']]);
    const s = claimSummary(jobs, [], EMPTY_PROFILE, '2026-03-01', '2026-03-31', 6, [], {}, false, income);
    const line = (we: string) => s.weeks.find(w => w.weekEnding === we)!.lines[0];
    expect(line('2026-03-07').byPayDate).toEqual({ '2026-03-13': { gross: 400, estimated: 0 }, '2026-03-20': { gross: 420, estimated: 0 } });
    expect(sumOf(line('2026-03-07').byPayDate)).toBe(line('2026-03-07').gross);
    expect(payDatesText(line('2026-03-07').byPayDate)).toBe('paid Mar 13, Mar 20, 2026');
    expect(line('2026-03-14').byPayDate).toEqual({ '': { gross: 400, estimated: 400 } });
    expect(payDatesText(line('2026-03-14').byPayDate)).toBe('not paid yet');
    expect(payDatesText({ '2026-03-13': { gross: 400, estimated: 0 }, '': { gross: 400, estimated: 400 } })).toBe('paid Mar 13, 2026 · $400.00 not paid yet');
  });

  it("a Mark paid counts on the day given, until its own project's real pay comes in, whatever else was paid (2026-12-06)", () => {
    const marked = (id: string, jobId: string, client: string, date: string, amount: number) =>
      ({ id, jobId, client, description: 'Marked paid', amount, date, status: 'paid', enteredByHand: true, createdAt: 'x', matchProof: { kind: 'marked', at: 'x', covers: [jobId] } }) as Income;
    const shifts = [job('d1', '2026-12-02', 'MOSCONE'), job('d2', '2026-12-03', 'ODEUM'), job('g1', '2026-11-18', 'GSW'), job('m1', 'Nov 5', 'ODEUM')];
    const money = [
      marked('a', 'd1', 'MOSCONE', '2026-12-06', 550),
      marked('b', 'd2', 'ODEUM', '2026-12-04', 320),
      // A real payment for another project: it used to drop every Mark paid in the ledger.
      { ...pay('v', 'g1', '2026-11-30', 600), client: 'GSW', matchProof: { kind: 'invoice', at: 'x' } } as Income,
      // Messy: a date that isn't one, an amount that isn't one.
      { id: 'junk', jobId: 'm1', client: 'ODEUM', description: 'x', amount: 'abc', date: 'Nov 5', status: 'paid', createdAt: 'x' } as unknown as Income,
    ];
    expect([...shiftPayDates(shifts, money, [], EMPTY_PROFILE)].sort()).toEqual([['d1', '2026-12-06'], ['d2', '2026-12-04'], ['g1', '2026-11-30']]);
    // MOSCONE's real check comes in (the 3rd, for less than the guess): its date counts now.
    const real = { ...pay('r', 'd1', '2026-12-03', 512), client: 'MOSCONE' } as Income;
    expect([...shiftPayDates(shifts, [...money, real], [], EMPTY_PROFILE)].sort()).toEqual([['d1', '2026-12-03'], ['d2', '2026-12-04'], ['g1', '2026-11-30']]);
  });

  it('pay weeks and pay dates: the same money, put together by when it was paid', () => {
    const s = claimSummary(jobs, [], EMPTY_PROFILE, '2026-03-01', '2026-03-31', 6, [], {}, false, income);
    const byWeek = claimPayGroups(s, 'payWeek');
    expect(byWeek.map(g => [g.key, g.gross, g.lines[0].workWeeks, g.lines[0].payDates])).toEqual([
      ['2026-03-14', 400, ['2026-03-07'], ['2026-03-13']],
      ['2026-03-21', 420, ['2026-03-07'], ['2026-03-20']],
      ['', 400, ['2026-03-14'], []],
    ]);
    // Week ending Mar 7's 16 h, shared between its two checks by their gross.
    expect(byWeek[0].hours + byWeek[1].hours).toBeCloseTo(16, 1);
    expect(byWeek.reduce((t, g) => t + g.gross, 0)).toBe(s.gross);
    expect(byWeek[2].estimated).toBe(400);
    expect(claimPayGroups(s, 'payDate').map(g => g.key)).toEqual(['2026-03-13', '2026-03-20', '']);
    // Weeks that end on Sunday: the same Friday pay date is in the week ending the 15th.
    expect(claimPayGroups(s, 'payWeek', 0).map(g => g.key)).toEqual(['2026-03-15', '2026-03-22', '']);
    expect(sortPayGroups(byWeek, 'recent').map(g => g.key)).toEqual(['2026-03-21', '2026-03-14', '']);
    expect(sortPayGroups(byWeek, 'oldest').map(g => g.key)).toEqual(['2026-03-14', '2026-03-21', '']);
  });

  it("a stub's pay date: its own, else its payment's; none says so", () => {
    const stubs = [
      st('a', 'Reliant', '2026-05-17', '2026-05-23', 1400, { paidOn: '2026-05-29' }),
      st('b', 'Reliant', '2026-05-24', '2026-05-30', 280),
      st('c', 'Reliant', '2026-05-31', '2026-06-06', 350, { fromPayment: 'p' }),
      st('d', 'Big Show', '2026-04-01', '2026-05-31', 900, { noWeeks: true, paidOn: '2026-06-05' }),
    ];
    const money = [{ id: 'p', client: 'Reliant', description: 'Check', amount: 300, date: '2026-06-12', status: 'paid', createdAt: 'x' } as Income];
    const s = claimSummary([], [], EMPTY_PROFILE, '2026-04-01', '2026-06-30', 6, stubs, {}, false, money);
    const line = (we: string) => s.weeks.find(w => w.weekEnding === we)!.lines[0];
    expect(line('2026-05-23').byPayDate).toEqual({ '2026-05-29': { gross: 1400, estimated: 0 } });
    expect(payDatesText(line('2026-05-30').byPayDate)).toBe('no pay date');
    expect(Object.keys(line('2026-06-06').byPayDate!)).toEqual(['2026-06-12']);
    expect(s.unsplit[0].paidOn).toBe('2026-06-05');
    // The same pay date on each stub, for the Excel's Pay stubs sheet.
    expect(Object.fromEntries(s.stubs.map(u => [u.stub.id, u.paidOn ?? '']))).toEqual({ a: '2026-05-29', b: '', c: '2026-06-12', d: '2026-06-05' });
    const groups = claimPayGroups(s, 'payDate');
    expect(groups.map(g => [g.key, g.gross])).toEqual([['2026-05-29', 1400], ['2026-06-05', 900], ['2026-06-12', 350], ['', 280]]);
    expect(groups[1].lines[0].spans).toEqual([{ start: '2026-04-01', end: '2026-05-31' }]);
  });

  it("a stub believed over the calendar's estimate: the estimate's pay date goes, the stub's comes", () => {
    const stub = st('s', 'ODEUM', '2026-03-01', '2026-03-07', 900, { paidOn: '2026-03-12' });
    const s = claimSummary(jobs, [], EMPTY_PROFILE, '2026-03-01', '2026-03-07', 6, [stub], {}, true, []);
    const line = s.weeks[0].lines.find(l => !l.fromStub)!;
    expect(line.byPayDate).toEqual({ '2026-03-12': { gross: 900, estimated: 0 } });
    expect(sumOf(line.byPayDate)).toBe(line.gross);
  });

  it('messy stored values: a date that is not one, an amount that is not a number', () => {
    const messy = [...income, pay('bad', 'j2', 'Nov 5', 100), { ...pay('nan', 'j2', '2026-03-09', 0), amount: 'abc' } as unknown as Income];
    const s = claimSummary([...jobs, job('m', 'Nov 5', 'ODEUM')], [], EMPTY_PROFILE, '2026-03-01', '2026-03-31', 6, [], {}, false, messy);
    for (const w of s.weeks) for (const l of w.lines) expect(sumOf(l.byPayDate)).toBe(l.gross);
    const groups = claimPayGroups(s, 'payWeek');
    expect(groups.every(g => g.key === '' || /^\d{4}-\d{2}-\d{2}$/.test(g.key))).toBe(true);
    expect(Math.round(groups.reduce((t, g) => t + g.gross, 0) * 100) / 100).toBe(s.gross);
    expect(payDatesText(undefined, 50, 50)).toBe('not paid yet');
    expect(payDatesText({ '2025-12-30': { gross: 1, estimated: 0 }, '2026-01-02': { gross: 1, estimated: 0 } })).toBe('paid Dec 30, 2025, Jan 2, 2026');
  });
});

describe('average hours a week (owner, 2026-12-07)', () => {
  it('over the weeks worked, and over every week first to last', () => {
    const r = weeklyHours([
      { weekEnding: '2026-03-21', hours: 30 },
      { weekEnding: '2026-03-07', hours: 10 },
      { weekEnding: '2026-03-14', hours: 0 }, // no work that week
    ]);
    expect(r).toEqual({ worked: 20, weeksWorked: 2, overall: 13.3, spanWeeks: 3 });
  });
  it('skips bad stored values, and has nothing to say with no hours', () => {
    expect(weeklyHours([{ weekEnding: 'Nov 5', hours: 8 }, { weekEnding: '2026-03-07', hours: NaN }])).toBeNull();
    expect(weeklyHours([])).toBeNull();
    expect(weeklyHours([{ weekEnding: '2026-03-07', hours: 8.25 }, { weekEnding: null as unknown as string, hours: 5 }])).toEqual({ worked: 8.3, weeksWorked: 1, overall: 8.3, spanWeeks: 1 });
  });
});
