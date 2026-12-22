import { format, isValid, parseISO } from 'date-fns';
import type { Job } from '@/lib/store';
import { roundHours } from '@/lib/hoursFormat';
import { shortCall } from '@/lib/shortCall';

/** Pieces of the calendar home, in the order the owner set on the home builder (2026-12-22). */

const dollars = (n: number) => '$' + Math.round(n).toLocaleString();

/** The month's money: its total, how much is in, and how much is to come. */
export function MonthMoney({ month, basis, total, paid, hours }: { month: string; basis: 'net' | 'gross'; total: number; paid: number; hours: number }) {
  const owed = Math.max(0, total - paid);
  const share = total > 0 ? Math.min(1, paid / total) : 0;
  return (
    <div className="mt-4 rounded-3xl bg-card p-4" data-testid="month-total">
      <div className="flex items-baseline justify-between gap-3">
        <p className="min-w-0 text-sm font-semibold">{month} <span className="text-[11px] font-normal text-muted-foreground">{roundHours(hours)}h · {basis}, est. till paid</span></p>
        <p className="shrink-0 font-display text-xl font-bold">{total > 0 ? dollars(total) : '—'}</p>
      </div>
      {total > 0 && (
        <>
          <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-dot-pending/80" data-testid="month-paid-meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)} aria-label="Paid of the month's estimate">
            <div className="h-full rounded-full bg-dot-paid transition-[width] duration-500" style={{ width: `${share * 100}%` }} />
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground">
            {owed > 0.5
              ? paid > 0 ? <><span className="text-dot-paid">{dollars(paid)} paid</span> · {dollars(owed)} to come</> : 'not paid yet'
              : <span className="text-dot-paid">all paid</span>}
          </p>
        </>
      )}
    </div>
  );
}

/** The next job not worked yet. A tap opens it. */
export function UpNext({ job, days, onOpen }: { job: Job; days: string[]; onOpen: () => void }) {
  const date = parseISO(job.date);
  const call = shortCall(job.startTime);
  return (
    <button type="button" onClick={onOpen} data-testid="up-next"
      className="mt-4 flex min-h-[60px] w-full items-center gap-3 rounded-3xl bg-[hsl(var(--sc-head))] px-4 py-3 text-left text-[hsl(var(--sc-on-head))] transition-transform active:scale-[0.98]">
      <span className="min-w-0 flex-1">
        <span className="block text-[11px] font-bold uppercase tracking-[0.1em]">
          Up next{isValid(date) ? ` · ${format(date, 'EEE MMM d')}` : ''}{days.length > 1 ? ` · ${days.length} days` : ''}
        </span>
        <span className="block truncate font-display text-lg font-bold">{job.name?.trim() || job.client?.trim() || 'Your next shift'}</span>
      </span>
      {call && <span className="shrink-0 text-sm font-bold">call {call}</span>}
    </button>
  );
}
