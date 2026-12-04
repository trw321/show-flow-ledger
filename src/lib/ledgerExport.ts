import { endOfMonth, endOfYear, format, startOfMonth, startOfYear, subMonths, subYears } from 'date-fns';
import * as XLSX from 'xlsx';
import type { ledgerRows } from './exportWeekly';

/**
 * The ledger's Excel, cut to what you pick: which kinds of rows, which dates,
 * which employers and which columns, with real numbers in the money columns
 * (so Excel can add them) and a Totals sheet. The rows themselves still come
 * from ledgerRows, which uses the app's own pay math.
 */

export type LedgerRow = ReturnType<typeof ledgerRows>[number];
export type LedgerKind = 'Job' | 'Expense' | 'Income';
export type LedgerRange = 'month' | 'lastMonth' | 'year' | 'lastYear' | 'all';

export const LEDGER_KINDS: { id: LedgerKind; label: string }[] = [
  { id: 'Job', label: '🎬 Shifts' },
  { id: 'Expense', label: '🧾 Expenses' },
  { id: 'Income', label: '💵 Payments with no shift' },
];

export const LEDGER_RANGES: { id: LedgerRange; label: string }[] = [
  { id: 'month', label: 'This month' },
  { id: 'lastMonth', label: 'Last month' },
  { id: 'year', label: 'This year' },
  { id: 'lastYear', label: 'Last year' },
  { id: 'all', label: 'Everything' },
];

/** Every column, in order, in little groups to pick from. */
export const LEDGER_GROUPS: { label: string; columns: string[] }[] = [
  { label: '📍 When & where', columns: ['Date', 'Time In', 'Time Out', 'Project', 'Client', 'Venue', 'Job #', 'IATSE', 'Payroll Company'] },
  { label: '⏱️ Hours', columns: ['Hours Worked', 'MPs', 'Premium Hours', 'Rate'] },
  { label: '💰 Money', columns: ['Estimated Gross', 'Estimated Net', 'Actual Income', 'Taxes', 'Dues', 'Vacation'] },
  { label: '📌 Status', columns: ['Status', 'Income Status', 'Invoice #'] },
  { label: '🧾 Expenses', columns: ['Expense Amount', 'Expense Category'] },
  { label: '📝 Notes', columns: ['Notes'] },
];
export const LEDGER_COLUMNS = LEDGER_GROUPS.flatMap(g => g.columns);

/** Shown as dollars and added up on the Totals sheet. */
const MONEY = new Set(['Rate', 'Estimated Gross', 'Estimated Net', 'Actual Income', 'Taxes', 'Dues', 'Vacation', 'Expense Amount']);
const NUMBERS = new Set(['Hours Worked', 'MPs', 'Premium Hours']);

export interface LedgerPicks {
  kinds: LedgerKind[];
  range: LedgerRange;
  columns: string[];
  /** Employers left out, by name. Empty: every one. */
  leaveOut: string[];
  totals: boolean;
}

export const DEFAULT_LEDGER_PICKS: LedgerPicks = {
  kinds: ['Job', 'Expense', 'Income'],
  range: 'year',
  columns: [...LEDGER_COLUMNS],
  leaveOut: [],
  totals: true,
};

/** Picks saved on this phone, made safe: anything unknown or mangled falls back. */
export function readLedgerPicks(raw: string | null): LedgerPicks {
  try {
    const saved = JSON.parse(raw ?? 'null');
    if (!saved || typeof saved !== 'object') return DEFAULT_LEDGER_PICKS;
    const list = (v: unknown, allowed: readonly string[], fallback: string[]) =>
      Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && allowed.includes(x)) : fallback;
    return {
      kinds: list(saved.kinds, LEDGER_KINDS.map(k => k.id), DEFAULT_LEDGER_PICKS.kinds) as LedgerKind[],
      range: LEDGER_RANGES.some(r => r.id === saved.range) ? saved.range : DEFAULT_LEDGER_PICKS.range,
      columns: list(saved.columns, LEDGER_COLUMNS, DEFAULT_LEDGER_PICKS.columns),
      leaveOut: Array.isArray(saved.leaveOut) ? saved.leaveOut.filter((v: unknown): v is string => typeof v === 'string') : [],
      totals: typeof saved.totals === 'boolean' ? saved.totals : true,
    };
  } catch {
    return DEFAULT_LEDGER_PICKS;
  }
}

/** The first and last day a range covers, or none for everything. */
export function rangeDays(range: LedgerRange, today: Date = new Date()): { from: string; to: string } | null {
  const day = (d: Date) => format(d, 'yyyy-MM-dd');
  switch (range) {
    case 'month': return { from: day(startOfMonth(today)), to: day(endOfMonth(today)) };
    case 'lastMonth': { const m = subMonths(today, 1); return { from: day(startOfMonth(m)), to: day(endOfMonth(m)) }; }
    case 'year': return { from: day(startOfYear(today)), to: day(endOfYear(today)) };
    case 'lastYear': { const y = subYears(today, 1); return { from: day(startOfYear(y)), to: day(endOfYear(y)) }; }
    default: return null;
  }
}

/** The employer a row is about: a shift's or a payment's client. Expenses have none. */
const employerOf = (r: LedgerRow) => (r.Type === 'Expense' ? '' : String(r.Client ?? '').trim());

