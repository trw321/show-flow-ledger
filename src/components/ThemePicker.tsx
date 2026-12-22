import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';
import LookEditor from '@/components/LookEditor';
import { LOOK_KEY, loadLook, lookFontsUrl, lookSky, lookVars, type CustomLook } from '@/lib/customLook';
import { CALENDAR_STYLE_KEY, calendarStyle, type CalendarStyle } from '@/components/RoundHome';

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
  { id: 'custom', name: 'My look', note: 'Pick your own', swatches: ['#ffdd33', '#15cb2e', '#3926c9', '#a31505'] },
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
// And a newer one with My look (2026-12-22): every device opens in it once.
const STORAGE_KEY = 'showflow-look-2';
const DEFAULT = 'custom';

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
export function applyTheme(id: string, look: CustomLook = loadLook()) {
  const root = document.documentElement;
  const scheme = THEMES.some(t => t.id === id) ? id : DEFAULT;
  root.removeAttribute('data-theme');
  root.setAttribute('data-scheme', scheme);
  // My look's colours go straight on <html>; any other scheme takes them off again.
  for (const [name, value] of Object.entries(lookVars(look))) {
    if (scheme === 'custom') root.style.setProperty(name, value); else root.style.removeProperty(name);
  }
  root.dataset.sky = lookSky(look).join('|');
  const fonts = scheme === 'custom' ? lookFontsUrl(look) : undefined;
  if (fonts && !document.querySelector(`link[href="${fonts}"]`)) {
    document.head.appendChild(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: fonts }));
  }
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
  const [look, setLook] = useState(loadLook);
  const changeLook = (next: CustomLook) => {
    setLook(next);
    try { localStorage.setItem(LOOK_KEY, JSON.stringify(next)); } catch { /* storage blocked: it still shows for now */ }
  };
  // The calendar's boxes, kept on this device like the colours.
  const [calStyle, setCalStyle] = useState<CalendarStyle>(calendarStyle);
  const pickCalStyle = (next: CalendarStyle) => {
    setCalStyle(next);
    try { localStorage.setItem(CALENDAR_STYLE_KEY, next); } catch { /* storage blocked */ }
  };

  useEffect(() => {
    applyTheme(theme, look);
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // Private window or storage blocked: the colours still apply for now.
    }
  }, [theme, look]);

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
      {theme === 'custom' ? <LookEditor look={look} onChange={changeLook} /> : <div className="mt-3" data-testid="calendar-style">
        <p className="mb-1.5 text-xs font-bold">Calendar</p>
        <div className="flex gap-1 rounded-full bg-secondary p-1" role="radiogroup" aria-label="Calendar style">
          {([['soft', 'Soft boxes'], ['lines', 'Faint lines'], ['round', 'Round']] as const).filter(([id]) => id !== 'round' || theme === 'round').map(([id, label]) => {
            const on = (calStyle === 'round' && theme !== 'round' ? 'soft' : calStyle) === id;
            return (
              <button key={id} type="button" role="radio" aria-checked={on} onClick={() => pickCalStyle(id)} data-testid={`calendar-style-${id}`}
                className={cn('min-h-[44px] flex-1 rounded-full text-[13px] font-bold', on ? 'bg-[hsl(var(--sc-head))] text-[hsl(var(--sc-on-head))]' : 'text-muted-foreground')}>
                {label}
              </button>
            );
          })}
        </div>
      </div>}
    </section>
  );
}
