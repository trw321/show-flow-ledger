import { describe, it, expect } from 'vitest';
import { CYCLE, PLAN_KINDS, SEASONS, cleanPlanTheme, nextPlanTheme, planEmojis, planKind, spareEmoji, themeEmoji, type PlanTheme } from './planEmoji';

type Emoji = Parameters<typeof themeEmoji>[0];
const themes = [...CYCLE, ...SEASONS].filter(t => t !== 'season' && t !== 'lines') as Emoji[];
const all = (titles: (string | undefined)[], theme: PlanTheme, inView = '2026-12-10') => {
  const of = planEmojis(titles.map((title, i) => ({ title, createdAt: `2026-01-${10 + i}` })), theme, inView);
  return titles.map(of);
};
const at = (title: string, theme: PlanTheme, inView?: string) => all([title], theme, inView)[0];

describe('plan emoji', () => {
  it('never uses an emoji twice, in one theme or across them, nor one of the calendar’s own marks', () => {
    const seen = new Map<string, string>(['☎️', '🤸', '💰', '🤑', '🔥'].map(e => [e, 'calendar marks']));
    const twice: string[] = [];
    for (const t of themes) {
      expect(themeEmoji(t), t).toHaveLength(PLAN_KINDS.length);
      expect(spareEmoji(t), t).toHaveLength(t === 'crew' ? 1 : 8);
      for (const e of [...themeEmoji(t), ...spareEmoji(t)]) { if (seen.has(e)) twice.push(`${e} ${seen.get(e)} + ${t}`); seen.set(e, t); }
    }
    expect(twice).toEqual([]);
  });
  it('gives every different plan in view its own', () => {
    for (const t of [...CYCLE, ...SEASONS].filter(t => t !== 'lines')) {
      const got = all(['Gym', 'Yoga', 'Swim', 'Blorp', 'Zed', 'Quux', 'Dentist', 'Orthodontist', 'Movie', 'Museum', 'Dinner', 'Lunch with Sam', 'Trip', 'Flight'], t);
      expect(new Set(got).size, t).toBe(got.length);
    }
  });
  it('is one emoji for a plan that repeats, and the first added keeps its kind’s', () => {
    expect(all(['Gym', 'gym ', 'Yoga'], 'critters')).toEqual(['🦍', '🦍', '🐙']);
  });
  it('knows what a plan is from its name', () => {
    const kinds = { 'Dentist 2pm': 'dentist', "Mom's birthday dinner": 'birthday', 'Movie night': 'show', 'Flight to Vegas': 'travel', Gym: 'fitness', 'Vet - Luna': 'pets', 'Date night': 'love', 'Oil change': 'errand', 'Dr. Lee': 'health', 'Union meeting': 'work', Blorp: 'other', Carpet: 'other', '': 'other' };
    for (const [title, kind] of Object.entries(kinds)) expect(planKind(title), title).toBe(kind);
  });
  it('stays true to the kind in every theme', () => {
    expect([at('Dentist', 'critters'), at('Dentist', 'real'), at('Dentist', 'spooky')]).toEqual(['🐊', '🦷', '🧛']);
  });
  it('changes with the month in view when seasonal', () => {
    expect([at('Movie', 'season', '2026-10-31'), at('Movie', 'season', '2026-12-10'), at('Movie', 'season', '2027-07-04')]).toEqual(['👻', '🩰', '🎡']);
  });
  it('keeps an emoji typed in the name, and no other plan takes it', () => {
    expect(all(['Gym', '🦍 zoo day'], 'critters')).toEqual(['🐙', '🦍']);
    expect(at('Pier 39 at 8', 'critters')).toBe('🦊');
  });
  it('copes with bad stored values and more plans than emoji', () => {
    expect(at('Movie', 'season', 'Nov 5')).toBe('🦉');
    expect(all([undefined], 'season', '')).toEqual(['🦊']);
    expect(all(Array.from({ length: 40 }, (_, i) => `Plan ${i}`), 'critters').every(Boolean)).toBe(true);
    expect([cleanPlanTheme('junk'), cleanPlanTheme(undefined), cleanPlanTheme('spooky')]).toEqual(['critters', 'critters', 'spooky']);
  });
  it('cycles all the way round, and a kept season steps back into the cycle', () => {
    let t: PlanTheme = 'critters';
    for (let i = 0; i < CYCLE.length; i++) t = nextPlanTheme(t);
    expect(t).toBe('critters');
    expect(nextPlanTheme('spooky')).toBe('critters');
    expect(at('Movie', 'lines')).toBeUndefined();
  });
});
