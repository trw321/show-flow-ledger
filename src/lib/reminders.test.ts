import { describe, it, expect } from 'vitest';
import { afterCertifying, certifiedAlready, undoCertifying, certifyCalendar, certifyPeriod, certifyStatus, certifyText, certifyWindow, cleanCertify, cleanCode, cleanReminders, codeNote, reminderOn, setCertifyCode, showCode, startCertify } from './reminders';

describe('turning reminders off', () => {
  it('has every reminder on until it is turned off', () => {
    expect(reminderOn(undefined, 'hours')).toBe(true);
    expect(reminderOn({ hours: false }, 'hours')).toBe(false);
    expect(reminderOn({ hours: false }, 'certify')).toBe(true);
  });

  it('keeps only real on and off settings', () => {
    expect(cleanReminders({ hours: false, latePay: 'no', nonsense: false, certify: true })).toEqual({ hours: false, certify: true });
    expect(cleanReminders(null)).toEqual({});
  });
});

describe('certifying', () => {
  const today = '2026-11-23'; // a Monday

  it('starts due the day after this week ends, every two weeks', () => {
    expect(startCertify(today)).toEqual({ every: 14, next: '2026-11-29' });
    expect(startCertify(today, 0)).toEqual({ every: 14, next: '2026-11-30' });
  });

  it('stays open two weeks, as EDD shows it: Dec 20 to Jan 3 (owner, 2026-12-20)', () => {
    const window = { opens: '2026-12-20', closes: '2027-01-03' };
    expect(certifyWindow({ every: 14, next: '2026-12-20' })).toEqual(window);
    expect(certifyPeriod({ every: 14, next: '2026-12-20' })).toEqual({ from: '2026-12-06', through: '2026-12-19' });
    // Set to any other day that week, it's the same window.
    expect(certifyWindow({ every: 14, next: '2026-12-21' })).toEqual(window);
    expect(certifyWindow({ every: 14, next: '2026-12-26' })).toEqual(window);
    expect(certifyWindow({ every: 14, next: '2026-12-27' }).opens).toBe('2026-12-27');
    // Weekly states: no window is known, so the day itself is the last one.
    expect(certifyWindow({ every: 7, next: '2026-11-25' })).toEqual({ opens: '2026-11-22', closes: '2026-11-25' });
  });

  it('reminds from the day before it opens, and is only late once the window closes', () => {
    const at = (day: string) => certifyStatus({ every: 14, next: '2026-12-20' }, day);
    const said = (day: string) => `${certifyText(at(day))}${at(day).remind ? ' !' : ''}`;
    expect(said('2026-12-18')).toBe('opens in 2 days');
    expect(said('2026-12-19')).toBe('opens tomorrow !');
    expect(said('2026-12-20')).toBe('open, due in 14 days !');
    expect(said('2027-01-02')).toBe('open, due tomorrow !');
    expect(said('2027-01-03')).toBe('open, due today !');
    expect(said('2027-01-04')).toBe('1 day late !');
    expect(said('2027-01-06')).toBe('3 days late !');
    expect(certifyText(certifyStatus({ every: 7, next: '2026-11-20' }, today))).toBe('3 days late');
  });

  it('moves on a cycle once done, and past today when done late', () => {
    expect(afterCertifying({ every: 14, next: '2026-11-23' }, today)).toMatchObject({ every: 14, next: '2026-12-07' });
    expect(afterCertifying({ every: 14, next: '2026-11-24' }, today)).toMatchObject({ every: 14, next: '2026-12-08' });
    // Three weeks late: the next one is open until Nov 29, so it's that one, not the one after.
    expect(afterCertifying({ every: 14, next: '2026-11-02' }, today)).toMatchObject({ every: 14, next: '2026-11-16' });
    // Months late: the windows that have closed are passed over.
    expect(afterCertifying({ every: 14, next: '2026-09-07' }, today)).toMatchObject({ next: '2026-11-16', done: ['2026-09-07'] });
    // On its last day, the next one has just opened.
    expect(afterCertifying({ every: 14, next: '2026-12-20' }, '2027-01-03')).toMatchObject({ next: '2027-01-03' });
    expect(afterCertifying({ every: 7, next: '2026-11-23' }, today)).toMatchObject({ every: 7, next: '2026-11-30' });
  });

  it('covers the weeks that ended before it is due', () => {
    // Due Sunday Nov 29: the two weeks Nov 15 to Nov 28.
    expect(certifyPeriod({ every: 14, next: '2026-11-29' })).toEqual({ from: '2026-11-15', through: '2026-11-28' });
    // Due midweek: the two full weeks before it.
    expect(certifyPeriod({ every: 14, next: '2026-12-02' })).toEqual({ from: '2026-11-15', through: '2026-11-28' });
    expect(certifyPeriod({ every: 7, next: '2026-11-29' })).toEqual({ from: '2026-11-22', through: '2026-11-28' });
  });

  it('makes one calendar alert at 9 AM on each due date, repeating with the schedule', () => {
    const ics = certifyCalendar({ every: 14, next: '2026-11-24' }, new Date('2026-11-23T18:30:05.123Z'), 'https://show-flow.vercel.app/benefits/unemployment');
    const lines = ics.split('\r\n');
    expect(lines[0]).toBe('BEGIN:VCALENDAR');
    expect(lines).toContain('DTSTART:20261124T090000');
    expect(lines).toContain('RRULE:FREQ=WEEKLY;INTERVAL=2');
    expect(lines).toContain('DTSTAMP:20261123T183005Z');
    expect(lines).toContain('URL:https://show-flow.vercel.app/benefits/unemployment');
    expect(lines.filter(l => l === 'BEGIN:VALARM')).toHaveLength(1);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(certifyCalendar({ every: 7, next: '2026-11-24' }, new Date(), 'x')).toContain('RRULE:FREQ=WEEKLY;INTERVAL=1');
  });

  it('reads a stored schedule safely', () => {
    expect(cleanCertify({ every: 7, next: '2026-11-29' })).toEqual({ every: 7, next: '2026-11-29' });
    expect(cleanCertify({ every: 30, next: '2026-11-29' })).toEqual({ every: 14, next: '2026-11-29' });
    expect(cleanCertify({ next: 'Nov 29' })).toBeUndefined();
    expect(cleanCertify(undefined)).toBeUndefined();
  });
});

