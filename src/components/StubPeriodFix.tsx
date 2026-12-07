import { useState } from 'react';
import { toast } from 'sonner';
import { claimDay, isClaimDay } from '@/lib/unemployment';
import { outsidePeriodText } from '@/lib/stubLinks';
import { periodText } from '@/lib/stubPeriod';
import { differenceInCalendarDays, parseISO } from 'date-fns';

/**
 * The pay period read off a stub, shown as soon as it's read and put right
 * there when it was misread (owner, 2026-12-06: "the parser read it wrong
 * and there was no way to correct it upon parsing"). The shift's own day
 * should fall inside it; when it doesn't, it says so.
 */
export default function StubPeriodFix({ start, end, workDate, onSave }: {
  start?: string;
  end?: string;
  /** The day of the shift the stub was added to. */
  workDate: string;
  onSave: (start: string, end: string) => void;
}) {
  const read = isClaimDay(start) && isClaimDay(end) && start! <= end!;
  const [editing, setEditing] = useState(!read);
  const [from, setFrom] = useState(read ? start! : workDate);
  const [to, setTo] = useState(read ? end! : workDate);
  const outside = read && isClaimDay(workDate) && (workDate < start! || workDate > end!)
    ? (workDate < start! ? differenceInCalendarDays(parseISO(workDate), parseISO(start!)) : differenceInCalendarDays(parseISO(workDate), parseISO(end!)))
    : 0;

  const save = () => {
    if (!isClaimDay(from) || !isClaimDay(to) || to < from) { toast.error('Put in a first and last day, in order.'); return; }
    onSave(from, to);
    setEditing(false);
  };

  return (
    <div className="space-y-1 text-[11px]" data-testid="found-period">
      {!editing ? (
        <p className="text-muted-foreground">
          Pay period <span className="font-medium text-foreground">{periodText(start!, end!)}</span>
          {' · '}
          <button type="button" onClick={() => setEditing(true)} className="text-[hsl(var(--sc-label))] underline underline-offset-2" data-testid="found-period-fix">fix</button>
        </p>
      ) : (
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-[10px] text-muted-foreground">Period first day
            <input type="date" value={from} onChange={e => setFrom(e.target.value)} className="block h-8 rounded-md border border-input bg-background px-1 text-xs text-foreground [color-scheme:dark]" data-testid="found-period-start" />
          </label>
          <label className="text-[10px] text-muted-foreground">Last day
            <input type="date" value={to} min={from} onChange={e => setTo(e.target.value)} className="block h-8 rounded-md border border-input bg-background px-1 text-xs text-foreground [color-scheme:dark]" data-testid="found-period-end" />
          </label>
          <button type="button" onClick={save} className="pixel-button px-2.5 py-1 text-[11px] font-bold" data-testid="found-period-save">Save period</button>
        </div>
      )}
      {!editing && outside !== 0 && (
        <p className="text-warning" data-testid="found-period-outside">
          This shift ({claimDay(workDate, false)}) is {outsidePeriodText(outside)}. Was the period read wrong? Tap fix.
        </p>
      )}
      {!read && !editing && <p className="text-warning">No pay period read: put it in.</p>}
    </div>
  );
}
