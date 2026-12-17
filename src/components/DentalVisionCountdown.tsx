import { useState } from 'react';
import { useUserPrefs } from '@/lib/UserPrefsContext';
import { dentalVisionCountdown, LOCAL16_HW } from '@/lib/healthWelfare';
import { localToday } from '@/lib/today';
import { cn } from '@/lib/utils';

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthText = (ym: string) => `${MONTH_NAMES[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;

/**
 * Local 16 dental and vision: the months left until the 25th month of
 * coverage, counted from the month your coverage started. Only you (or the
 * fund) know that month, so it asks once and keeps it with your settings.
 */
export default function DentalVisionCountdown() {
  const { prefs, prefsLoaded, setHwCoverageStart } = useUserPrefs();
  const today = localToday();
  const saved = prefs.hwCoverageStart;
  const [editing, setEditing] = useState(false);
  const [month, setMonth] = useState('');
  const [year, setYear] = useState('');
  const thisYear = Number(today.slice(0, 4));
  const c = saved ? dentalVisionCountdown(saved, today) : null;
  const need = LOCAL16_HW.dentalVisionMonth - 1;

  if (!prefsLoaded) return null;
  return (
    <div className="rounded-lg border-2 border-primary/60 bg-primary/10 p-3" data-testid="dental-vision-countdown">
      <div className="flex items-baseline justify-between gap-2">
        <p className="neon-label text-[hsl(var(--sc-label))]">Dental &amp; vision countdown · Local 16</p>
        {c && !editing && (
          <button type="button" className="-m-2 p-2 text-xs text-muted-foreground underline underline-offset-2"
            onClick={() => { setMonth(saved!.slice(5, 7)); setYear(saved!.slice(0, 4)); setEditing(true); }}>Change</button>
        )}
      </div>

      {c && !editing ? (
        <>
          <p className={cn('mt-1 text-2xl font-black leading-tight', c.left === 0 ? 'text-dot-paid' : 'text-primary')} data-testid="dental-vision-left">
            {c.left === 0 ? 'You’ve reached month 25' : `${c.left} ${c.left === 1 ? 'month' : 'months'} to go`}
          </p>
          <div className="mt-2 grid grid-cols-12 gap-1" role="meter" aria-valuemin={0} aria-valuemax={need} aria-valuenow={c.done} aria-label="Full months of coverage behind you">
            {Array.from({ length: need }, (_, i) => (
              <span key={i} className={cn('h-2.5 rounded-full', i < c.done ? (c.left === 0 ? 'bg-dot-paid' : 'bg-primary') : 'bg-secondary', i === c.done && 'ring-2 ring-primary')} />
            ))}
          </div>
          <p className="mt-2 text-xs">
            {c.left === 0 ? <>Dental and vision started <span className="font-bold">{monthText(c.starts)}</span>.</>
              : <>They start <span className="font-bold">{monthText(c.starts)}</span>. {c.month > 0 ? `This is month ${c.month} of coverage.` : `Your coverage starts ${monthText(saved!)}.`}</>}
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">Counts from {monthText(saved!)}, as long as you stay covered. It takes 2 years in a row, so if your coverage stopped, change the month to when it started again.</p>
        </>
      ) : (
        <form className="mt-1 space-y-2" onSubmit={e => { e.preventDefault(); if (month && year) { setHwCoverageStart(`${year}-${month}`); setEditing(false); } }}>
          <p className="text-sm">What month did your Local 16 health coverage start?</p>
          <div className="grid grid-cols-2 gap-2">
            <select aria-label="Month coverage started" value={month} onChange={e => setMonth(e.target.value)} className="h-11 rounded-md px-3 text-base">
              <option value="">Month</option>
              {MONTH_NAMES.map((m, i) => <option key={m} value={String(i + 1).padStart(2, '0')}>{m}</option>)}
            </select>
            <select aria-label="Year coverage started" value={year} onChange={e => setYear(e.target.value)} className="h-11 rounded-md px-3 text-base">
              <option value="">Year</option>
              {/* The saved year too, however old, so changing the month never loses it. */}
              {[...new Set([...Array.from({ length: 12 }, (_, i) => String(thisYear + 1 - i)), ...(year ? [year] : [])])].map(y => <option key={y} value={y}>{y}</option>)}
            </select>
          </div>
          <div className="flex gap-2">
            <button type="submit" disabled={!month || !year} className="min-h-[44px] flex-1 rounded-full bg-primary px-4 text-sm font-bold text-primary-foreground disabled:opacity-40">Start the countdown</button>
            {editing && <button type="button" onClick={() => setEditing(false)} className="min-h-[44px] rounded-full bg-secondary px-4 text-sm">Cancel</button>}
          </div>
          <p className="text-[11px] text-muted-foreground">Not sure? It’s on the benefits site under My Benefits, then My Eligibility.</p>
        </form>
      )}
    </div>
  );
}
