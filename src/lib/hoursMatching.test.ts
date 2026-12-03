import { localToday } from './today';
import { describe, it, expect } from 'vitest';
import { hourUpdateToEntry, matchEntries, notedAsCallback, reviewedMeal, type SmartImportHourUpdate, type HoursEntry } from './hoursMatching';
import { calculateDayPay, calculateExpectedPay, offClockMealMinutes, netHoursWorked, jobPayBreakdown, effectiveHoursWorked, dayMultiplierFor } from './payCalc';
import type { Employer, Job } from './store';
import { EMPTY_PROFILE } from './payerProfile';

// smart-import hands back hours already net of an off-the-clock meal, while
// the rest of the app treats job.hoursWorked as the raw clocked span and lets
// calculateDayPay do the deduction. hourUpdateToEntry is where the two meet.
describe('hourUpdateToEntry — hoursWorked is the raw clocked span', () => {
  const base: SmartImportHourUpdate = { date: '2026-09-10' };

  it('restores the hour smart-import already took off for a walk-away meal', () => {
    // The confirmed case: "8am to 5pm, 1hr walk away" → hoursWorked 8, meal 60 off clock.
    const entry = hourUpdateToEntry({
      ...base,
      startTime: '8:00am',
      endTime: '5:00pm',
      hoursWorked: 8,
      mealMinutes: 60,
      mealOnClock: false,
    });
    expect(entry.hoursWorked).toBe(9);
    expect(entry.mealDuration).toBe(60);
    expect(entry.mealOnClock).toBe(false);
  });

  it('pays a walk-away shift the same whether it was imported or clocked by hand', () => {
    const imported = hourUpdateToEntry({
      ...base,
      startTime: '8:00am',
      endTime: '5:00pm',
      hoursWorked: 8,
      mealMinutes: 60,
      mealOnClock: false,
    });
    const meal = { duration: 60 as const, onClock: false };
    const byHand = calculateDayPay(9, 40, 0, 0, 1, meal);
    const viaImport = calculateDayPay(imported.hoursWorked!, 40, 0, 0, 1, meal);
    expect(viaImport.totalPay).toBe(byHand.totalPay);
    // 8 billable hours at $40, not the 7 the double deduction produced.
    expect(viaImport.totalPay).toBeGreaterThan(calculateDayPay(8, 40, 0, 0, 1, meal).totalPay);
  });

  it('adds the meal back when there are no clock times to measure', () => {
    const entry = hourUpdateToEntry({ ...base, hoursWorked: 8, mealMinutes: 30, mealOnClock: false });
    expect(entry.hoursWorked).toBe(8.5);
  });

  it('leaves an on-the-clock meal alone — nothing was deducted', () => {
    const entry = hourUpdateToEntry({ ...base, hoursWorked: 9, mealMinutes: 60, mealOnClock: true });
    expect(entry.hoursWorked).toBe(9);
  });

  it('leaves hours alone when no meal was taken', () => {
    expect(hourUpdateToEntry({ ...base, hoursWorked: 9 }).hoursWorked).toBe(9);
    expect(hourUpdateToEntry({ ...base, hoursWorked: 9, mealMinutes: 0 }).hoursWorked).toBe(9);
  });

  it('falls back to the clock span across midnight when no hours came through', () => {
    const entry = hourUpdateToEntry({
      ...base,
      startTime: '10:00pm',
      endTime: '6:00am',
    });
    expect(entry.hoursWorked).toBe(8);
  });

  // hoursWorked carries contractual adjustments the clock span cannot express,
  // so the span must never be used to second-guess it — see the smart-import
  // prompt's EXAMPLE 1 and EXAMPLE 3.
  it('keeps a minimum call that runs longer than the hours actually clocked', () => {
    // "10a-14:00 (5mini)" — 4h on the clock, 5h guaranteed.
    const entry = hourUpdateToEntry({
      ...base,
      startTime: '10:00am',
      endTime: '2:00pm',
      hoursWorked: 5,
    });
    expect(entry.hoursWorked).toBe(5);
  });

  it('keeps a minimum call on an overnight spread', () => {
    const entry = hourUpdateToEntry({ ...base, startTime: '10:00pm', endTime: '2:00am', hoursWorked: 5 });
    expect(entry.hoursWorked).toBe(5);
  });

  it('keeps an 8+2 total rather than the wider clock spread', () => {
    // "8am ... 7p / 8+2" — 11h spread, 10h contractual, 9h after the walk away.
    const entry = hourUpdateToEntry({
      ...base,
      startTime: '8:00am',
      endTime: '7:00pm',
      hoursWorked: 9,
      mealMinutes: 60,
      mealOnClock: false,
    });
    expect(entry.hoursWorked).toBe(10);
  });

  it('stays undefined when the note carried no hours at all', () => {
    expect(hourUpdateToEntry(base).hoursWorked).toBeUndefined();
    expect(hourUpdateToEntry({ ...base, mealMinutes: 60, mealOnClock: false }).hoursWorked).toBeUndefined();
  });
});

