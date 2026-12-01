import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useData } from '@/lib/DataContext';
import { useUserPrefs } from '@/lib/UserPrefsContext';
import { openShiftAndReturn } from '@/lib/returnSpot';
import { claimDay, claimMoney, shiftStubsOffClaim, type ClaimStub, type ShiftStubOffClaim } from '@/lib/unemployment';
import type { Job } from '@/lib/store';

/**
 * Pay stubs read on calendar shifts that the claim doesn't have yet, each a
 * tap from the claim. Added, it's a claim stub like any other: believed, its
 * pay counting for the shifts it covers in place of their estimates, with the
 * usual choices on it. Nothing shows when every one is on the claim.
 */
export default function ClaimShiftStubs({ jobs, from, through }: { jobs: Job[]; from: string; through: string }) {
  const { data } = useData();
  const { prefs, setClaimStubs } = useUserPrefs();
  const navigate = useNavigate();
  const off = useMemo(
    () => shiftStubsOffClaim(jobs, data.employers, prefs.claimStubs, from, through),
    [jobs, data.employers, prefs.claimStubs, from, through],
  );
  if (off.length === 0) return null;

  const add = (list: ShiftStubOffClaim[]) => {
    const before = prefs.claimStubs;
    const now = new Date().toISOString();
    const added: ClaimStub[] = list.map(o => ({ ...o.stub, id: crypto.randomUUID(), createdAt: now }));
    setClaimStubs([...before, ...added]);
    toast.success(added.length === 1 ? `Added the ${added[0].employer} stub to the claim` : `Added ${added.length} stubs to the claim`, {
      duration: 8000, action: { label: 'Undo', onClick: () => setClaimStubs(before) },
    });
  };

  return (
    <section className="neon-well space-y-2 p-3" data-testid="shift-stubs">
      <div className="flex items-baseline justify-between gap-2">
        <p className="neon-heading text-[hsl(var(--sc-head))]">On your shifts, not on the claim</p>
        {off.length > 1 && (
          <button type="button" onClick={() => add(off)} className="pixel-button pick-off shrink-0 px-2 py-1 text-[11px] font-bold" data-testid="shift-stubs-all">
            Add all {off.length}
          </button>
        )}
      </div>
      <p className="text-[11px] text-muted-foreground">
        Pay stubs you added to shifts. On the claim, a stub's pay counts for its shifts instead of their estimates, the same as one added here.
      </p>
      {off.map(o => (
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