/** The employers in the rows, for the picker: each once, as first spelled. */
export function ledgerEmployers(rows: LedgerRow[]): string[] {
  const seen = new Map<string, string>();
  for (const r of rows) {
    const name = employerOf(r);
    if (name && !seen.has(name.toLowerCase())) seen.set(name.toLowerCase(), name);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

/** The rows the picks keep, before columns are cut. */
export function pickRows(rows: LedgerRow[], picks: LedgerPicks, today: Date = new Date()): LedgerRow[] {
  const span = rangeDays(picks.range, today);
  const out = new Set(picks.leaveOut.map(n => n.trim().toLowerCase()));
  return rows.filter(r => {
    if (!picks.kinds.includes(r.Type as LedgerKind)) return false;
    const date = typeof r.Date === 'string' ? r.Date : '';
    if (span && !(date >= span.from && date <= span.to)) return false;
    // Leaving an employer out leaves out their shifts and payments; expenses stay.
    const who = employerOf(r).toLowerCase();
    return !who || !out.has(who);
  });
}

/** The columns kept, in the usual order; Type leads when more than one kind is in. */
export function pickColumns(picks: LedgerPicks): string[] {
  const cols = LEDGER_COLUMNS.filter(c => picks.columns.includes(c));
  return picks.kinds.length > 1 ? ['Type', ...cols] : cols;
}

const asNumber = (v: unknown): number | undefined => {
  if (v === '' || v === null || v === undefined) return undefined;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[$,]/g, ''));
  return Number.isFinite(n) ? n : undefined;
};

const KIND_LABEL: Record<string, string> = { Job: 'Shift', Expense: 'Expense', Income: 'Payment' };

/** The workbook: the picked rows and columns, money as dollars, and a Totals sheet if picked. */
export function ledgerWorkbook(rows: LedgerRow[], picks: LedgerPicks, today: Date = new Date()): XLSX.WorkBook {
  const kept = pickRows(rows, picks, today);
  const columns = pickColumns(picks);
  const aoa: (string | number)[][] = [columns, ...kept.map(r => columns.map(c => {
    const v = (r as Record<string, unknown>)[c];
    if (c === 'Type') return KIND_LABEL[String(v)] ?? String(v ?? '');
    if (MONEY.has(c) || NUMBERS.has(c)) return asNumber(v) ?? '';
    return v === null || v === undefined ? '' : String(v);
  }))];
  const sheet = XLSX.utils.aoa_to_sheet(aoa);
  // Dollars as dollars, hours to two places.
  columns.forEach((c, ci) => {
    if (!MONEY.has(c) && !NUMBERS.has(c)) return;
    for (let ri = 1; ri < aoa.length; ri++) {
      const cell = sheet[XLSX.utils.encode_cell({ r: ri, c: ci })];
      if (cell && cell.t === 'n') cell.z = MONEY.has(c) ? '"$"#,##0.00' : '0.##';
    }
  });
  sheet['!cols'] = columns.map((c, ci) => ({ wch: Math.min(40, Math.max(c.length, ...aoa.slice(1).map(r => String(r[ci] ?? '').length)) + 3) }));
  if (aoa.length > 1) sheet['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: aoa.length - 1, c: columns.length - 1 } }) };

  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Ledger');
  if (picks.totals) XLSX.utils.book_append_sheet(book, totalsSheet(kept, picks, today), 'Totals');
  return book;
}

/** What the rows come to, in a few friendly lines. */
export function ledgerTotals(kept: LedgerRow[]) {
  const sum = (col: string, type?: string) => kept.filter(r => !type || r.Type === type)
    .reduce((t, r) => t + (asNumber((r as Record<string, unknown>)[col]) ?? 0), 0);
  return {
    shifts: kept.filter(r => r.Type === 'Job').length,
    hours: sum('Hours Worked', 'Job'),
    gross: sum('Estimated Gross', 'Job'),
    net: sum('Estimated Net', 'Job'),
    paid: sum('Actual Income'),
    expenses: sum('Expense Amount', 'Expense'),
  };
}

function totalsSheet(kept: LedgerRow[], picks: LedgerPicks, today: Date): XLSX.WorkSheet {
  const t = ledgerTotals(kept);
  const span = rangeDays(picks.range, today);
  const aoa: (string | number)[][] = [
    ['✨ Show Flow ledger', ''],
    ['📅 Dates', span ? `${span.from} to ${span.to}` : 'Everything'],
    ['🗓️ Made', format(today, 'yyyy-MM-dd')],
    ['', ''],
    ['🎬 Shifts', t.shifts],
    ['⏱️ Hours worked', t.hours],
    ['💰 Estimated gross', t.gross],
    ['💸 Estimated take-home', t.net],
    ['💵 Money in', t.paid],
    ['🧾 Expenses', t.expenses],
  ];
  const sheet = XLSX.utils.aoa_to_sheet(aoa);
  for (let r = 6; r < aoa.length; r++) {
    const cell = sheet[XLSX.utils.encode_cell({ r, c: 1 })];
    if (cell) cell.z = '"$"#,##0.00';
  }
  const hours = sheet[XLSX.utils.encode_cell({ r: 5, c: 1 })];
  if (hours) hours.z = '0.##';
  sheet['!cols'] = [{ wch: 24 }, { wch: 26 }];
  return sheet;
}

/** The file's name: what it covers and when it was made. */
export function ledgerFileName(picks: LedgerPicks, today: Date = new Date()): string {
  const range = LEDGER_RANGES.find(r => r.id === picks.range)?.label.replace(/\s+/g, '-') ?? 'Ledger';
  return `Show-Flow-${range}-${format(today, 'yyyy-MM-dd')}.xlsx`;
}