describe('hourUpdateToEntry — a walk away with no stated length', () => {
  const base: SmartImportHourUpdate = { date: '2026-09-10' };

  it('keeps the full span and adds nothing back, since nothing was deducted', () => {
    // "8a-6p WA" — a walk away happened, its length was never written down.
    const entry = hourUpdateToEntry({
      ...base,
      startTime: '8:00am',
      endTime: '6:00pm',
      hoursWorked: 10,
      mealMinutes: null,
      mealOnClock: false,
      mealDurationUnknown: true,
    });
    expect(entry.hoursWorked).toBe(10);
    expect(entry.mealDuration).toBeUndefined();
    expect(entry.mealDurationUnknown).toBe(true);
  });

  it('does not flag a meal whose length was stated', () => {
    const entry = hourUpdateToEntry({
      ...base,
      hoursWorked: 8,
      mealMinutes: 60,
      mealOnClock: false,
      mealDurationUnknown: false,
    });
    expect(entry.mealDurationUnknown).toBeUndefined();
    expect(entry.hoursWorked).toBe(9);
  });

  it('treats an absent meal as absent, not unknown', () => {
    const entry = hourUpdateToEntry({ ...base, hoursWorked: 9, mealMinutes: null, mealOnClock: null, mealDurationUnknown: false });
    expect(entry.mealDuration).toBeUndefined();
    expect(entry.mealDurationUnknown).toBeUndefined();
    expect(entry.hoursWorked).toBe(9);
  });
});

describe('calculateDayPay — a day built from more than one shift', () => {
  it('deducts both walk aways on a two-in/two-out day, not just one', () => {
    // 6h + 5h clocked across two calls, an hour off each. 11h − 2h = 9h paid.
    const twoMeals = calculateDayPay(11, 50, 0, 0, 1, { duration: 60, onClock: false, offClockMinutesTotal: 120 });
    expect(twoMeals.billableHours).toBe(9);
    // What the old overwrite produced: only one meal ever came off.
    const oneMeal = calculateDayPay(11, 50, 0, 0, 1, { duration: 60, onClock: false });
    expect(oneMeal.billableHours).toBe(10);
    expect(twoMeals.totalPay).toBeLessThan(oneMeal.totalPay);
  });

  it('handles two meals of different lengths', () => {
    const result = calculateDayPay(11, 50, 0, 0, 1, { duration: 60, onClock: false, offClockMinutesTotal: 90 });
    expect(result.billableHours).toBe(9.5);
  });

  it('is unchanged for a single shift, where the total equals the one duration', () => {
    const viaTotal = calculateDayPay(9, 50, 0, 0, 1, { duration: 60, onClock: false, offClockMinutesTotal: 60 });
    const viaDuration = calculateDayPay(9, 50, 0, 0, 1, { duration: 60, onClock: false });
    expect(viaTotal.totalPay).toBe(viaDuration.totalPay);
    expect(viaTotal.billableHours).toBe(8);
  });

  it('deducts nothing when the day has meals but all of them are on the clock', () => {
    const result = calculateDayPay(11, 50, 0, 0, 1, { duration: 30, onClock: true, offClockMinutesTotal: 0 });
    expect(result.billableHours).toBe(11);
  });
});

