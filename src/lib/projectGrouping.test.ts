import { describe, it, expect } from 'vitest';
import { isCallback, sameProject, projectSiblingsToRelabel, projectKeys, projectOf, splitShifts } from './projectGrouping';
import type { Employer, Job } from './store';

const job = (extra: Partial<Job>): Job => ({
  id: 'x', name: 'Portola Fest', client: 'Blackpoint', venue: 'Pier 80',
  date: '2026-09-21', status: 'upcoming', notes: '',
  has6th7thDayRule: false, ...extra,
} as Job);

describe('what a callback is', () => {
  const run = [
    job({ id: 'first', date: '2026-11-08', jobNumber: '2026-3926' }),
    job({ id: 'next', date: '2026-11-09', jobNumber: '2026-3926' }),
    job({ id: 'out', date: '2026-11-21', jobNumber: '2026-3926' }),
  ];
  const of = (id: string, jobs = run) => isCallback(jobs.find(j => j.id === id)!, jobs);

  it('is any day after the start date', () => {
    expect(of('first')).toBe(false);
    expect(of('next')).toBe(true);
    expect(of('out')).toBe(true);
  });

  it('does not need the notes to say so', () => {
    expect(run.every(j => !/cb/i.test(j.notes ?? ''))).toBe(true);
    expect(of('next')).toBe(true);
  });

  it('is never a one-day job, whatever its notes say', () => {
    const parade = [job({ id: 'p', date: '2026-11-04', jobNumber: '2026-3943', notes: 'CB SAME DAY FOR LOAD OUT' })];
    expect(of('p', parade)).toBe(false);
  });

  it('is not a second call on the same day, which is a split', () => {
    const split = [job({ id: 'am', date: '2026-09-19', startTime: '9:00 AM' }), job({ id: 'pm', date: '2026-09-19', startTime: '6:30 PM' })];
    expect(of('am', split)).toBe(false);
    expect(of('pm', split)).toBe(false);
  });

  it('counts both calls of a split on a later day', () => {
    const later = [...run, job({ id: 'late', date: '2026-11-21', jobNumber: '2026-3926', startTime: '6:00 PM' })];
    expect(of('late', later)).toBe(true);
  });

  it('starts from the first day that actually happened', () => {
    const cut = [job({ id: 'gone', date: '2026-11-08', jobNumber: 'X', status: 'cancelled' }), job({ id: 'a', date: '2026-11-09', jobNumber: 'X' }), job({ id: 'b', date: '2026-11-10', jobNumber: 'X' })];
    expect(of('a', cut)).toBe(false);
    expect(of('b', cut)).toBe(true);
    expect(of('gone', cut)).toBe(false);
  });

  it('follows a job however its number is written', () => {
    const mixed = [job({ id: 'a', date: '2026-08-22', jobNumber: '2705' }), job({ id: 'b', date: '2026-08-25', jobNumber: '2026-2705' })];
    expect(of('b', mixed)).toBe(true);
  });
});

describe('sameProject', () => {
  it('matches on the job number when both carry one', () => {
    expect(sameProject(
      job({ id: 'a', jobNumber: '2026-2956' }),
      job({ id: 'b', jobNumber: '2026-2956', name: 'Portola — callback', date: '2026-09-23' }),
    )).toBe(true);
  });

  it('separates different job numbers even with the same name', () => {
    expect(sameProject(
      job({ id: 'a', jobNumber: '2026-2956' }),
      job({ id: 'b', jobNumber: '2026-3011' }),
    )).toBe(false);
  });

  it('falls back to show name and employer when there is no number', () => {
    expect(sameProject(job({ id: 'a' }), job({ id: 'b', date: '2026-09-22' }))).toBe(true);
  });

  it('does not join the same show name under a different employer', () => {
    expect(sameProject(job({ id: 'a' }), job({ id: 'b', client: 'GSW Arena LLC' }))).toBe(false);
  });

  it('ignores case and padding in the name', () => {
    expect(sameProject(job({ id: 'a', name: '  portola fest ' }), job({ id: 'b' }))).toBe(true);
  });

  it('will not group two shifts that have no name', () => {
    expect(sameProject(job({ id: 'a', name: '' }), job({ id: 'b', name: '' }))).toBe(false);
  });
});

