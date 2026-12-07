import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { ChevronDown } from 'lucide-react';
import { useData } from '@/lib/DataContext';
import { useUserPrefs } from '@/lib/UserPrefsContext';
import { openShiftAndReturn } from '@/lib/returnSpot';
import { claimDay, claimMoney, isClaimDay, type ClaimStub } from '@/lib/unemployment';
import { outsidePeriodText, stubsToSort, tieStub, untieStub, type StubToSort } from '@/lib/stubLinks';
import { periodText } from '@/lib/stubPeriod';
import { localToday } from '@/lib/today';
import type { Job } from '@/lib/store';
import { cn } from '@/lib/utils';

/**
 * Pay stubs tied to no shift yet, each with the shifts its printed pay period
 * holds: its employer's ticked, the rest there to tick. One tap ties them,
 * with an Undo; "None of these" says it paid work that isn't on the
 * calendar. A shift just outside the period means it was likely misread:
 * the period can be put right here (owner, 2026-12-06). Tying never marks a
 * shift paid: only money coming in does.
 */
export default function StubSort({ only, heading, onDone }: {
  /** Just these stubs (the ones just added); unset is every stub to sort. */
  only?: string[];
  heading?: string;
  /** Every one of `only` is sorted. */
  onDone?: () => void;
}) {
  const { data } = useData();
  const { prefs, setClaimStubs } = useUserPrefs();
  const navigate = useNavigate();
  const stubs = prefs.claimStubs;
  const today = localToday();
  const onlySet = useMemo(() => (only ? new Set(only) : undefined), [only]);
  const list = useMemo(() => stubsToSort(stubs, data.jobs, data.employers, today, onlySet), [stubs, data.jobs, data.employers, today, onlySet]);
  const tied = useMemo(() => (only ? [] : stubs.filter(s => s.shiftIds?.length || s.noShifts).sort((a, b) => b.end.localeCompare(a.end))), [stubs, only]);
  const [open, setOpen] = useState(!!only);
  const [showTied, setShowTied] = useState(false);

  if (list.length === 0 && (only || tied.length === 0)) return null;

  const save = (next: ClaimStub[], said: string) => {
    const before = stubs;
    setClaimStubs(next);
    toast.success(said, { duration: 8000, action: { label: 'Undo', onClick: () => setClaimStubs(before) } });
    if (onlySet && stubsToSort(next, data.jobs, data.employers, today, onlySet).length === 0) onDone?.();
  };
  const shiftsText = (jobs: Job[]) => [...new Set(jobs.map(j => claimDay(j.date, false)))].join(', ');

  return (
    <section className="neon-well space-y-2 p-3" data-testid="stub-sort">
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} className="w-full text-left" data-testid="stub-sort-toggle">
        <p className="neon-heading flex items-center gap-1 text-[hsl(var(--sc-head))]">
          {heading ?? 'Tie pay stubs to shifts'}{list.length > 0 ? ` · ${list.length}` : ''}
          <ChevronDown size={13} className={cn('shrink-0 transition-transform', open && 'rotate-180')} aria-hidden />
        </p>
        <p className="mt-0.5 text-[11px] text-mono text-muted-foreground">
          {list.length > 0 ? 'Each stub with the shifts in its pay period. Tying one doesn\'t mark it paid.' : 'Every stub is tied. Tap to see them.'}
        </p>
      </button>
      {open && list.map(item => <SortRow key={`${item.stub.id}|${item.stub.start}|${item.stub.end}`} item={item} stubs={stubs} save={save} />)}
      {open && !only && tied.length > 0 && (
        <div className="border-t border-border/50 pt-2">
          <button type="button" onClick={() => setShowTied(s => !s)} aria-expanded={showTied} data-testid="stub-tied-toggle"
            className="flex items-center gap-1 text-[11px] text-mono text-[hsl(var(--sc-label))] underline underline-offset-2">
            Tied · {tied.length}<ChevronDown size={12} className={cn('transition-transform', showTied && 'rotate-180')} aria-hidden />
          </button>
          {showTied && tied.map(s => {
            const jobs = (s.shiftIds ?? []).map(id => data.jobs.find(j => j.id === id)).filter((j): j is Job => !!j);
            return (
              <div key={s.id} className="flex items-center gap-2 border-t border-border/30 py-1.5 text-[11px]" data-testid="stub-tied">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{s.employer} · {periodText(s.start, s.end)}</p>
                  {jobs.length > 0 ? (
                    <button type="button" onClick={() => openShiftAndReturn(navigate, jobs[0].id, { path: '/benefits/unemployment' })}
                      className="text-left text-mono text-muted-foreground underline underline-offset-2">
                      {jobs.length === 1 ? 'Its shift' : `Its ${jobs.length} shifts`}: {shiftsText(jobs)}
                    </button>
                  ) : <p className="text-mono text-muted-foreground">{s.noShifts ? 'No shift on the calendar' : 'Its shifts were deleted'}</p>}
                </div>
                <button type="button" onClick={() => save(untieStub(stubs, s.id), `Untied the ${s.employer} stub`)}
                  className="pixel-button pick-off shrink-0 px-2 py-1 text-[11px] font-bold" data-testid="stub-untie">
                  Untie
                </button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function SortRow({ item, stubs, save }: { item: StubToSort; stubs: ClaimStub[]; save: (next: ClaimStub[], said: string) => void }) {
  const { stub, theirs, others, outside } = item;
  const [picked, setPicked] = useState<Set<string>>(() => new Set(theirs.map(j => j.id)));
  const [fixing, setFixing] = useState(false);
  const [start, setStart] = useState(stub.start);
  const [end, setEnd] = useState(stub.end);
  const toggle = (id: string) => setPicked(p => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const ids = [...theirs, ...others].filter(j => picked.has(j.id)).map(j => j.id);
  const days = (jobs: Job[]) => [...new Set(jobs.map(j => claimDay(j.date, false)))].join(', ');

  const savePeriod = () => {
    if (!isClaimDay(start) || !isClaimDay(end) || end < start) { toast.error('Put in a first and last day, in order.'); return; }
    // The days and weeks it was read with hang on the old dates: they go.
    save(stubs.map(s => {
      if (s.id !== stub.id) return s;
      const { days: _d, weeks: _w, week: _k, ...rest } = s;
      return { ...rest, start, end };
    }), `${stub.employer}: pay period now ${periodText(start, end)}`);
    setFixing(false);
  };

  const line = (j: Job, theirsToo: boolean) => (
    <label key={j.id} className="flex items-center gap-2 py-0.5 text-[12px]" data-testid={theirsToo ? 'stub-sort-theirs' : 'stub-sort-other'}>
      <input type="checkbox" checked={picked.has(j.id)} onChange={() => toggle(j.id)} className="h-4 w-4 shrink-0 accent-[hsl(var(--sc-label))]" />
      <span className="text-mono">{claimDay(j.date, false)}</span>
      <span className="min-w-0 truncate">{j.name || 'Shift'}<span className="text-muted-foreground"> · {j.client || 'no employer'}</span></span>
    </label>
  );

  return (
    <div className="space-y-1 border-t border-border/50 pt-2" data-testid="stub-sort-row">
      <p className="truncate text-[12px] font-semibold">{stub.employer}</p>
      <p className="text-[11px] text-mono text-muted-foreground">
        Pay period {periodText(stub.start, stub.end)}{stub.paidOn ? ` · paid ${claimDay(stub.paidOn, false)}` : ''}
        {stub.gross > 0 ? ` · gross ${claimMoney(stub.gross)}` : ''}{stub.net ? ` · net ${claimMoney(stub.net)}` : ''}
        {' · '}
        <button type="button" onClick={() => setFixing(f => !f)} className="text-[hsl(var(--sc-label))] underline underline-offset-2" data-testid="stub-sort-fix">
          {fixing ? 'keep it' : 'fix period'}
        </button>
      </p>
      {outside && !fixing && (
        <p className="text-[11px] text-warning" data-testid="stub-sort-outside">
          Your {outside.job.client} shift on {claimDay(outside.job.date, false)} is {outsidePeriodText(outside.days)}. If the period was read wrong, fix it.
        </p>
      )}
      {fixing && (
        <div className="flex flex-wrap items-end gap-2" data-testid="stub-sort-period">
          <label className="text-[10px] text-muted-foreground">First day
            <input type="date" value={start} onChange={e => setStart(e.target.value)} className="block h-8 rounded-md border border-input bg-background px-1 text-xs text-foreground [color-scheme:dark]" />
          </label>
          <label className="text-[10px] text-muted-foreground">Last day
            <input type="date" value={end} min={start} onChange={e => setEnd(e.target.value)} className="block h-8 rounded-md border border-input bg-background px-1 text-xs text-foreground [color-scheme:dark]" />
          </label>
          <button type="button" onClick={savePeriod} className="pixel-button px-2.5 py-1 text-[11px] font-bold" data-testid="stub-sort-period-save">Save period</button>
        </div>
      )}
      {theirs.map(j => line(j, true))}
      {others.length > 0 && (
        <>
          <p className="pt-0.5 text-[10px] uppercase tracking-wider text-muted-foreground">{theirs.length ? 'Other shifts in its period' : 'Shifts in its period, under other names'}</p>
          {others.map(j => line(j, false))}
        </>
      )}
      {theirs.length === 0 && others.length === 0 && <p className="text-[11px] text-muted-foreground">No shifts on the calendar in its pay period.</p>}
      <div className="flex gap-2 pt-1">
        <button type="button" disabled={ids.length === 0} data-testid="stub-sort-tie"
          onClick={() => save(tieStub(stubs, stub.id, ids), `Tied the ${stub.employer} stub to ${days([...theirs, ...others].filter(j => picked.has(j.id)))}`)}
          className="pixel-button flex-1 px-2 py-1.5 text-[11px] font-bold disabled:opacity-40">
          {ids.length ? `Tie ${ids.length === 1 ? 'this shift' : `these ${ids.length} shifts`}` : 'Tick its shifts'}
        </button>
        <button type="button" onClick={() => save(tieStub(stubs, stub.id, []), `${stub.employer}: not a calendar shift`)} data-testid="stub-sort-none"
          className="pixel-button pick-off px-2 py-1.5 text-[11px] font-bold">
          None of these
        </button>
      </div>
    </div>
  );
}