describe('calculateDayPay — a 6th or 7th day does not compound with overtime', () => {
  const rate = 50;

  it('bills a 6th day at 1.5x straight through, then normal double time after 12', () => {
    // 14h on a 6th day: 12h at 1.5x, then 2h at 2x. Not 8h at 1.5 + 4h at 2.25.
    const result = calculateDayPay(14, rate, 0, 0, 1.5);
    const expected = 8 * 75 + 4 * 75 + 2 * 100;
    expect(result.totalPay).toBe(expected);
    expect(result.totalPay).toBe(1100);
  });

  it('bills a 10h 6th day flat at 1.5x, with no 2.25x tier', () => {
    const result = calculateDayPay(10, rate, 0, 0, 1.5);
    expect(result.totalPay).toBe(10 * 75);
    // The old compounding charged 2.25x for hours 8-10.
    expect(result.totalPay).toBeLessThan(8 * 75 + 2 * 112.5);
  });

  it('bills a 7th day flat at 2x, overtime included', () => {
    const result = calculateDayPay(14, rate, 0, 0, 2);
    expect(result.totalPay).toBe(14 * 100);
  });

  it('leaves an ordinary day alone — straight, then 1.5x, then 2x', () => {
    const result = calculateDayPay(14, rate, 0, 0, 1);
    expect(result.totalPay).toBe(8 * 50 + 4 * 75 + 2 * 100);
  });

  it('still stacks meal penalties on top of a premium day', () => {
    const withMp = calculateDayPay(10, rate, 0, 2, 1.5);
    const withoutMp = calculateDayPay(10, rate, 0, 0, 1.5);
    expect(withMp.totalPay - withoutMp.totalPay).toBe(2 * rate);
  });

  it('does not push night hours past double time on a 6th day', () => {
    // Night is 2x; a 1.5x day must not make it 3x.
    const result = calculateDayPay(4, rate, 0, 0, 1.5, undefined, { rule: 'daily', nightHours: 4, nightMultiplier: 2 });
    expect(result.totalPay).toBe(4 * 100);
  });
});

describe('two meals on one shift, each on its own terms', () => {
  const shift = (extra: Partial<Job>): Job => ({
    id: 'j1', name: 'load in', client: 'Acme', date: '2026-10-06',
    status: 'completed', hoursWorked: 11, hourlyRate: 50,
    has6th7thDayRule: false, ...extra,
  } as Job);

  it('deducts an hour off the clock and leaves half an hour on it alone', () => {
    // The real case: first lunch 1h off, second 30min on. Only the hour comes off.
    const job = shift({ mealDuration: 60, mealOnClock: false, meal2Duration: 30, meal2OnClock: true });
    expect(offClockMealMinutes(job)).toBe(60);
    expect(netHoursWorked(job)).toBe(10);
  });

  it('deducts both when both are off the clock', () => {
    const job = shift({ mealDuration: 60, mealOnClock: false, meal2Duration: 30, meal2OnClock: false });
    expect(offClockMealMinutes(job)).toBe(90);
    expect(netHoursWorked(job)).toBe(9.5);
  });

  it('deducts neither when both are on the clock', () => {
    const job = shift({ mealDuration: 60, mealOnClock: true, meal2Duration: 30, meal2OnClock: true });
    expect(offClockMealMinutes(job)).toBe(0);
    expect(netHoursWorked(job)).toBe(11);
  });

  it('is unchanged for a shift with only one meal', () => {
    const job = shift({ mealDuration: 60, mealOnClock: false });
    expect(offClockMealMinutes(job)).toBe(60);
    expect(netHoursWorked(job)).toBe(10);
  });

  it('pays the second meal through to gross, not just the hours display', () => {
    const oneMeal = shift({ mealDuration: 60, mealOnClock: false });
    const twoMeals = shift({ mealDuration: 60, mealOnClock: false, meal2Duration: 30, meal2OnClock: false });
    const a = jobPayBreakdown(oneMeal, [oneMeal]);
    const b = jobPayBreakdown(twoMeals, [twoMeals]);
    // Half an hour less worked, billed in the overtime tier.
    expect(a.gross - b.gross).toBe(0.5 * 75);
  });
});

