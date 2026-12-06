import { describe, expect, it } from 'vitest';
import { calendarStubsByDate, claimStubsByShift } from './stubMarks';
import type { ClaimStub } from './unemployment';
import type { Job } from './store';

const stub = (id: string, employer: string, start: string, end: string, gross: number, extra: Partial<ClaimStub> = {}): ClaimStub =>
  ({ id, employer, start, end, gross, ...extra }) as ClaimStub;

const idsOn = (m: Map<string, ClaimStub[]>, day: string) => (m.get(day) ?? []).map(s => s.id);

describe('past pay stubs on the calendar', () => {
  it('draws a stub over its pay period', () => {
    const m = calendarStubsByDate([stub('a', 'TEST Labor', '2026-03-01', '2026-03-07', 500)], []);
    expect(idsOn(m, '2026-03-01')).toEqual(['a']);
    expect(idsOn(m, '2026-03-07')).toEqual(['a']);
    expect(m.size).toBe(7);
  });

  it('shows the same stub saved under the employer and the payroll company once', () => {
    const m = calendarStubsByDate([
      stub('payroll', 'TEST PAYROLL CO', '2026-01-25', '2026-02-07', 1361.92),
      stub('employer', 'Other Name Inc', '2026-01-25', '2026-02-07', 1361.92),
    ], []);
    expect(idsOn(m, '2026-01-30')).toHaveLength(1);
  });

  it('shows a stub typed twice with a longer period once, keeping the one with a photo', () => {
    const m = calendarStubsByDate([
      stub('long', 'TEST Ops LLC', '2026-07-27', '2026-08-07', 732.8),
      stub('photo', 'TEST Ops LLC', '2026-07-27', '2026-08-02', 732.8, { photo: 'storage:x' }),
    ], []);
    expect(idsOn(m, '2026-07-28')).toEqual(['photo']);
    expect(m.has('2026-08-05')).toBe(false);
  });

  it('does not stack two overlapping stubs from one employer', () => {
    const m = calendarStubsByDate([
      stub('first', 'TEST Labor', '2026-01-25', '2026-02-07', 1000),
      stub('second', 'TEST Labor', '2026-02-01', '2026-02-14', 700),
    ], []);
    expect(idsOn(m, '2026-02-03')).toHaveLength(1);
    expect(idsOn(m, '2026-02-10')).toEqual(['second']);
  });

  it('still stacks two different employers on one day', () => {
    const m = calendarStubsByDate([
      stub('x', 'TEST Alpha', '2026-03-01', '2026-03-07', 100),
      stub('y', 'Zeta Hall', '2026-03-01', '2026-03-07', 200),
    ], []);
    expect(idsOn(m, '2026-03-03').sort()).toEqual(['x', 'y']);
  });

  it('leaves out a stub whose work is already a shift, and survives bad stored dates', () => {
    const job = { id: 'j', client: 'TEST Labor', date: '2026-03-03', status: 'completed' } as Job;
    const m = calendarStubsByDate([
      stub('shift', 'TEST Labor', '2026-03-01', '2026-03-07', 100),
      stub('bad', 'TEST Other', 'Nov 5', '', 100),
      stub('blank', 'TEST Other', '', '', 100),
    ], [job]);
    expect(m.size).toBe(0);
  });
});

describe('a claim pay stub on the shift cards it paid (2026-12-06)', () => {
  const job = (id: string, date: string, client: string, extra: Partial<Job> = {}): Job =>
    ({ id, name: 'TEST ' + id, client, date, status: 'completed', hoursWorked: 8, createdAt: 'x', ...extra }) as Job;
  const jobs = [job('a', '2026-07-14', 'Odeum Hall'), job('b', '2026-07-15', 'Odeum Hall'), job('c', '2026-07-15', 'Rialto'), job('x', '2026-07-16', 'Odeum Hall', { status: 'cancelled' })];

  it('links the shifts picked for it, and only those', () => {
    const m = claimStubsByShift([stub('s', 'Odeum Hall', '2026-07-14', '2026-07-15', 0, { shiftIds: ['a', 'gone', 'x'] })], jobs);
    expect([...m.keys()]).toEqual(['a']);
  });

  it("with none picked, its employer's shifts in its pay period, as the claim counts them", () => {
    const m = claimStubsByShift([stub('s', 'ODEUM HALL', '2026-07-14', '2026-07-16', 800)], jobs);
    expect([...m.keys()].sort()).toEqual(['a', 'b']);
    // Under its payroll company's name too.
    const paid = claimStubsByShift([stub('p', 'Entertainment Partners', '2026-07-14', '2026-07-16', 800)],
      [job('e', '2026-07-14', 'Rialto', { payrollCompany: 'Entertainment Partners' })]);
    expect([...paid.keys()]).toEqual(['e']);
  });

  it('marks nothing for a bulk stub, or one with bad dates', () => {
    expect(claimStubsByShift([stub('year', 'Odeum Hall', '2026-01-01', '2026-12-31', 40000)], jobs).size).toBe(0);
    expect(claimStubsByShift([stub('bad', 'Odeum Hall', 'Nov 5', '', 100)], jobs).size).toBe(0);
  });

  it('a picked stub comes first, and is no longer drawn as its own span', () => {
    const picked = stub('picked', 'Payroll Co', '2026-07-14', '2026-07-14', 400, { shiftIds: ['a'] });
    const wide = stub('wide', 'Odeum Hall', '2026-07-01', '2026-07-31', 900);
    expect(claimStubsByShift([wide, picked], jobs).get('a')?.id).toBe('picked');
    expect(calendarStubsByDate([picked], jobs).size).toBe(0);
  });
});
