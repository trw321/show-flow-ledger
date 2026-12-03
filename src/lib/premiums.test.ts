import { describe, it, expect } from 'vitest';
import { jobHoursBreakdown, jobPayBreakdown } from './payCalc';
import { EMPTY_PROFILE, type PayerProfile } from './payerProfile';
import { callMinimum, earlyCallHours, forcedCallFor, forcedCallOf, headCallIn, isEarlyCall, roundingLabel, shiftPremiums, stepFor, withContractRule, type StartPremium } from './premiums';
import type { Employer, Job } from './store';

const shift = (id: string, over: Partial<Job> = {}): Job => ({
  id, name: 'Load in', client: 'PALACE OF FINE ARTS', venue: '', date: '2026-10-02', status: 'completed',
  notes: '', has6th7thDayRule: false, createdAt: 'x', jobNumber: '2026-3569', hourlyRate: 50,
  contract: '2023-2028 BASIC ENTERTAINMENT', ...over,
} as Job);

const withEarly = (rule: 'until8' | 'allDay' | 'none'): PayerProfile =>
  withContractRule(EMPTY_PROFILE, '2023-2028 BASIC ENTERTAINMENT', { earlyCall: rule });

const gross = (job: Job, all: Job[] = [job], payer: PayerProfile = EMPTY_PROFILE, employers: Employer[] = []) =>
  jobPayBreakdown(job, all, employers, payer).gross;

/** A call's forced-call premium alone, leaving out any early-call one. */
const forcedOnly = (premiums: StartPremium[]) => premiums.filter(p => p.label.startsWith('forced'));

describe('premium hours: night and early morning are one', () => {
  // The owner's rules, 2026-11-25: full hours counted from the call's start,
  // the rounded part at the end; a call that starts after midnight is premium
  // too; premium stops at 7 AM, 8 AM or the end of the call by contract, and
  // the least until the contract says; minimum padding is straight time.
  const call = (startTime: string, endTime: string, hoursWorked: number, over: Partial<Job> = {}) =>
    shift('c', { startTime, endTime, hoursWorked, local: '16', ...over });
  const r = 50, d = 100;

  it('pays midnight to 3:30 AM as premium until 4', () => {
    expect(gross(call('12:00 AM', '3:30 AM', 3.5))).toBeCloseTo(4 * d);
  });

  it('pays a 1 AM start as premium', () => {
    expect(gross(call('1:00 AM', '5:00 AM', 4))).toBeCloseTo(4 * d);
  });

  it('stops at 3:30 when 10:30 PM to 3:30 AM is already whole hours', () => {
    expect(gross(call('10:30 PM', '3:30 AM', 5))).toBeCloseTo(1.5 * r + 3.5 * d);
  });

  it('pays minimum padding at straight time', () => {
    // 2h worked from 1 AM against a 4h minimum: 2 premium, 2 padding.
    expect(gross(call('1:00 AM', '3:00 AM', 2, { minimumHours: 4 }))).toBeCloseTo(2 * d + 2 * r);
  });

  it('stops a night past midnight where the contract says, and at 7 AM until it says', () => {
    const night = (payer: PayerProfile = EMPTY_PROFILE) =>
      jobHoursBreakdown(call('10:00 PM', '10:00 AM', 12), [call('10:00 PM', '10:00 AM', 12)], [], payer).night;
    expect(night()).toBe(7);
    expect(night(withEarly('until8'))).toBe(8);
    expect(night(withEarly('allDay'))).toBe(10);
    expect(night(withEarly('none'))).toBe(0);
  });
});