describe('union hours break the hour', () => {
  it('bills a part hour as a whole one when the contract rounds', () => {
    const plain = calculateDayPay(6.1, 50, 0, 0, 1);
    const rounded = calculateDayPay(6.1, 50, 0, 0, 1, undefined, { roundUpToWholeHours: true });
    expect(plain.billableHours).toBe(6.1);
    expect(rounded.billableHours).toBe(7);
    expect(rounded.totalPay).toBe(7 * 50);
  });

  it('leaves a whole number alone', () => {
    expect(calculateDayPay(6, 50, 0, 0, 1, undefined, { roundUpToWholeHours: true }).billableHours).toBe(6);
  });

  it('rounds after the meal comes out, not before', () => {
    // 9h clocked, 1h meal off, so 8h billable — already whole, nothing to round.
    const r = calculateDayPay(9, 50, 0, 0, 1, { duration: 60, onClock: false }, { roundUpToWholeHours: true });
    expect(r.billableHours).toBe(8);
    expect(r.totalPay).toBe(8 * 50);
  });

  it('rounds after the minimum call, not before', () => {
    // 2h worked against a 5.5h minimum: the minimum is what rounds, to 6.
    const r = calculateDayPay(2, 50, 5.5, 0, 1, undefined, { roundUpToWholeHours: true });
    expect(r.billableHours).toBe(6);
  });

  it('is off unless the contract says otherwise', () => {
    expect(calculateDayPay(8.25, 50, 0, 0, 1).billableHours).toBe(8.25);
  });

  it('pays the broken hour as worked time, so it climbs the ladder', () => {
    // 8h15m worked is nine hours worked: eight straight and one at time and a
    // half — not 8.25 worked and three quarters of an hour of padding.
    const r = calculateDayPay(8.25, 50, 0, 0, 1, undefined, { roundUpToWholeHours: true });
    expect(r.totalPay).toBe(8 * 50 + 1 * 75);
  });

  it('pays a broken hour after midnight at the night rate', () => {
    // 6:00 PM to 12:15 AM: the quarter hour past midnight bills a whole hour,
    // and that hour is night time.
    const r = calculateDayPay(6.25, 50, 0, 0, 1, undefined, {
      roundUpToWholeHours: true, nightHours: 0.25, nightLeftAtEnd: Infinity, nightMultiplier: 2,
    });
    expect(r.nightHours).toBe(1);
    expect(r.totalPay).toBe(6 * 50 + 1 * 100);
  });

  it('keeps the broken hour out of the night when the night window has closed', () => {
    // Ending exactly as the window closes, the rounded-up time is daytime.
    const r = calculateDayPay(8.25, 50, 0, 0, 1, undefined, {
      roundUpToWholeHours: true, nightHours: 6, nightLeftAtEnd: 0, nightMultiplier: 2,
    });
    expect(r.nightHours).toBe(6);
  });

  it('combines two calls, deducts the meal gap, then breaks the worked hour for union pay', () => {
    const day = {
      id: 'call-day',
      name: 'Show',
      client: 'Acme',
      date: localToday(),
      status: 'completed',
      startTime: '08:00 AM',
      endTime: '07:15 PM',
      hoursWorked: 11.25,
      callTimeline: '8a-1p, 2p-7:15p',
      hourlyRate: 50,
      has6th7thDayRule: false,
      notes: '',
      createdAt: 'x',
    } as Job;
    const local = { id: 'Acme', name: 'Acme', overtimeRule: 'daily', roundUpToWholeHours: true, createdAt: 'x' } as Employer;

    expect(netHoursWorked(day)).toBe(10.25);
    expect(jobPayBreakdown(day, [day], [local]).gross).toBe(8 * 50 + 3 * 75);
  });
});

