import { describe, it, expect } from 'vitest';
import type { Income, Job } from './store';
import { EMPTY_PROFILE } from './payerProfile';
import { claimSummary } from './unemployment';
import { canTakeStub, guessMadeReal, paycheckForStub, stubOntoPaycheck } from './stubOnto';
import { proofFromMatch } from './paymentProof';

// Palace of Fine Arts, Oct 16 2026, as it was saved: a split day, a "Mark
// paid" tap from Oct 24, the $503.36 check, and the stub read on the day call.
const shift = { client: 'PALACE OF FINE ARTS', status: 'completed', hourlyRate: 54.09, createdAt: 'x', date: '2026-10-16', name: 'RUSH TRIBUTE', minimumHours: 5 } as const;
const night = { ...shift, id: 'night', startTime: '10:30 PM', endTime: '12:15 AM', hoursWorked: 1.75 } as unknown as Job;
const day = {
  ...shift, id: 'day', startTime: '01:00 PM', endTime: '06:00 PM', hoursWorked: 5, payStubKind: 'stub',
  stubParsed: { netPay: 503.36, employer: 'Palace of the Fine Arts League Inc.', grossPay: 584.17, totalHours: 10, payPeriodStart: '2026-10-12', payPeriodEnd: '2026-10-18' },
} as unknown as Job;
const check = {
  id: 'check', date: '2026-10-23', amount: 503.36, client: 'Palace of the Fine Arts League Inc', description: 'Payroll Check', status: 'paid',
  jobId: 'day', proofRef: 'storage:check.jpg', createdAt: 'x', matchProof: { kind: 'check', at: 'x' },
} as unknown as Income;
const guess = {
  id: 'guess', date: '2026-10-24', amount: 554.4225, client: 'PALACE OF FINE ARTS', description: 'Payment — Full project', status: 'paid',
  jobId: 'night', enteredByHand: true, createdAt: 'x',
} as unknown as Income;
const stubRead = { amount: 503.36, gross: 584.17, payer: 'Palace of the Fine Arts League Inc', date: '2026-10-23' };
const october = (income: Income[]) => claimSummary([night, day], [], EMPTY_PROFILE, '2026-10-01', '2026-10-31', 6, [], {}, false, income);

describe('a pay stub for a paycheck already in', () => {
  it('finds the check it belongs to, never the Mark paid guess', () => {
    expect(paycheckForStub([guess, check], stubRead)?.id).toBe('check');
    // The guess alone isn't a paycheck to file it with.
    expect(paycheckForStub([guess], { amount: 554.42, date: '2026-10-24' })).toBeUndefined();
  });

  it('prefers money in over a stub still waiting', () => {
    const waiting = { ...check, id: 'waiting', status: 'pending', matchProof: { kind: 'stub', at: 'x' } } as Income;
    expect(paycheckForStub([waiting, check], stubRead)?.id).toBe('check');
  });

  it('wants the same take-home to the cent, within ten days, on a real date', () => {
    expect(paycheckForStub([check], { amount: 503.35, date: '2026-10-23' })).toBeUndefined();
    expect(paycheckForStub([check], { amount: 503.36, date: '2026-11-10' })).toBeUndefined();
    expect(paycheckForStub([{ ...check, date: 'Oct 23' } as Income], stubRead)).toBeUndefined();
    expect(paycheckForStub([check], { amount: 0, date: '2026-10-23' })).toBeUndefined();
  });

  it('puts the gross on the check, and keeps the check its own photo and kind', () => {
    const onto = stubOntoPaycheck(check, stubRead, 'storage:stub.jpg');
    expect(onto.proofRef).toBeUndefined();
    expect(onto.matchProof).toMatchObject({ kind: 'check', read: { gross: 584.17, amount: 503.36, payer: 'Palace of the Fine Arts League Inc' } });
  });

  it('makes a deposit with no photo the stub, with its photo', () => {
    const deposit = { ...check, id: 'dep', proofRef: undefined, matchProof: { kind: 'deposit', at: 'x', read: { date: '2026-10-22' } } } as unknown as Income;
    expect(canTakeStub(deposit)).toBe(true);
    const onto = stubOntoPaycheck(deposit, stubRead, 'storage:stub.jpg');
    expect(onto.proofRef).toBe('storage:stub.jpg');
    // The bank's date stays; the stub adds its gross.
    expect(onto.matchProof).toMatchObject({ kind: 'stub', read: { date: '2026-10-22', gross: 584.17 } });
  });

  it("never takes a gross under what landed", () => {
    expect(stubOntoPaycheck(check, { ...stubRead, gross: 400 }).matchProof?.read?.gross).toBeUndefined();
  });
});

