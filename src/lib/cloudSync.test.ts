import { describe, it, expect } from 'vitest';
import { buildRows, fromRows } from './cloudSync';
import type { AppData } from './store';

const USER = 'user-1';

const empty: AppData = { jobs: [], expenses: [], income: [], equipment: [], employers: [], events: [], payouts: [], crew: [], crewShifts: [], invoices: [], gearRentals: [] };

const rowsFor = (data: Partial<AppData>, table: string) => {
  const all = buildRows({ ...empty, ...data }, USER);
  return all.find(([t]) => t === table)![1];
};

describe('buildRows', () => {
  it('writes employers before the jobs and children that reference them', () => {
    const order = buildRows(empty, USER).map(([t]) => t);
    expect(order.indexOf('employers')).toBeLessThan(order.indexOf('jobs'));
    expect(order.indexOf('jobs')).toBeLessThan(order.indexOf('expenses'));
    expect(order.indexOf('jobs')).toBeLessThan(order.indexOf('income'));
  });

  it('stamps every row with the signed-in user, so row security accepts it', () => {
    const data: Partial<AppData> = {
      jobs: [{ id: 'j1', name: 'S', client: 'C', venue: 'V', date: '2026-09-10', status: 'completed', notes: '', createdAt: '2026-01-01' }],
      employers: [{ id: 'e1', name: 'C', overtimeRule: 'daily', createdAt: '2026-01-01' }],
      events: [{ id: 'v1', title: 'T', date: '2026-09-10', createdAt: '2026-01-01' }],
    };
    for (const [, rows] of buildRows({ ...empty, ...data }, USER)) {
      for (const r of rows) expect(r.user_id).toBe(USER);
    }
  });

  it('converts camelCase fields to their database columns', () => {
    const [row] = rowsFor({
      jobs: [{
        id: 'j1', name: 'S', client: 'C', venue: 'V', date: '2026-09-10', status: 'completed',
        notes: '', createdAt: '2026-01-01', jobNumber: '2026-2956', hourlyRate: 52.48,
        payrollCompany: 'BLACKPOINT', hoursWorked: 9, mealDuration: 60, mealOnClock: false,
        nightPremiumConfirmed: true, has6th7thDayRule: true,
      }],
    }, 'jobs');
    expect(row.job_number).toBe('2026-2956');
    expect(row.hourly_rate).toBe(52.48);
    expect(row.payroll_company).toBe('BLACKPOINT');
    expect(row.hours_worked).toBe(9);
    expect(row.meal_duration).toBe(60);
    expect(row.meal_on_clock).toBe(false);
    expect(row.night_premium_confirmed).toBe(true);
    expect(row.has_6th_7th_day_rule).toBe(true);
  });

  it('carries the phase 4 corrections and phase 5 dismissals', () => {
    const corrections = [{ field: 'gross' as const, was: 1200, now: 1150, at: '2026-09-16' }];
    const [job] = rowsFor({
      jobs: [{ id: 'j1', name: 'S', client: 'C', venue: 'V', date: '2026-09-10', status: 'completed', notes: '', createdAt: '2026-01-01', stubCorrections: corrections }],
    }, 'jobs');
    expect(job.stub_corrections).toEqual(corrections);

    const dismissed = [{ field: 'estimatedTaxPercent', skipsRemaining: 1, dismissedAt: '2026-09-16' }];
    const [emp] = rowsFor({
      employers: [{ id: 'e1', name: 'C', overtimeRule: 'daily', createdAt: '2026-01-01', dismissedSuggestions: dismissed }],
    }, 'employers');
    expect(emp.dismissed_suggestions).toEqual(dismissed);
  });

  it('sends null rather than undefined or empty string, which Postgres rejects', () => {
    const [row] = rowsFor({
      jobs: [{ id: 'j1', name: 'S', client: 'C', venue: 'V', date: '2026-09-10', status: 'upcoming', notes: '', createdAt: '2026-01-01', startTime: '', endTime: undefined }],
    }, 'jobs');
    expect(row.start_time).toBeNull();
    expect(row.end_time).toBeNull();
    expect(row.hourly_rate).toBeNull();
    expect(Object.values(row).every(v => v !== undefined)).toBe(true);
  });

  it('keeps a false or zero value instead of nulling it', () => {
    const [row] = rowsFor({
      jobs: [{ id: 'j1', name: 'S', client: 'C', venue: 'V', date: '2026-09-10', status: 'completed', notes: '', createdAt: '2026-01-01', mealOnClock: false, mealPenalties: 0, hourlyRate: 0 }],
    }, 'jobs');
    expect(row.meal_on_clock).toBe(false);
    expect(row.meal_penalties).toBe(0);
    expect(row.hourly_rate).toBe(0);
  });

  // An explicit null overrides a column's DEFAULT, so a NOT NULL column with a
  // perfectly good default still fails the constraint. This is what broke the
  // first real backup: every job was rejected on meal_penalties.
  it('never sends null to a NOT NULL column', () => {
    const NOT_NULL: Record<string, string[]> = {
      jobs: ['name', 'client', 'venue', 'date', 'status', 'has_6th_7th_day_rule', 'meal_penalties', 'notes', 'created_at'],
      expenses: ['category', 'description', 'amount', 'date', 'created_at'],
      income: ['client', 'description', 'amount', 'date', 'status', 'created_at'],
      equipment: ['name', 'category', 'status', 'notes', 'created_at'],
    };
    // Everything optional left unset, and required strings left empty — the
    // shape most likely to produce a stray null.
    const data: Partial<AppData> = {
      jobs: [{ id: 'j1', name: 'S', client: '', venue: '', date: '2026-09-10', status: 'upcoming', notes: '', createdAt: '2026-01-01' }],
      expenses: [{ id: 'x1', category: '', description: '', amount: 0, date: '2026-09-10', createdAt: '2026-01-01' }],
      income: [{ id: 'i1', client: '', description: '', amount: 0, date: '2026-09-10', status: 'pending', createdAt: '2026-01-01' }],
      equipment: [{ id: 'q1', name: 'Mic', category: '', status: 'available', notes: '', createdAt: '2026-01-01' }],
    };
    for (const [table, rows] of buildRows({ ...empty, ...data }, USER)) {
      for (const row of rows) {
        for (const col of NOT_NULL[table] ?? []) {
          expect(row[col], `${table}.${col} must not be null`).not.toBeNull();
        }
      }
    }
  });

  it('defaults meal penalties to zero rather than nulling them', () => {
    const [row] = rowsFor({
      jobs: [{ id: 'j1', name: 'S', client: 'C', venue: 'V', date: '2026-09-10', status: 'completed', notes: '', createdAt: '2026-01-01' }],
    }, 'jobs');
    expect(row.meal_penalties).toBe(0);
  });

  it('preserves the local id so a second backup updates rather than duplicates', () => {
    const data = { jobs: [{ id: 'stable-id', name: 'S', client: 'C', venue: 'V', date: '2026-09-10', status: 'completed' as const, notes: '', createdAt: '2026-01-01' }] };
    expect(rowsFor(data, 'jobs')[0].id).toBe('stable-id');
    expect(rowsFor(data, 'jobs')[0].id).toBe('stable-id');
  });
});

