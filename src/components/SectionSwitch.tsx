import { useEffect } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useUserPrefs } from '@/lib/UserPrefsContext';
import { groupOfPath, rememberPage, shownPages } from '@/lib/sections';
import { cn } from '@/lib/utils';

/**
 * The switch at the top of a page that shares its tab: Invoices | Expenses,
 * Crew | Pay outs. Nothing when Settings shows only one of the pair.
 */
export default function SectionSwitch() {
  const { pathname } = useLocation();
  const { prefs } = useUserPrefs();
  const group = groupOfPath(pathname);
  const shown = group ? shownPages(group, prefs.tabs) : [];
  const here = shown.find(p => pathname === p.to || pathname.startsWith(p.to + '/'));
  // The tab opens on the page you were last on.
  useEffect(() => { if (group && here) rememberPage(group, here.to); }, [group, here]);
  if (!group || shown.length < 2) return null;
  return (
    <nav aria-label={group.label} className="inline-flex rounded-md border border-border p-0.5" data-testid="section-switch">
      {shown.map(p => (
        <NavLink
          key={p.to}
          to={p.to}
          replace
          className={cn(
            'rounded px-3 py-1 text-xs font-semibold transition-colors',
            p === here ? 'bg-primary/20 text-foreground' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {p.label}
        </NavLink>
      ))}
    </nav>
  );
}
