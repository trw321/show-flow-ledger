import { describe, expect, it } from 'vitest';
import { calendarStubsByDate } from './stubMarks';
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
