import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';
import { CALENDAR_STYLE_KEY } from '@/components/RoundHome';

/**
 * The colour schemes. Each is a block in index.css that sets the page
 * and bar colours, the one accent, the employers' bar colours and the money's
 * colours; switching is a single attribute on <html>, so nothing here needs to
 * know what any surface is.
 *
 * swatches are only for the buttons below (accent, then paid, owed, late):
 * the real colours come from index.css.
 */
export const THEMES = [
  { id: 'round', name: 'Woodsy', note: 'Violet and moss', swatches: ['#d4ff3a', '#23e130', '#552bee', '#d30909'] },
  { id: 'meadow', name: 'Meadow', note: 'Blue, yellow and green', swatches: ['#ffdd33', '#2fdc45', '#3373f0', '#ef2e1f'] },
  { id: 'neon', name: 'Neon', note: 'Hot pink and cyan', swatches: ['#ff52cc', '#0aff5a', '#c180ff', '#ff3d42'] },
  { id: 'mine', name: 'Colourful', note: 'Your own palette', swatches: ['#81747d', '#19f06b', '#c170ff', '#ff3333'] },
  { id: 'status', name: 'Status only', note: 'Colour just for money', swatches: ['#9aa3ff', '#4be38c', '#c170ff', '#ff3333'] },
  { id: 'pink', name: 'Pink accent', note: 'One neon pink', swatches: ['#ff6fd2', '#4be38c', '#c170ff', '#ff3333'] },
  { id: 'ice', name: 'Ice blue', note: 'Blue to cyan', swatches: ['#7fdcff', '#4be38c', '#c170ff', '#ff3333'] },
] as const;

// A new key with the redesign (2026-12-09), so every device opens in Violet
// round (called Woodsy since 2026-12-17) once, whatever scheme it had saved before; any scheme can still be
// picked again here.
const STORAGE_KEY = 'showflow-look';
const DEFAULT = 'round';

/** The saved scheme, or the default when nothing has been chosen or storage is unreadable. */
export function loadTheme(): string {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return THEMES.some(t => t.id === saved) ? saved! : DEFAULT;
  } catch {
    return DEFAULT;
  }
}

/**
 * Put the scheme on <html>. Called at startup before React paints, so the
 * app never flashes another colour on the way to the chosen one. The old
 * colour gels (data-theme) are gone; one left from before is cleared.
 */
export function applyTheme(id: string) {
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.setAttribute('data-scheme', THEMES.some(t => t.id === id) ? id : DEFAULT);
  // The phone's top bar takes the page's own colour, not a fixed near-black
  // that showed as a strip above the app.
  try {
    const page = getComputedStyle(document.documentElement).getPropertyValue('--sc-page').trim();
    const meta = document.querySelector('meta[name="theme-color"]');
    if (page && meta) meta.setAttribute('content', `hsl(${page.split(/\s+/).join(', ')})`);
  } catch {
    // No styles yet: the colour in index.html stands.
  }
}

export default function ThemePicker() {
  const [theme, setTheme] = useState(loadTheme);
  // Violet round's calendar: the round home (default) or the lined grid
  // (owner, 2026-12-09: "giving me an option to keep the calendar sleek with
  // the lining"). Kept on this device, like the scheme.
  const [calStyle, setCalStyle] = useState(() => {
    try { return localStorage.getItem(CALENDAR_STYLE_KEY) === 'round' ? 'round' : 'lined'; } catch { return 'lined'; }
  });
  const pickCalStyle = (next: 'round' | 'lined') => {
    setCalStyle(next);
    try { localStorage.setItem(CALENDAR_STYLE_KEY, next); } catch { /* storage blocked */ }
  };

  useEffect(() => {
    applyTheme(theme);
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // Private window or storage blocked: the colours still apply for now.
    }
  }, [theme]);

  return (
    <section>
      <p className="neon-heading text-[hsl(var(--sc-head))] mb-3">
        Colour
      </p>
      <div className="grid grid-cols-2 gap-2" data-testid="scheme-picker">
        {THEMES.map(({ id, name, note, swatches }) => {
          const active = theme === id;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={active}
              onClick={() => setTheme(id)}
              data-testid={`scheme-${id}`}
              className={cn(
                'pixel-button flex flex-col items-start gap-2 rounded-xl p-2.5 text-left',
                active ? 'bg-primary/15 border-primary' : 'bg-card hover:bg-secondary/40',
              )}
            >
              <span aria-hidden="true" className="flex gap-1">
                {swatches.map(c => <span key={c} className="h-4 w-4 rounded-full border border-border" style={{ background: c, boxShadow: `0 0 6px ${c}88` }} />)}
              </span>
              <span className="min-w-0">
                <span className={cn('block text-xs font-bold truncate', active && 'text-primary')}>{name}</span>
                <span className="block neon-label text-[hsl(var(--sc-label))]">
                  {active ? 'In use' : note}
                </span>
              </span>
            </button>
          );
        })}
      </div>
      {theme === 'round' && (
        <div className="mt-3" data-testid="calendar-style">
          <p className="mb-1.5 text-xs font-bold">Calendar</p>
          <div className="grid grid-cols-2 gap-1 rounded-full bg-secondary p-1" role="radiogroup" aria-label="Calendar style">
            {([['round', '◯ Round'], ['lined', '▦ Lined']] as const).map(([id, label]) => (
              <button key={id} type="button" role="radio" aria-checked={calStyle === id} onClick={() => pickCalStyle(id)} data-testid={`calendar-style-${id}`}
                className={cn('min-h-[44px] rounded-full text-[13px] font-bold', calStyle === id ? 'bg-[hsl(var(--sc-head))] text-[hsl(var(--sc-on-head))]' : 'text-muted-foreground')}>
                {label}
              </button>
            ))}
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground">Round: today big, a week that folds open to the month. Lined: the full grid with names and money.</p>
        </div>
      )}
    </section>
  );
}
