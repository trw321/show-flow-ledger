import { describe, it, expect } from 'vitest';
import type { Job } from './store';
import { stubOfferWindow, stubShiftOffers } from './stubShiftOffers';
import type { MatchContext } from './paymentMatch';

const shift = (id: string, date: string, extra: Partial<Job> = {}): Job => ({
  id, name: 'TEST Gala', client: 'Odeum Hall', venue: 'Hall', date,
  status: 'completed', hoursWorked: 8, hourlyRate: 50, has6th7thDayRule: false, notes: '', createdAt: 'x', ...extra,
} as Job);

const ctx = (jobs: Job[], paid: string[] = [], taken: string[] = []): MatchContext & { taken: Set<string> } =>
  ({ allJobs: jobs, employers: [], paidJobIds: new Set(paid), taken: new Set(taken) });

describe('where a stub missing its numbers looks for its shifts', () => {
  it('looks in the month before its pay date when it has no pay period (owner: "8-5-26")', () => {
    expect(stubOfferWindow({ paidOn: '2026-08-05' })).toEqual({ from: '2026-07-05', through: '2026-08-05', by: 'month', date: '2026-08-05' });
  });

  it('looks in its pay period when it has one', () => {
    expect(stubOfferWindow({ start: '2026-07-20', end: '2026-07-26', paidOn: '2026-08-05' })).toEqual({ from: '2026-07-20', through: '2026-07-26', by: 'period', date: '2026-08-05' });
  });

  it('takes the only date it has, and gives up on none or a bad one', () => {
    expect(stubOfferWindow({ end: '2026-08-05' })?.from).toBe('2026-07-05');
    expect(stubOfferWindow({})).toBeNull();
    expect(stubOfferWindow({ paidOn: 'Aug 5', start: 'Nov 5', end: '' })).toBeNull();
    // A period read backwards is no period: its date is still used.
    expect(stubOfferWindow({ start: '2026-07-26', end: '2026-07-20' })?.by).toBe('month');
  });
});

describe('the shifts a stub missing its numbers may have paid', () => {
  const july = [
    shift('j1', '2026-07-14'), shift('j2', '2026-07-15'),
    shift('k1', '2026-07-22', { name: 'TEST Launch', client: 'Rialto' }),
    shift('old', '2026-06-20', { name: 'TEST Old', client: 'Rialto' }),
    shift('after', '2026-08-09', { name: 'TEST After', client: 'Rialto' }),
  ];

  it('offers each project with unpaid work in the month before, never work outside it', () => {
    const offers = stubShiftOffers({ paidOn: '2026-08-05' }, ctx(july));
    expect(offers.map(o => o.name).sort()).toEqual(['TEST Gala', 'TEST Launch']);
    const gala = offers.find(o => o.name === 'TEST Gala')!;
    expect(gala.shifts.map(j => j.id)).toEqual(['j1', 'j2']);
    expect(gala.hours).toBe(16);
    expect(gala.estimate).toBe(800);
    expect(gala.employer).toBe('Odeum Hall');
  });

  it('only offers shifts no payment is matched to, and none another stub stands for', () => {
    expect(stubShiftOffers({ paidOn: '2026-08-05' }, ctx(july, ['j1', 'j2'])).map(o => o.name)).toEqual(['TEST Launch']);
    // Part of a project paid: only its unpaid day.
    expect(stubShiftOffers({ paidOn: '2026-08-05' }, ctx(july, ['j1'])).find(o => o.name === 'TEST Gala')!.shifts.map(j => j.id)).toEqual(['j2']);
    expect(stubShiftOffers({ paidOn: '2026-08-05' }, ctx(july, [], ['k1'])).map(o => o.name)).toEqual(['TEST Gala']);
  });

  it("leaves out cancelled shifts, days not worked, and a day off's hours", () => {
    const jobs = [
      shift('c', '2026-07-14', { status: 'cancelled' }),
      shift('none', '2026-07-15', { hoursWorked: 0, startTime: undefined, endTime: undefined }),
      shift('plan', '2026-07-16', { hoursPlanned: true } as Partial<Job>),
      shift('bad', 'Nov 5'),
    ];
    expect(stubShiftOffers({ paidOn: '2026-08-05' }, ctx(jobs))).toEqual([]);
  });

  it("offers only the employer's projects when it names one and has some", () => {
    const offers = stubShiftOffers({ paidOn: '2026-08-05', employer: 'Rialto Inc' }, ctx(july));
    expect(offers.map(o => o.name)).toEqual(['TEST Launch']);
    // Named an employer with nothing here: everything, so the pick is still yours.
    expect(stubShiftOffers({ paidOn: '2026-08-05', employer: 'Nobody Payroll' }, ctx(july))).toHaveLength(2);
  });

  it('knows the shifts by the payroll company printed on the stub (owner, 2026-12-06: Backstage Payroll)', () => {
    const jobs = [...july, shift('p1', '2026-07-18', { name: 'TEST Game', client: 'TEST Stadium', payrollCompany: 'TEST Payroll Services' } as Partial<Job>)];
    const offers = stubShiftOffers({ paidOn: '2026-08-05', employer: 'TEST Productions Inc', payrollCompany: 'TEST Payroll Services, Inc.' }, ctx(jobs));
    expect(offers.map(o => o.name)).toEqual(['TEST Game']);
  });

  it('puts the project its pay fits first, once a gross is read', () => {
    const offers = stubShiftOffers({ paidOn: '2026-08-05', gross: 400 }, ctx(july));
    expect(offers[0].name).toBe('TEST Launch');
    expect(offers[0].match.parts.find(p => p.label === 'Amount')?.points).toBeGreaterThan(0);
  });

  it("doesn't count a missing gross against any project", () => {
    const offers = stubShiftOffers({ paidOn: '2026-08-05' }, ctx(july));
    for (const o of offers) expect(o.match.parts.some(p => p.label === 'Amount')).toBe(false);
  });

  it('looks only in its pay period when it has one', () => {
    expect(stubShiftOffers({ start: '2026-07-20', end: '2026-07-26', paidOn: '2026-08-05' }, ctx(july)).map(o => o.name)).toEqual(['TEST Launch']);
  });

  it('offers nothing without a date to look from', () => {
    expect(stubShiftOffers({ employer: 'Odeum Hall' }, ctx(july))).toEqual([]);
  });
});