describe('a split day that runs past midnight', () => {
  // Palace of Fine Arts: a morning call, then an evening call to 12:15 AM.
  const employer = { id: 'e', name: 'Palace', overtimeRule: 'daily', roundUpToWholeHours: true, nightPremiumEnabled: true, nightPremiumMultiplier: 2, createdAt: 'x' } as Employer;
  const call = (id: string, start: string, end: string, hours: number) => ({
    id, name: 'Palace', client: 'Palace', venue: 'Palace of Fine Arts', date: '2026-10-10', jobNumber: 'P-1',
    status: 'completed', startTime: start, endTime: end, hoursWorked: hours, hourlyRate: 50,
    has6th7thDayRule: false, notes: '', createdAt: 'x',
  } as Job);
  // Listed second call first — the order new shifts used to land in.
  const day = [call('pm', '06:00 PM', '12:15 AM', 6.25), call('am', '08:00 AM', '12:00 PM', 4)];

  it('bills the quarter hour past midnight as a whole night hour', async () => {
    const { jobPayBreakdown } = await import('./payCalc');
    const total = day.reduce((sum, j) => sum + jobPayBreakdown(j, day, [employer], EMPTY_PROFILE).gross, 0);
    // 10.25 worked rounds to 11: one is the night hour, ten climb the ladder.
    expect(total).toBeCloseTo(8 * 50 + 2 * 75 + 1 * 100, 2);
  });

  it('agrees with the Money page, whichever call is listed first', async () => {
    const { jobPayBreakdown, calculateExpectedPay } = await import('./payCalc');
    const perShift = day.reduce((sum, j) => sum + jobPayBreakdown(j, day, [employer], EMPTY_PROFILE).gross, 0);
    expect(calculateExpectedPay(day, day[0], day, employer).total).toBeCloseTo(perShift, 2);
    const flipped = [...day].reverse();
    expect(calculateExpectedPay(flipped, flipped[0], flipped, employer).total).toBeCloseTo(perShift, 2);
  });
});

describe('the two hours guaranteed after a meal reach the pay', () => {
  it('pays the shortfall at straight time, on top of the hours worked', () => {
    const withPad = calculateDayPay(5, 50, 0, 0, 1, undefined, { postMealPaddingHours: 1 });
    const without = calculateDayPay(5, 50, 0, 0, 1);
    expect(withPad.totalPay - without.totalPay).toBe(50);
  });

  it('pays padding flat, never as overtime', () => {
    // 10h worked is already into OT; the padding must not be billed at 1.5x.
    const withPad = calculateDayPay(10, 50, 0, 0, 1, undefined, { postMealPaddingHours: 2 });
    const without = calculateDayPay(10, 50, 0, 0, 1);
    expect(withPad.totalPay - without.totalPay).toBe(2 * 50);
  });

  it('adds nothing when the guarantee was met', () => {
    const r = calculateDayPay(8, 50, 0, 0, 1, undefined, { postMealPaddingHours: 0 });
    expect(r.totalPay).toBe(calculateDayPay(8, 50, 0, 0, 1).totalPay);
  });
});

describe('matching an hours note to a shift', () => {
  const job = (extra: Partial<Job>): Job => ({
    id: 'j1', name: 'Warriors', client: 'GSW', venue: 'Chase Center',
    date: '2026-09-10', status: 'upcoming', notes: '',
    has6th7thDayRule: false, ...extra,
  } as Job);
  const note = (extra: Partial<HoursEntry>): HoursEntry => ({
    date: '2026-09-10', paid: false, ...extra,
  });

  it('does not hold a callback\'s own start time against it', () => {
    // A callback starts when the show needs you, not when the first call did.
    const cb = job({ startTime: '08:00 AM', notes: 'CB 6PM' });
    const entry = note({ venue: 'Chase Center', startTime: '06:00 PM' });
    const result = matchEntries([entry], [cb])[0];
    expect(result.matchedJob?.id).toBe('j1');
    expect(result.confidence).toBe('high');
    expect(result.conflicts).toEqual([]);
  });

  it('still flags a start time that disagrees on an ordinary shift', () => {
    const ordinary = job({ startTime: '08:00 AM' });
    const entry = note({ venue: 'Chase Center', startTime: '06:00 PM' });
    const result = matchEntries([entry], [ordinary])[0];
    expect(result.conflicts.length).toBe(1);
    expect(result.conflicts[0]).toContain('Start time');
    expect(result.confidence).not.toBe('high');
  });

  it('is high when everything that could be checked agreed', () => {
    const result = matchEntries(
      [note({ venue: 'Chase Center', startTime: '08:00 AM' })],
      [job({ startTime: '08:00 AM' })],
    )[0];
    expect(result.confidence).toBe('high');
  });

  it('never calls a date-only match high — one day can hold two calls', () => {
    const result = matchEntries([note({})], [job({})])[0];
    expect(result.matchedJob?.id).toBe('j1');
    expect(result.confidence).toBe('medium');
  });

  it('recognises the callback wording as well as the code', () => {
    expect(notedAsCallback(job({ notes: 'cb for load out' }))).toBe(true);
    expect(notedAsCallback(job({ notes: 'Callback 10p' }))).toBe(true);
    expect(notedAsCallback(job({ name: 'Call Back' }))).toBe(true);
    expect(notedAsCallback(job({ notes: 'dock B, bring blacks' }))).toBe(false);
  });

  it('does not mistake an ordinary word containing cb for a callback', () => {
    expect(notedAsCallback(job({ notes: 'cbs television city' }))).toBe(false);
  });
});

