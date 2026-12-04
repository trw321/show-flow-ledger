import { describe, it, expect } from 'vitest';
import { paidFigures, realShiftPay, realVsEstimate } from './paidFigures';
import type { Employer, Income, Job } from './store';
import { EMPTY_PROFILE } from './payerProfile';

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

describe('realVsEstimate: the real number, and how the estimate did', () => {
  const paid = (p: Partial<ReturnType<typeof paidFigures>>) => ({ landed: 0, stubGross: 0, stubNet: 0, stubs: 0, netOnly: 0, paychecks: 1, ...p });
  const est = { gross: 900, net: 700 };
  it('uses the gross when every paycheck has its stub, else the take-home', () => {
    expect(realVsEstimate(paid({ stubs: 1, stubGross: 925.83, stubNet: 718.52, landed: 718.52 }), est)).toMatchObject({ amount: 925.83, basis: 'gross', estimate: 900, mark: '🫴' });
    expect(realVsEstimate(paid({ paychecks: 2, stubs: 1, stubGross: 500, stubNet: 400, netOnly: 300, landed: 700 }), est)).toMatchObject({ amount: 700, basis: 'net', mark: '🤙' });
  });
  it('the take-home when the calendar shows take-home, stub or no stub', () => {
    expect(realVsEstimate(paid({ stubs: 1, stubGross: 925.83, stubNet: 718.52, landed: 718.52 }), est, 'net')).toMatchObject({ amount: 718.52, basis: 'net', estimate: 700 });
    expect(realVsEstimate(paid({ stubs: 1, stubGross: 925.83, stubNet: 718.52, landed: 718.52 }), est, 'gross')).toMatchObject({ amount: 925.83, basis: 'gross' });
  });
  it('low five when more came in, high five when less, hang loose within $25', () => {
    expect(realVsEstimate(paid({ landed: 725.01 }), est)?.mark).toBe('🫴');
    expect(realVsEstimate(paid({ landed: 674.99 }), est)?.mark).toBe('✋');
    expect(realVsEstimate(paid({ landed: 725 }), est)?.mark).toBe('🤙');
    expect(realVsEstimate(paid({ landed: 675 }), est)).toMatchObject({ mark: '🤙', off: -25, said: 'on the estimate' });
  });
  it('no mark without an estimate; nothing without money in', () => {
    expect(realVsEstimate(paid({ landed: 445.3 }), { gross: 0, net: 0 })).toEqual({ amount: 445.3, basis: 'net', estimate: 0, off: 445.3 });
    expect(realVsEstimate(paid({ paychecks: 0 }), est)).toBeNull();
    expect(realVsEstimate(paid({ landed: NaN }), est)).toBeNull();
    expect(realVsEstimate(paid({ landed: 700 }), { gross: NaN, net: NaN })).toMatchObject({ estimate: 0 });
  });
});

