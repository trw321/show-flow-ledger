import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import PlanEmoji from './PlanEmoji';
import { CREW } from '@/lib/crewEmoji';
import { spareEmoji, themeEmoji } from '@/lib/planEmoji';

describe('PlanEmoji', () => {
  it('draws every stagehand emoji, and has no drawing left out of the set', () => {
    const set = [...themeEmoji('crew'), ...spareEmoji('crew')];
    expect([...set].sort()).toEqual(Object.keys(CREW).sort());
    for (const e of set) {
      const { container, unmount } = render(<PlanEmoji emoji={e} />);
      expect(container.querySelector('svg')?.childElementCount, e).toBeGreaterThan(0);
      expect(container.textContent).toBe('');
      unmount();
    }
  });
  it('writes any other emoji as it is, and nothing for none', () => {
    expect(render(<PlanEmoji emoji="🦊" />).container.textContent).toBe('🦊');
    expect(render(<PlanEmoji emoji={undefined} />).container.innerHTML).toBe('');
  });
});