describe('an early call', () => {
  it('is a call that starts between midnight and 7 AM', () => {
    expect(isEarlyCall({ startTime: '12:00 AM', endTime: '8:00 AM' })).toBe(true);
    expect(isEarlyCall({ startTime: '6:30 AM', endTime: '2:30 PM' })).toBe(true);
    expect(isEarlyCall({ startTime: '7:00 AM', endTime: '3:00 PM' })).toBe(false);
    expect(isEarlyCall({ startTime: '11:00 PM', endTime: '4:00 AM' })).toBe(false);
  });

  it('runs its premium until 8 AM, or all day, as the contract says', () => {
    const call = { startTime: '5:00 AM', endTime: '1:00 PM' };
    expect(earlyCallHours(call, 'until8')).toBe(3);
    expect(earlyCallHours(call, 'allDay')).toBe(8);
    expect(earlyCallHours(call, 'none')).toBe(0);
    expect(earlyCallHours(call, undefined)).toBe(0);
  });

  it('pays double until 8 AM', () => {
    const job = shift('a', { startTime: '5:00 AM', endTime: '1:00 PM', hoursWorked: 8 });
    // 8h straight is $400; 5 to 8 AM lifted to 2× adds 3 × $50.
    expect(gross(job, [job], withEarly('until8'))).toBeCloseTo(550);
  });

  it('pays double all day', () => {
    const job = shift('a', { startTime: '5:00 AM', endTime: '1:00 PM', hoursWorked: 8 });
    expect(gross(job, [job], withEarly('allDay'))).toBeCloseTo(800);
  });

  it('counts the least until the contract is answered, and nothing when it has none', () => {
    const job = shift('a', { startTime: '5:00 AM', endTime: '1:00 PM', hoursWorked: 8 });
    // Unanswered: premium until 7 AM, the earliest any contract stops it, so
    // the estimate is never above the pay. 5 to 7 AM lifted to 2× adds 2 × $50.
    expect(gross(job)).toBeCloseTo(500);
    expect(gross(job, [job], withEarly('none'))).toBeCloseTo(400);
  });

  it('follows the contract, not the employer', () => {
    // Another contract's "to the end of the call" doesn't reach it: it gets the least.
    const other = shift('b', { startTime: '5:00 AM', endTime: '1:00 PM', hoursWorked: 8, contract: '2025-2027 BASIC LTE ENTRTNMENT' });
    expect(gross(other, [other], withEarly('allDay'))).toBeCloseTo(500);
  });
});

describe('a forced call', () => {
  const lastNight = shift('night', { date: '2026-10-01', startTime: '4:00 PM', endTime: '12:00 AM', hoursWorked: 8 });

  it('is back for the same employer with under 9 hours off', () => {
    const job = shift('a', { startTime: '6:00 AM', endTime: '2:00 PM', hoursWorked: 8 });
    const forced = forcedCallFor(job, [lastNight, job]);
    expect(forced).toMatchObject({ restHours: 6 });
    expect(forced?.after.id).toBe('night');
  });

  it('pays double time for the whole day, until you are done', () => {
    const job = shift('a', { startTime: '6:00 AM', endTime: '2:00 PM', hoursWorked: 8 });
    // Off at midnight, back at 6: every hour of the day is double.
    expect(gross(job, [lastNight, job])).toBeCloseTo(800);
    const long = shift('a', { startTime: '6:00 AM', endTime: '6:00 PM', hoursWorked: 12 });
    expect(gross(long, [lastNight, long])).toBeCloseTo(1200);
  });

  it("is forfeited when you didn't report it: straight time, and still shown", () => {
    const job = shift('a', { startTime: '6:00 AM', endTime: '2:00 PM', hoursWorked: 8, forcedCallForfeited: true });
    // Straight time, but the 6 AM start's early-call premium still pays: $400 + $50.
    expect(gross(job, [lastNight, job])).toBeCloseTo(450);
    expect(shiftPremiums(job, [lastNight, job]).some(p => /early call/.test(p.label))).toBe(true);
    expect(shiftPremiums(job, [lastNight, job]).some(p => /forced/.test(p.label))).toBe(false);
    expect(forcedCallOf(job, [lastNight, job])).toMatchObject({ restHours: 6, rest: 9 });
    // Not forfeited (false, or never set): double time.
    expect(gross({ ...job, forcedCallForfeited: false }, [lastNight, { ...job, forcedCallForfeited: false }])).toBeCloseTo(800);
  });

  it('covers both sides of a split day', () => {
    const morning = shift('m', { startTime: '6:00 AM', endTime: '10:00 AM', hoursWorked: 4 });
    const evening = shift('e', { startTime: '2:00 PM', endTime: '6:00 PM', hoursWorked: 4 });
    const all = [lastNight, morning, evening];
    expect(gross(morning, all) + gross(evening, all)).toBeCloseTo(800);
  });

  it('starts over from when a forced day ends', () => {
    const day2 = shift('d2', { startTime: '6:00 AM', endTime: '11:00 PM', hoursWorked: 17 });
    const day3 = shift('d3', { date: '2026-10-03', startTime: '7:00 AM', endTime: '3:00 PM', hoursWorked: 8 });
    // Off at 11 PM, back at 7 AM: 8 hours off, forced again.
    const forced = forcedCallFor(day3, [lastNight, day2, day3]);
    expect(forced).toMatchObject({ restHours: 8 });
    expect(forced?.after.id).toBe('d2');
  });

  it('is not owed with 9 hours off', () => {
    const job = shift('a', { startTime: '9:00 AM', endTime: '5:00 PM', hoursWorked: 8 });
    expect(forcedCallFor(job, [lastNight, job])).toBeNull();
    expect(gross(job, [lastNight, job])).toBeCloseTo(400);
  });

  it('spans employers booked by the same local', () => {
    const job = shift('a', { client: 'BLACKPOINT PRODUCTION INC.', jobNumber: '2026-3943', startTime: '6:00 AM', endTime: '2:00 PM', hoursWorked: 8 });
    expect(forcedCallFor(job, [lastNight, job])).toMatchObject({ restHours: 6 });
  });

  it('is not owed by someone who didn\'t book the last call', () => {
    const job = shift('a', { client: 'odeum', jobNumber: undefined, contract: undefined, startTime: '6:00 AM', endTime: '2:00 PM', hoursWorked: 8 });
    const told = withContractRule(EMPTY_PROFILE, 'odeum', { forcedCall: true });
    expect(forcedCallFor(job, [lastNight, job])).toBeNull();
    expect(forcedOnly(shiftPremiums(job, [lastNight, job], undefined, told))).toEqual([]);
  });

  it('is union work only, unless a contract says otherwise', () => {
    const odeum = (id: string, over: Partial<Job>) => shift(id, { client: 'odeum', jobNumber: undefined, contract: undefined, ...over });
    const before = odeum('n', { date: '2026-10-01', startTime: '4:00 PM', endTime: '12:00 AM', hoursWorked: 8 });
    const job = odeum('a', { startTime: '6:00 AM', endTime: '2:00 PM', hoursWorked: 8 });
    expect(forcedOnly(shiftPremiums(job, [before, job]))).toEqual([]);
    const told = withContractRule(EMPTY_PROFILE, 'odeum', { forcedCall: true });
    expect(forcedOnly(shiftPremiums(job, [before, job], undefined, told))).toHaveLength(1);
  });

  it('can be turned off for a contract that has none', () => {
    const job = shift('a', { startTime: '6:00 AM', endTime: '2:00 PM', hoursWorked: 8 });
    // No early premium either, so only the forced call is being looked at.
    const off = withContractRule(EMPTY_PROFILE, '2023-2028 basic entertainment', { forcedCall: false, earlyCall: 'none' });
    expect(gross(job, [lastNight, job], off)).toBeCloseTo(400);
  });

  it('isn\'t paid twice where it meets an early call', () => {
    const before = shift('n', { date: '2026-10-01', startTime: '3:00 PM', endTime: '11:00 PM', hoursWorked: 8 });
    const job = shift('a', { startTime: '5:00 AM', endTime: '1:00 PM', hoursWorked: 8 });
    // The forced call already makes the whole day 2×: nothing on top.
    expect(gross(job, [before, job], withEarly('until8'))).toBeCloseTo(800);
  });

  it('isn\'t the second half of a split day', () => {
    const morning = shift('m', { startTime: '8:00 AM', endTime: '12:00 PM', hoursWorked: 4 });
    const evening = shift('e', { startTime: '3:00 PM', endTime: '7:00 PM', hoursWorked: 4 });
    expect(forcedCallFor(evening, [morning, evening])).toBeNull();
  });
});

