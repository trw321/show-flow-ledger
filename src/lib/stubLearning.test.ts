import { describe, it, expect } from 'vitest';
import { learnFromStubs, acceptSuggestion, dismissSuggestion } from './stubLearning';
import { withContractRule } from './premiums';
import type { PayerProfile } from './payerProfile';
import type { ClaimStub } from './unemployment';
import type { Job, Employer } from './store';

const employer = (over: Partial<Employer> = {}): Employer => ({
  id: 'e1', name: 'GSW Arena LLC', overtimeRule: 'daily', createdAt: '2026-01-01', ...over,
});

// Gross $1080, its 8% vacation ($80 on $1000 of wages) in it. Dues 3.5% of the whole gross is $37.80.
const stubJob = (id: string, over: Partial<NonNullable<Job['stubParsed']>> = {}, job: Partial<Job> = {}): Job => ({
  id, name: 'Show', client: 'GSW Arena LLC', venue: 'V', date: '2026-09-10', status: 'completed', notes: '', createdAt: '2026-01-01',
  stubParsed: { employer: 'GSW Arena LLC', grossPay: 1080, duesAmount: 37.8, taxAmount: 212.3, vacationAmount: 80, ...over },
  ...job,
});
const payer = (over: Partial<PayerProfile> = {}): PayerProfile => ({ locals: [], ...over });

describe('what the stubs teach about a contract (2026-12-06)', () => {
  it('learns the union lines and vacation, each of the whole gross, and never taxes', () => {
    const s = learnFromStubs([stubJob('a')], [employer()]);
    expect(s.find(x => x.field === 'unionDuesPercent')?.suggested).toBe(3.5);
    expect(s.find(x => x.field === 'vacationPercent')?.suggested).toBe(8);
    expect(s.map(x => x.field)).not.toContain('estimatedTaxPercent');
  });

  it("splits PAC from the dues, as the Local 8 stub printed them", () => {
    const s = learnFromStubs([stubJob('a', { grossPay: 453.65, duesAmount: 20.42, duesLines: [{ label: 'PAC', amount: 4.54 }, { label: 'Union Dues', amount: 15.88 }], vacationAmount: 17.45, vacationPercent: 4 })], [employer()]);
    expect(Object.fromEntries(s.map(x => [x.field, x.suggested]))).toEqual({ unionDuesPercent: 3.5, pacPercent: 1, vacationPercent: 4 });
  });

  it("files it under the shift's contract, or its employer when it names none", () => {
    const contract = stubJob('a', {}, { contract: '2023-2028 TEST BASIC' } as Partial<Job>);
    expect(learnFromStubs([contract], [employer()])[0].contractName).toBe('2023-2028 TEST BASIC');
    expect(learnFromStubs([stubJob('b')], [employer()])[0].contractName).toBe('GSW Arena LLC');
  });

  it("stays quiet when the contract, or else the local, already agrees", () => {
    const agreed = withContractRule(payer(), 'GSW Arena LLC', { unionDuesPercent: 3.5, vacationPercent: 8 });
    expect(learnFromStubs([stubJob('a')], [employer()], agreed)).toEqual([]);
    const local = payer({ locals: [{ local: '16', unionDuesPercent: 3.5, vacationPercent: 8 }] });
    expect(learnFromStubs([stubJob('a', {}, { local: 'ia16' })], [employer()], local)).toEqual([]);
  });

  it("says what the app uses today: the local's when the contract has none", () => {
    const local = payer({ locals: [{ local: '16', unionDuesPercent: 3 }] });
    expect(learnFromStubs([stubJob('a', {}, { local: 'ia16' })], [employer()], local).find(x => x.field === 'unionDuesPercent')?.current).toBe(3);
  });

  it('treats one stub as a flag and two as a strong signal, and uses the median', () => {
    expect(learnFromStubs([stubJob('a')], [employer()])[0].strength).toBe('flag');
    const s = learnFromStubs([stubJob('a'), stubJob('b'), stubJob('c', { duesAmount: 200 })], [employer()]).find(x => x.field === 'unionDuesPercent')!;
    expect(s).toMatchObject({ strength: 'strong', sampleCount: 3, suggested: 3.5 });
  });

  it('ignores rounding-level disagreement, and a stub with no gross', () => {
    const near = withContractRule(payer(), 'GSW Arena LLC', { unionDuesPercent: 3.6, vacationPercent: 8 });
    expect(learnFromStubs([stubJob('a')], [employer()], near)).toEqual([]);
    expect(learnFromStubs([stubJob('a', { grossPay: undefined })], [employer()])).toEqual([]);
  });

  it('learns from a claim stub tied to a shift', () => {
    const shift = { ...stubJob('s'), stubParsed: undefined } as Job;
    const claim = { id: 'c', employer: 'GSW Arena LLC', start: '2026-09-06', end: '2026-09-12', hours: 8, gross: 453.65, createdAt: 'x', shiftIds: ['s'],
      dues: 20.42, duesLines: [{ label: 'PAC', amount: 4.54 }, { label: 'Union Dues', amount: 15.88 }], vacation: 17.45, vacationPercent: 4 } as ClaimStub;
    const s = learnFromStubs([shift], [employer()], payer(), [claim]);
    expect(s.map(x => x.field).sort()).toEqual(['pacPercent', 'unionDuesPercent', 'vacationPercent']);
    // Not tied to a shift: nothing to file it under.
    expect(learnFromStubs([shift], [employer()], payer(), [{ ...claim, shiftIds: undefined }])).toEqual([]);
  });

  it('copes with junk stored on a stub', () => {
    const junk = stubJob('a', { grossPay: 'abc' as unknown as number, duesLines: 'x' as unknown as [] });
    expect(learnFromStubs([junk, stubJob('b', { duesLines: [null as unknown as { label: string; amount: number }] })], [employer()])
      .every(s => Number.isFinite(s.suggested))).toBe(true);
  });
});

describe('taking or turning down what was learned', () => {
  it("taken, it's the contract's own figure, and the app stops asking", () => {
    const s = learnFromStubs([stubJob('a')], [employer()]).find(x => x.field === 'unionDuesPercent')!;
    const after = withContractRule(payer(), s.contractName, acceptSuggestion(s));
    expect(after.contractRules?.[0]).toMatchObject({ name: 'GSW Arena LLC', unionDuesPercent: 3.5 });
    expect(learnFromStubs([stubJob('a')], [employer()], after).some(x => x.field === 'unionDuesPercent')).toBe(false);
  });

  it('turned down, it asks again once another stub comes in', () => {
    const s = learnFromStubs([stubJob('a')], [employer()]).find(x => x.field === 'unionDuesPercent')!;
    const after = withContractRule(payer(), s.contractName, dismissSuggestion(undefined, s));
    const fields = learnFromStubs([stubJob('a')], [employer()], after).map(x => x.field);
    expect(fields).not.toContain('unionDuesPercent');
    expect(fields).toContain('vacationPercent');
    expect(learnFromStubs([stubJob('a'), stubJob('b')], [employer()], after).some(x => x.field === 'unionDuesPercent')).toBe(true);
  });
});
