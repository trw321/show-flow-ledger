import { describe, expect, it } from 'vitest';
import { paidDayOk } from './today';

describe("Mark paid's day (owner, 2026-12-06)", () => {
  it('takes today or an earlier real day', () => {
    expect(paidDayOk('2026-12-06', '2026-12-06')).toBe(true);
    expect(paidDayOk('2026-11-28', '2026-12-06')).toBe(true);
    expect(paidDayOk('2025-02-28', '2026-12-06')).toBe(true);
  });

  it('refuses a day after today, and anything that is not a real day', () => {
    expect(paidDayOk('2026-12-07', '2026-12-06')).toBe(false);
    for (const bad of ['', 'Nov 5', '2026-13-01', '2026-02-30', '12/05/2026', '2026-1-5', 'abc']) {
      expect(paidDayOk(bad, '2026-12-06'), bad).toBe(false);
    }
  });
});