describe('projectSiblingsToRelabel', () => {
  const run = [
    job({ id: 'a', jobNumber: '2026-2956', date: '2026-09-21' }),
    job({ id: 'b', jobNumber: '2026-2956', date: '2026-09-22' }),
    job({ id: 'c', jobNumber: '2026-2956', date: '2026-09-23' }),
    job({ id: 'other', jobNumber: '2026-3011', name: 'Warriors', date: '2026-09-21' }),
  ];

  it('offers the rest of the run, never the shift being edited', () => {
    const siblings = projectSiblingsToRelabel(run[0], 'Blackpoint', run);
    expect(siblings.map(j => j.id)).toEqual(['b', 'c']);
  });

  it('leaves a shift already moved to a different employer alone', () => {
    // Someone set that one deliberately — do not sweep it up.
    const mixed = [...run.slice(0, 2), job({ id: 'c', jobNumber: '2026-2956', client: 'Elliott Lewis' })];
    expect(projectSiblingsToRelabel(mixed[0], 'Blackpoint', mixed).map(j => j.id)).toEqual(['b']);
  });

  it('does not reach into a different project', () => {
    const siblings = projectSiblingsToRelabel(run[0], 'Blackpoint', run);
    expect(siblings.some(j => j.id === 'other')).toBe(false);
  });

  it('offers nothing when the shift stands alone', () => {
    expect(projectSiblingsToRelabel(run[3], 'Blackpoint', run)).toEqual([]);
  });

  it('offers nothing when there was no employer to change from', () => {
    expect(projectSiblingsToRelabel(run[0], '', run)).toEqual([]);
  });
});

describe('projectKeys: one answer for every screen', () => {
  const key = (jobs: Job[], employers: Employer[] = []) => {
    const keys = projectKeys(jobs, employers);
    return (id: string) => keys.get(id);
  };

  it('joins a day typed in by hand to the dispatched run it belongs to', () => {
    const of = key([
      job({ id: 'a', name: 'Palace Hotel', jobNumber: '2026-3943', date: '2026-10-24' }),
      job({ id: 'b', name: 'palace hotel ', date: '2026-10-25' }),
    ]);
    expect(of('b')).toBe(of('a'));
  });

  it('keeps two different dispatch numbers apart', () => {
    const of = key([
      job({ id: 'a', jobNumber: '2026-2956' }),
      job({ id: 'b', jobNumber: '2026-3011', date: '2026-09-22' }),
    ]);
    expect(of('a')).not.toBe(of('b'));
  });

  it('does not reach a run weeks away', () => {
    const of = key([
      job({ id: 'a', jobNumber: '2026-2956', date: '2026-09-01' }),
      job({ id: 'b', date: '2026-10-20' }),
    ]);
    expect(of('b')).not.toBe(of('a'));
  });

  it('reads the employer the way pay does, so its spellings agree', () => {
    const blackpoint = { id: 'e1', name: 'Blackpoint', overtimeRule: 'daily', createdAt: 'x' } as Employer;
    const of = key([
      job({ id: 'a', client: 'Blackpoint' }),
      job({ id: 'b', client: 'BLACKPOINT PRODUCTION INC.', date: '2026-09-22' }),
    ], [blackpoint]);
    expect(of('a')).toBe(of('b'));
  });

  it('leaves a shift with no name and no number on its own unless the days touch', () => {
    // Back-to-back (or the same day) for the same employer is one run; see
    // "shifts with no name and no number" below.
    const of = key([job({ id: 'a', name: '' }), job({ id: 'b', name: '', date: '2026-09-24' })]);
    expect(of('a')).not.toBe(of('b'));
  });

  it('treats a job number with and without its year as one project', () => {
    const of = key([
      job({ id: 'a', date: '2026-08-22', jobNumber: '2705' }),
      job({ id: 'b', date: '2026-08-25', jobNumber: '2026-2705' }),
      job({ id: 'c', date: '2025-08-22', jobNumber: '2705' }),
    ]);
    expect(of('a')).toBe(of('b'));
    expect(of('c')).not.toBe(of('a'));
  });

  it('keeps the same show months apart as two projects', () => {
    const of = key([
      job({ id: 'a', date: '2026-03-02' }),
      job({ id: 'b', date: '2026-03-03' }),
      job({ id: 'c', date: '2026-11-02' }),
    ]);
    expect(of('a')).toBe(of('b'));
    expect(of('c')).not.toBe(of('a'));
  });

  it('keeps a run together across a weekend off', () => {
    const of = key([job({ id: 'a', date: '2026-03-06' }), job({ id: 'b', date: '2026-03-09' })]);
    expect(of('a')).toBe(of('b'));
  });

  it('gives the pay matcher the same project', () => {
    const jobs = [
      job({ id: 'a', name: 'Palace Hotel', jobNumber: '2026-3943', date: '2026-10-24' }),
      job({ id: 'b', name: 'Palace Hotel', date: '2026-10-25' }),
    ];
    expect(projectOf(jobs[1], jobs).map(j => j.id).sort()).toEqual(['a', 'b']);
  });
});