// Backing up and restoring must return the same ledger. The risk is the
// restore direction: a null left in place reads as a real value, and a job
// with hourlyRate: null calculates differently from one with none at all.
describe('backup → restore round trip', () => {
  const full: AppData = {
    jobs: [
      { id: 'j1', name: 'Warriors Game', client: 'GSW Arena LLC', venue: 'Chase Center',
        date: '2026-09-10', startTime: '08:00 AM', endTime: '05:00 PM', status: 'completed',
        hoursWorked: 9, hourlyRate: 52.75, mealDuration: 60, mealOnClock: false, mealPenalties: 2,
        meal2Duration: 30, meal2OnClock: true,
        notes: 'dock B', createdAt: '2026-01-01',
        stubCorrections: [{ field: 'gross', was: 1200, now: 1150, at: '2026-09-16' }],
        stubParsed: { employer: 'GSW', totalHours: 24, grossPay: 1266 } },
      // nothing optional set — the shape most likely to come back with nulls
      { id: 'j2', name: 'Bare', client: 'C', venue: 'V', date: '2026-09-21',
        status: 'upcoming', notes: '', createdAt: '2026-01-01' },
    ],
    expenses: [{ id: 'x1', jobId: 'j1', category: 'Parking', description: 'Garage', amount: 45, date: '2026-09-10', createdAt: '2026-01-01' }],
    income: [{ id: 'i1', jobId: 'j1', client: 'GSW', description: 'Check', amount: 612, date: '2026-09-13', status: 'paid', createdAt: '2026-01-01' }],
    equipment: [{ id: 'q1', name: 'SM58', category: '', status: 'available', notes: '', createdAt: '2026-01-01' }],
    employers: [{ id: 'e1', name: 'GSW Arena LLC', overtimeRule: 'daily', unionDuesPercent: 3.5, createdAt: '2026-01-01',
                  dismissedSuggestions: [{ field: 'estimatedTaxPercent', skipsRemaining: 1, dismissedAt: '2026-09-16' }] }],
    events: [{ id: 'v1', title: 'Dentist', date: '2026-09-15', createdAt: '2026-01-01' }],
    payouts: [{ id: 'o1', workerName: 'Sam', amount: 450, date: '2026-09-12', jobRef: '2026-2956', method: 'venmo', notes: 'load out', createdAt: '2026-01-01' }],
    crew: [], crewShifts: [], invoices: [], gearRentals: [],
  };

  const roundTrip = (data: AppData): AppData =>
    fromRows(Object.fromEntries(buildRows(data, 'user-1')));

  it('returns every record', () => {
    const back = roundTrip(full);
    expect(back.jobs).toHaveLength(2);
    expect(back.expenses).toHaveLength(1);
    expect(back.income).toHaveLength(1);
    expect(back.equipment).toHaveLength(1);
    expect(back.employers).toHaveLength(1);
    expect(back.events).toHaveLength(1);
  });

  it('keeps a fully populated job identical', () => {
    const back = roundTrip(full).jobs.find(j => j.id === 'j1')!;
    for (const key of Object.keys(full.jobs[0]) as (keyof typeof full.jobs[0])[]) {
      expect(back[key], `job.${key}`).toEqual(full.jobs[0][key]);
    }
  });

  it('brings unset fields back as undefined, never null', () => {
    const bare = roundTrip(full).jobs.find(j => j.id === 'j2')!;
    expect(bare.hourlyRate).toBeUndefined();
    expect(bare.hoursWorked).toBeUndefined();
    expect(bare.startTime).toBeUndefined();
    expect(bare.stubParsed).toBeUndefined();
    expect(Object.values(bare).every(v => v !== null)).toBe(true);
  });

  it('keeps the phase 4 corrections and phase 5 dismissals through both directions', () => {
    const back = roundTrip(full);
    expect(back.jobs[0].stubCorrections).toEqual(full.jobs[0].stubCorrections);
    expect(back.employers[0].dismissedSuggestions).toEqual(full.employers[0].dismissedSuggestions);
  });

  it('keeps false and zero rather than dropping them', () => {
    const back = roundTrip(full).jobs.find(j => j.id === 'j1')!;
    expect(back.mealOnClock).toBe(false);
    expect(back.mealPenalties).toBe(2);
  });
});