describe('"I certified" keeps a record and can be undone (owner, 2026-12-07)', () => {
  it('a second tap changes nothing; the record says which due date was done; undo puts it back', () => {
    const today = '2026-12-07';
    const once = afterCertifying({ every: 14, next: '2026-12-07' }, today);
    expect(once).toEqual({ every: 14, next: '2026-12-21', done: ['2026-12-07'] });
    expect(certifiedAlready(once, today)).toBe(true);
    expect(afterCertifying(once, today)).toBe(once);
    const pushed = { every: 14 as const, next: '2027-01-18', done: ['2026-12-07', '2026-12-21', '2027-01-04'] };
    expect(certifiedAlready(pushed, today)).toBe(true);
    expect(afterCertifying(pushed, today)).toBe(pushed);
    expect(undoCertifying(pushed)).toEqual({ every: 14, next: '2027-01-04', done: ['2026-12-07', '2026-12-21'] });
    expect(undoCertifying({ every: 14, next: '2026-12-21' })).toEqual({ every: 14, next: '2026-12-21' });
  });
  it('can be tapped again once the next one opens (it stayed off for good, found 2026-12-20)', () => {
    for (const next of ['2026-12-20', '2026-12-21']) {
      const s = { every: 14 as const, next, done: ['2026-12-06'] };
      expect(certifiedAlready(s, '2026-12-19')).toBe(true);
      expect(certifiedAlready(s, '2026-12-20')).toBe(false);
      const after = afterCertifying(s, '2026-12-20');
      expect(after.done).toEqual(['2026-12-06', next]);
      expect(certifyWindow(after)).toEqual({ opens: '2027-01-03', closes: '2027-01-17' });
      expect(afterCertifying(after, '2026-12-20')).toBe(after);
    }
    const weekly = { every: 7 as const, next: '2026-11-29', done: ['2026-11-22'] };
    expect(certifiedAlready(weekly, '2026-11-28')).toBe(true);
    expect(certifiedAlready(weekly, '2026-11-29')).toBe(false);
  });
  it('cleans a stored record', () => {
    expect(cleanCertify({ every: 14, next: '2026-12-21', done: ['Nov 5', '2026-12-07', '2026-12-07', null] })).toEqual({ every: 14, next: '2026-12-21', done: ['2026-12-07'] });
  });
});

