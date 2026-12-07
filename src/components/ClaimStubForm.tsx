import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { Camera } from 'lucide-react';
import PickList from '@/components/PickList';
import { addDays, format, parseISO } from 'date-fns';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import DateWheels from '@/components/DateWheels';
import { useUserPrefs } from '@/lib/UserPrefsContext';
import { localToday } from '@/lib/today';
import { isClaimDay, isUnclearEmployer, readAmount, sameStub, type ClaimStub } from '@/lib/unemployment';
import { multiWeek, periodText } from '@/lib/stubPeriod';
import { cn } from '@/lib/utils';

const LABEL = 'neon-label text-[hsl(var(--sc-label))]';
const iso = (d: Date) => format(d, 'yyyy-MM-dd');

export interface StubDraft { employer: string; start: string; end: string; hours: string; gross: string; net?: string; noWeeks?: boolean; paidOn?: string; note?: string }

/** What the form comes to once checked: the figures as numbers. */
export interface StubValues { employer: string; start: string; end: string; hours: number; gross: number; net?: number; paidOn?: string; note?: string; noWeeks?: boolean }

/** A saved stub, as the form shows it to be changed. */
export const stubDraftOf = (s: ClaimStub): StubDraft => ({
  employer: s.employer, start: s.start, end: s.end,
  hours: s.hours ? String(s.hours) : '', gross: s.gross ? s.gross.toFixed(2) : '', net: s.net ? s.net.toFixed(2) : '',
  noWeeks: !!s.noWeeks, paidOn: s.paidOn ?? '', note: s.note ?? '',
});

/**
 * A pay stub typed in: who paid it (typed, with the names you've worked for
 * offered as you go), the pay period, its hours and gross, its take-home,
 * when it was paid, a note, and for a long period whether it's averaged over
 * its weeks. Changing one keeps what the form doesn't show. Used in
 * the Pay stubs list and on an employer's box, where the employer is already
 * that box's (`employerSet`), shown once with a Change. The same employer and
 * pay period twice is refused: that's a copy, not another stub.
 */
