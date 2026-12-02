import { describe, expect, it } from 'vitest';
import { isSavingsPlanPayout, LOCAL8_BENEFITS } from './local8Benefits';
import { rankedProjectsFor, bestProjectFor } from './paymentMatch';
import type { Job } from './store';

describe('Local 8 Supplemental Savings Plan', () => {
  it('knows the plan by its new name and its old one', () => {
    expect(isSavingsPlanPayout('IATSE Local 8 Supplemental Savings Plan')).toBe(true);
    expect(isSavingsPlanPayout('ia8', 'Vacation Fund payout')).toBe(true);
    expect(isSavingsPlanPayout('SUPPLEMENTAL SAVINGS')).toBe(true);
  });

  it('leaves work checks alone', () => {
    expect(isSavingsPlanPayout('ia8', 'Payment — Full project')).toBe(false);
    expect(isSavingsPlanPayout(undefined, '')).toBe(false);
  });

  it('keeps the portal', () => {
    expect(LOCAL8_BENEFITS.portal).toBe('https://iatseweb.asp-benefits.com');
  });

  it('is never matched to a shift, even a Local 8 one right before it', () => {
    const job = { id: 'j', name: 'TEST Show', client: 'ia8', local: '8', date: '2026-11-20', status: 'completed', hourlyRate: 40, hoursWorked: 8, createdAt: '' } as Job;
    const ctx = { allJobs: [job], employers: [], payer: { locals: [] }, paidJobIds: new Set<string>() } as unknown as Parameters<typeof rankedProjectsFor>[1];
    const payout = { amount: 320, date: '2026-11-25', payer: 'IATSE Local 8', description: 'Supplemental Savings Plan' };
    expect(rankedProjectsFor(payout, ctx)).toEqual([]);
    expect(bestProjectFor(payout, ctx)).toBeNull();
    // The same check without the plan's name is still matched as usual.
    expect(rankedProjectsFor({ ...payout, description: undefined }, ctx).length).toBeGreaterThan(0);
  });
});
