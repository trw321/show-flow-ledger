import type { ReactNode } from 'react';
import { format, isValid, parseISO } from 'date-fns';
import { Check, ChevronDown, HelpCircle, X } from 'lucide-react';
import { roundHours } from '@/lib/hoursFormat';
import type { CheckState, StubCheck } from '@/lib/stubCheck';
import { cn } from '@/lib/utils';

const MARK: Record<CheckState, { Icon: typeof Check; tone: string; label: string }> = {
  ok: { Icon: Check, tone: 'text-dot-paid', label: 'agrees' },
  off: { Icon: X, tone: 'text-warning', label: "doesn't agree" },
  unknown: { Icon: HelpCircle, tone: 'text-muted-foreground', label: "can't tell" },
};

const signed = (n: number) => `${n < 0 ? '−' : '+'}$${Math.abs(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dayLabel = (iso: string) => {
  const d = parseISO(iso);
  return isValid(d) ? format(d, 'EEE MMM d') : iso;
};

/**
 * A pay stub checked against its shifts, in one place: the date range, who
 * paid it, the hours (day by day when the stub lists them), the rate, gross
 * and take-home, each agreeing or not; then the likely reasons for what
 * doesn't, most likely first. children: the line-by-line comparison, folded.
 * Its own tab on the shift: its title and verdict show, the rest opens on a tap.
 */
export default function StubCheckCard({ check, children }: { check: StubCheck; children?: ReactNode }) {
  const allOk = check.lines.every(l => l.state !== 'off');
  return (
    <details className={cn('group neon-well rounded-xl p-3', !allOk && 'border-warning/40')} data-testid="stub-check">
      <summary className="flex cursor-pointer list-none items-start justify-between gap-2 [&::-webkit-details-marker]:hidden" data-testid="stub-check-toggle">
        <span className="min-w-0 space-y-0.5">
          <span className="block neon-heading text-[hsl(var(--sc-head))]">Stub check</span>
          <span className={cn('block text-xs font-semibold leading-snug', allOk ? 'text-dot-paid' : 'text-warning')} data-testid="stub-check-headline">{check.headline}</span>
        </span>
        <ChevronDown size={16} className="mt-0.5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="mt-2.5 space-y-2.5">

      <ul className="space-y-1.5" data-testid="stub-check-lines">
        {check.lines.map(line => {
          const { Icon, tone, label } = MARK[line.state];
          return (
            <li key={line.key} className="grid grid-cols-[auto_5.5rem_1fr] items-baseline gap-x-2 text-[11px] leading-snug" data-state={line.state}>
              <Icon size={13} className={cn('translate-y-0.5', tone)} aria-label={label} />
              <span className="text-mono font-bold text-muted-foreground">{line.label}</span>
              <span className="min-w-0 break-words">{line.text}</span>
              {line.key === 'hours' && check.days.length > 0 && (
                <ul className="col-span-3 mt-1 space-y-0.5 border-l border-border/60 pl-2.5 ml-1.5" data-testid="stub-check-days">
                  {check.days.map(d => {
                    const m = MARK[d.state];
                    return (
                      <li key={d.date} className="flex items-baseline gap-1.5 text-[10px] text-mono">
                        <m.Icon size={11} className={cn('shrink-0 translate-y-0.5', m.tone)} aria-label={m.label} />
                        <span className="w-20 shrink-0">{dayLabel(d.date)}</span>
                        <span className="min-w-0 text-muted-foreground">
                          stub {d.stub == null ? '—' : `${roundHours(d.stub)}h`}{d.types && d.types.includes('·') ? ` (${d.types})` : ''}
                          {' · '}shifts {d.worked > 0 ? `${roundHours(d.worked)}h` : 'none'}
                          {d.paid > d.worked + 0.01 ? `, app pays ${roundHours(d.paid)}h` : ''}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          );
        })}
      </ul>

      {check.guesses.length > 0 && (
        <div className="space-y-1 border-t border-border/50 pt-2" data-testid="stub-check-guesses">
          <p className="neon-label text-[hsl(var(--sc-label))]">Likely why, most likely first</p>
          <ol className="space-y-1">
            {check.guesses.map((g, n) => (
              <li key={g.text} className="flex items-baseline gap-2 text-[11px] leading-snug">
                <span className="shrink-0 text-mono font-bold text-muted-foreground">{n + 1}.</span>
                <span className="min-w-0 flex-1">{g.text}</span>
                {g.effect != null && Math.abs(g.effect) >= 0.01 && <span className="shrink-0 text-mono text-[10px] text-muted-foreground">{signed(g.effect)}</span>}
              </li>
            ))}
          </ol>
        </div>
      )}

      {children}
      </div>
    </details>
  );
}