describe('times saved badly', () => {
  it('read a bare "8" to "5" as a day, not a night, so the morning after is no forced call', () => {
    const day1 = shift('d1', { date: '2026-09-14', startTime: '8', endTime: '5', hoursWorked: 8 });
    const day2 = shift('d2', { date: '2026-09-15', startTime: '07:00 AM', endTime: '05:00 PM', hoursWorked: 9.5 });
    expect(forcedCallFor(day2, [day1, day2])).toBeNull();
  });

  it('read a 24-hour "18" as 6 PM', () => {
    const day1 = shift('d1', { date: '2026-09-13', startTime: '08:00 AM', endTime: '18', hoursWorked: 10 });
    const day2 = shift('d2', { date: '2026-09-14', startTime: '8', endTime: '5', hoursWorked: 8 });
    expect(forcedCallFor(day2, [day1, day2])).toBeNull();
  });

  it('skip a call with no times at all', () => {
    const day1 = shift('d1', { date: '2026-10-01', startTime: undefined, endTime: undefined, hoursWorked: 8 });
    const day2 = shift('d2', { startTime: '6:00 AM', endTime: '2:00 PM', hoursWorked: 8 });
    expect(forcedCallFor(day2, [day1, day2])).toBeNull();
    expect(shiftPremiums(day1, [day1, day2])).toEqual([]);
  });
});

