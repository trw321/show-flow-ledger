import { loadLook } from '@/lib/customLook';
import { useState } from 'react';
import { addDays, addMonths, format, getDaysInMonth, isSameMonth, parseISO, startOfMonth, startOfWeek } from 'date-fns';
import type { Job } from '@/lib/store';
import { cn } from '@/lib/utils';

/**
 * The calendar home in Violet round, as picked on the redesign canvas
 * (owner, 2026-12-09, "Violet, rounder"): today's date big, the month's money
 * as a ring, this week as circles that fold open to the month (colour only:
 * the employer's colour, a dot for what the money is doing), one dot a day
 * for the month, and the next job as a ticket. Less writing on purpose; a
 * tap on a day opens it as the grid's days do.
 *
 * Everything it shows is worked out by the calendar page and handed in, so
 * the money and colours are the same ones the grid uses.
 */

/** What the money on a day is doing, as the grid's money colour says it. */
export type DayTone = 'paid' | 'late' | 'overdue' | 'pending' | 'upcoming';

interface Props {
  today: Date;
  jobsByDate: Record<string, Job[]>;
  /** The day's colour: its first shift's employer. */
  colourOf: (job: Job) => string;
  toneOf: (jobs: Job[]) => DayTone;
  /** The month of `today`: its money, real once in, as the grid totals it. */
  monthPaid: number;
  monthTotal: number;
  upNext: { job: Job; days: string[]; pay: number } | null;
  onDay: (dateKey: string) => void;
  onJob: (job: Job) => void;
  /** The month being looked at moves with the round month's arrows. */
  shownMonth: Date;
  onMonth: (next: Date) => void;
}

const DOT: Record<DayTone, string | null> = {
  paid: 'hsl(var(--dot-paid))',
  late: 'hsl(var(--dot-late))',
  overdue: 'hsl(var(--dot-overdue))',
  pending: null,
  upcoming: null,
};

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

function money(n: number): string {
  return '$' + Math.round(n).toLocaleString();
}

