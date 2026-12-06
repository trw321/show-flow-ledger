import { describe, it, expect } from 'vitest';
import { fittingNet, settledPaystub, settleStubRead } from './stubRead';

/** A weekly Local 8 stub through a payroll company, figures as printed (2026-12-06). */
const backstage = {
  employer: 'TEST Productions Inc', payrollCompany: 'TEST Payroll Services, Inc.', job: 'TEST ALL STAR GAME 2026',
  weekOf: '2026-07-14', checkDate: '2026-08-05',
  grossPay: 453.65, netPay: 354.33, totalHours: 444.2, hourlyRate: null,
  earnings: [
    { label: 'Regular Earnings', amount: 145.4, units: 4, rate: 36.35 },
    { label: 'Vacation', amount: 17.45, units: 436.2, rate: 0.04 },
    { label: 'Double Time', amount: 290.8, units: 4, rate: 72.7 },
  ],
  deductions: [
    { label: 'FIT', amount: 14.4, kind: 'tax' }, { label: 'SOC SEC', amount: 28.13, kind: 'tax' }, { label: 'MEDI', amount: 6.58, kind: 'tax' },
    { label: 'PENNSYLVANIA SIT', amount: 13.93, kind: 'tax' }, { label: 'PENNSYLVANIA SUI', amount: 0.32, kind: 'tax' },
    { label: 'PHILADELPHIA CITY TAX', amount: 15.54, kind: 'tax' },
    { label: 'PAC', amount: 4.54, kind: 'dues' }, { label: 'Union Dues', amount: 15.88, kind: 'dues' },
  ],
};

describe('a pay stub checked line by line, not trusted', () => {
  it('reads the stub as printed: 8 hours, $36.35, 4% vacation, $20.42 dues, $354.33 net', () => {
    expect(settleStubRead(backstage)).toEqual({
      hours: 8, rate: 36.35, gross: 453.65, net: 354.33,
      vacation: 17.45, vacationPercent: 4,
      dues: 20.42, duesLines: [{ label: 'PAC', amount: 4.54 }, { label: 'Union Dues', amount: 15.88 }],
      tax: 78.9,
      payrollCompany: 'TEST Payroll Services, Inc.', job: 'TEST ALL STAR GAME 2026', weekOf: '2026-07-14',
    });
  });

  it("never takes a vacation row's dollar base for hours", () => {
    // "Total Units/Hrs 444.20" is 4 + 436.20 + 4.
    expect(settleStubRead({ ...backstage, earnings: [backstage.earnings[1]] }).hours).toBe(8);
    expect(settleStubRead({ ...backstage, earnings: [] }).hours).toBe(444.2);
  });

  it('puts right a net read with two digits swapped, from gross less deductions', () => {
    const s = settleStubRead({ ...backstage, netPay: 345.33 });
    expect(s.net).toBe(354.33);
    expect(s.netFixed).toEqual({ read: 345.33, worked: 354.33 });
  });

  it("keeps a net that's off by more than a swap, and says so", () => {
    const s = settleStubRead({ ...backstage, netPay: 300 });
    expect(s.net).toBe(300);
    expect(s.netOff).toEqual({ read: 300, worked: 354.33 });
  });

  it('counts a printed dues total once beside its parts', () => {
    const s = settleStubRead({ ...backstage, deductions: [...backstage.deductions, { label: 'UNION DUES', amount: 20.42, kind: 'dues' }] });
    expect(s.dues).toBe(20.42);
    expect(s.net).toBe(354.33);
    expect(s.netFixed).toBeUndefined();
  });

  it("sorts a deduction the reader didn't label by its name", () => {
    const s = settleStubRead({ ...backstage, deductions: backstage.deductions.map(d => ({ label: d.label, amount: d.amount })) });
    expect(s.dues).toBe(20.42);
    expect(s.tax).toBe(78.9);
  });

  it('takes the reader as before when it sends no lines', () => {
    expect(settleStubRead({ grossPay: 601.78, netPay: 450.12, totalHours: 11, hourlyRate: 54.7, duesAmount: 21.06, taxAmount: 100, vacationAmount: 30 }))
      .toEqual({ hours: 11, rate: 54.7, gross: 601.78, net: 450.12, dues: 21.06, tax: 100, vacation: 30 });
  });

  it('copes with junk', () => {
    expect(settleStubRead(null)).toEqual({});
    expect(settleStubRead({ grossPay: 'abc', netPay: '354.33', totalHours: -4, earnings: 'x', deductions: [null, { amount: '15.54-', label: 'CITY TAX' }], weekOf: 'Nov 5' }))
      .toEqual({ net: 354.33, tax: 15.54 });
  });
});

describe('a Creative Technology stub read badly (2026-12-06)', () => {
  // As saved: gross 481.42, vacation read as the whole gross, net 40.81 with a
  // digit dropped (the payment reading had 407.81), tax 12.90, other 16.85.
  const raw = { grossPay: 481.42, netPay: 40.81, vacationAmount: 481.42, taxAmount: 12.9, otherDeductions: 16.85, totalHours: 6, hourlyRate: 55.72 };

  it('drops a vacation read as the whole gross', () => {
    expect(settledPaystub(raw)?.vacationAmount).toBeUndefined();
    expect(settledPaystub({ ...raw, vacationAmount: 17.45 })?.vacationAmount).toBe(17.45);
  });

  it('keeps the take-home that fits the gross less deductions', () => {
    expect(fittingNet(settledPaystub(raw), 407.81)).toBe(407.81);
    // Agreeing, or only one reading: as read.
    expect(fittingNet(settledPaystub(raw), 40.81)).toBe(40.81);
    expect(fittingNet(settledPaystub(raw), undefined)).toBe(40.81);
    expect(fittingNet(undefined, 407.81)).toBe(407.81);
    // Over the gross can't be the take-home.
    expect(fittingNet({ grossPay: 481.42, netPay: 407.81 }, 4078.1)).toBe(407.81);
    // Junk stays harmless.
    expect(fittingNet({ grossPay: 'Nov 5', netPay: null } as never, 'x')).toBeUndefined();
  });
});
