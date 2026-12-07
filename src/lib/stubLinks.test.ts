import { describe, expect, it } from 'vitest';
import type { Job } from './store';
import type { ClaimStub } from './unemployment';
import { learnedPayers, periodHolds, stubsToSort, tieStub, untieShift, untieStub, outsidePeriodText } from './stubLinks';

const job = (id: string, date: string, client: string, extra: Partial<Job> = {}) =>
  ({ id, date, client, name: 'SHOW', status: 'completed', createdAt: '', ...extra }) as unknown as Job;
const stub = (id: string, employer: string, start: string, end: string, extra: Partial<ClaimStub> = {}): ClaimStub =>
  ({ id, employer, start, end, hours: 8, gross: 400, createdAt: '', ...extra });
const TODAY = '2026-12-06';

describe('stubsToSort', () => {
  it("offers the employer's shifts inside the printed period, ticked, and others in the period unticked", () => {
    const jobs = [
      job('a', '2026-03-16', 'SAMPLE AV SOLUTIONS INC'),
      job('b', '2026-03-18', 'OTHER CO'),
      job('c', '2026-03-24', 'SAMPLE AV SOLUTIONS INC'), // after the period
    ];
    const [s] = stubsToSort([stub('s', 'Sample AV Solutions, Inc.', '2026-03-16', '2026-03-22')], jobs, [], TODAY);
    expect(s.theirs.map(j => j.id)).toEqual(['a']);
    expect(s.others.map(j => j.id)).toEqual(['b']);
    expect(s.outside).toBeUndefined();
  });

  it('never widens the period: a shift just before it is a misread hint, not an offer', () => {
    const jobs = [job('feb3', '2026-02-03', 'SAMPLE THEATRE, LLC')];
    const [s] = stubsToSort([stub('s', 'SAMPLE THEATRE, LLC', '2026-02-08', '2026-02-08')], jobs, [], TODAY);
    expect(s.theirs).toEqual([]);
    expect(s.outside).toEqual({ job: jobs[0], days: -5 });
    expect(outsidePeriodText(-5)).toBe('5 days before its pay period');
  });

  it('skips tied stubs, "none of these" stubs, bulk stubs, and shifts another stub holds', () => {
    const jobs = [job('a', '2026-05-04', 'X CO'), job('b', '2026-05-05', 'X CO')];
    const stubs = [
      stub('tied', 'X CO', '2026-05-03', '2026-05-09', { shiftIds: ['a'] }),
      stub('none', 'X CO', '2026-05-03', '2026-05-09', { noShifts: true }),
      stub('bulk', 'X CO', '2026-01-01', '2026-06-30'),
      stub('open', 'X CO', '2026-05-03', '2026-05-09'),
    ];
    const out = stubsToSort(stubs, jobs, [], TODAY);
    expect(out.map(s => s.stub.id)).toEqual(['open']);
    expect(out[0].theirs.map(j => j.id)).toEqual(['b']);
  });

  it('learns a payroll name from a tie, and forgets it when untied', () => {
    const jobs = [job('old', '2026-01-05', 'CLIENT A'), job('new', '2026-02-02', 'CLIENT A')];
    const tied = [stub('t', 'PAYROLL CO', '2026-01-04', '2026-01-10', { shiftIds: ['old'] }), stub('s', 'PAYROLL CO', '2026-02-01', '2026-02-07')];
    expect(stubsToSort(tied, jobs, [], TODAY)[0].theirs.map(j => j.id)).toEqual(['new']);
    expect(learnedPayers(tied, jobs).get('payroll co')?.has('client a')).toBe(true);
    const untied = untieStub(tied, 't');
    const s = stubsToSort(untied, jobs, [], TODAY).find(x => x.stub.id === 's')!;
    expect(s.theirs).toEqual([]);
    expect(s.others.map(j => j.id)).toEqual(['new']);
  });

  it('copes with messy stored values', () => {
    const jobs = [
      job('bad', 'Nov 5', 'X CO'),
      job('nul', null as unknown as string, 'X CO'),
      job('noclient', '2026-05-04', undefined as unknown as string),
      job('future', '2026-12-20', 'X CO'),
      job('gone', '2026-05-05', 'X CO', { status: 'cancelled' }),
    ];
    const stubs = [stub('s', 'X CO', '2026-05-03', '2026-05-09'), stub('junk', 'X CO', 'Nov 5', null as unknown as string), stub('fut', 'X CO', '2026-12-14', '2026-12-26')];
    const out = stubsToSort(stubs, jobs, [], TODAY);
    expect(out.find(s => s.stub.id === 's')!.others.map(j => j.id)).toEqual(['noclient']);
    expect(out.find(s => s.stub.id === 'fut')!.theirs).toEqual([]);
    expect(out.some(s => s.stub.id === 'junk')).toBe(false);
    expect(periodHolds({ start: 'Nov 5', end: '2026-05-09' }, '2026-05-04')).toBe(false);
  });
});

describe('tying', () => {
  it('ties, marks "none of these", and unties one shift at a time', () => {
    const s = [stub('s', 'X', '2026-05-03', '2026-05-09')];
    expect(tieStub(s, 's', ['a', 'b', 'a'])[0].shiftIds).toEqual(['a', 'b']);
    const none = tieStub(s, 's', []);
    expect(none[0].noShifts).toBe(true);
    expect(tieStub(none, 's', ['a'])[0].noShifts).toBeUndefined();
    const two = tieStub(s, 's', ['a', 'b']);
    expect(untieShift(two, 's', 'a')[0].shiftIds).toEqual(['b']);
    expect(untieShift(untieShift(two, 's', 'a'), 's', 'b')[0].shiftIds).toBeUndefined();
  });
});
