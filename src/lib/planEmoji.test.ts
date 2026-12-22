import { describe, it, expect } from 'vitest';
import { CYCLE, PLAN_KINDS, SEASONS, cleanPlanTheme, nextPlanTheme, planEmoji, planKind, themeEmoji, type PlanTheme } from './planEmoji';

const at = (title: string, theme: PlanTheme, date = '2026-12-10') => planEmoji({ title, date }, theme);

describe('plan emoji', () => {
  it('has a different emoji for every kind of plan in every theme', () => {
    for (const t of [...CYCLE, ...SEASONS].filter(t => t !== 'season' && t !== 'lines')) {
      const all = themeEmoji(t as Parameters<typeof themeEmoji>[0]);
      expect(all, t).toHaveLength(PLAN_KINDS.length);
      expect(new Set(all).size, t).toBe(PLAN_KINDS.length);
    }
  });
  it('knows what a plan is from its name', () => {
    const kinds = { 'Dentist 2pm': 'dentist', "Mom's birthday dinner": 'birthday', 'Movie night': 'show', 'Flight to Vegas': 'travel', Gym: 'fitness', 'Vet - Luna': 'pets', 'Date night': 'love', 'Oil change': 'errand', 'Dr. Lee': 'health', 'Union meeting': 'work', Blorp: 'other', Carpet: 'other', '': 'other' };
    for (const [title, kind] of Object.entries(kinds)) expect(planKind(title), title).toBe(kind);
  });
  it('stays true to the kind in every theme', () => {
    expect([at('Dentist', 'critters'), at('Dentist', 'real'), at('Dentist', 'spooky')]).toEqual(['🐊', '🦷', '🧛']);
  });
  it('changes with the month when seasonal, by the plan’s own day', () => {
    expect(at('Movie', 'season', '2026-10-31')).toBe('👻');
    expect(at('Movie', 'season', '2026-12-10')).toBe('🩰');
    expect(at('Movie', 'season', '2027-07-04')).toBe('🎡');
  });
  it('keeps an emoji typed in the name', () => {
    expect(at('🛹 with Sam', 'spooky')).toBe('🛹');
    expect(at('Pier 39 at 8', 'critters')).toBe('🦊');
  });
  it('copes with bad stored values', () => {
    expect(at('Movie', 'season', 'Nov 5')).toBe('🦉');
    expect(planEmoji({}, 'season')).toBe('🦊');
    expect(cleanPlanTheme('junk')).toBe('critters');
    expect(cleanPlanTheme(undefined)).toBe('critters');
    expect(cleanPlanTheme('spooky')).toBe('spooky');
  });
  it('cycles all the way round, and a kept season steps back into the cycle', () => {
    let t: PlanTheme = 'critters';
    for (let i = 0; i < CYCLE.length; i++) t = nextPlanTheme(t);
    expect(t).toBe('critters');
    expect(nextPlanTheme('spooky')).toBe('critters');
    expect(at('Movie', 'lines')).toBeUndefined();
  });
});
