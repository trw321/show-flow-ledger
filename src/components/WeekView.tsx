import { format } from 'date-fns';
import { Phone, Star } from 'lucide-react';
import type { Job } from '@/lib/store';
import PlanEmoji from '@/components/PlanEmoji';
import { barGlow } from '@/lib/employerColours';
import { dayTrack } from '@/lib/dayTrack';
import { roundHours } from '@/lib/hoursFormat';
import { shortCall } from '@/lib/shortCall';
import { cn } from '@/lib/utils';

export interface WeekShift {
  job: Job;
  title: string;
  employer: string;
  /** Its employer's colour, or the upcoming blue while it's still ahead, as its bar on the month is. */
  colour: string;
  /** The money's colour class. */
  tone: string;
  pay: number;
  hours: number;
  callback: boolean;
}

/** A plan, a conference or a past pay stub on a day. */
export interface WeekMark {
  key: string;
  title: string;
  colour: string;
  /** A plan's emoji, in place of the dot; '' when its name already has one. */
  emoji?: string;
  open: () => void;
}

const money = (n: number) => '$' + Math.round(n).toLocaleString();

/**
 * One week, a row a day: each shift by name, with its times drawn across the
 * day (midnight to midnight), its hours and its money. The same figures and
 * colours as the month's squares; a tap opens the same day and the same shift.
 */
export default function WeekView({ days, todayKey, summary, shiftsOn, marksOn, premiumOn, linking, onDay, onShift }: {
  days: Date[];
  todayKey: string;
  summary?: { shifts: number; hours: number; estimate: number; paid: number };
  shiftsOn: (date: string) => WeekShift[];
  marksOn: (date: string) => WeekMark[];
  premiumOn: (date: string) => { day: number; pays: number } | undefined;
  /** A payment is waiting for its day: every tap picks the day. */
  linking: boolean;
  onDay: (date: string) => void;
  onShift: (job: Job) => void;
}) {
  const owed = summary ? Math.max(0, summary.estimate - summary.paid) : 0;
  return (
    <div data-testid="week-view">
      <div className="neon-grid" data-testid="week-grid">
        {days.map(day => {
          const date = format(day, 'yyyy-MM-dd');
          const shifts = shiftsOn(date);
          const marks = marksOn(date);
          const premium = premiumOn(date);
          const isToday = date === todayKey;
          return (
            <div key={date} data-testid="week-day" onClick={() => onDay(date)}
              className={cn('neon-week relative flex min-h-[56px] cursor-pointer gap-2 px-1 py-2 transition-colors hover:bg-secondary/30',
                isToday && 'bg-primary/10',
                linking && shifts.length > 0 && 'bg-yellow-300/10 ring-1 ring-inset ring-yellow-300/60',
                premium && (premium.day >= 7 ? 'sheen-7' : 'sheen-6'))}>
              <button type="button" aria-label={`${format(day, 'EEEE, MMMM d')}${isToday ? ', today' : ''}: open this day`}
                onClick={e => { e.stopPropagation(); onDay(date); }}
                className="flex w-11 shrink-0 flex-col items-center self-start">
                <span className="neon-soft text-[10px] font-medium uppercase text-mono text-[hsl(var(--sc-label))]">{format(day, 'EEE')}</span>
                {isToday ? (
                  <span className="relative flex h-8 w-8 items-center justify-center">
                    <Star size={32} className="absolute fill-primary text-primary drop-shadow-[0_0_5px_var(--glow-one,hsl(var(--primary)))]" aria-hidden />
                    <span className="relative text-xs font-bold leading-none text-mono text-primary-foreground">{format(day, 'd')}</span>
                  </span>
                ) : <span className="flex h-8 items-center text-lg font-semibold leading-none text-mono">{format(day, 'd')}</span>}
                {premium && (
                  <span className="sheen-tag text-[9px] font-black leading-none text-mono">
                    {premium.day}TH <span aria-hidden>{premium.pays >= 2 ? '🤑' : premium.pays > 1 ? '💰' : '🔥'}</span>
                  </span>
                )}
              </button>
              <div className={cn('flex min-w-0 flex-1 flex-col justify-center gap-1.5', linking && 'pointer-events-none')}>
                {shifts.map(s => {
                  const track = dayTrack(s.job);
                  const times = [shortCall(s.job.startTime), shortCall(s.job.endTime)].filter(Boolean).join('–');
                  const place = [s.employer !== s.title && s.employer, s.job.venue?.trim()].filter(Boolean).join(' · ');
                  return (
                    <button key={s.job.id} type="button" data-testid="week-shift"
                      onClick={e => { e.stopPropagation(); onShift(s.job); }}
                      className="block w-full rounded-xl bg-secondary/40 px-3 py-2 text-left transition-colors hover:bg-secondary/70">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-1 text-sm font-semibold">
                          {s.callback && <Phone size={12} className="shrink-0 text-destructive" aria-label="Callback" />}
                          <span className="truncate">{s.title}</span>
                        </span>
                        {s.pay > 0 && <span className={cn('shrink-0 text-sm font-bold text-mono', s.tone)}>{money(s.pay)}</span>}
                      </span>
                      {place && <span className="block truncate text-[11px] text-muted-foreground">{place}</span>}
                      {track && (
                        <span className="relative mt-1.5 block h-1.5 w-full rounded-full bg-secondary" aria-hidden data-testid="week-track">
                          <span className={cn('absolute inset-y-0', track.overnight ? 'rounded-l-full' : 'rounded-full')}
                            style={{ left: `${track.left}%`, width: `${track.width}%`, background: s.colour, boxShadow: barGlow(s.colour) }} />
                        </span>
                      )}
                      <span className={cn('mt-1 block text-[11px] text-mono', s.pay > 0 ? 'text-foreground/80' : s.tone)}>
                        {[times || 'no time yet', track?.overnight && 'into the next day', s.hours > 0 && `${roundHours(s.hours)}h`].filter(Boolean).join(' · ')}
                      </span>
                    </button>
                  );
                })}
                {marks.length > 0 && (
                  // Side by side, so a day full of plans stays short.
                  <div className="flex flex-wrap gap-x-3 px-3">
                    {marks.map(m => (
                      <button key={m.key} type="button" data-testid="week-mark" onClick={e => { e.stopPropagation(); m.open(); }}
                        className="flex max-w-full items-center gap-1.5 py-0.5 text-left text-[11px] text-muted-foreground">
                        {m.emoji === undefined
                          ? <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: m.colour }} aria-hidden />
                          : m.emoji && <span className="shrink-0 text-base leading-none" aria-hidden><PlanEmoji emoji={m.emoji} /></span>}
                        <span className="truncate">{m.title}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-3 flex items-baseline justify-between gap-3 px-1" data-testid="week-total">
        <span className="text-xs text-mono text-muted-foreground">
          {summary && summary.shifts > 0 ? `${summary.shifts} shift${summary.shifts === 1 ? '' : 's'} · ${roundHours(summary.hours)}h` : 'No hours this week'}
        </span>
        {summary && summary.estimate > 0 && (
          <span className="text-right text-sm font-bold text-mono">
            {money(summary.estimate)}{' '}
            <span className={cn('text-[10px] font-normal', owed > 0.5 ? 'text-dot-pending' : 'text-dot-paid')}>
              {owed <= 0.5 ? 'paid' : summary.paid > 0 ? `${money(owed)} to come` : 'not paid yet'}
            </span>
          </span>
        )}
      </div>
    </div>
  );
}
