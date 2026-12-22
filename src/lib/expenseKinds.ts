/**
 * What a 1099 worker spends money on, and how much of each kind the tax
 * estimate takes off (owner, 2026-12-22). Where the rule depends on something
 * the app can't know, it takes off less, and `why` says so on the page.
 */
export interface ExpenseKind {
  name: string;
  emoji: string;
  /** The part taken off 1099 income: all, half or none. */
  share: 1 | 0.5 | 0;
  why?: string;
}

export const EXPENSE_KINDS: ExpenseKind[] = [
  { name: 'Mileage', emoji: '🚗', share: 1 },
  { name: 'Parking & Tolls', emoji: '🅿️', share: 1 },
  { name: 'Travel', emoji: '✈️', share: 1 },
  { name: 'Lodging', emoji: '🏨', share: 1 },
  { name: 'Meals', emoji: '🍔', share: 0.5, why: 'half counts' },
  { name: 'Fuel', emoji: '⛽', share: 1 },
  { name: 'Gear Rental', emoji: '🎛️', share: 1 },
  { name: 'Equipment', emoji: '🎧', share: 1 },
  { name: 'Tools', emoji: '🔧', share: 1 },
  { name: 'Consumables', emoji: '🛒', share: 1 },
  { name: 'Labor', emoji: '👷', share: 1 },
  { name: 'Insurance', emoji: '🛡️', share: 1 },
  { name: 'Software', emoji: '💻', share: 1 },
  { name: 'Phone & Internet', emoji: '📱', share: 1 },
  { name: 'Office Supplies', emoji: '✏️', share: 1 },
  { name: 'Advertising', emoji: '📣', share: 1 },
  { name: 'Legal & Accounting', emoji: '⚖️', share: 1 },
  { name: 'Training & Certs', emoji: '🎓', share: 1 },
  { name: 'Licenses & Permits', emoji: '📜', share: 1 },
  { name: 'Bank & Card Fees', emoji: '💳', share: 1 },
  { name: 'Rent', emoji: '🏢', share: 1 },
  { name: 'IATSE Union Dues', emoji: '⚙️', share: 0, why: 'not counted: dues on W2 work don’t come off' },
  { name: 'Entertainment', emoji: '🪩', share: 0, why: 'not deductible' },
  { name: 'Medical', emoji: '🩺', share: 0, why: 'not a business expense' },
  { name: 'Other', emoji: '📦', share: 1 },
];

export const EXPENSE_CATEGORIES = EXPENSE_KINDS.map(k => k.name);
const byName = new Map(EXPENSE_KINDS.map(k => [k.name, k]));
/** Its kind; anything unknown is Other, as the page groups it. */
export const expenseKind = (category: string | undefined): ExpenseKind => byName.get(category ?? '') ?? byName.get('Other')!;

/** The IRS business rate per mile, from each day it started. 2026 changed mid-year (Notice 2026-10, Announcement 2026-11). */
const MILE_RATES: { from: string; rate: number }[] = [
  { from: '2026-07-01', rate: 0.76 },
  { from: '2026-01-01', rate: 0.725 },
  { from: '2025-01-01', rate: 0.7 },
  { from: '2024-01-01', rate: 0.67 },
];
/** The last day the newest rate is known to cover. */
const RATES_KNOWN_THROUGH = '2026-12-31';

/** The rate for a day's driving. `known` is false when that day's rate isn't in the app, and the nearest one stands in. */
export function mileRate(date: string): { rate: number; known: boolean } {
  const found = MILE_RATES.find(r => date >= r.from);
  return { rate: (found ?? MILE_RATES[MILE_RATES.length - 1]).rate, known: !!found && date <= RATES_KNOWN_THROUGH };
}

/** Miles as an expense: its amount, and the miles kept in its description. */
export function mileageExpense(miles: number, what: string, date: string): { description: string; amount: number; category: string; date: string } {
  return {
    description: `${miles} mile${miles === 1 ? '' : 's'}${what.trim() ? ` · ${what.trim()}` : ''}`,
    amount: Math.round(miles * mileRate(date).rate * 100) / 100,
    category: 'Mileage',
    date,
  };
}
