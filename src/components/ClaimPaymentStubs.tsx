import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { useData } from '@/lib/DataContext';
import { useUserPrefs } from '@/lib/UserPrefsContext';
import { stubViewUrl } from '@/lib/stubStorage';
import { isSavingsPlanPayout } from '@/lib/local8Benefits';
import { claimDay, claimMoney, knownGross } from '@/lib/unemployment';
import type { Job } from '@/lib/store';

/**
 * Stub photos on payments whose gross the claim doesn't have. A stub added
 * as a payment was read for the take-home that landed (the payment's
 * amount), and the claim needs the gross: it's never taken from the amount.
 * Each is a tap from being read for its gross and listed with the claim's
 * other stubs to confirm (owner, 2026-12-02: Bristol's stub was on the
 * calendar but not on the claim).
 */
export default function ClaimPaymentStubs({ jobs, from, through, onRead }: {
  jobs: Job[];
  from: string;
  through: string;
  onRead: (r: { url: string; paymentId: string; photoRef: string; nonce: number }) => void;
}) {
  const { data } = useData();
  const { prefs } = useUserPrefs();
  const [opening, setOpening] = useState<string | null>(null);
  const waiting = useMemo(() => {
    const byId = new Map(jobs.map(j => [j.id, j]));
    const read = new Set(prefs.claimStubs.map(s => s.fromPayment).filter(Boolean));
    return data.income.filter(i => {
      if (i.status !== 'paid' || !i.proofRef || !i.jobId || read.has(i.id)) return false;
      const kind = i.matchProof?.kind;
      if (kind !== 'stub' && kind !== 'statement') return false;
      if (knownGross(i) !== undefined || isSavingsPlanPayout(i.client, i.description)) return false;
      const job = byId.get(i.jobId);
      // Its shift in the claim's dates, and without a stub of its own (that one goes on by itself).
      return !!job && job.date >= from && job.date <= through && !job.stubParsed;
    }).sort((a, b) => a.date.localeCompare(b.date));
  }, [data.income, jobs, prefs.claimStubs, from, through]);
  if (waiting.length === 0) return null;

  const read = async (paymentId: string, photoRef: string) => {
    setOpening(paymentId);
    try {
      const url = await stubViewUrl(photoRef);
      if (!url) { toast.error("Couldn't open the photo. Check you're signed in."); return; }
      onRead({ url, paymentId, photoRef, nonce: Date.now() });
    } finally {
      setOpening(null);
    }
  };

  return (
    <section className="neon-well space-y-2 p-3" data-testid="payment-stubs">
      <p className="neon-heading text-[hsl(var(--sc-head))]">Stubs on payments: gross not read</p>
      <p className="text-[11px] text-muted-foreground">
        These stubs were added as payments, so only their take-home was kept. The claim needs the gross: read it off the stub.
      </p>
      {waiting.map(i => {
        const job = jobs.find(j => j.id === i.jobId);
        return (
          <div key={i.id} className="flex items-center gap-2 border-t border-border/50 pt-2 text-[12px]" data-testid="payment-stub">
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{job?.client || i.client}</p>
              <p className="text-[11px] text-mono text-muted-foreground">
                {job ? `Shift ${claimDay(job.date, false)} · ` : ''}paid {claimDay(i.date, false)} · take-home {claimMoney(i.amount)}
              </p>
            </div>
            <button type="button" disabled={opening === i.id} onClick={() => void read(i.id, i.proofRef!)}
              className="pixel-button shrink-0 px-2.5 py-1 text-[11px] font-bold disabled:opacity-50" data-testid="payment-stub-read">
              {opening === i.id ? 'Opening…' : 'Read the gross'}
            </button>
          </div>
        );
      })}
    </section>
  );
}