describe('a shift that has not happened yet', () => {
  const dayOffset = (n: number) => {
    const d = new Date();
    d.setDate(d.getDate() + n);
    return localToday(d);
  };
  const scheduled = (date: string, extra: Partial<Job> = {}): Job => ({
    id: 'j1', name: 'Load in', client: 'Acme', date,
    startTime: '08:00 AM', endTime: '05:00 PM', status: 'upcoming',
    hourlyRate: 50, has6th7thDayRule: false, ...extra,
  } as Job);

  it('counts no hours for clock times on a future date', () => {
    // Booked for next week: the times are a schedule, not a timesheet.
    expect(effectiveHoursWorked(scheduled(dayOffset(7)))).toBe(0);
    expect(netHoursWorked(scheduled(dayOffset(7), { mealDuration: 60, mealOnClock: false }))).toBe(0);
  });

  it('earns nothing on a future date', () => {
    const job = scheduled(dayOffset(7));
    expect(jobPayBreakdown(job, [job]).gross).toBe(0);
  });

  it('counts the clock times once the day has arrived', () => {
    expect(effectiveHoursWorked(scheduled(dayOffset(0)))).toBe(9);
    expect(effectiveHoursWorked(scheduled(dayOffset(-1)))).toBe(9);
  });

  it('does not count hours filled in ahead of the day', () => {
    // A schedule entered early is a plan, not a timesheet.
    const planned = scheduled(dayOffset(7), { hoursWorked: 9, hoursPlanned: true });
    expect(effectiveHoursWorked(planned)).toBe(0);
  });

  it('still does not count them once the day passes, until confirmed', () => {
    const planned = scheduled(dayOffset(-1), { hoursWorked: 9, hoursPlanned: true });
    expect(effectiveHoursWorked(planned)).toBe(0);
    expect(jobPayBreakdown(planned, [planned]).gross).toBe(0);
  });

  it('counts them the moment the shift is confirmed', () => {
    // Confirming clears the flag — that is all it does.
    const confirmed = scheduled(dayOffset(-1), { hoursWorked: 9 });
    expect(effectiveHoursWorked(confirmed)).toBe(9);
    expect(jobPayBreakdown(confirmed, [confirmed]).gross).toBeGreaterThan(0);
  });

  it('counts nothing for a future shift with no times at all', () => {
    expect(effectiveHoursWorked(scheduled(dayOffset(7), { startTime: undefined, endTime: undefined }))).toBe(0);
  });
});

