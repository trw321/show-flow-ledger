import { toast } from 'sonner';
import { useUserPrefs } from '@/lib/UserPrefsContext';
import { claimShiftStubKey, type ClaimStub } from '@/lib/unemployment';

/**
 * Taking a pay stub off the claim, with Undo: the same from the stub list and
 * from an employer's box (one job, one flow). A stub that came from a shift
 * would go straight back on, so it's kept off.
 */
export function useRemoveClaimStub(): (s: ClaimStub) => void {
  const { prefs, setClaimPrefs } = useUserPrefs();
  return (s: ClaimStub) => {
    const before = prefs.claimStubs;
    const skippedBefore = prefs.claimShiftSkipped ?? [];
    // One save: two would each save over the other, and a shift's stub stayed
    // on (Dec 2026).
    setClaimPrefs({ claimStubs: before.filter(x => x.id !== s.id), ...(s.fromShift ? { claimShiftSkipped: [...skippedBefore, claimShiftStubKey(s.fromShift, s)] } : {}) });
    toast(`Removed the ${s.employer} stub`, { action: { label: 'Undo', onClick: () => setClaimPrefs({ claimStubs: before, ...(s.fromShift ? { claimShiftSkipped: skippedBefore } : {}) }) } });
  };
}
