import { describe, it, expect } from 'vitest';
import { clockSpanHours, endAfterStart, clockMinutes, hoursOffTimes } from './clock';
import { calculateNightHours, effectiveHoursWorked } from './payCalc';
import type { Job } from './store';
import { needsHours } from './useNeedsHours';

describe('reading a call\'s times', () => {
  it('reads a bare 8 to 5 as 8 AM to 5 PM', () => {
    expect(clockSpanHours('8', '5')).toBe(9);
    expect(endAfterStart(clockMinutes('8'), '5')).toBe(17 * 60);
  });

  it('keeps what an am or pm says', () => {
    expect(clockSpanHours('10:00 PM', '2:00 AM')).toBe(4);
    expect(clockSpanHours('8:00 AM', '5a')).toBe(21);
    expect(clockSpanHours('8', '7p')).toBe(11);
  });

  it('reads a 24-hour clock as written', () => {
    expect(clockSpanHours('08:00 AM', '18')).toBe(10);
  });

  it('runs a bare end over midnight only when that is the nearer reading', () => {
    expect(clockSpanHours('11:30 PM', '2')).toBe(2.5);
    expect(clockSpanHours('1:00 PM', '12')).toBe(11);
    expect(clockSpanHours('8', '12')).toBe(4);
  });

  it('gives no night premium to a bare 8 to 5', () => {
    expect(calculateNightHours('8', '5', 0)).toBe(0);
  });

  it('gives a day with only times its clock span, read the same way', () => {
    const job = { id: 'x', name: 'x', client: 'x', venue: '', date: '2026-09-14', status: 'completed', notes: '', has6th7thDayRule: false, createdAt: 'x', startTime: '8', endTime: '5' } as Job;
    expect(effectiveHoursWorked(job)).toBe(9);
  });
});

describe('a start and end at the same time', () => {
  // Saved that way, it's a placeholder end, not a 24-hour call: a Jun 4
  // "4:00 PM to 4:00 PM" was counting 24 hours on the unemployment claim.
  const job = { id: 'x', name: 'x', client: 'x', venue: '', date: '2026-06-04', status: 'completed', notes: '', has6th7thDayRule: false, createdAt: 'x', startTime: '04:00 PM', endTime: '04:00 PM' } as Job;

  it('has no hours until they are put in', () => {
    expect(clockSpanHours('04:00 PM', '04:00 PM')).toBe(0);
    expect(clockSpanHours('8', '8:00 AM')).toBe(0);
    expect(effectiveHoursWorked(job)).toBe(0);
  });

  it('needs hours, even marked completed', () => {
    expect(needsHours(job)).toBe(true);
  });

  it('counts the hours that are put in', () => {
    expect(effectiveHoursWorked({ ...job, hoursWorked: 24 })).toBe(24);
    expect(needsHours({ ...job, hoursWorked: 24 })).toBe(false);
  });

  it('still reads an overnight call as one', () => {
    expect(clockSpanHours('10:00 PM', '9:00 PM')).toBe(23);
  });
});

describe('hoursOffTimes', () => {
  it('flags saved hours its own times don\'t add up to (Sept 11, YBCA: 10 saved for 8 to 5)', () => {
    expect(hoursOffTimes({ hoursWorked: 10, startTime: '08:00 AM', endTime: '05:00 PM' })).toEqual({ saved: 10, times: 9 });
    expect(hoursOffTimes({ hoursWorked: 9, startTime: '08:00 AM', endTime: '05:00 PM' })).toBeUndefined();
  });

  it('says nothing without both times, for a day of calls, or for messy stored values', () => {
    expect(hoursOffTimes({ hoursWorked: 10, startTime: '08:00 AM' })).toBeUndefined();
    expect(hoursOffTimes({ hoursWorked: 10, startTime: '08:00 AM', endTime: '05:00 PM', callTimeline: '8-12, 1-5' })).toBeUndefined();
    expect(hoursOffTimes({ hoursWorked: 10, startTime: 'Nov 5', endTime: '' })).toBeUndefined();
    expect(hoursOffTimes({ hoursWorked: undefined, startTime: '8', endTime: '5' })).toBeUndefined();
    expect(hoursOffTimes({ hoursWorked: 10, startTime: '08:00 AM', endTime: '18' })).toBeUndefined();
    expect(hoursOffTimes({ hoursWorked: 4.5, startTime: '10:30 PM', endTime: '3:00 AM' })).toBeUndefined();
    expect(hoursOffTimes({ hoursWorked: 10, startTime: '4:00 PM', endTime: '4:00 PM' })).toBeUndefined();
  });
});
