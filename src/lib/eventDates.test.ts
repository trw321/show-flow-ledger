import { describe, it, expect } from 'vitest';
import { placePlansByWeekday, planToSave, type ReadPlan } from './eventDates';

// Friday, Dec 4 2026.
const today = new Date(2026, 11, 4, 10, 12);
const plan = (title: string, date: string, weekday: string | null, extra: Partial<ReadPlan> = {}): ReadPlan =>
  ({ title, date, weekday, dateShown: false, startTime: null, endTime: null, location: 'Galaxy', notes: null, ...extra });

describe('placePlansByWeekday: a weekly schedule of day names (Galaxy Grappling, Dec 2026)', () => {
  // As the reader gave it on 2026-12-04: Thursday on a Monday, Sunday before the week.
  const read = [
    plan('No Gi BJJ', '2026-12-07', 'MON'),
    plan('No Gi Fundamentals', '2026-12-09', 'WED'),
    plan('No Gi BJJ', '2026-12-14', 'THU'),
    plan('Leg Locks (No Gi)', '2026-12-15', 'FRI'),
    plan('No Gi BJJ', '2026-12-15', 'FRI'),
    plan('Open Mat (No Gi)', '2026-12-06', 'SUN'),
  ];

  it('puts each class on its own day, next time it comes round', () => {
    expect(placePlansByWeekday(read, today).map(p => p.date)).toEqual([
      '2026-12-07', '2026-12-09', '2026-12-10', '2026-12-04', '2026-12-04', '2026-12-06',
    ]);
  });

  it('counts today: a Friday class read on a Friday is today', () => {
    expect(placePlansByWeekday([plan('Leg Locks', 'x', 'FRI')], today)[0].date).toBe('2026-12-04');
  });

  it('spreads the same day given for several weeks over those weeks', () => {
    const out = placePlansByWeekday([plan('Spin', '2026-12-21', 'MON'), plan('Spin', '2026-12-14', 'MON'), plan('Spin', '2026-12-28', 'Monday')], today);
    expect(out.map(p => p.date)).toEqual(['2026-12-14', '2026-12-07', '2026-12-21']);
  });

  it('keeps a printed date, and anything with no day name, as read', () => {
    const out = placePlansByWeekday([plan('Dentist', '2026-12-10', 'MON', { dateShown: true }), plan('Party', '2026-12-19', null)], today);
    expect(out.map(p => p.date)).toEqual(['2026-12-10', '2026-12-19']);
  });

  it('shrugs off bad values from the reader', () => {
    const odd = [plan('A', 'Nov 5', 'tHu'), plan('B', '2026-12-08', 'Funday'), { title: 'C', date: undefined, weekday: 7 } as unknown as ReadPlan, plan('D', '', 'sat', { dateShown: null })];
    expect(placePlansByWeekday(odd, today).map(p => p.date)).toEqual(['2026-12-10', '2026-12-08', undefined, '2026-12-05']);
  });
});

describe('planToSave', () => {
  it('drops the day hints and blank fields', () => {
    expect(planToSave(plan('No Gi BJJ', '2026-12-07', 'MON', { startTime: '07:00 PM', notes: ' ' }))).toEqual({
      title: 'No Gi BJJ', date: '2026-12-07', startTime: '07:00 PM', endTime: undefined, location: 'Galaxy', notes: undefined,
    });
  });
});
