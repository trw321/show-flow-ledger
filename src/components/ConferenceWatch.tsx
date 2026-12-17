import { Plus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { localToday } from '@/lib/today';
import { CONFERENCE_COLOUR, conferenceAlerts, nextShow, startOf, whenText, type Conference } from '@/lib/conferences';

/**
 * The conferences to watch, soonest first, on the year page. They used to be
 * bars on the month and a button beside its title, which crowded the calendar
 * (owner, 2026-12-17). A tap opens one to change its dates.
 */
export default function ConferenceWatch({ conferences, onOpen }: {
  conferences: Conference[];
  /** Open this one, or 'new' to add one. */
  onOpen: (id: string) => void;
}) {
  const today = localToday();
  const needDates = new Set(conferenceAlerts(conferences, today).filter(a => a.kind === 'dates').map(a => a.conference.id));
  const sorted = conferences
    .map(c => { const next = nextShow(c, today); return { c, at: next ? startOf(next) : '9' }; })
    .sort((a, b) => a.at.localeCompare(b.at) || a.c.name.localeCompare(b.c.name));
  const gold = `hsl(${CONFERENCE_COLOUR})`;
  return (
    <section className="mt-5" data-testid="conference-watch">
      <div className="flex items-center justify-between gap-3">
        <h2 className="neon-heading text-[hsl(var(--sc-head))]">Conferences to watch</h2>
        <button type="button" onClick={() => onOpen('new')} data-testid="conference-watch-add"
          className="-mr-1 flex min-h-[44px] items-center gap-1 px-2 text-sm font-semibold" style={{ color: gold }}>
          <Plus size={15} aria-hidden /> Add
        </button>
      </div>
      {sorted.length === 0 ? (
        <p className="py-2 text-sm text-muted-foreground">None yet. Add the ones you work every year.</p>
      ) : (
        <ul className="divide-y divide-border/50">
          {sorted.map(({ c }) => (
            <li key={c.id}>
              <button type="button" onClick={() => onOpen(c.id)} data-testid="conference-watch-row"
                className="block min-h-[52px] w-full py-2 text-left active:opacity-80">
                <span className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate text-[15px] font-semibold">{c.name}</span>
                  {c.where && <span className="shrink-0 text-[12px] text-muted-foreground">{c.where}</span>}
                </span>
                <span className={cn('block text-[12px]', needDates.has(c.id) && 'text-warning')} style={needDates.has(c.id) ? undefined : { color: gold }}>
                  {whenText(c, today)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
