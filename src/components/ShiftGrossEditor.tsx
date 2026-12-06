import { useState } from 'react';
import { toast } from 'sonner';
import { Trash2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { useData } from '@/lib/DataContext';
import { useUserPrefs } from '@/lib/UserPrefsContext';
import { typedGross, withTypedGross } from '@/lib/shiftGross';
import { wagesGross } from '@/lib/unemployment';
import { showDay } from '@/lib/today';
import type { Job } from '@/lib/store';

const money = (n: number) => '$' + n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Type what some shifts were really paid, gross (owner, 2026-12-06: "make
 * gross payment editable, on the shift card and/or under unemployment
 * benefits"). One flow from both places: the shift and a claim line open
 * this. Each shift's gross as its stub prints it, vacation in it; a blank box
 * goes back to the app's figure.
 */
export default function ShiftGrossEditor({ shifts, onDone, onLeaveOff }: {
  shifts: Job[];
  onDone: () => void;
  /** From the claim: take a shift's estimate off it (owner, 2026-12-06: "need to be able to delete estimates"). */
  onLeaveOff?: (job: Job) => void;
}) {
  const { data, updateJob } = useData();
  const { prefs } = useUserPrefs();
  const live = shifts.filter(Boolean);
  // What each shows now without a typed gross: the app's own figure.
  const appGross = (j: Job) => {
    const { stubCorrections: _s, ...plain } = j;
    return wagesGross(plain as Job, data.jobs, data.employers, prefs.payer);
  };
  const [typed, setTyped] = useState<Record<string, string>>(() =>
    Object.fromEntries(live.map(j => [j.id, typedGross(j)?.toFixed(2) ?? ''])));

  const save = async () => {
    const before = live.map(j => ({ id: j.id, stubCorrections: j.stubCorrections }));
    const changed = live.filter(j => {
      const n = parseFloat(typed[j.id] ?? '');
      const now = n > 0 && Number.isFinite(n) ? Math.round(n * 100) / 100 : undefined;
      return now !== typedGross(j);
    });
    if (changed.length === 0) { onDone(); return; }
    for (const j of changed) {
      const n = parseFloat(typed[j.id] ?? '');
      await updateJob(j.id, withTypedGross(j, n > 0 && Number.isFinite(n) ? n : undefined, typedGross(j) ?? appGross(j)));
    }
    onDone();
    toast.success(changed.length === 1 ? `Gross saved for ${showDay(changed[0].date, 'MMM d')}` : `Gross saved for ${changed.length} shifts`, {
      duration: 8000,
      action: { label: 'Undo', onClick: () => { for (const b of before) void updateJob(b.id, { stubCorrections: b.stubCorrections ?? [] }); } },
    });
  };

  if (live.length === 0) return null;
  return (
    <div className="space-y-2 border border-[hsl(var(--sc-label)/0.5)] bg-[hsl(var(--sc-label)/0.06)] p-2.5" data-testid="gross-editor" data-no-swipe>
      <p className="text-[11px] text-muted-foreground">
        The gross it was paid, before dues and taxes, as the stub prints it (vacation in it). Leave it blank for the app's figure.{onLeaveOff ? ' The bin takes a shift off the claim; it stays on your calendar.' : ''}
      </p>
      {live.map(j => (
        <label key={j.id} className="flex items-center gap-2 text-[11px] text-mono">
          <span className="min-w-0 flex-1 truncate">
            <span className="font-bold">{showDay(j.date, 'EEE MMM d')}</span> · {j.name || j.client}
          </span>
          <Input type="number" inputMode="decimal" step="0.01" min="0" className="h-8 w-28 text-right text-sm text-mono"
            aria-label={`Gross for ${j.name || j.client} on ${showDay(j.date, 'MMM d')}`} data-testid="gross-input"
            placeholder={appGross(j).toFixed(2)} value={typed[j.id] ?? ''}
            onChange={e => setTyped(t => ({ ...t, [j.id]: e.target.value }))} />
          {onLeaveOff && (
            <button type="button" onClick={e => { e.preventDefault(); onLeaveOff(j); }} data-testid="gross-leave-off"
              aria-label={`Take ${j.name || j.client} on ${showDay(j.date, 'MMM d')} off the claim`}
              className="shrink-0 p-1 text-muted-foreground hover:text-dot-late">
              <Trash2 size={14} aria-hidden />
            </button>
          )}
        </label>
      ))}
      {live.length > 1 && (
        <p className="text-right text-[11px] text-mono text-muted-foreground" data-testid="gross-editor-total">
          Together {money(live.reduce((t, j) => { const n = parseFloat(typed[j.id] ?? ''); return t + (n > 0 ? n : appGross(j)); }, 0))}
        </p>
      )}
      <div className="flex gap-1.5">
        <button type="button" onClick={save} data-testid="gross-save" className="pixel-button pick-on flex-1 py-1 text-[11px] font-bold">Save</button>
        <button type="button" onClick={onDone} className="pixel-button pick-off flex-1 py-1 text-[11px] font-bold">Cancel</button>
      </div>
    </div>
  );
}
