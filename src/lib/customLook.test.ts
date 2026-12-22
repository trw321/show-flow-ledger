import { describe, it, expect } from 'vitest';
import { DEFAULT_LOOK, cleanLook, contrast, hsl, lookFontsUrl, lookVars, readable } from './customLook';

describe('the look you make yourself', () => {
  it('fills in anything missing or odd', () => {
    expect(cleanLook(null)).toEqual(DEFAULT_LOOK);
    expect(cleanLook({ colors: { page: 'red', accent: '#ff0000' }, r: 900, cell: 'x', fh: 'Papyrus' })).toEqual({ ...DEFAULT_LOOK, colors: { ...DEFAULT_LOOK.colors, accent: '#ff0000' } });
  });
  it('leaves a colour alone when it reads, and lightens it only as far as needed when it does not', () => {
    expect(readable('#8ddaf6', '#122338')).toBe('#8ddaf6');
    for (const c of ['#236f95', '#3926c9', '#a31505']) {
      expect(contrast(c, '#122338')).toBeLessThan(3);
      const ink = readable(c, '#122338');
      expect(contrast(ink, '#122338')).toBeGreaterThanOrEqual(4.5);
      expect(contrast(ink, '#122338')).toBeLessThan(5);
    }
    expect(contrast(readable('#ffee88', '#ffffff'), '#ffffff')).toBeGreaterThanOrEqual(4.5);
  });
  it('writes colours the way the stylesheet does', () => {
    expect(hsl('#ff0000')).toBe('0.0 100.0% 50.0%');
    expect(hsl('#ffffff')).toBe('0.0 0.0% 100.0%');
    expect(lookVars(DEFAULT_LOOK)['--primary']).toBe(hsl('#ffdd33'));
    expect(Object.values(lookVars(DEFAULT_LOOK)).join()).not.toMatch(/NaN|undefined/);
  });
  it('fetches only fonts the app does not already have', () => {
    expect(lookFontsUrl(DEFAULT_LOOK)).toBeUndefined();
    expect(lookFontsUrl({ ...DEFAULT_LOOK, fp: 'Nunito Sans' })).toContain('Nunito+Sans');
  });
});
