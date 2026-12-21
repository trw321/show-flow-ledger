import { useEffect, useState } from 'react';
import PreampLamp from '@/components/PreampLamp';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  CalendarDays,
  Receipt,
  Settings,
  Menu,
  X,
  Wallet,
  Users,
  FileText,
  Share2,
  HeartPulse,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { useUserPrefs, type TabKey, type UserPrefs } from '@/lib/UserPrefsContext';
import { lastPage, SECTION_GROUPS, shownPages, type SectionGroup } from '@/lib/sections';
import ReportProblem from '@/components/ReportProblem';
import { PageBoundary } from '@/components/ErrorBoundary';
import { logStep } from '@/lib/problemLog';

interface NavItem {
  label: string;
  to: string;
  icon: React.ReactNode;
  tab?: TabKey;
  /** A tab two pages share (see sections.ts). */
  group?: SectionGroup['id'];
}

// The Calendar is the core loop and Settings is always reachable; Money,
// Expenses, Invoices, Crew and Pay Outs are what Settings' "Visible
// Sections" panel controls.
// The Dashboard is gone — it showed the same month totals as Money with one
// extra chart, and the chart moved there with it.
const ALL_NAV_ITEMS: NavItem[] = [
  { label: 'Calendar', to: '/', icon: <CalendarDays size={18} /> },
  { label: 'Business', to: '/invoices', icon: <FileText size={18} />, group: 'business' },
  { label: 'Benefits', to: '/benefits', icon: <HeartPulse size={18} />, tab: 'benefits' },
  { label: 'Network', to: '/network', icon: <Share2 size={18} />, tab: 'network' },
  { label: 'Crew', to: '/crew', icon: <Users size={18} />, group: 'crew' },
  { label: 'Settings', to: '/settings', icon: <Settings size={18} /> },
];

// The pages on, a shared tab as one: it opens on the page last used, and is
// named for its page when Settings shows only one of the two.
function navItems(prefs: UserPrefs): (NavItem & { paths: string[] })[] {
  const out: (NavItem & { paths: string[] })[] = [];
  for (const item of ALL_NAV_ITEMS) {
    if (item.group) {
      const group = SECTION_GROUPS.find(g => g.id === item.group)!;
      const shown = shownPages(group, prefs.tabs);
      if (shown.length === 0) continue;
      const open = lastPage(group, shown) ?? shown[0];
      out.push({
        ...item,
        to: open.to,
        label: shown.length === 1 ? shown[0].label : item.label,
        icon: shown.length === 1 && shown[0].tab === 'expenses' ? <Receipt size={18} />
          : shown.length === 1 && shown[0].tab === 'payouts' ? <Wallet size={18} /> : item.icon,
        paths: shown.map(p => p.to),
      });
    } else if (!item.tab || prefs.tabs[item.tab]) {
      out.push({ ...item, paths: [item.to] });
    }
  }
  return out;
}

const isActive = (item: { to: string; paths: string[] }, pathname: string) =>
  item.to === '/' ? pathname === '/' : item.paths.some(p => pathname.startsWith(p));

function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const location = useLocation();
  const { prefs } = useUserPrefs();
  const items = navItems(prefs);

  return (
    <nav className="flex flex-col gap-1 p-3">
      {items.map(item => {
        const active = isActive(item, location.pathname);
        return (
          <NavLink
            key={item.to}
            to={item.to}
            onClick={onNavigate}
            className={cn(
              'flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-body transition-colors',
              active
                ? 'bg-primary/10 text-primary font-medium'
                : 'text-muted-foreground hover:text-foreground hover:bg-muted/50',
            )}
          >
            {item.icon}
            {item.label}
          </NavLink>
        );
      })}
    </nav>
  );
}

// Every page the mode in Settings turns on, so none of them is only reachable
// from the menu.
function BottomTabBar() {
  const location = useLocation();
  const { prefs } = useUserPrefs();
  const items = navItems(prefs);

  return (
    // The icons sit low: the bar takes 14px less than the home-bar inset, and
    // keeps at least 4px, so nothing reaches the home bar itself.
    <nav className="fixed bottom-0 left-0 right-0 z-50 flex pb-[max(0.25rem,calc(env(safe-area-inset-bottom)_-_14px))] border-t border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80 md:hidden">
      {items.map(item => {
        const active = isActive(item, location.pathname);
        return (
          <NavLink
            key={item.to}
            to={item.to}
            className={cn(
              'flex min-w-0 flex-1 flex-col items-center gap-1 pt-3 pb-1.5 font-body transition-colors',
              items.length > 5 ? 'text-[10px]' : 'text-[11px]',
              active ? 'text-primary' : 'text-muted-foreground',
            )}
          >
            {item.icon}
            <span className="max-w-full truncate">{item.label}</span>
          </NavLink>
        );
      })}
    </nav>
  );
}

export default function AppLayout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => { logStep('page', pathname); }, [pathname]);

  return (
    <div className="relative min-h-screen flex overflow-x-hidden bg-[hsl(var(--sc-page))] md:bg-transparent">
      {/* Desktop sidebar */}
      <aside className="hidden md:flex flex-col w-56 shrink-0 border-r border-border bg-card">
        <div className="px-4 py-5 border-b border-border">
          <span className="text-2xl font-display text-foreground">Show Flow</span>
        </div>
        <SidebarNav />
        <div className="mt-auto p-3"><ReportProblem withLabel /></div>
      </aside>

      {/* Mobile header: part of the page, not a bar floating over it. It
          scrolls away with the page, has the page's own colour and no edge
          line, and leaves 18px over the lamp, more than its glow reaches. pt-
          includes the safe-area inset so it clears the notch/status bar. */}
      <div className="absolute top-0 left-0 right-0 z-40 flex items-center justify-between gap-2 px-4 pb-1 pt-[calc(1.125rem+env(safe-area-inset-top))] md:hidden" data-testid="mobile-header">
        <span className="text-xl font-display">Show Flow</span>
        {/* The filament, the app's mark. On a phone it lives here, not in
            each page's header, so pages start with their own controls. It
            sits at the right with the other buttons, where the bell was in
            the Violet round mock (owner, 2026-12-21: "for better spacing"),
            so the title has the line to itself. */}
        <div className="flex items-center justify-end gap-1">
          <div className="flex items-center pt-1" data-testid="header-lamp"><PreampLamp size={36} on="phone" /></div>
          <ReportProblem />
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="h-8 w-8">
                {mobileOpen ? <X size={18} /> : <Menu size={18} />}
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-64 p-0">
              <div className="px-4 py-5 border-b border-border">
                <span className="text-2xl font-display">Show Flow</span>
              </div>
              <SidebarNav onNavigate={() => setMobileOpen(false)} />
            </SheetContent>
          </Sheet>
        </div>
      </div>

      {/* Main content — top/bottom margins on mobile mirror the fixed header/tab bar's actual height, safe-area inset included, so content never sits under either.
          No max-width/mx-auto here on purpose — the shell fills the viewport edge-to-edge; any readable-width cap belongs to individual pages, not this wrapper. */}
      <main className="flex-1 flex flex-col min-w-0">
        <div className="flex-1 px-4 md:px-8 mb-[calc(3.5rem+max(0.25rem,calc(env(safe-area-inset-bottom)_-_14px)))] md:mb-0">
          <PageBoundary page={pathname}><Outlet /></PageBoundary>
        </div>
      </main>

      {/* Mobile bottom tab bar */}
      <BottomTabBar />
    </div>
  );
}
