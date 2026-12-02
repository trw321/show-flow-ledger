import { describe, it, expect } from 'vitest';
import { isSamePaycheck, samePaycheckGroups } from './samePaycheck';
import type { Income } from './store';

const pay = (id: string, amount: number, date: string, extra: Partial<Income> = {}) =>
  ({ id, jobId: 'oar1', client: 'LIVE NATION / MASONIC', description: 'Check', amount, date, status: 'paid', createdAt: 'x', ...extra }) as Income;

describe('one paycheck recorded more than one way', () => {
  // As stored for OAR, Aug 12 2026: the check's photo dated Aug 21, the
  // bank's line for it Aug 22, and a Mark paid tap from before either.
  const photo = pay('check', 458.61, '2026-08-21', { proofRef: 'storage:c.jpg', paymentMethod: 'check', matchProof: { kind: 'check', at: 'x', read: { amount: 458.61 } } });
  const bank = pay('check2', 458.61, '2026-08-22', { description: 'Payroll Check', matchProof: { kind: 'check', at: 'x' } });
  const marked = pay('marked', 541.94, '2026-11-27', { description: 'Marked paid', enteredByHand: true, matchProof: { kind: 'marked', at: 'x', covers: ['oar1', 'oar2'] } });

  it('counts OAR\'s check once, the photo first', () => {
    const groups = samePaycheckGroups([bank, photo], { money: true });
    expect(groups).toHaveLength(1);
    expect(groups[0].first.id).toBe('check');
    expect(groups.reduce((t, g) => t + g.first.amount, 0)).toBe(458.61);
  });

  it('leaves a Mark paid tap out of the money once real pay is in, but still lists it', () => {
    expect(samePaycheckGroups([photo, bank, marked], { money: true }).map(g => g.first.id)).toEqual(['check']);
    expect(samePaycheckGroups([marked], { money: true }).map(g => g.first.id)).toEqual(['marked']);
    expect(samePaycheckGroups([photo, marked]).map(g => g.first.id)).toEqual(['check', 'marked']);
  });

  it('a stub, its check and the deposit are one paycheck', () => {
    const stub = pay('s', 458.61, '2026-08-21', { proofRef: 'storage:s.jpg', matchProof: { kind: 'stub', at: 'x' } });
    const deposit = pay('d', 458.61, '2026-08-24', { matchProof: { kind: 'deposit', at: 'x' } });
    expect(samePaycheckGroups([stub, photo, deposit], { money: true })).toHaveLength(1);
  });

  it('keeps two paychecks two', () => {
    // Two checks photographed.
    expect(isSamePaycheck(photo, { ...photo, proofRef: 'storage:other.jpg', date: '2026-08-22' })).toBe(false);
    // A flat $240 a day, paid day by day on each shift.
    expect(isSamePaycheck(pay('a', 240, '2026-08-21'), pay('b', 240, '2026-08-22', { jobId: 'oar2' }))).toBe(false);
    // A week apart: the next week's check.
    expect(isSamePaycheck(pay('a', 458.61, '2026-08-21'), pay('b', 458.61, '2026-08-28'))).toBe(false);
    // A cent different.
    expect(isSamePaycheck(pay('a', 458.61, '2026-08-21'), pay('b', 458.62, '2026-08-21'))).toBe(false);
  });

  it('copes with messy dates', () => {
    expect(isSamePaycheck(pay('a', 100, 'Nov 5'), pay('b', 100, 'Nov 5'))).toBe(true);
    expect(isSamePaycheck(pay('a', 100, 'Nov 5'), pay('b', 100, '2026-11-05'))).toBe(false);
    expect(isSamePaycheck(pay('a', 100, ''), pay('b', 100, '2026-11-05'))).toBe(false);
    expect(samePaycheckGroups([pay('a', 100, ''), pay('b', 100, 'Nov 5')])).toHaveLength(2);
  });
});
