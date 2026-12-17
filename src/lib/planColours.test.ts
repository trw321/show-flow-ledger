import { describe, expect, it } from 'vitest';
import { planColours } from './planColours';

const ev = (title: string, n: number) => ({ title, createdAt: `2026-12-0${n}T10:00:00Z` });

describe('planColours', () => {
  const six = ['Yoga', 'Dentist', 'Dinner', 'Movie', 'Tahoe', 'Mom'].map((t, i) => ev(t, i + 1));
  it('gives six plans six different shades', () => {
    const colour = planColours(six, six.map(e => e.title));
    expect(new Set(six.map(e => colour(e.title))).size).toBe(6);
  });
  it('ignores capitals and spacing, and the order events are stored in', () => {
    const a = planColours(six, ['Movie']);
    const b = planColours([...six].reverse(), ['movie ']);
    expect(a('Movie')).toBe(b('MOVIE'));
  });
  it('a new plan leaves the others as they were', () => {
    const before = planColours(six.slice(0, 5), ['Yoga', 'Tahoe']);
    const after = planColours(six, ['Yoga', 'Tahoe', 'Mom']);
    expect(after('Tahoe')).toBe(before('Tahoe'));
  });
  it('still colours a seventh plan, and one with no name or date added', () => {
    const odd = [...six, ev('Seventh', 7), { title: undefined as unknown as string }];
    const colour = planColours(odd, odd.map(e => e.title));
    expect(colour('Seventh')).toMatch(/^hsl\(var\(--plan-[1-6]\)\)$/);
    expect(colour(undefined as unknown as string)).toMatch(/^hsl\(var\(--plan-[1-6]\)\)$/);
  });
});