describe('the second meal survives a backup', () => {
  it('writes both meals to their own columns', () => {
    const rows = rowsFor({
      jobs: [{ id: 'j1', name: 'n', client: 'c', venue: 'v', date: '2026-10-06', status: 'completed',
        notes: '', createdAt: '2026-01-01', mealDuration: 60, mealOnClock: false,
        meal2Duration: 30, meal2OnClock: true }],
    }, 'jobs') as Array<Record<string, unknown>>;
    expect(rows[0].meal_duration).toBe(60);
    expect(rows[0].meal_on_clock).toBe(false);
    expect(rows[0].meal2_duration).toBe(30);
    expect(rows[0].meal2_on_clock).toBe(true);
  });

  it('sends null rather than undefined for a shift with one meal', () => {
    const rows = rowsFor({
      jobs: [{ id: 'j1', name: 'n', client: 'c', venue: 'v', date: '2026-10-06', status: 'completed',
        notes: '', createdAt: '2026-01-01', mealDuration: 60, mealOnClock: false }],
    }, 'jobs') as Array<Record<string, unknown>>;
    expect(rows[0].meal2_duration).toBeNull();
    expect(rows[0].meal2_on_clock).toBeNull();
  });

  it('restores a second meal, and leaves it unset when there was none', () => {
    const restored = fromRows({
      jobs: [
        { id: 'j1', name: 'n', client: 'c', venue: 'v', date: '2026-10-06', status: 'completed',
          notes: '', created_at: '2026-01-01', meal_duration: 60, meal_on_clock: false,
          meal2_duration: 30, meal2_on_clock: true },
        { id: 'j2', name: 'n', client: 'c', venue: 'v', date: '2026-10-07', status: 'completed',
          notes: '', created_at: '2026-01-01', meal2_duration: null, meal2_on_clock: null },
      ],
    } as never);
    expect(restored.jobs[0].meal2Duration).toBe(30);
    expect(restored.jobs[0].meal2OnClock).toBe(true);
    expect(restored.jobs[1].meal2Duration).toBeUndefined();
    expect(restored.jobs[1].meal2OnClock).toBeUndefined();
  });
});

