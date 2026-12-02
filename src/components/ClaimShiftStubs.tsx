import { useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useData } from '@/lib/DataContext';
import { useUserPrefs } from '@/lib/UserPrefsContext';
import { openShiftAndReturn } from '@/lib/returnSpot';
import { claimDay, claimMoney, claimShiftStubKey, shiftStubsOffClaim, type ClaimStub, type ShiftStubOffClaim } from '@/lib/unemployment';
import type { Job } from '@/lib/store';

/**
 * Pay stubs read on calendar shifts go on the claim by themselves (owner,
 * 2026-12-02: every way a stub comes in should reach the claim), with an
 * Undo. On it, each is a claim stub like any other: believed, its gross
 * counting for the shifts it covers in place of their estimates. One you
 * take off stays off, listed here a tap from going back on.
 */
export default function ClaimShiftStubs({ jobs, from, through }: { jobs: Job[]; from: string; through: string }) {
  const { data } = useData();
  const { prefs, prefsLoaded, setClaimStubs, setClaimShiftSkipped } = useUserPrefs();
  const navigate = useNavigate();
  const off = useMemo(
    () => shiftStubsOffClaim(jobs, data.employers, prefs.claimStubs, from, through),
    [jobs, data.employers, prefs.claimStubs, from, through],
  );
  const skipped = useMemo(() => new Set(prefs.claimShiftSkipped ?? []), [prefs.claimShiftSkipped]);
  const fresh = off.filter(o => !skipped.has(claimShiftStubKey(o.jobId, o.stub)));
  const left = off.filter(o => skipped.has(claimShiftStubKey(o.jobId, o.stub)));

  const add = (list: ShiftStubOffClaim[], byItself = false) => {
    const before = prefs.claimStubs;
    const now = new Date().toISOString();
    const added: ClaimStub[] = list.map(o => ({ ...o.stub, id: crypto.randomUUID(), createdAt: now }));
    const keys = list.map(o => claimShiftStubKey(o.jobId, o.stub));
    setClaimStubs([...before, ...added]);
    if (!byItself) setClaimShiftSkipped((prefs.claimShiftSkipped ?? []).filter(k => !keys.includes(k)));
    const what = added.length === 1 ? `the ${added[0].employer} pay stub from your shift` : `${added.length} pay stubs from your shifts`;
    toast.success(byItself ? `On the claim: ${what}` : `Added ${what} to the claim`, {
      duration: 8000,
      action: { label: 'Undo', onClick: () => { setClaimStubs(before); if (byItself) setClaimShiftSkipped([...(prefs.claimShiftSkipped ?? []), ...keys]); } },
    });
  };

  // New ones go straight on. Keyed by what's new, so it runs once for them.
  // Not before the saved settings are read: the empty defaults would be
  // saved over every stub already on the claim.
  const freshKey = fresh.map(o => claimShiftStubKey(o.jobId, o.stub)).join(',');
  useEffect(() => {
    if (prefsLoaded && fresh.length > 0) add(fresh, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [freshKey, prefsLoaded]);

  if (left.length === 0) return null;

  return (
    <section className="neon-well space-y-2 p-3" data-testid="shift-stubs">
      <div className="flex items-baseline justify-between gap-2">
        <p className="neon-heading text-[hsl(var(--sc-head))]">Shift stubs you took off the claim</p>
        {left.length > 1 && (
          <button type="button" onClick={() => add(left)} className="pixel-button pick-off shrink-0 px-2 py-1 text-[11px] font-bold" data-testid="shift-stubs-all">
            Put all {left.length} back
          </button>
        )}
      </div>
      <p className="text-[11px] text-muted-foreground">
        Pay stubs on your shifts go on the claim by themselves. These you took off; each is a tap from going back.
      </p>
      {left.map(o => (
        <div key={o.jobId + o.stub.start} className="flex items-center gap-2 border-t border-border/50 pt-2 text-[12px]" data-testid="shift-stub">
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">{o.stub.employer}</p>
            <p className="text-[11px] text-mono text-muted-foreground">
              Worked {claimDay(o.stub.start, false)} – {claimDay(o.stub.end, false)}
              {o.stub.hours > 0 ? ` · ${o.stub.hours} h` : ''} · {claimMoney(o.stub.gross)}
            </p>
            <button type="button" onClick={() => openShiftAndReturn(navigate, o.jobId, { path: '/benefits/unemployment' })}
              className="text-[11px] text-[hsl(var(--sc-label))] underline underline-offset-2">
              {(o.stub.shiftIds?.length ?? 1) === 1 ? 'Its shift' : `Its ${o.stub.shiftIds!.length} shifts`}
            </button>
          </div>
          <button type="button" onClick={() => add([o])} className="pixel-button shrink-0 px-2.5 py-1 text-[11px] font-bold" data-testid="shift-stub-add">
            Add to the claim
          </button>
        </div>
      ))}
    </section>
  );
}