describe('realShiftPay: real money in place of the estimate, once it is in (owner, 2026-12-04)', () => {
  // 8 h x $50 = $400 gross; 20% out, so $320 estimated take-home.
  const odeum = { id: 'e', name: 'Odeum', estimatedTaxPercent: 20, createdAt: 'x' } as Employer;
  const job = (id: string, date: string, extra: Partial<Job> = {}) => ({
    id, name: 'ODEUM SHOW', client: 'Odeum', date, startTime: '8:00 AM', endTime: '4:00 PM', hoursWorked: 8,
    status: 'completed', hourlyRate: 50, createdAt: 'x', ...extra,
  }) as Job;
  const a = job('a', '2026-10-05');
  const b = job('b', '2026-10-06');
  // covers: the days the payment was put on by hand.
  const pay = (jobId: string, amount: number, extra: Partial<Income> & { covers?: string[] } = {}) => { const { covers, ...rest } = extra; return ({ id: 'p' + jobId + amount + (extra.id ?? ''), jobId, client: 'Odeum', description: 'Deposit', amount, date: '2026-10-12', status: 'paid', createdAt: 'x', matchProof: { kind: 'deposit', at: 'x', ...(covers ? { covers } : {}) }, ...rest }) as unknown as Income; };
  const stubbed = (jobId: string, amount: number, gross: number, extra: Partial<Income> & { covers?: string[] } = {}) => { const { covers, ...rest } = extra; return pay(jobId, amount, { description: 'Payroll Net Check', proofRef: 'p.jpg', matchProof: { kind: 'stub', at: 'x', read: { amount, gross }, ...(covers ? { covers } : {}) }, ...rest }); };
  const run = (income: Income[], jobs = [a]) => realShiftPay(jobs, income, [odeum], EMPTY_PROFILE);

  it('nothing in: no real figure, the estimate stands', () => {
    expect(run([]).size).toBe(0);
  });

  it('a check or deposit: its take-home, and the gross worked back from it ($330 x 400/320)', () => {
    expect(run([pay('a', 330)]).get('a')).toEqual({ net: 330, gross: 412.5, workedBack: true });
  });

  it("a W-2 job whose estimate takes nothing out can't be worked back: take-home only", () => {
    expect(realShiftPay([a], [pay('a', 330)], [{ ...odeum, estimatedTaxPercent: 0 } as Employer], EMPTY_PROFILE).get('a')).toEqual({ net: 330 });
  });

  it('a pay stub: its gross and its take-home', () => {
    expect(run([stubbed('a', 330, 412.5)]).get('a')).toEqual({ net: 330, gross: 412.5 });
  });

  it('the deposit and the stub for the same pay count once, as the stub', () => {
    expect(run([pay('a', 330), stubbed('a', 330, 412.5, { id: 's' })]).get('a')).toEqual({ net: 330, gross: 412.5 });
  });

  it('one paycheck for two days is shared as their estimates are', () => {
    const short = job('b', '2026-10-06', { hoursWorked: 4, endTime: '12:00 PM' });
    const r = run([stubbed('a', 480, 600, { covers: ['a', 'b'] })], [a, short]);
    expect(r.get('a')).toEqual({ net: 320, gross: 400 });
    expect(r.get('b')).toEqual({ net: 160, gross: 200 });
  });

  it('a check on one day pays the days before it on the same job', () => {
    const r = run([pay('b', 640)], [a, b]);
    expect(r.get('a')).toEqual({ net: 320, gross: 400, workedBack: true });
    expect(r.get('b')).toEqual({ net: 320, gross: 400, workedBack: true });
  });

  it('a part payment keeps the estimate; the rest coming in makes it real', () => {
    // Put on the day by hand, so the day counts as paid either way.
    const first = pay('a', 200, { id: '1', covers: ['a'] });
    expect(run([first]).has('a')).toBe(false);
    const rest = pay('a', 130, { id: '2', date: '2026-10-19', covers: ['a'] });
    const both = run([first, rest]).get('a');
    expect(both?.net).toBeCloseTo(330, 2);
  });

  it('a "Mark paid" tap, pending money, a nonsense amount or a savings-plan payout is not real money', () => {
    for (const p of [
      pay('a', 320, { matchProof: { kind: 'marked', at: 'x' } }),
      pay('a', 320, { status: 'pending' }),
      pay('a', NaN),
      pay('a', 'abc' as unknown as number),
      pay('a', 320, { client: 'IATSE Local 8', description: 'Savings plan payout' }),
    ]) expect(run([p]).has('a')).toBe(false);
  });

  it('a cancelled shift, or one with no hours, gets nothing', () => {
    expect(run([pay('a', 330)], [{ ...a, status: 'cancelled' }]).size).toBe(0);
    expect(run([pay('a', 330)], [{ ...a, hoursWorked: 0, startTime: '', endTime: '' }]).size).toBe(0);
  });

  it('a shift with no rate gets what came in, shared by hours', () => {
    const r = run([pay('a', 300, { covers: ['a', 'b'] })], [{ ...a, hourlyRate: undefined }, { ...b, hourlyRate: undefined, hoursWorked: 4, endTime: '12:00 PM' }]);
    expect(r.get('a')).toEqual({ net: 200 });
    expect(r.get('b')).toEqual({ net: 100 });
  });

  it('paid partly with a stub and partly without: the gross is worked back, not half a stub', () => {
    const r = run([stubbed('a', 200, 250, { id: '1', covers: ['a'] }), pay('a', 130, { id: '2', date: '2026-10-19', covers: ['a'] })]).get('a');
    expect(r?.gross).toBeCloseTo(412.5, 2);
    expect(r?.workedBack).toBe(true);
    expect(r?.net).toBeCloseTo(330, 2);
  });

  it("doesn't trip on messy stored values", () => {
    const messy = [
      pay('a', 330, { date: 'Nov 5' }),
      pay('ghost', 100),
      { ...pay('a', 50), jobId: undefined } as Income,
    ];
    expect(() => run(messy, [a, job('c', 'Nov 5'), { ...b, client: undefined } as unknown as Job])).not.toThrow();
  });
});
