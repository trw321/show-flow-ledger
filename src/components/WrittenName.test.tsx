import { describe, it, expect } from 'vitest';
import { strokesWritten } from './WrittenName';

describe('the name written at boot', () => {
  it('starts blank and ends whole', () => {
    expect(strokesWritten(0).every(p => p === 0)).toBe(true);
    expect(strokesWritten(1).every(p => p > 0.999)).toBe(true);
  });
  it('writes one stroke at a time, in order', () => {
    const half = strokesWritten(0.5);
    expect(half.filter(p => p > 0 && p < 1)).toHaveLength(1);
    expect([...half].sort((a, b) => b - a)).toEqual(half);
  });
});
