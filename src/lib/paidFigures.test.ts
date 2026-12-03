import { describe, it, expect } from 'vitest';
import { paidFigures } from './paidFigures';
import type { Income, Job } from './store';

// Yerba Buena, Sep 2026: $818.67 landed, $991.68 gross on its stub.
const deposit = { id: 'dep', jobId: 'yb1', client: 'YERBA BUENA CTR', description: 'Direct deposit', amount: 818.67, date: '2026-09-25', status: 'paid', createdAt: 'x' } as Income;
const stub = { ...deposit, id: 'stub', description: 'Payroll Net Check', proofRef: 'p.jpg', matchProof: { kind: 'stub', at: 'x', read: { amount: 818.67, gross: 991.68 } } } as Income;

describe('paidFigures: the stub first, each paycheck once', () => {
  it('a deposit alone is take-home only', () => {
    expect(paidFigures([deposit])).toMatchObject({ landed: 818.67, stubs: 0, stubGross: 0, netOnly: 818.67 });
  });

  it('a stub gives the gross and the take-home', () => {
    expect(paidFigures([stub])).toMatchObject({ landed: 818.67, stubs: 1, stubGross: 991.68, stubNet: 818.67, netOnly: 0 });
  });

  it('the deposit and the stub for the same pay count once, as the stub', () => {
    expect(paidFigures([deposit, stub])).toMatchObject({ landed: 818.67, stubs: 1, stubGross: 991.68, netOnly: 0, paychecks: 1 });
  });

  it('another paycheck with no stub adds its take-home', () => {
    const later = { ...deposit, id: 'later', amount: 400, date: '2026-10-09' } as Income;
    expect(paidFigures([stub, later])).toMatchObject({ landed: 1218.67, stubGross: 991.68, netOnly: 400, paychecks: 2 });
  });

  it('leaves out pending money, "Mark paid" taps and junk amounts', () => {
    const pending = { ...deposit, id: 'p', status: 'pending' } as Income;
    const marked = { ...deposit, id: 'm', description: 'Payment — Full project', amount: 459.12, date: '2026-09-12' } as Income;
    const junk = { ...deposit, id: 'j', amount: Number('x'), date: '2026-11-05' } as Income;
    expect(paidFigures([pending, marked, junk, stub]).landed).toBe(818.67);
  });
});

describe('a stub read onto its shift: its gross counts for its payment (Stanford, Sep 2026)', () => {
  const shift = { id: 'st', name: 'STANFORD-BRANDI CARLILE', client: 'Black Point Productions', date: '2026-09-19', status: 'completed', createdAt: 'x',
    stubParsed: { payPeriodStart: '2026-09-14', payPeriodEnd: '2026-09-20', grossPay: 925.83, netPay: 718.52 } } as Job;
  const pay = { id: 'b', jobId: 'st', client: 'Black Point Productions', description: 'Earnings for work period 09/14/2026 - 09/20/2026', amount: 718.52, date: '2026-09-25', status: 'paid', createdAt: 'x' } as Income;

  it('the shift stub whose take-home is this payment gives the gross', () => {
    expect(paidFigures([pay], [shift])).toMatchObject({ stubs: 1, stubGross: 925.83, stubNet: 718.52, netOnly: 0 });
  });

  it('not when the take-home differs, the stub has no gross, or the shift is another', () => {
    expect(paidFigures([{ ...pay, amount: 500 } as Income], [shift]).stubs).toBe(0);
    expect(paidFigures([pay], [{ ...shift, stubParsed: { netPay: 718.52 } } as Job]).stubs).toBe(0);
    expect(paidFigures([{ ...pay, jobId: 'other' } as Income], [shift]).stubs).toBe(0);
    expect(paidFigures([pay]).stubs).toBe(0);
  });

  it('a gross and net read the wrong way round are put right', () => {
    const swapped = { ...shift, stubParsed: { grossPay: 718.52, netPay: 925.83 } } as Job;
    expect(paidFigures([{ ...pay, amount: 718.52 } as Income], [swapped]).stubGross).toBe(925.83);
  });
});
