import PlanEmoji from '@/components/PlanEmoji';
import { cn } from '@/lib/utils';
import { useUserPrefs } from '@/lib/UserPrefsContext';
import { CYCLE, SEASONS, planThemeName, themeSample, type PlanTheme } from '@/lib/planEmoji';
import { localToday } from '@/lib/today';

/** Which emoji plans wear on the calendar. The calendar's own button goes through the first row. */
export default function PlanThemePicker() {
  const { prefs, setPlanTheme } = useUserPrefs();
  const chip = (t: PlanTheme) => (
    <button key={t} type="button" aria-pressed={prefs.planTheme === t} onClick={() => setPlanTheme(t)} data-testid={`plan-theme-${t}`}
      className={cn('flex min-h-[48px] items-center justify-between gap-2 rounded-2xl px-3 text-left text-[13px] font-bold',
        prefs.planTheme === t ? 'bg-[hsl(var(--sc-head))] text-[hsl(var(--sc-on-head))]' : 'bg-secondary text-foreground')}>
      <span className="min-w-0 truncate">{planThemeName(t)}</span>
      {t === 'lines'
        ? <span className="flex gap-1" aria-hidden>{[1, 2, 3].map(n => <span key={n} className="h-1 w-3.5 rounded-full" style={{ background: `hsl(var(--plan-${n}))` }} />)}</span>
        : <span className="shrink-0 text-base" aria-hidden>{themeSample(t, localToday()).map(e => <PlanEmoji key={e} emoji={e} />)}</span>}
    </button>
  );
  return (
    <section data-testid="plan-theme-picker">
      <p className="neon-heading mb-1 text-[hsl(var(--sc-head))]">Plan emoji</p>
      <p className="mb-3 text-[12px] text-muted-foreground">Picked from the plan&rsquo;s name. Put an emoji in the name and that one is used.</p>
      <div className="grid grid-cols-2 gap-2">{CYCLE.map(chip)}</div>
      <p className="mb-1.5 mt-3 text-xs font-bold">Keep one season on all year</p>
      <div className="grid grid-cols-2 gap-2">{SEASONS.map(chip)}</div>
    </section>
  );
}