describe('a multi-call day survives a backup', () => {
  it('writes the calls and which gaps were paid', () => {
    const rows = rowsFor({
      jobs: [{ id: 'j1', name: 'n', client: 'c', venue: 'v', date: '2026-10-06', status: 'completed',
        notes: '', createdAt: '2026-01-01', hoursWorked: 11,
        callTimeline: '8-10, 11-3, 4-7', callGapsOnClock: [false, true] }],
    }, 'jobs') as Array<Record<string, unknown>>;
    expect(rows[0].call_timeline).toBe('8-10, 11-3, 4-7');
    expect(rows[0].call_gaps_on_clock).toEqual([false, true]);
  });

  it('sends null for an ordinary single-call shift', () => {
    const rows = rowsFor({
      jobs: [{ id: 'j1', name: 'n', client: 'c', venue: 'v', date: '2026-10-06', status: 'completed',
        notes: '', createdAt: '2026-01-01', hoursWorked: 9 }],
    }, 'jobs') as Array<Record<string, unknown>>;
    expect(rows[0].call_timeline).toBeNull();
    expect(rows[0].call_gaps_on_clock).toBeNull();
  });

  it('restores them, and leaves them unset when there were none', () => {
    const restored = fromRows({
      jobs: [
        { id: 'j1', name: 'n', client: 'c', venue: 'v', date: '2026-10-06', status: 'completed',
          notes: '', created_at: '2026-01-01', call_timeline: '8-10, 11-3, 4-7', call_gaps_on_clock: [false, true] },
        { id: 'j2', name: 'n', client: 'c', venue: 'v', date: '2026-10-07', status: 'completed',
          notes: '', created_at: '2026-01-01', call_timeline: null, call_gaps_on_clock: null },
      ],
    } as never);
    expect(restored.jobs[0].callTimeline).toBe('8-10, 11-3, 4-7');
    expect(restored.jobs[0].callGapsOnClock).toEqual([false, true]);
    expect(restored.jobs[1].callTimeline).toBeUndefined();
    expect(restored.jobs[1].callGapsOnClock).toBeUndefined();
  });
});