describe('a Mark paid guess its paperwork turns up for', () => {
  it('becomes the paycheck, at what landed', () => {
    const proof = proofFromMatch('stub', null, stubRead);
    const real = guessMadeReal({ ...guess, matchProof: { kind: 'marked', at: 'x', covers: ['night', 'day'] } } as Income, 'stub', stubRead, proof);
    expect(real).toMatchObject({ amount: 503.36, date: '2026-10-23', description: 'Pay stub', enteredByHand: false });
    expect(real.matchProof).toMatchObject({ kind: 'stub', covers: ['night', 'day'], read: { gross: 584.17 } });
  });

  it('keeps its own date when the read one is not a date', () => {
    const real = guessMadeReal(guess, 'check', { amount: 503.36, date: '10/23' }, proofFromMatch('check', null, { amount: 503.36 }));
    expect(real.date).toBe('2026-10-24');
  });
});

describe('the claim counts that paycheck once', () => {
  it("counted the stub's gross twice when it was added to the guess (as saved, Dec 4)", () => {
    const guessWithStub = { ...guess, proofRef: 'storage:proof.jpg', matchProof: { kind: 'stub', at: 'x', read: { ...stubRead, payer: 'Jordan Sample' } } } as unknown as Income;
    const w = october([check, guessWithStub]).weeks.find(x => x.weekEnding === '2026-10-17')!;
    expect(w.gross).toBe(1168.34);
  });

  it('counts $584.17 once when the stub goes onto the check and the guess stays a guess', () => {
    const filed = { ...check, ...stubOntoPaycheck(check, stubRead, 'storage:stub.jpg') } as Income;
    const s = october([filed, guess]);
    expect(s.weeks.find(x => x.weekEnding === '2026-10-17')!.gross).toBe(584.17);
    expect(s.employers[0]).toMatchObject({ name: 'PALACE OF FINE ARTS', gross: 584.17, estimated: 0 });
  });

  it("doesn't let a guess given both calls keep the night call's estimate (as fixed in the ledger, Dec 4)", () => {
    // The guess as it is now: marked, both calls picked, the stub's photo and figures kept.
    const marked = { ...guess, proofRef: 'storage:proof.jpg', matchProof: { kind: 'marked', at: 'x', covers: ['night', 'day'], read: stubRead } } as unknown as Income;
    const waiting = { ...check, id: 'waiting', status: 'pending', description: 'Pay stub', matchProof: { kind: 'stub', at: 'x', read: { amount: 503.36 } } } as unknown as Income;
    const s = october([check, marked, waiting]);
    // It was $868.14: the stub's $584.17 on the day call, and the night call's estimate on top.
    expect(s.weeks.find(x => x.weekEnding === '2026-10-17')!.gross).toBe(584.17);
    expect(s.employers[0].estimated).toBe(0);
  });

  it('counts $584.17 once when the guess becomes the paycheck and nothing else was in', () => {
    const real = { ...guess, ...guessMadeReal(guess, 'stub', stubRead, proofFromMatch('stub', null, stubRead)) } as Income;
    const plain = { ...day, stubParsed: undefined } as unknown as Job;
    const s = claimSummary([night, plain], [], EMPTY_PROFILE, '2026-10-01', '2026-10-31', 6, [], {}, false, [real]);
    expect(s.weeks.find(x => x.weekEnding === '2026-10-17')!.gross).toBe(584.17);
  });
});