describe('a split day\'s minimums', () => {
  const pal = (id: string, over: Partial<Job>) => shift(id, { date: '2026-10-16', contract: 'PALACE OF FINE ARTS 2025-2027', hourlyRate: 54.09, ...over });
  const front = pal('f', { startTime: '1:00 PM', endTime: '3:00 PM', hoursWorked: 2 });
  const back = pal('b', { startTime: '10:00 PM', endTime: '11:00 PM', hoursWorked: 1 });
  const day = (payer: PayerProfile = EMPTY_PROFILE, a = front, b = back) => gross(a, [a, b], payer) + gross(b, [a, b], payer);

  it('are 4 hours on the front and 4 on the back on union work, by default', () => {
    // 3 working hours, 5 of padding at straight time.
    expect(day()).toBeCloseTo(8 * 54.09);
  });

  it('follow the contract when it says otherwise', () => {
    const palace = withContractRule(EMPTY_PROFILE, 'PALACE OF FINE ARTS 2025-2027', { splitMinimumHours: 5 });
    expect(day(palace)).toBeCloseTo(10 * 54.09);
  });

  it('give way to a minimum set on the shift', () => {
    expect(day(EMPTY_PROFILE, { ...front, minimumHours: 5 }, { ...back, minimumHours: 5 })).toBeCloseTo(10 * 54.09);
  });

  it('pay padding past midnight at straight time, and working hours past midnight at double', () => {
    // Cut at 11 PM: the back side's 3 hours of padding run past midnight but
    // were never worked, so they're straight time.
    expect(day()).toBeCloseTo(8 * 54.09);
    // Working until 1 AM: the hour after midnight is double.
    const late = pal('b', { startTime: '10:00 PM', endTime: '1:00 AM', hoursWorked: 3 });
    // 5 working hours, 1 of them after midnight (+1 at straight), 3 padding.
    expect(day(EMPTY_PROFILE, front, late)).toBeCloseTo((5 + 1 + 3) * 54.09);
  });
});

describe('the live counter', () => {
  it('pays the working minutes as they go: no part hour paid whole, no minimum yet', async () => {
    const { jobPayBreakdown } = await import('./payCalc');
    const live = shift('l', { date: '2026-10-02', startTime: '1:00 PM', endTime: '4:50 PM', hoursWorked: 3 + 50 / 60, minimumHours: 5 });
    expect(jobPayBreakdown(live, [live], [], EMPTY_PROFILE, { asWorked: true }).gross).toBeCloseTo((3 + 50 / 60) * 50);
    expect(jobPayBreakdown(live, [live], [], EMPTY_PROFILE).gross).toBeCloseTo(5 * 50);
  });
});

describe('a head call', () => {
  it('is known by the position the offer names', () => {
    expect(headCallIn({ notes: 'SETUP; T ELEC HEAD; GRAND BALLROOM' })).toBe('T ELEC HEAD');
    expect(headCallIn({ notes: 'Skill: V1 HEAD VIDEO\nJob Notes: BRING ID' })).toBe('V1 HEAD VIDEO');
    expect(headCallIn({ notes: 'HEAD TO THE LOADING DOCK; T ELEC X' })).toBeUndefined();
    expect(headCallIn({ notes: 'BRING A HEADLAMP' })).toBeUndefined();
  });

  it('has an 8 hour minimum on union work, unless the shift says otherwise', () => {
    const head = shift('h', { notes: 'T ELEC HEAD; LOADING DOCK', startTime: '9:00 AM', endTime: '3:00 PM', hoursWorked: 6 });
    expect(callMinimum(head)).toBe(8);
    expect(gross(head)).toBeCloseTo(8 * 50);
    expect(callMinimum({ ...head, minimumHours: 5 })).toBe(5);
    expect(callMinimum({ ...head, jobNumber: undefined, contract: undefined, client: 'odeum' })).toBe(0);
  });

  it('is never 8 hours a side on a split', () => {
    const front = shift('f', { notes: 'T ELEC HEAD', startTime: '8:00 AM', endTime: '10:00 AM', hoursWorked: 2 });
    const back = shift('b', { notes: 'T ELEC HEAD', startTime: '6:00 PM', endTime: '8:00 PM', hoursWorked: 2 });
    expect(gross(front, [front, back]) + gross(back, [front, back])).toBeCloseTo(8 * 50);
  });
});

