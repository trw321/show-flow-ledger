import { describe, it, expect } from 'vitest';
import { turnRect } from './StubEditor';

describe('turning a stub a quarter turn', () => {
  // A picture 100 wide and 40 tall turns into one 40 wide and 100 tall.
  it('takes a stamp with it', () => {
    // Top left corner, 10 x 5: after the turn it's at the top right, 5 x 10.
    expect(turnRect({ x: 0, y: 0, w: 10, h: 5 }, 40)).toEqual({ x: 35, y: 0, w: 5, h: 10 });
    // Bottom right corner ends up bottom left.
    expect(turnRect({ x: 90, y: 35, w: 10, h: 5 }, 40)).toEqual({ x: 0, y: 90, w: 5, h: 10 });
  });

  it('comes back where it was after four turns', () => {
    const r = { x: 12, y: 7, w: 30, h: 9 };
    let at = r;
    let size = { w: 100, h: 40 };
    for (let i = 0; i < 4; i++) {
      at = turnRect(at, size.h);
      size = { w: size.h, h: size.w };
    }
    expect(at).toEqual(r);
  });
});
