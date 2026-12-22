import { describe, it, expect } from 'vitest';
import { clearRun, cloudBackground } from './stubCloud';

describe('pay stub clouds', () => {
  it('names itself on its longest run of days without a title', () => {
    expect(clearRun(0, 6, [])).toEqual({ from: 0, to: 6 });
    expect(clearRun(0, 6, [{ from: 2, to: 2 }])).toEqual({ from: 3, to: 6 });
    expect(clearRun(1, 3, [{ from: 0, to: 6 }])).toBeNull();
    expect(clearRun(4, 4, [])).toEqual({ from: 4, to: 4 });
  });
  it('draws two puffs of mist and one of colour for every day', () => {
    expect(cloudBackground(3, a => `rgb(0 0 0 / ${a})`).match(/radial-gradient/g)).toHaveLength(9);
  });
});
