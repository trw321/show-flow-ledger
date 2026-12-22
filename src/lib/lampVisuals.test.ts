import { describe, it, expect } from 'vitest';
import { getLampColor, lampFade } from './lampVisuals';

describe('lampFade', () => {
  it('fades the ramp and the red-hot colour into colours a browser takes', () => {
    expect(lampFade(getLampColor(10), 0.5)).toBe('hsla(0, 85%, 16%, 0.5)');
    expect(lampFade('#ff2a12', 0.5)).toBe('#ff2a1280');
    expect(lampFade('#ff2a12', 3)).toBe('#ff2a12ff');
  });
});