describe('crew payments back up with everything else', () => {
  it('write to their own table', () => {
    const rows = rowsFor({
      payouts: [{ id: 'o1', workerName: 'Sam', amount: 450, date: '2026-09-12', method: 'venmo', createdAt: '2026-01-01' }],
    }, 'payouts') as Array<Record<string, unknown>>;
    expect(rows).toHaveLength(1);
    expect(rows[0].worker_name).toBe('Sam');
    expect(rows[0].amount).toBe(450);
    expect(rows[0].user_id).toBe(USER);
  });

  it('come back exactly as they went', () => {
    const payouts = [{ id: 'o1', workerName: 'Sam', amount: 450, date: '2026-09-12', jobRef: '2026-2956', method: 'venmo' as const, notes: 'load out', createdAt: '2026-01-01' }];
    const all = buildRows({ ...empty, payouts }, USER);
    const raw = Object.fromEntries(all.map(([t, rows]) => [t, rows])) as never;
    const restored = fromRows(raw);
    expect(restored.payouts).toEqual(payouts);
  });

  it('restore as an empty list for an account that never had any', () => {
    expect(fromRows({} as never).payouts).toEqual([]);
  });
});

// Every field the app keeps has to have somewhere to go in the database, or
// a sync quietly loses it: a payment's method, four employer settings and a
// shift's role and PTO all went missing this way before anyone noticed.
describe('every field survives the trip to the database and back', () => {
  const job: AppData['jobs'][number] = {
    id: 'j1', jobNumber: '2026-1', name: 'Gala', client: 'Odeum', venue: 'Hall', date: '2026-10-10',
    startTime: '08:00 AM', endTime: '05:00 PM', status: 'completed', paySchedule: 'weekly', payPeriodStart: '2026-10-05',
    payrollCompany: 'EP', hourlyRate: 52, minimumHours: 5, has6th7thDayRule: true, steward: 'Sam', parkingCost: 20,
    hoursWorked: 9, mealDuration: 60, mealOnClock: false, dayRate: 400, dayRateHours: 10, payStubKind: 'check',
    hoursPlanned: true, local: 'ia16', needsReview: true, callTimeline: '8-12, 1-5', callGapsOnClock: [false],
    meal2Duration: 30, meal2OnClock: true, extraMeals: [{ duration: 30, onClock: false }], mealPenalties: 1, nightPremiumConfirmed: false, nightPremiumActualHours: 1.5, forcedCallForfeited: true,
    attachments: ['a'], payStub: 'storage:x', stubParsed: { netPay: 400 }, stubCorrections: [{ field: 'net', was: 1, now: 2, at: 'x' }],
    contract: '2023-2028 BASIC ENTERTAINMENT', role: 'A1', pto: true, notes: 'n', createdAt: '2026-10-01T00:00:00.000Z', modifiedAt: '2026-10-02T00:00:00.000Z',
  };
  const employer: AppData['employers'][number] = {
    id: 'e1', name: 'Odeum', workerStatus: '1099', roles: [{ name: 'A1', hourlyRate: 62 }], ptoEarnHours: 1,
    ptoPerHoursWorked: 30, ptoStartingHours: 4, defaultHourlyRate: 50, payrollCompany: 'EP', timekeepingApp: 'Wrapbook',
    paySchedule: 'weekly', overtimeRule: 'daily', dailyOvertimeThresholdHours: 8, dailyDoubletimeThresholdHours: 12,
    weeklyOvertimeThresholdHours: 40, overtimeMultiplier: 1.5, doubletimeMultiplier: 2, nightPremiumEnabled: true,
    nightPremiumStartHour: 0, nightPremiumEndHour: 6, nightPremiumMultiplier: 2, defaultDayRate: 400, dayRateHours: 10,
    retirementMatchPercent: 6, roundUpToWholeHours: true, postMealMinimumHours: 2, mealPenaltyAfterHours: 5,
    unionDuesPercent: 3.5, unionLocal: '16', estimatedTaxPercent: 20, filingStatus: 'married_jointly', lateArrivalRule: 'actual_clock_in',
    taxProfiles: [{ taxYear: 2026, state: 'CA', filingStatus: 'married_jointly', w4Exempt: true, federalWithholdingPercent: 0, stateTaxPercent: 6, stateDisabilityPercent: 1.1 }],
    w4Exempt: true, vacationPercent: 8,
    firstCheckWeeks: 3, payLagDays: 30, payPeriodStart: '2026-11-01', contract: 'ia16-basic', minimumCallHours: 5, sixthSeventhDayRule: true,
    dismissedSuggestions: [{ field: 'x', skipsRemaining: 1, dismissedAt: 'x' }], notes: 'n',
    createdAt: '2026-10-01T00:00:00.000Z', modifiedAt: '2026-10-02T00:00:00.000Z',
  };
  const income: AppData['income'][number] = {
    id: 'i1', jobId: 'j1', client: 'Odeum', description: 'Check', amount: 400, date: '2026-10-12', status: 'paid',
    paymentMethod: 'check', enteredByHand: true, invoiceNumber: '77', createdAt: '2026-10-01T00:00:00.000Z', modifiedAt: '2026-10-02T00:00:00.000Z',
  };
  const member: AppData['crew'][number] = {
    id: 'c1', name: 'Jamie Torres', role: 'A2', payRate: 40, billRate: 55, phone: '555', email: 'j@x', notes: 'n',
    createdAt: '2026-10-01T00:00:00.000Z', modifiedAt: '2026-10-02T00:00:00.000Z',
  };
  const booking: AppData['crewShifts'][number] = {
    id: 's1', crewId: 'c1', date: '2026-10-10', startTime: '08:00 AM', endTime: '06:00 PM', jobId: 'j1',
    place: 'Hall', notes: 'n', hoursWorked: 10, rate: 45, payoutId: 'p1',
    createdAt: '2026-10-01T00:00:00.000Z', modifiedAt: '2026-10-02T00:00:00.000Z',
  };
  const invoice: AppData['invoices'][number] = {
    id: 'v1', number: 'INV-0001', client: 'Odeum', clientEmail: 'ap@odeum', clientAddress: '1 Main',
    issueDate: '2026-10-12', dueDate: '2026-11-11', notes: 'Zelle',
    lines: [{ description: 'Oct 10 · Gala', quantity: 9, rate: 52, amount: 494, jobId: 'j1' }, { description: 'Jamie', quantity: 10, rate: 55, amount: 550, crewShiftId: 's1' }],
    status: 'paid', paidIncomeIds: ['i1'], createdAt: '2026-10-01T00:00:00.000Z', modifiedAt: '2026-10-02T00:00:00.000Z',
  };
  const gear: AppData['equipment'][number] = {
    id: '9a000000-0000-4000-8000-000000000001', name: 'Wireless mic', category: 'Audio', status: 'available', notes: 'case 2',
    serialNumber: 'S1', purchaseDate: '2025-02-01', value: 600, quantity: 4, dayRate: 40, weekRate: 120, createdAt: '2026-12-01T00:00:00.000Z',
  };
  const rental: AppData['gearRentals'][number] = {
    id: '9a000000-0000-4000-8000-000000000002', client: 'Odeum', phone: '4155550100', startDate: '2026-12-23', endDate: '2026-12-25',
    items: [{ equipmentId: gear.id, name: 'Wireless mic', quantity: 2, dayRate: 40, weekRate: 120 }], price: 200, deposit: 100, depositBack: true,
    outOn: '2026-12-23', backOn: '2026-12-25', notes: 'one clip missing', createdAt: '2026-12-01T00:00:00.000Z',
  };
  const back = fromRows(Object.fromEntries(buildRows({ ...empty, equipment: [gear], gearRentals: [rental], jobs: [job], employers: [employer], income: [income], crew: [member], crewShifts: [booking], invoices: [invoice] }, USER)));

  it('keeps every field of a shift', () => expect(back.jobs[0]).toEqual(job));
  it('keeps every field of an employer', () => expect(back.employers[0]).toEqual(employer));
  it('keeps every field of a payment', () => expect(back.income[0]).toEqual(income));
  it('keeps every field of a crew member', () => expect(back.crew[0]).toEqual(member));
  it('keeps every field of a crew shift', () => expect(back.crewShifts[0]).toEqual(booking));
  it('keeps every field of gear and of a rental', () => { expect(back.equipment[0]).toEqual(gear); expect(back.gearRentals[0]).toEqual(rental); });
  it('keeps every field of an invoice', () => expect(back.invoices[0]).toEqual(invoice));
});
