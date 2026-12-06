import { describe, it, expect } from 'vitest';
import { checkTaxPercent, ratesForShift, FICA_PERCENT, type PayerProfile } from './payerProfile';
import { jobPayBreakdown } from './payCalc';
import type { Employer, Job } from './store';

const employer = (extra: Partial<Employer> = {}): Employer => ({ id: 'e1', name: 'TEST Productions', overtimeRule: 'daily', createdAt: 'x', ...extra } as Employer);
const job = (extra: Partial<Job> = {}): Job => ({
  id: 'j1', name: 'TEST GAME', client: 'TEST Productions', date: '2026-07-14', local: 'ia8',
  status: 'completed', hoursWorked: 4, hourlyRate: 36.35, has6th7thDayRule: false, notes: '', createdAt: 'x', ...extra,
} as Job);
const withTax = (tax: PayerProfile['tax']): PayerProfile => ({ tax, locals: [] });

describe('what a check loses to tax, by your settings (2026-12-06)', () => {
  it('standard (the default): Social Security and Medicare, and your federal, state and local rates', () => {
    expect(FICA_PERCENT).toBe(7.65);
    expect(checkTaxPercent(employer(), withTax({}))).toBe(7.65);
    expect(checkTaxPercent(employer(), withTax({ federalEffectivePercent: 3.2, stateTaxPercent: 3.07, localTaxPercent: 3.43 }))).toBe(17.35);
  });

  it('your own: the one percent you set, for every tax together', () => {
    expect(checkTaxPercent(employer(), withTax({ checkTax: 'custom', customCheckTaxPercent: 17.4, federalEffectivePercent: 22 }))).toBe(17.4);
    expect(checkTaxPercent(employer(), withTax({ checkTax: 'custom' }))).toBe(0);
    // An employer's own withholding is more particular than yours.
    expect(checkTaxPercent(employer({ estimatedTaxPercent: 10 }), withTax({ checkTax: 'custom', customCheckTaxPercent: 17.4 }))).toBe(17.65);
  });

  it('exempt: no federal income tax, the rest still', () => {
    expect(checkTaxPercent(employer(), withTax({ checkTax: 'exempt', federalEffectivePercent: 22, stateTaxPercent: 3 }))).toBe(10.65);
    // An employer you said withholds isn't exempt.
    expect(checkTaxPercent(employer({ w4Exempt: false }), withTax({ checkTax: 'exempt', federalEffectivePercent: 22 }))).toBe(29.65);
  });

  it('1099: nothing, unless the employer is W2', () => {
    expect(checkTaxPercent(employer(), withTax({ checkTax: '1099', federalEffectivePercent: 22 }))).toBe(0);
    expect(checkTaxPercent(employer({ workerStatus: 'w2' }), withTax({ checkTax: '1099', federalEffectivePercent: 22 }))).toBe(29.65);
    expect(checkTaxPercent(employer({ workerStatus: '1099' }), withTax({ federalEffectivePercent: 22 }))).toBe(0);
  });

  it('with no tax settings at all, takes only what the employer withholds, as before', () => {
    expect(checkTaxPercent(employer(), { locals: [] })).toBe(0);
    expect(checkTaxPercent(employer({ estimatedTaxPercent: 20 }), { locals: [] })).toBe(20);
  });

  it('copes with junk typed in', () => {
    expect(checkTaxPercent(employer(), withTax({ stateTaxPercent: 'x' as unknown as number, localTaxPercent: -3 }))).toBe(7.65);
  });
});

describe("a contract's own deductions, off the whole gross", () => {
  const payer: PayerProfile = {
    tax: {}, locals: [{ local: 'ia8', unionDuesPercent: 3, vacationPercent: 8 }],
    contractRules: [{ name: 'TEST Productions', unionDuesPercent: 3.5, pacPercent: 1, vacationPercent: 4 }],
  };

  it("comes ahead of the local's, dues and PAC together", () => {
    expect(ratesForShift(job(), employer(), payer)).toMatchObject({ unionDuesPercent: 4.5, vacationPercent: 4 });
    // Another employer's work for the local keeps the local's.
    expect(ratesForShift(job({ client: 'TEST Other' }), employer({ name: 'TEST Other' }), payer)).toMatchObject({ unionDuesPercent: 3, vacationPercent: 8 });
  });

  it('takes the stub\'s figures: 3.5% dues and 1% PAC of $453.65, its 4% vacation in it', () => {
    // 4 straight and 4 double, as on the stub: $436.20 in wages.
    const day = job({ hoursWorked: 8, hourlyRate: 36.35 });
    const stubEmployer = employer({ overtimeRule: 'daily', dailyOvertimeThresholdHours: 4, dailyDoubletimeThresholdHours: 4 } as Partial<Employer>);
    const b = jobPayBreakdown(day, [day], [stubEmployer], payer);
    expect(b.gross).toBeCloseTo(436.2, 2);
    expect(b.vacation).toBeCloseTo(17.45, 2);
    // The stub rounds each line: 15.88 + 4.54.
    expect(b.dues).toBeCloseTo(20.42, 1);
    // Social Security 28.13 and Medicare 6.58 on the stub.
    expect(b.tax).toBeCloseTo(34.71, 1);
  });

  it('takes dues off the vacation too', () => {
    const day = job({ hoursWorked: 4 });
    const b = jobPayBreakdown(day, [day], [employer()], payer);
    const whole = b.gross + b.vacation;
    expect(b.dues).toBeCloseTo(whole * 0.045, 2);
    expect(b.tax).toBeCloseTo(whole * 0.0765, 2);
    expect(b.net).toBeCloseTo(whole - b.dues - b.tax, 2);
  });
});
