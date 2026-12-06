import { useEffect, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { Wallet } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { localToday, paidDayOk } from '@/lib/today';

/** What's being marked paid: shown at the top, so it's clear which. */
export interface MarkPaidAsk {
  what: string;
  amount?: number;
}

/**
 * Mark paid asks when it was paid (owner, 2026-12-06): today, or another day.
 * The day is the payment's date, what the claim's pay dates and the money
 * lists read; it used to be the day of the tap, whatever the real day was.
 * Every Mark paid (the calendar's, an invoice's) asks with this one.
 */
export default function MarkPaidDate({ ask, onPick, onClose }: {
  ask: MarkPaidAsk | null;
  onPick: (day: string) => void;
  onClose: () => void;
}) {
  const today = localToday();
  const [day, setDay] = useState(today);
  useEffect(() => { if (ask) setDay(localToday()); }, [ask]);
  const ok = paidDayOk(day, today);
  const pick = (d: string) => { onPick(d); onClose(); };
  const money = (n: number) => `$${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  return (
    <Dialog open={!!ask} onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-w-xs rounded-lg" data-testid="mark-paid-date" onOpenAutoFocus={e => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-1.5 text-mono text-sm"><Wallet size={14} aria-hidden /> When was it paid?</DialogTitle>
          <DialogDescription className="text-xs">
            {ask?.what}{ask?.amount != null && ask.amount > 0 ? ` · ${money(ask.amount)}` : ''}
          </DialogDescription>
        </DialogHeader>
        <button type="button" onClick={() => pick(today)} data-testid="mark-paid-today"
          className="pixel-button pick-on w-full py-2.5 text-xs font-bold text-mono">
          Today · {format(parseISO(today), 'EEE, MMM d')}
        </button>
        <div className="space-y-1.5">
          <p className="text-[11px] text-mono text-muted-foreground">Or another day</p>
          <div className="flex gap-2">
            <input type="date" value={day} max={today} onChange={e => setDay(e.target.value)} aria-label="The day it was paid" data-testid="mark-paid-day"
              className="min-w-0 flex-1 border border-border bg-background px-2 py-1.5 text-sm text-mono" />
            <button type="button" disabled={!ok} onClick={() => pick(day)} data-testid="mark-paid-save"
              className="pixel-button pick-off shrink-0 px-3 py-1.5 text-xs font-bold text-mono disabled:opacity-40">
              Save
            </button>
          </div>
          {!ok && day !== '' && <p className="text-[11px] text-mono text-warning" data-testid="mark-paid-day-bad">{day > today ? 'Not after today.' : 'Pick a day.'}</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