describe('day-premium calculations stay date-specific across a multi-day range', () => {
  const employer = (over: Record<string, unknown> = {}) => ({
    id: 'e1', name: 'Acme', overtimeRule: 'daily', createdAt: '2026-01-01',
    sixthSeventhDayRule: true, dailyOvertimeThresholdHours: 8, dailyDoubletimeThresholdHours: 12,
    overtimeMultiplier: 1.5, doubletimeMultiplier: 2, ...over,
  }) as never;

  it('uses the right 6th and 7th day premium for each date in the total', () => {
    const jobs = Array.from({ length: 7 }, (_, i) => ({
      id: `j${i + 1}`,
      name: 'Show',
      client: 'Acme',
      venue: 'Hall',
      date: `2026-10-${String(i + 1).padStart(2, '0')}`,
      status: 'completed',
      hoursWorked: 8,
      hourlyRate: 50,
      has6th7thDayRule: false,
      notes: '',
      createdAt: 'x',
    } as Job));

    expect(dayMultiplierFor(jobs[5], employer(), jobs)).toBe(1.5);
    expect(dayMultiplierFor(jobs[6], employer(), jobs)).toBe(2);

    const total = calculateExpectedPay(jobs, jobs[0], jobs, employer()).total;
    const expected = jobs.reduce((sum, job) => sum + jobPayBreakdown(job, jobs, [employer()]).gross, 0);
    expect(total).toBeCloseTo(expected, 2);
  });
});

describe('vacation pay', () => {
  const employer = (over: Record<string, unknown> = {}) => ({
    id: 'e1', name: 'Acme', overtimeRule: 'daily', createdAt: '2026-01-01',
    unionDuesPercent: 3.5, estimatedTaxPercent: 20, vacationPercent: 8, ...over,
  }) as never;
  const shift = { id: 'j1', name: 'n', client: 'Acme', date: '2026-09-10',
    status: 'completed', hoursWorked: 10, hourlyRate: 50, has6th7thDayRule: false } as Job;

  it('is a percentage of gross, not of what is left after deductions', () => {
    const b = jobPayBreakdown(shift, [shift], [employer()]);
    // 8h straight + 2h at time and a half = $550 gross.
    expect(b.gross).toBe(550);
    expect(b.vacation).toBeCloseTo(550 * 0.08, 2);
  });

  it('does not shrink when the deductions grow', () => {
    // Vacation is earned on the work, so a bigger tax bill cannot reduce it.
    const low = jobPayBreakdown(shift, [shift], [employer({ estimatedTaxPercent: 5 })]);
    const high = jobPayBreakdown(shift, [shift], [employer({ estimatedTaxPercent: 35 })]);
    expect(low.vacation).toBeCloseTo(high.vacation, 2);
    expect(high.net).toBeLessThan(low.net);
  });

  it('adds nothing when the employer pays no vacation', () => {
    expect(jobPayBreakdown(shift, [shift], [employer({ vacationPercent: undefined })]).vacation).toBe(0);
  });
});

describe('minimum-call padding is straight time', () => {
  it('does not pay overtime on hours nobody worked', () => {
    // 2h actually worked against a 12h minimum. The 10h of padding is money
    // for not being there — it cannot be overtime.
    const r = calculateDayPay(2, 50, 12, 0, 1);
    expect(r.billableHours).toBe(12);
    expect(r.totalPay).toBe(12 * 50);
  });

  it('still pays overtime on hours that were worked', () => {
    // 10h worked against a 12h minimum: 8 straight, 2 at OT, then 2 padding.
    const r = calculateDayPay(10, 50, 12, 0, 1);
    expect(r.totalPay).toBe(8 * 50 + 2 * 75 + 2 * 50);
  });

  it('leaves a day with no minimum exactly as it was', () => {
    expect(calculateDayPay(10, 50, 0, 0, 1).totalPay).toBe(8 * 50 + 2 * 75);
  });
});