describe('the confirmation number for a certification (owner, 2026-12-20)', () => {
  const s = { every: 14 as const, next: '2027-01-03', done: ['2026-12-06', '2026-12-20'] };
  const A = '1111222233334444';
  const B = '5555666677778888';

  it('takes spaces or dashes, and shows in fours', () => {
    for (const typed of [A, '1111 2222 3333 4444', ' 1111-2222-3333-4444 ', '1111\u20132222\u00a03333 4444']) expect(cleanCode(typed)).toBe(A);
    expect(showCode(A)).toBe('1111 2222 3333 4444');
    expect(showCode('AB-12')).toBe('AB-12');
  });

  it('says so when it is not 16 digits, and saves it anyway', () => {
    expect(codeNote('')).toBeNull();
    expect(codeNote('1111 2222 3333 4444')).toBeNull();
    expect(codeNote('1111 2222 3333 444')).toContain("That's 15 digits");
    expect(codeNote('7')).toContain("That's 1 digit,");
    expect(codeNote('AB-12')).toContain("isn't just 16 digits");
    expect(setCertifyCode(s, '2026-12-20', ' 1111 2222 333 ').codes).toEqual({ '2026-12-20': '1111 2222 333' });
  });

  it('stays with its own certification, and comes off when emptied', () => {
    const both = setCertifyCode(setCertifyCode(s, '2026-12-06', A), '2026-12-20', B);
    expect(both).toEqual({ ...s, codes: { '2026-12-06': A, '2026-12-20': B } });
    expect(setCertifyCode(both, '2026-12-06', ' ')).toEqual({ ...s, codes: { '2026-12-20': B } });
    expect(setCertifyCode(setCertifyCode(s, '2026-12-06', A), '2026-12-06', '')).toEqual(s);
    // Not a day on the record: nothing to keep it with.
    expect(setCertifyCode(s, '2026-11-22', A)).toBe(s);
    // Certifying again keeps the numbers; undo takes only the last one's.
    const next = afterCertifying(both, '2027-01-03');
    expect(next.codes).toEqual(both.codes);
    expect(undoCertifying(next)).toEqual(both);
    expect(undoCertifying(both)).toEqual({ every: 14, next: '2026-12-20', done: ['2026-12-06'], codes: { '2026-12-06': A } });
    expect(undoCertifying(undoCertifying(both))).toEqual({ every: 14, next: '2026-12-06' });
  });

  it('is kept when settings are stored and read, and bad stored values are dropped', () => {
    const both = setCertifyCode(setCertifyCode(s, '2026-12-06', A), '2026-12-20', B);
    expect(cleanCertify(JSON.parse(JSON.stringify(both)))).toEqual(both);
    expect(cleanCertify(s)).toEqual(s); // saved before there were numbers
    for (const codes of [null, 'x', 5, [], [A], { '2026-12-20': 5555666677778888 }, { '2026-12-20': null }, { '2026-12-20': '  ' }, { 'Dec 20': A }, { '2026-11-22': A }]) {
      expect(cleanCertify({ ...s, codes })).toEqual(s);
    }
    expect(cleanCertify({ ...s, codes: { '2026-12-06': { a: 1 }, '2026-12-20': '5555-6666-7777-8888' } })).toEqual({ ...s, codes: { '2026-12-20': B } });
  });
});