export default function RoundHome({ today, jobsByDate, colourOf, toneOf, monthPaid, monthTotal, upNext, onDay, onJob, shownMonth, onMonth }: Props) {
  const [monthOpen, setMonthOpen] = useState(false);
  const [ticketOpen, setTicketOpen] = useState(false);
  const todayKey = format(today, 'yyyy-MM-dd');

  const live = (key: string) => (jobsByDate[key] ?? []).filter(j => j.status !== 'cancelled');
  const dayLook = (key: string) => {
    const jobs = live(key);
    if (jobs.length === 0) return { fill: null as string | null, dot: key === todayKey ? 'hsl(var(--primary))' : null, label: 'nothing on' };
    const tone = toneOf(jobs);
    return { fill: colourOf(jobs[0]), dot: DOT[tone], label: `${jobs.map(j => j.name || j.client || 'shift').join(', ')}, ${tone}` };
  };

  const weekStart = startOfWeek(today, { weekStartsOn: 0 });
  const week = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const callsThisWeek = week.reduce((n, d) => n + (live(format(d, 'yyyy-MM-dd')).length > 0 ? 1 : 0), 0);

  const monthStart = startOfMonth(shownMonth);
  const lead = monthStart.getDay();
  const monthDays = Array.from({ length: getDaysInMonth(shownMonth) }, (_, i) => addDays(monthStart, i));

  const total = Math.max(monthTotal, 0);
  const paidPct = total > 0 ? Math.min(100, (monthPaid / total) * 100) : 0;
  const ring = total > 0
    ? `conic-gradient(hsl(var(--dot-paid)) 0 ${paidPct}%, hsl(var(--dot-pending) / 0.75) ${paidPct}% 100%)`
    : 'conic-gradient(hsl(var(--secondary)) 0 100%)';

  return (
    <section className="mb-4 space-y-4" data-testid="round-home">
      {/* Today, big, and the month's money as a ring. */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-end gap-3">
          <p className="font-display text-[76px] font-extrabold leading-[0.8] tracking-[-0.06em]" data-testid="round-today">{format(today, 'dd')}</p>
          <div className="min-w-0 pb-0.5">
            <p className="text-[19px] font-bold leading-tight">{format(today, 'EEEE')}</p>
            <p className="text-[19px] leading-tight text-muted-foreground">{format(today, 'MMMM')}</p>
            <p className="text-[12px] text-muted-foreground">
              {callsThisWeek === 0 ? 'nothing booked this week 😴' : `${callsThisWeek} call${callsThisWeek === 1 ? '' : 's'} this week 🦵`}
            </p>
          </div>
        </div>
        <div role="img" aria-label={`${format(today, 'MMMM')}: ${money(monthPaid)} in, ${money(Math.max(0, total - monthPaid))} to come`}
          className="flex h-[100px] w-[100px] shrink-0 items-center justify-center rounded-full" style={{ background: ring }} data-testid="round-ring">
          <div className="flex h-[78px] w-[78px] flex-col items-center justify-center rounded-full bg-background text-center leading-tight">
            <span className="text-[16px] font-extrabold text-dot-paid">{money(monthPaid)}</span>
            <span className="text-[10px] text-muted-foreground">in</span>
            <span className="text-[10px] text-muted-foreground">+{money(Math.max(0, total - monthPaid))} coming</span>
          </div>
        </div>
      </div>

      {/* This week, folding open to the month. */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          {monthOpen ? (
            <div className="flex items-center gap-1">
              <button type="button" aria-label="Last month" onClick={() => onMonth(addMonths(shownMonth, -1))} className="flex h-11 w-11 items-center justify-center rounded-full text-lg active:scale-90">👈</button>
              <p className="text-[13px] font-bold" data-testid="round-month-name">{format(shownMonth, 'MMMM yyyy')}</p>
              <button type="button" aria-label="Next month" onClick={() => onMonth(addMonths(shownMonth, 1))} className="flex h-11 w-11 items-center justify-center rounded-full text-lg active:scale-90">👉</button>
            </div>
          ) : (
            <p className="text-[11px] font-semibold tracking-[0.15em] text-muted-foreground">THIS WEEK</p>
          )}
          <button type="button" onClick={() => setMonthOpen(o => !o)} aria-expanded={monthOpen} data-testid="round-fold"
            className="min-h-[44px] rounded-full bg-card px-4 text-[13px] font-semibold active:scale-95">
            {monthOpen ? '👆 week' : '👇 month'}
          </button>
        </div>

        {!monthOpen ? (
          <>
            <div className="grid grid-cols-7 justify-items-center gap-y-1" data-testid="round-week">
              {WEEKDAYS.map((w, i) => <span key={i} className="text-[10px] text-muted-foreground">{w}</span>)}
              {week.map(d => {
                const key = format(d, 'yyyy-MM-dd');
                const look = dayLook(key);
                const isToday = key === todayKey;
                return (
                  <button key={key} type="button" onClick={() => onDay(key)} aria-label={`${format(d, 'EEEE MMMM d')}: ${look.label}`}
                    className="flex flex-col items-center gap-1 active:scale-95" data-testid="round-week-day">
                    <span className={cn('flex h-[42px] w-[42px] items-center justify-center rounded-full text-[15px]', isToday ? 'font-extrabold text-primary' : 'font-semibold')}
                      style={{ background: look.fill ?? (isToday ? 'hsl(var(--secondary))' : 'hsl(var(--card))'), color: look.fill && !isToday ? 'hsl(var(--background))' : undefined }}>
                      {format(d, 'd')}
                    </span>
                    <span className="h-[5px] w-[5px] rounded-full" style={{ background: look.fill ? look.dot ?? 'transparent' : 'transparent' }} />
                  </button>
                );
              })}
            </div>
            {/* The month at a glance: one dot a day. */}
            <div className="flex flex-wrap gap-1 pt-1" aria-label={`${format(today, 'MMMM')}, one dot a day`} data-testid="round-dots">
              {Array.from({ length: getDaysInMonth(today) }, (_, i) => {
                const key = format(addDays(startOfMonth(today), i), 'yyyy-MM-dd');
                const look = dayLook(key);
                return <span key={key} className="h-[9px] w-[9px] rounded-full"
                  style={{ background: key === todayKey ? 'hsl(var(--primary))' : look.fill ?? 'hsl(var(--card))' }} />;
              })}
            </div>
          </>
        ) : (
          <div className="grid grid-cols-7 justify-items-center gap-y-1.5" data-testid="round-month">
            {WEEKDAYS.map((w, i) => <span key={i} className="text-[10px] text-muted-foreground">{w}</span>)}
            {Array.from({ length: lead }, (_, i) => <span key={`lead${i}`} />)}
            {monthDays.map(d => {
              const key = format(d, 'yyyy-MM-dd');
              const look = dayLook(key);
              return (
                <button key={key} type="button" onClick={() => onDay(key)} aria-label={`${format(d, 'EEEE MMMM d')}: ${look.label}`}
                  className="flex h-[38px] w-[38px] items-center justify-center rounded-full active:scale-90" data-testid="round-month-day"
                  style={{ background: look.fill ?? (key === todayKey ? 'hsl(var(--secondary))' : 'hsl(var(--card))') }}>
                  {look.dot && <span className="h-[7px] w-[7px] rounded-full" style={{ background: look.dot }} />}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* The next job, as a ticket. Tap to see where and when; tap the name to open it. */}
      {upNext && (() => {
        const first = upNext.days[0];
        const last = upNext.days[upNext.days.length - 1];
        const when = first === last
          ? format(parseISO(first), 'EEE MMM d').toUpperCase()
          : `${format(parseISO(first), 'EEE d').toUpperCase()} → ${format(parseISO(last), isSameMonth(parseISO(first), parseISO(last)) ? 'EEE d' : 'EEE MMM d').toUpperCase()}`;
        const { job } = upNext;
        return (
          <div className="relative rounded-[28px] bg-[hsl(var(--sc-head))] text-[hsl(var(--sc-on-head))]" data-testid="round-ticket">
            <button type="button" onClick={() => setTicketOpen(o => !o)} aria-expanded={ticketOpen} className="block w-full text-left">
              <span className="block px-5 pb-2.5 pt-3.5">
                <span className="block text-[10px] font-semibold tracking-[0.15em] opacity-75">UP NEXT 🎟️ {when}</span>
                <span className="mt-0.5 block text-[24px] font-extrabold leading-[1.1] tracking-[-0.02em]">{job.name || job.client || 'Your next shift'}</span>
              </span>
              <span className="mx-4 block border-t-2 border-dashed border-current opacity-30" />
              <span className="flex items-center justify-between px-5 pb-3.5 pt-2.5">
                {upNext.pay > 0
                  ? <span className="text-[34px] font-extrabold tracking-[-0.03em]">{money(upNext.pay)}</span>
                  : <span className="text-[22px] font-bold">{job.startTime ? `📞 ${job.startTime}` : 'No pay worked out yet'}</span>}
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[hsl(var(--sc-on-head))] text-base">{ticketOpen ? '👆' : '👇'}</span>
              </span>
            </button>
            {/* The ticket's notches, in the page's colour. */}
            <span aria-hidden className="absolute -left-[11px] top-[58px] h-[22px] w-[22px] rounded-full bg-background" />
            <span aria-hidden className="absolute -right-[11px] top-[58px] h-[22px] w-[22px] rounded-full bg-background" />
            {ticketOpen && (
              <div className="grid grid-cols-3 gap-2 px-4 pb-4" data-testid="round-ticket-details">
                {[['📍 where', job.venue || job.client || '—'], ['📞 call', job.startTime || '—'], ['🏁 out', job.endTime || '—']].map(([k, v]) => (
                  <div key={k} className="min-w-0 rounded-[18px] bg-[hsl(var(--sc-on-head)/0.12)] px-3 py-1.5">
                    <p className="text-[10px] opacity-75">{k}</p>
                    <p className="truncate text-[14px] font-semibold">{v}</p>
                  </div>
                ))}
                <button type="button" onClick={() => onJob(job)} className="col-span-3 min-h-[44px] rounded-full bg-[hsl(var(--sc-on-head))] text-[13px] font-bold text-[hsl(var(--sc-head))]">
                  Open this shift
                </button>
              </div>
            )}
          </div>
        );
      })()}
    </section>
  );
}

export const CALENDAR_STYLE_KEY = 'showflow-calendar-style';

export type CalendarStyle = 'soft' | 'lines' | 'round' | 'none';

/**
 * How this device shows the calendar: soft boxes unless another was picked.
 * An older 'lined' was from before soft boxes were a choice, so it opens in
 * them too. The round home only goes with the Woodsy look.
 */
export function calendarStyle(): CalendarStyle {
  // My look has its own, picked with its colours.
  if (document.documentElement.dataset.scheme === 'custom') return loadLook().cell;
  try {
    const saved = localStorage.getItem(CALENDAR_STYLE_KEY);
    if (saved === 'lines') return 'lines';
    if (saved === 'round' && document.documentElement.dataset.scheme === 'round') return 'round';
  } catch { /* storage blocked */ }
  return 'soft';
}


