import type { TabKey } from '@/lib/UserPrefsContext';

/**
 * Pages that share one tab: Invoices and Expenses are the business side of
 * 1099 and boss work, and Pay Outs is paying your Crew. Each pair is one tab
 * with a switch at the top (owner, 2026-12-01: "consolidate expenses with
 * invoices ... pay outs and crew").
 */
export interface SectionPage { tab: TabKey; to: string; label: string }
export interface SectionGroup { id: 'business' | 'crew'; label: string; pages: SectionPage[] }

export const SECTION_GROUPS: SectionGroup[] = [
  { id: 'business', label: 'Business', pages: [
    { tab: 'invoices', to: '/invoices', label: 'Invoices' },
    { tab: 'expenses', to: '/expenses', label: 'Expenses' },
    { tab: 'gear', to: '/gear', label: 'Gear' },
  ] },
  { id: 'crew', label: 'Crew', pages: [
    { tab: 'crew', to: '/crew', label: 'Crew' },
    { tab: 'payouts', to: '/payouts', label: 'Pay outs' },
  ] },
];

/** The pages of a group that Settings has switched on. */
export function shownPages(group: SectionGroup, tabs: Partial<Record<TabKey, boolean>>): SectionPage[] {
  return group.pages.filter(p => tabs[p.tab]);
}

const lastKey = (id: SectionGroup['id']) => `show-flow-section-${id}`;

/** The page of the group last opened on this phone, if it's still shown. */
export function lastPage(group: SectionGroup, shown: SectionPage[]): SectionPage | undefined {
  try {
    const to = localStorage.getItem(lastKey(group.id));
    return shown.find(p => p.to === to);
  } catch {
    return undefined;
  }
}

export function rememberPage(group: SectionGroup, to: string): void {
  try { localStorage.setItem(lastKey(group.id), to); } catch { /* private mode: the first page it is */ }
}

/** Which group a path belongs to, if any. */
export function groupOfPath(pathname: string): SectionGroup | undefined {
  return SECTION_GROUPS.find(g => g.pages.some(p => pathname === p.to || pathname.startsWith(p.to + '/')));
}
