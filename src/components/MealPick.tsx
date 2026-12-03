import { Plus } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Job } from '@/lib/store';

// No "MP" here: a meal penalty is a count of its own (MealPenaltyCounter), and a
// length button for it was a second way to say the same thing.
const MEAL_LENGTHS = [{ value: 30, label: '30m' }, { value: 45, label: '45m' }, { value: 60, label: '1hr' }] as const;

/** The meal penalty counter's look: bright, so a penalty owed is never missed. */
const MP_FUN = 'bg-gradient-to-r from-[hsl(28_96%_58%)] to-[hsl(330_92%_66%)] text-[hsl(330_60%_10%)] shadow-[0_0_12px_hsl(330_92%_66%/0.45)]';

/**
 * Meal penalties: a count that's nearly always 0, 1 or 2. One bright "MP +"
 * pill; once there's one, the same pill counts up and down. 1 = an hour at
 * the straight rate.
 */
export function MealPenaltyCounter({ count, rate, onChange }: { count: number; rate: number; onChange: (count: number) => void }) {
  if (count <= 0) {
    return (
      <button type="button" onClick={() => onChange(1)} aria-label="Add a meal penalty" data-testid="mp-add"
        className={cn('flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-black text-mono active:scale-95 transition-transform', MP_FUN)}>
        🍔 MP <Plus size={13} strokeWidth={3} />
      </button>
    );
  }
  return (
    <div className={cn('flex items-center gap-1 rounded-full p-1', MP_FUN)} data-testid="mp-counter">
      <button type="button" aria-label="One fewer meal penalty" onClick={() => onChange(Math.max(0, count - 1))}
        className="h-8 w-8 rounded-full bg-black/25 text-lg font-black leading-none text-white active:scale-90 transition-transform">−</button>
      <span className="min-w-[4.5rem] text-center text-xs font-black text-mono">🍔 MP × {count}</span>
      <button type="button" aria-label="One more meal penalty" disabled={count >= 20} onClick={() => onChange(Math.min(20, count + 1))}
        className="h-8 w-8 rounded-full bg-black/25 text-lg font-black leading-none text-white active:scale-90 transition-transform disabled:opacity-40">+</button>
      {rate > 0 && <span className="px-2 text-[11px] font-black text-mono">+${(count * rate).toLocaleString(undefined, { maximumFractionDigits: 0 })}</span>}
    </div>
  );
}

/**
 * One meal: how long, and whether it stayed on the clock. Tapping the length again clears it.
 * withNone adds "None": no meal at all, saved as 0 (a call under five hours owes none).
 */
export function MealChoice({ duration, onClock, onDuration, onOnClock, withNone }: {
  duration: Job['mealDuration'];
  onClock: boolean;
  onDuration: (value: Job['mealDuration']) => void;
  onOnClock: (value: boolean) => void;
  withNone?: boolean;
}) {
  const lengths = withNone ? [{ value: 0, label: 'None' } as const, ...MEAL_LENGTHS] : MEAL_LENGTHS;
  return (
    <>
      <div className={cn('grid gap-1.5', withNone ? 'grid-cols-4' : 'grid-cols-3')}>
        {lengths.map(({ value, label }) => {
          const active = duration === value;
          return (
            <button key={label} type="button" onClick={() => onDuration(active ? undefined : value)} className={cn("rounded-md border py-2 px-1 text-center transition-colors", active ? "bg-primary/15 border-primary/50 text-primary" : "border-border bg-secondary/20 text-muted-foreground hover:border-primary/30")}>
              <p className={cn("text-sm font-bold text-mono", active && "text-primary")}>{label}</p>
            </button>
          );
        })}
      </div>
      {duration !== undefined && duration > 0 && (
        <div className="grid grid-cols-2 gap-1.5 pt-0.5">
          {[{ value: true, label: 'On the clock', sub: 'paid, no deduction' }, { value: false, label: 'Off the clock', sub: `${duration}min deducted` }].map(({ value, label, sub }) => {
            const active = onClock === value;
            return (
              <button key={label} type="button" onClick={() => onOnClock(value)} className={cn("rounded-md border py-2 px-1 text-center transition-colors", active ? "bg-primary/15 border-primary/50 text-primary" : "border-border bg-secondary/20 text-muted-foreground hover:border-primary/30")}>
                <p className={cn("text-xs font-bold", active && "text-primary")}>{label}</p>
                <p className="text-[9px] leading-tight mt-0.5">{sub}</p>
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}