describe('splitShifts: a split day is one shift', () => {
  // Aug 12: OAR at the Masonic, a morning call and a night load-out, logged
  // with and without the year on the job number.
  const am = job({ id: 'am', name: 'OAR', client: 'LIVE NATION / MASONIC', date: '2026-08-12', jobNumber: '2026-2626', startTime: '09:00 AM' });
  const pm = job({ id: 'pm', name: 'OAR', client: 'LIVE NATION / MASONIC', date: '2026-08-12', jobNumber: '2626', startTime: '10:30 PM' });
  const ids = (groups: Job[][]) => groups.map(g => g.map(j => j.id));

  it('puts both calls of the day in one shift', () => {
    expect(ids(splitShifts([am, pm]))).toEqual([['am', 'pm']]);
  });

  it('keeps other days and other jobs apart, in order', () => {
    const before = job({ id: 'before', name: 'OAR', client: 'LIVE NATION / MASONIC', date: '2026-08-11', jobNumber: '2026-2626' });
    const other = job({ id: 'other', name: 'Gala', date: '2026-08-12', jobNumber: '2026-3001' });
    expect(ids(splitShifts([before, am, other, pm]))).toEqual([['before'], ['am', 'pm'], ['other']]);
  });

  it('never makes a cancelled call or PTO half of a split', () => {
    expect(ids(splitShifts([am, { ...pm, status: 'cancelled' }]))).toEqual([['am'], ['pm']]);
    expect(ids(splitShifts([{ ...am, pto: true }, pm]))).toEqual([['am'], ['pm']]);
  });

  it('survives a stored date that is not one', () => {
    const bad = job({ id: 'bad', name: 'OAR', date: 'Nov 5' });
    expect(ids(splitShifts([bad, { ...bad, id: 'bad2' }]))).toEqual([['bad', 'bad2']]);
  });
});

describe('projectKeys: shifts with no name and no number', () => {
  // As stored: Bristol Riverside, a Saturday and Sunday offered as one job,
  // no show name and no job number. They were two one-day projects.
  const blank = (id: string, date: string, client = 'Bristol Riverside Theatre') =>
    ({ id, name: '', client, date, status: 'completed', hourlyRate: 0, createdAt: 'x' } as unknown as Job);

  it('joins back-to-back days for the same employer', () => {
    const keys = projectKeys([blank('sat', '2026-06-27'), blank('sun', '2026-06-28')]);
    expect(keys.get('sat')).toBe(keys.get('sun'));
    expect(isCallback(blank('sun', '2026-06-28'), [blank('sat', '2026-06-27'), blank('sun', '2026-06-28')])).toBe(true);
  });

  it('keeps a day with a gap, another employer, or no real date apart', () => {
    const keys = projectKeys([
      blank('sat', '2026-06-27'), blank('next', '2026-06-30'), blank('other', '2026-06-28', 'Someone Else'),
      blank('nov', 'Nov 5'), blank('empty', ''), blank('noone', '2026-06-28', ''),
    ]);
    expect(keys.get('next')).not.toBe(keys.get('sat'));
    expect(keys.get('other')).not.toBe(keys.get('sat'));
    for (const id of ['nov', 'empty', 'noone']) expect(keys.get(id)).toBe('shift:' + id);
  });

  it('never joins a named or numbered shift', () => {
    const named = { ...blank('named', '2026-06-28'), name: 'A Show' } as Job;
    const keys = projectKeys([blank('sat', '2026-06-27'), named]);
    expect(keys.get('named')).not.toBe(keys.get('sat'));
  });
});