describe('a day rate', () => {
  const day = (opts: Record<string, unknown> = {}) => ({ dayRate: 400, dayRateHours: 10, ...opts });

  it('pays the full rate for a full day', () => {
    expect(calculateDayPay(10, 0, 0, 0, 1, undefined, day()).totalPay).toBe(400);
  });

  it('pays the full rate for a short day — that is what a day rate is', () => {
    expect(calculateDayPay(4, 0, 0, 0, 1, undefined, day()).totalPay).toBe(400);
  });

  it('pays overtime past the hours it covers, at 1.5x the hourly equivalent', () => {
    // $400 / 10h = $40/h, so each hour past ten is $60.
    expect(calculateDayPay(12, 0, 0, 0, 1, undefined, day()).totalPay).toBe(400 + 2 * 60);
  });

  it('covers ten hours when the contract does not say', () => {
    expect(calculateDayPay(11, 0, 0, 0, 1, undefined, { dayRate: 400 }).totalPay).toBe(400 + 1 * 60);
  });

  it('respects a contract that covers a twelve-hour day', () => {
    // $480 / 12h = $40/h; hour 13 is $60.
    expect(calculateDayPay(13, 0, 0, 0, 1, undefined, day({ dayRate: 480, dayRateHours: 12 })).totalPay).toBe(480 + 60);
  });

  it('does not pay a minimum call on top of the day rate', () => {
    expect(calculateDayPay(2, 0, 8, 0, 1, undefined, day()).totalPay).toBe(400);
  });

  it('does not pay night hours twice', () => {
    const r = calculateDayPay(10, 0, 0, 0, 1, undefined, day({ nightHours: 4, nightMultiplier: 2 }));
    expect(r.totalPay).toBe(400);
  });

  it('still stacks meal penalties on top', () => {
    const r = calculateDayPay(10, 50, 0, 2, 1, undefined, day());
    expect(r.totalPay).toBe(400 + 2 * 50);
  });

  it('leaves an hourly day exactly as it was when no day rate is set', () => {
    expect(calculateDayPay(10, 50, 0, 0, 1).totalPay).toBe(8 * 50 + 2 * 75);
  });
});

describe('reviewedMeal: the meal set on an hours row before it is saved', () => {
  const row = (extra: Partial<HoursEntry> = {}): HoursEntry => ({ date: '2026-03-14', startTime: '10:00 AM', endTime: '02:00 PM', paid: false, ...extra });

  it('a call under five hours with no meal noted had none', () => {
    expect(reviewedMeal(row()).duration).toBe(0);
    expect(reviewedMeal(row({ hoursWorked: 4.5 })).duration).toBe(0);
  });

  it('a longer call with no meal noted is left unset, not guessed', () => {
    expect(reviewedMeal(row({ startTime: '08:00 AM', endTime: '05:00 PM' })).duration).toBeUndefined();
    // Missing or bad times: nothing to go on.
    expect(reviewedMeal(row({ startTime: undefined, endTime: undefined })).duration).toBeUndefined();
    expect(reviewedMeal(row({ startTime: 'Nov 5', endTime: '' })).duration).toBeUndefined();
  });

  it('what was read stands until you change it', () => {
    const m = reviewedMeal(row({ startTime: '07:00 AM', endTime: '03:30 PM', mealDuration: 30, mealOnClock: true, mealPenalties: 1 }));
    expect(m).toMatchObject({ duration: 30, onClock: true, penalties: 1, needsLength: false, edited: { meal: false, penalties: false } });
  });

  it('you can say on the clock, no meal, or add MPs', () => {
    const long = row({ startTime: '08:00 AM', endTime: '05:00 PM', mealDuration: 60, mealOnClock: false });
    expect(reviewedMeal(long, { onClock: true })).toMatchObject({ duration: 60, onClock: true, edited: { meal: true } });
    expect(reviewedMeal(long, { duration: 0 })).toMatchObject({ duration: 0, onClock: false, edited: { meal: true } });
    expect(reviewedMeal(long, { penalties: 2 })).toMatchObject({ penalties: 2, edited: { penalties: true } });
    // Tapping the length again clears it, even over what was read.
    expect(reviewedMeal(long, { duration: undefined }).duration).toBeUndefined();
  });

  it('a walk away with no length must be answered, and is off the clock unless you say', () => {
    const walk = row({ startTime: '08:00 AM', endTime: '05:00 PM', mealDurationUnknown: true });
    expect(reviewedMeal(walk).needsLength).toBe(true);
    expect(reviewedMeal(walk, { duration: 45 })).toMatchObject({ duration: 45, onClock: false, needsLength: false });
    expect(reviewedMeal(walk, { duration: 30, onClock: true })).toMatchObject({ onClock: true });
    expect(reviewedMeal(walk, { duration: 0 }).needsLength).toBe(false);
  });
});
