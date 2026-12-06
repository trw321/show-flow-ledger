import { describe, it, expect } from 'vitest';
import { typedGross, withTypedGross, shiftFigures } from './shiftGross';
import { claimSummary, lineParts, wagesGross } from './unemployment';
import { realShiftPay } from './paidFigures';
import { EMPTY_PROFILE } from './payerProfile';
import type { Income, Job } from './store';

const shift = (id: string, date: string, extra: Partial<Job> = {}): Job => ({
  id, name: 'TEST Gala', client: 'Odeum Hall', venue: 'Hall', date, status: 'completed', hoursWorked: 8, hourlyRate: 50,
  has6th7thDayRule: false, notes: '', createdAt: 'x', ...extra,
} as Job);
const typed = (j: Job, gross?: number) => ({ ...j, ...withTypedGross(j, gross, 400) });

describe('a gross you type for a shift (2026-12-06)', () => {
  it('is kept as its gross correction, and cleared by a blank', () => {
    const j = typed(shift('a', '2026-07-14'), 453.65);
    expect(typedGross(j)).toBe(453.65);
    expect(j.stubCorrections).toEqual([expect.objectContaining({ field: 'gross', was: 400, now: 453.65 })]);
    expect(typedGross({ ...j, ...withTypedGross(j, undefined, 0) })).toBeUndefined();
    // Other corrections stay.
    const both = { ...shift('b', '2026-07-14'), stubCorrections: [{ field: 'rate' as const, was: 50, now: 36.35, at: 'x' }] };
    expect(withTypedGross(both, 500, 400).stubCorrections?.map(c => c.field)).toEqual(['rate', 'gross']);
  });

  it('copes with junk stored', () => {
    expect(typedGross({ stubCorrections: 'x' as unknown as [] })).toBeUndefined();
    expect(typedGross({ stubCorrections: [null as never, { field: 'gross', was: 0, now: NaN, at: 'x' }] })).toBeUndefined();
    expect(withTypedGross(shift('a', '2026-07-14'), -5, 0).stubCorrections).toEqual([]);
  });

  it('shows on the calendar in place of the estimate, with the take-home it leaves', () => {
    const j = typed(shift('a', '2026-07-14'), 500);
    const f = shiftFigures(j, [j]);
    expect(f).toMatchObject({ gross: 500, typed: true });
    // No dues or tax set: the take-home is all of it.
    expect(f.net).toBe(500);
    expect(shiftFigures(shift('b', '2026-07-14'), [shift('b', '2026-07-14')]).typed).toBe(false);
  });

  it("counts on the claim as known pay, not an estimate, over what a check's stub says", () => {
    const j = typed(shift('a', '2026-07-14'), 453.65);
    const check: Income = { id: 'p', jobId: 'a', date: '2026-08-05', amount: 300, client: 'Odeum Hall', description: 'Pay', status: 'paid', createdAt: 'x',
      matchProof: { kind: 'stub', read: { amount: 300, gross: 420 }, covers: ['a'] } as Income['matchProof'] };
    const s = claimSummary([j], [], EMPTY_PROFILE, '2026-07-12', '2026-07-18', 6, [], {}, false, [check]);
    expect(s.gross).toBe(453.65);
    expect(s.weeks[0].lines[0]).toMatchObject({ gross: 453.65, fromTyped: true, shiftIds: ['a'] });
    expect(s.weeks[0].lines[0].estimated ?? 0).toBe(0);
    expect(wagesGross(j, [j], [], EMPTY_PROFILE)).toBe(453.65);
    expect(realShiftPay([j], [check], [], EMPTY_PROFILE, new Set(['a'])).get('a')).toEqual({ net: 300, gross: 453.65 });
  });
});

describe('the amounts a claim line adds up', () => {
  it('lists each check by its pay date when a week has two', () => {
    expect(lineParts({ gross: 700, byPayDate: { '2026-07-30': { gross: 400, estimated: 0 }, '2026-08-05': { gross: 300, estimated: 0 } } }))
      .toEqual([{ label: 'paid Jul 30', gross: 400 }, { label: 'paid Aug 5', gross: 300 }]);
    expect(lineParts({ gross: 700, byPayDate: { '2026-07-30': { gross: 400, estimated: 0 }, '': { gross: 300, estimated: 300 } } }))
      .toEqual([{ label: 'paid Jul 30', gross: 400 }, { label: 'estimate', gross: 300 }]);
  });

  it('else each pay stub, and nothing when it is one amount', () => {
    expect(lineParts({ gross: 700, stubs: [{ id: 'a', role: 'counted', hours: 4, gross: 400 }, { id: 'b', role: 'counted', hours: 4, gross: 300 }] }))
      .toEqual([{ label: 'stub 1', gross: 400 }, { label: 'stub 2', gross: 300 }]);
    expect(lineParts({ gross: 400, byPayDate: { '2026-07-30': { gross: 400, estimated: 0 } } })).toEqual([]);
    expect(lineParts({ gross: 0 })).toEqual([]);
  });
});