describe('a split day breaks the hour', () => {
  it('on each side, so 11:30 PM to 12:15 AM is an hour on its side', () => {
    const pal = (id: string, over: Partial<Job>) => shift(id, { date: '2026-10-16', contract: 'PALACE OF FINE ARTS 2025-2027', hourlyRate: 54.09, minimumHours: 5, ...over });
    const front = pal('f', { startTime: '1:00 PM', endTime: '3:00 PM', hoursWorked: 2 });
    const back = pal('b', { startTime: '11:30 PM', endTime: '12:15 AM', hoursWorked: 0.75 });
    // Front: 2 working + 3 padding. Back: 1 working (half of it after
    // midnight, at double) + 4 padding.
    const total = gross(front, [front, back]) + gross(back, [front, back]);
    expect(total).toBeCloseTo((2 + 3 + 0.5 + 0.5 * 2 + 4) * 54.09);
  });

  it('rounds each side up on its own when both run past their minimum', () => {
    const a = shift('a', { startTime: '8:00 AM', endTime: '1:15 PM', hoursWorked: 5.25, minimumHours: 4 });
    const b = shift('b', { startTime: '6:00 PM', endTime: '11:15 PM', hoursWorked: 5.25, minimumHours: 4 });
    // 6 + 6 = 12 working hours: 8 straight and 4 at time and a half.
    expect(gross(a, [a, b]) + gross(b, [a, b])).toBeCloseTo(8 * 50 + 4 * 75);
  });
});

describe('an early call saved before its end', () => {
  it('is still an early call', () => {
    expect(isEarlyCall({ startTime: '6:30 AM' })).toBe(true);
    expect(isEarlyCall({ startTime: '8:00 AM' })).toBe(false);
    expect(earlyCallHours({ startTime: '6:30 AM' }, 'until8')).toBe(0);
  });
});

describe('early-call premium hours break the hour', () => {
  const call = (over: Partial<Job> = {}) => shift('e', { startTime: '6:30 AM', endTime: '2:30 PM', hoursWorked: 8, ...over });
  const under = (rule: 'until7' | 'until8') => withContractRule(EMPTY_PROFILE, '2023-2028 BASIC ENTERTAINMENT', { earlyCall: rule });

  it('a 6:30 start with premium until 8 is two hours of it, 6:30 to 8:30', () => {
    expect(earlyCallHours(call(), 'until8', true)).toBe(2);
    // 8h straight ($400), and 2h of it lifted to double (+$100).
    expect(gross(call(), [call()], under('until8'))).toBeCloseTo(500);
  });

  it('until 7 is one hour, 6:30 to 7:30', () => {
    expect(earlyCallHours(call(), 'until7', true)).toBe(1);
    expect(gross(call(), [call()], under('until7'))).toBeCloseTo(450);
  });

  it('stays as worked where the call doesn\'t break the hour', () => {
    expect(earlyCallHours(call(), 'until8', false)).toBe(1.5);
    const odeum = call({ jobNumber: undefined, contract: undefined, client: 'odeum' });
    const told = withContractRule(EMPTY_PROFILE, 'odeum', { earlyCall: 'until8' });
    expect(gross(odeum, [odeum], told)).toBeCloseTo(475);
  });

  it('never runs past the end of a short call', () => {
    const short = call({ startTime: '6:30 AM', endTime: '7:00 AM', hoursWorked: 0.5 });
    expect(earlyCallHours(short, 'until8', true)).toBe(1);
  });
});

describe("a contract's part hours, set by you", () => {
  // Local 16 breaks the hour unless its contract is set otherwise.
  const call = shift('s', { contract: 'STANFORD 2026-2028', startTime: '6:30 PM', endTime: '1:00 AM', hoursWorked: 6.5, local: '16' });
  const set = (step: 0 | 0.5 | 1) => withContractRule(EMPTY_PROFILE, 'STANFORD 2026-2028', { billingStepHours: step });

  it('is the whole hour until set', () => {
    expect(stepFor(call)).toBe(1);
    expect(roundingLabel(call)).toBe('Local 16 · breaks the hour');
  });

  it('pays to the minute when set so: 6:30 PM to 1 AM is 6.5h, one of them after midnight', () => {
    expect(stepFor(call, undefined, set(0))).toBe(0);
    // 5.5h straight to midnight, 1h premium at 2×.
    expect(gross(call, [call], set(0))).toBeCloseTo(5.5 * 50 + 1 * 100);
    // Breaking the hour: the half hour more lands after midnight.
    expect(gross(call)).toBeCloseTo(5.5 * 50 + 1.5 * 100);
    expect(roundingLabel(call, undefined, set(0))).toBe('STANFORD 2026-2028 · paid to the minute');
  });

  it('only for that contract', () => {
    const other = { ...call, id: 'o', contract: '2023-2028 BASIC ENTERTAINMENT' };
    expect(stepFor(other, undefined, set(0))).toBe(1);
  });
});