export default function ClaimStubForm({ initial, id, employerNames, onDone, className, employerSet, onPhotos, onSubmit }: {
  /**
   * A stub just read, not saved yet: its figures go back to the list being
   * checked instead of onto the claim (owner, 2026-12-05: the read employer
   * or a number can be wrong, and has to be easy to change).
   */
  onSubmit?: (values: StubValues) => void;
  /**
   * A new stub from its photo or PDF instead of typed: the files go to the
   * Pay stubs reader, painted over and read like any picked there, and kept
   * with the stub as its proof.
   */
  onPhotos?: (files: File[]) => void;
  initial: StubDraft;
  /** The stub being changed; none for a new one. */
  id?: string;
  employerNames: string[];
  onDone: () => void;
  className?: string;
  /** Opened on an employer's box: that employer, not asked again unless changed. */
  employerSet?: boolean;
}) {
  const { prefs, setClaimStubs } = useUserPrefs();
  const stubs = prefs.claimStubs;
  const [draft, setDraft] = useState<StubDraft>(initial);
  const [changingEmployer, setChangingEmployer] = useState(!employerSet || !initial.employer.trim());
  const photoRef = useRef<HTMLInputElement>(null);
  const thisYear = Number(localToday().slice(0, 4));
  const set = (patch: Partial<StubDraft>) => setDraft(cur => ({ ...cur, ...patch }));
  /** The pay period as a week, or two, ending on the day it ends. */
  const spanWeeks = (weeks: 1 | 2) => setDraft(cur => ({ ...cur, start: iso(addDays(parseISO(cur.end), 1 - weeks * 7)) }));
  // Who a stub can be from: never "Unknown" or "No employer named", each name once.
  const names = employerNames.map(n => n.trim()).filter(n => n && !isUnclearEmployer(n)).sort((a, b) => a.localeCompare(b));

  const save = () => {
    const d = draft;
    const employer = d.employer.trim();
    const hours = d.hours.trim() ? readAmount(d.hours) : 0;
    const gross = d.gross.trim() ? readAmount(d.gross) : 0;
    const net = d.net?.trim() ? readAmount(d.net) : 0;
    if (!employer) { toast.error('Who paid it? Put in the employer.'); return; }
    if (d.end < d.start) { toast.error('The pay period ends before it starts.'); return; }
    if (![hours, gross, net].every(n => Number.isFinite(n) && n >= 0)) { toast.error('Hours, gross and take-home need to be numbers.'); return; }
    if (hours === 0 && gross === 0) { toast.error('Put in the hours or the gross from the stub.'); return; }
    if (net > 0 && gross > 0 && net > gross + 0.005) { toast.error("The take-home is more than the gross. Check they aren't swapped."); return; }
    if (onSubmit) {
      onSubmit({
        employer, start: d.start, end: d.end, hours, gross: Math.round(gross * 100) / 100,
        ...(net > 0 ? { net: Math.round(net * 100) / 100 } : {}),
        ...(d.paidOn && isClaimDay(d.paidOn) ? { paidOn: d.paidOn } : {}),
        ...(d.note?.trim() ? { note: d.note.trim() } : {}),
        ...(d.noWeeks && multiWeek(d.start, d.end) ? { noWeeks: true } : {}),
      });
      onDone();
      return;
    }
    // The same employer and pay period again: that's a copy, not another stub.
    const copy = sameStub(stubs, { employer, start: d.start, end: d.end, paidOn: d.paidOn && isClaimDay(d.paidOn) ? d.paidOn : undefined }, id);
    if (copy) { toast.error(`You already have a ${copy.employer} stub for ${periodText(copy.start, copy.end)}. Edit that one.`); return; }
    const before = stubs.find(s => s.id === id);
    const samePeriod = !!before && before.start === d.start && before.end === d.end;
    // Kept through an edit: everything the form doesn't show. Its photo (the
    // proof), the shift or payment it came from, its rate, whether its pay or
    // the estimate counts. Saving an edit used to build it afresh and drop
    // those, the photo and take-home with them (owner, 2026-12-04).
    // What hangs on its dates goes when they change.
    const { shiftIds, weeks, days, week, noWeeks: _n, paidOn: _p, note: _o, net: _t, ...kept } = before ?? ({} as Partial<ClaimStub>);
    const stub: ClaimStub = {
      ...kept,
      id: before?.id ?? crypto.randomUUID(),
      employer, start: d.start, end: d.end, hours, gross: Math.round(gross * 100) / 100,
      createdAt: before?.createdAt ?? new Date().toISOString(),
      ...(d.noWeeks && multiWeek(d.start, d.end) ? { noWeeks: true } : {}),
      ...(d.paidOn && isClaimDay(d.paidOn) ? { paidOn: d.paidOn } : {}),
      ...(d.note?.trim() ? { note: d.note.trim() } : {}),
      // Its take-home: kept with it, never counted (the claim is gross).
      ...(net > 0 ? { net: Math.round(net * 100) / 100 } : {}),
      // Which shifts it's tied to, while its employer is the same: a misread
      // period put right keeps them (owner, 2026-12-06).
      ...(shiftIds && before!.employer === employer ? { shiftIds } : {}),
      ...(samePeriod && weeks ? { weeks } : {}),
      ...(samePeriod && days ? { days } : {}),
      ...(samePeriod && week ? { week } : {}),
    };
    setClaimStubs(before ? stubs.map(s => (s.id === before.id ? stub : s)) : [...stubs, stub]);
    toast.success(before ? 'Pay stub saved' : `Pay stub added for ${employer}`);
    onDone();
  };

  return (
    <div className={cn('space-y-3 border-t border-[hsl(var(--sc-head)/0.3)] pt-3', className)} data-testid="stub-form">
      {onPhotos && !id && (
        <>
          <button type="button" onClick={() => photoRef.current?.click()} data-testid="stub-form-photo"
            className="pixel-button pick-on flex w-full items-center justify-center gap-1.5 py-2 text-[11px] font-bold text-mono">
            <Camera size={13} aria-hidden /> Photo or PDF of the stub
          </button>
          <input ref={photoRef} type="file" multiple accept="image/*,application/pdf,.pdf" className="hidden" data-testid="stub-form-photo-input"
            onChange={e => { const files = [...(e.target.files ?? [])]; e.currentTarget.value = ''; if (files.length) onPhotos(files); }} />
          <p className="text-center text-[11px] text-mono text-muted-foreground">It's read, and kept as the proof. Or type it in:</p>
        </>
      )}
      {/* One employer field: typed, or picked from the names as you type. */}
      <div className="space-y-1">
        <span className={LABEL}>Employer</span>
        {changingEmployer ? (
          <PickList value={draft.employer} onChange={employer => set({ employer })} options={names}
            placeholder="Type or pick who it's from" testId="stub-employer" />
        ) : (
          <p className="flex items-baseline justify-between gap-2 text-[13px] text-mono" data-testid="stub-employer-set">
            <span className="min-w-0 truncate font-bold">{draft.employer}</span>
            <button type="button" onClick={() => setChangingEmployer(true)} className="shrink-0 text-[11px] text-[hsl(var(--sc-label))] underline">Change</button>
          </p>
        )}
      </div>
      <DateWheels label="Pay period from" value={draft.start} firstYear={thisYear - 6} lastYear={thisYear}
        onChange={start => set({ start })} testId="stub-start" />
      <DateWheels label="Pay period through" value={draft.end} firstYear={thisYear - 6} lastYear={thisYear}
        onChange={end => set({ end })} testId="stub-end" />
      {/* A stub for one week, or one that spans two, ending on the through date. */}
      <div className="grid grid-cols-2 gap-2">
        {([1, 2] as const).map(w => (
          <button key={w} type="button" onClick={() => spanWeeks(w)} data-testid={`stub-span-${w}`}
            className="pixel-button pick-off py-1.5 text-[11px] font-bold text-mono">
            {w === 1 ? '1 week' : '2 weeks'}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="block space-y-1">
          <span className={LABEL}>Hours</span>
          <Input value={draft.hours} inputMode="decimal" placeholder="40" onChange={e => set({ hours: e.target.value })}
            className="text-mono" data-testid="stub-hours" />
        </label>
        <label className="block space-y-1">
          <span className={LABEL}>Gross</span>
          <Input value={draft.gross} inputMode="decimal" placeholder="2000.00" onChange={e => set({ gross: e.target.value })}
            className="text-mono" data-testid="stub-gross" />
        </label>
      </div>
      {/* What landed: kept with the stub to check it by, never counted. */}
      <label className="block space-y-1">
        <span className={LABEL}>Take-home (net) · optional</span>
        <Input value={draft.net ?? ''} inputMode="decimal" placeholder="1500.00" onChange={e => set({ net: e.target.value })}
          className="text-mono" data-testid="stub-net" />
        <span className="block text-[11px] text-mono text-muted-foreground">Not counted: the claim is the gross.</span>
      </label>
      {/* When it was paid: a different thing from the days worked. */}
      <label className="block space-y-1">
        <span className={LABEL}>Paid on · optional</span>
        <input type="date" value={draft.paidOn ?? ''} onChange={e => set({ paidOn: e.target.value })} data-testid="stub-paid-on"
          className="w-full border border-[hsl(var(--sc-label)/0.5)] bg-background p-2 text-base text-mono text-foreground" />
      </label>
      {/* Anything to remember about it: never counted. */}
      <label className="block space-y-1">
        <span className={LABEL}>Note · optional</span>
        <Textarea value={draft.note ?? ''} rows={2} placeholder="Check number, what it was for…" onChange={e => set({ note: e.target.value })}
          className="text-mono text-[13px]" data-testid="stub-note" />
      </label>
      {/* A bulk total over many weeks: averaged, or counted in no one week. */}
      {multiWeek(draft.start, draft.end) && (
        <label className="flex items-start gap-2.5 text-[12px] text-mono" data-testid="stub-no-weeks-form">
          <input type="checkbox" checked={!!draft.noWeeks} onChange={e => set({ noWeeks: e.target.checked })}
            className="mt-0.5 h-5 w-5 shrink-0 accent-[hsl(46_100%_58%)]" />
          <span>
            <span className="block font-bold">Don't average over the weeks</span>
            <span className="block text-[11px] text-muted-foreground">For a bulk total. It counts for the employer and in the totals, not as the same amount every week.</span>
          </span>
        </label>
      )}
      <div className="flex gap-2">
        <button type="button" onClick={onDone} className="pixel-button pick-off flex-1 py-1.5 text-[11px] font-bold text-mono">Cancel</button>
        <button type="button" onClick={save} data-testid="stub-save" className="pixel-button pick-on flex-1 py-1.5 text-[11px] font-bold text-mono">{onSubmit ? 'Done' : 'Save stub'}</button>
      </div>
    </div>
  );
}
