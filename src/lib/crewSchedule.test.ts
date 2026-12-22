import { describe, it, expect } from 'vitest';
import type { CrewShift } from './store';
import { askText, clashingShifts, cleanCrewAnswers, shiftsClash, smsLink } from './crewSchedule';

const s = (id: string, date: string, startTime?: string, endTime?: string, crewId = 'jamie') => ({ id, crewId, date, startTime, endTime, createdAt: 'x' }) as CrewShift;

describe('double bookings', () => {
  it('clashes when hours overlap, and not back to back', () => {
    expect(shiftsClash(s('a', '2026-12-28', '8:00 AM', '6:00 PM'), s('b', '2026-12-28', '5:00 PM', '11:00 PM'))).toBe(true);
    expect(shiftsClash(s('a', '2026-12-28', '8:00 AM', '6:00 PM'), s('b', '2026-12-28', '6:00 PM', '11:00 PM'))).toBe(false);
  });
  it('sees an overnight run into the next morning, either way round', () => {
    const night = s('a', '2026-12-28', '10:00 PM', '6:00 AM'), morning = s('b', '2026-12-29', '5:00 AM', '1:00 PM');
    expect(shiftsClash(night, morning)).toBe(true);
    expect(shiftsClash(morning, night)).toBe(true);
    expect(shiftsClash(night, s('c', '2026-12-29', '8:00 AM', '1:00 PM'))).toBe(false);
  });
  it('counts one day with a time missing, but not a date it cannot read', () => {
    expect(shiftsClash(s('a', '2026-12-28'), s('b', '2026-12-28', '8:00 AM', '6:00 PM'))).toBe(true);
    expect(shiftsClash(s('a', 'Nov 5'), s('b', 'Nov 5'))).toBe(false);
  });
  it('only looks at one person at a time', () => {
    const list = [s('a', '2026-12-28', '8a', '6p'), s('b', '2026-12-28', '9a', '5p', 'dana'), s('c', '2026-12-28', '4p', '9p'), s('d', 'Nov 5')];
    expect([...clashingShifts(list)].sort()).toEqual(['a', 'c']);
  });
});

describe('asking by text', () => {
  it('lists the days in order, with no pay in it', () => {
    const text = askText({ name: 'Jamie Torres' }, [{ ...s('b', '2026-12-30', '8:00 AM'), place: 'Pier 27' }, { ...s('a', '2026-12-28', '8:00 AM', '6:00 PM'), jobId: 'j', rate: 40 }], [{ id: 'j', name: 'KEYNOTE', venue: 'Moscone' }]);
    expect(text).toBe('Hi Jamie, can you work these?\n• Mon Dec 28, 8:00 AM to 6:00 PM, KEYNOTE at Moscone\n• Wed Dec 30, 8:00 AM call, Pier 27\nReply YES or NO for each. Thanks!');
    expect(text).not.toContain('40');
  });
  it('makes a link Messages opens', () => expect(smsLink('(415) 555-0100', 'Hi & bye')).toBe('sms:4155550100?&body=Hi%20%26%20bye'));
  it('keeps only real answers', () => {
    expect(cleanCrewAnswers({ a: 'yes', b: 'maybe', c: 3 })).toEqual({ a: 'yes' });
    expect(cleanCrewAnswers([1])).toEqual({});
  });
});
