import { describe, it, expect } from 'vitest';
import { takeSpokenDate } from './spokenDate';
import { parseExpenseSpeech } from './useVoiceInput';

const T = '2026-12-22'; // a Tuesday
const day = (text: string, today = T) => takeSpokenDate(text, today).date;

describe('a spoken day', () => {
  it('knows days near today', () => {
    expect(['yesterday', 'last night', 'today', 'the day before yesterday', '3 days ago', 'two days ago', 'a week ago'].map(t => day(t)))
      .toEqual(['2026-12-21', '2026-12-21', '2026-12-22', '2026-12-20', '2026-12-19', '2026-12-20', '2026-12-15']);
  });
  it('reads a date every way it is said', () => {
    for (const t of ['dec 20th', 'December 20', 'on Dec. 20th', 'the 20th of December', '20 december', '12/20', '12/20/26', 'December 20th, 2026']) expect(day(t), t).toBe('2026-12-20');
  });
  it('takes the closest year when none is said', () => {
    expect(day('dec 20th', '2027-01-03')).toBe('2026-12-20');
    expect(day('january 4th')).toBe('2027-01-04');
    expect(day('july 4')).toBe('2026-07-04');
    expect(day('dec 20th 2024')).toBe('2024-12-20');
  });
  it('takes a weekday as the one just gone', () => {
    expect([day('friday'), day('last tuesday'), day('tuesday'), day('next friday')]).toEqual(['2026-12-18', '2026-12-15', '2026-12-22', '2026-12-25']);
  });
  it('leaves alone what is not a day', () => {
    for (const t of ['february 30', '40 dollars on lunch', 'december 20 dollars', '1/2 inch cable', 'marching band', 'may i']) expect(day(t), t).toBeUndefined();
  });
});

describe('an expense by voice', () => {
  const say = (t: string) => parseExpenseSpeech(t, T);
  it('sets the date, and keeps it out of the amount and description', () => {
    expect(say('I spent $40 on lunch yesterday')).toEqual({ amount: 40, description: 'lunch', category: 'Meals', date: '2026-12-21' });
    expect(say('on dec 20th I spent 15 on parking')).toEqual({ amount: 15, description: 'parking', category: 'Parking & Tolls', date: '2026-12-20' });
    expect(say('yesterday I spent 60 dollars for gas')).toMatchObject({ amount: 60, description: 'gas', date: '2026-12-21' });
  });
  it('says no date when none was said', () => {
    expect(say('spent 12 dollars on coffee')).toEqual({ amount: 12, description: 'coffee', category: 'Meals', date: undefined });
  });
  it('takes miles as mileage', () => {
    expect(say('drove 42 miles to Moscone on December 20th')).toEqual({ amount: 42, description: 'moscone', category: 'Mileage', date: '2026-12-20' });
  });
});
