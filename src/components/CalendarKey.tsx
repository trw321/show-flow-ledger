import { useState } from 'react';
import PlanEmoji from '@/components/PlanEmoji';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

export interface KeyPlan {
  title: string;
  color: string;
  /** A plan's emoji, in place of the line; '' when its name already has one. */
  emoji?: string;
  /** Days of the month it falls on. */
  days: number[];
}

/**
 * What the month's colours mean, in a little 8-bit pop-up: tap KEY to open it,
 * tap anywhere to send it away. Plans get a colour from their name, so the
 * marks on the calendar need somewhere to say whose they are.
 */
export default function CalendarKey({ month, money, employers, plans }: {
  month: string;
  /** What each colour of the money and call times means, with a sample. */
  money: readonly { text: string; sample: string; label: string }[];
  /** The month's employers: each one's colour on the grid, and its days. */
  employers: KeyPlan[];
  plans: KeyPlan[];
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label="Calendar key" className="pixel-button pick-off font-8bit min-h-[48px] shrink-0 px-3 text-[10px]">KEY</button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={10} className="key-8bit w-64 max-h-[min(70vh,var(--radix-popover-content-available-height))] overflow-y-auto rounded-none border-0 p-3" onClick={() => setOpen(false)}>
        <p className="font-8bit text-[9px] text-[#ffe600]">★ KEY ★</p>

        {/* Owner, 2026-12-24: in here, not over the calendar. */}
        <p className="font-8bit mt-3 text-[7px] uppercase text-white/60">Money</p>
        <ul className="mt-1.5 space-y-1 text-[12px] text-mono text-white" data-testid="key-money">
          {money.map(({ text, sample, label }) => (
            <li key={label} className="flex items-center gap-2">
              <span className={`w-10 shrink-0 text-[13px] font-bold ${text}`} aria-hidden>{sample}</span>
              <span className="first-letter:uppercase">{label}</span>
            </li>
          ))}
        </ul>

        <p className="font-8bit mt-3 text-[7px] uppercase text-white/60">Employers · {month}</p>
        {employers.length === 0 ? (
          <p className="mt-1.5 text-[11px] text-mono text-white/60">No work this month.</p>
        ) : (
          <ul className="mt-1.5 space-y-1.5" data-testid="key-employers">
            {employers.map(e => (
              <li key={e.title} className="flex items-center gap-2 text-[11px] text-mono">
                <span className="h-1.5 w-6 shrink-0 rounded-full" style={{ background: e.color, boxShadow: `0 0 6px ${e.color}` }} aria-hidden />
                {/* The colour is on the line; the name stays white so a dark colour still reads. */}
                <span className="min-w-0 flex-1 truncate font-bold text-white">{e.title}</span>
              </li>
            ))}
            {/* A shift still ahead wears sky blue, whoever it's for. */}
            <li className="flex items-center gap-2 text-[11px] text-mono" data-testid="key-ahead">
              <span className="h-1.5 w-6 shrink-0 rounded-full bg-dot-upcoming shadow-[0_0_6px_hsl(var(--dot-upcoming))]" aria-hidden />
              <span className="min-w-0 flex-1 truncate text-white/80">Still ahead</span>
            </li>
          </ul>
        )}

        <p className="font-8bit mt-3 text-[7px] uppercase text-white/60">Plans · {month}</p>
        {plans.length === 0 ? (
          <p className="mt-1.5 text-[11px] text-mono text-white/60">No plans this month.</p>
        ) : (
          <ul className="mt-1.5 space-y-1.5">
            {plans.map(p => (
              <li key={p.title} className="flex items-center gap-2 text-[11px] text-mono text-white">
                {p.emoji !== undefined ? p.emoji && <span className="w-6 shrink-0 text-center text-base leading-none" aria-hidden><PlanEmoji emoji={p.emoji} /></span> : <span className="mx-1 h-[3px] w-4 shrink-0 rounded-full" style={{ background: p.color, boxShadow: `0 0 6px ${p.color}` }} aria-hidden />}
                <span className="min-w-0 flex-1 truncate">{p.title}</span>
              </li>
            ))}
          </ul>
        )}

        {/* Simple on purpose: the mark, then what it means. No dates. */}
        <p className="font-8bit mt-3 text-[7px] uppercase text-white/60">Marks</p>
        <ul className="mt-1.5 space-y-1 text-[12px] text-mono text-white" data-testid="key-marks">
          <li><span aria-hidden>☎️</span> Callback</li>
          <li><span aria-hidden>🤸</span> Split shift</li>
          <li><span aria-hidden>💰</span> 6th day</li>
          <li><span aria-hidden>🤑</span> 7th day</li>
          <li className="flex items-center gap-2"><span className="h-2 w-5 rounded-full bg-white/30 shadow-[0_0_6px_rgb(255_255_255/0.4)]" aria-hidden /> Past pay stub</li>
        </ul>
      </PopoverContent>
    </Popover>
  );
}
