/**
 * The unemployment claim as a spreadsheet, cut to what you pick: which sheets,
 * which columns on each, and which employers. The page builds every row with
 * every column (see UnemploymentPage's download); this keeps what's picked,
 * in the usual column order.
 */
import { isClaimDay, payGroupLabel, weekEndingFor, type ClaimLine, type PayGroup, type WeekEnd } from './unemployment';

export type ClaimSheet = 'weeks' | 'paid' | 'employers' | 'stubs';

/**
 * Work weeks and pay dates are different things (owner, 2026-12-05): the
 * work week is when the work was done, what a weekly claim asks; the pay
 * date is when the money came, and the pay week is the week that day is in.
 */
export const CLAIM_SHEETS: { id: ClaimSheet; label: string }[] = [
  { id: 'weeks', label: 'Work weeks' },
  { id: 'paid', label: 'Pay dates' },
  { id: 'employers', label: 'Employers' },
  { id: 'stubs', label: 'Pay stubs' },
];

export const WEEK_COLUMNS = ['Work week ending', 'From', 'Through', 'Days worked', 'Employer', 'Hours', 'Gross', 'Still estimate', 'Pay date', 'Pay week ending'] as const;
export const PAID_COLUMNS = ['Pay date', 'Pay week ending', 'Employer', 'Gross', 'Hours', 'For work weeks ending', 'Still estimate'] as const;
export const EMPLOYER_COLUMNS = [
  'Employer', 'On the calendar as', 'Payroll names', 'Address', 'Phone', 'Note', 'Worked for longest', 'Paid by',
  'First day', 'Last day', 'How long', 'Days worked', 'Hours', 'Gross', 'Still estimate', 'From pay stubs',
] as const;
export const STUB_COLUMNS = ['Employer', 'From', 'Through', 'Pay date', 'Hours', 'Gross', 'Counted'] as const;

export interface ClaimExcelPicks {
  sheets: ClaimSheet[];
  weekColumns: string[];
  paidColumns: string[];
  employerColumns: string[];
  /** Employers left out, by name. Empty: every one. */
  leaveOut: string[];
}

export const DEFAULT_EXCEL_PICKS: ClaimExcelPicks = {
  sheets: CLAIM_SHEETS.map(s => s.id),
  weekColumns: [...WEEK_COLUMNS],
  paidColumns: [...PAID_COLUMNS],
  employerColumns: [...EMPLOYER_COLUMNS],
  leaveOut: [],
};

const strings = (value: unknown, allowed: readonly string[], fallback: string[]): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string' && allowed.includes(v)) : fallback;

/** The columns there were before picks remembered which ones they had seen. */
const FIRST_COLUMNS = [
  'Week ending', 'From', 'Through', 'Days worked', 'Employer', 'Hours', 'Gross',
  'On the calendar as', 'Address', 'Phone', 'Note', 'Worked for longest', 'Paid by', 'First day', 'Last day', 'How long', 'From pay stubs',
];
/** The sheets there were before picks remembered which ones they had seen. */
const FIRST_SHEETS: string[] = ['weeks', 'employers', 'stubs'];
/** "Week ending" became "Work week ending", to tell it from the pay week: a pick of the old name is a pick of the new. */
const renamed = (v: unknown) => (v === 'Week ending' ? 'Work week ending' : v);

/** Picks as saved: with the columns and sheets there were then, so ones added later start picked. */
export function savedExcelPicks(picks: ClaimExcelPicks): string {
  return JSON.stringify({ ...picks, seen: [...new Set([...WEEK_COLUMNS, ...PAID_COLUMNS, ...EMPLOYER_COLUMNS])], seenSheets: CLAIM_SHEETS.map(s => s.id) });
}

/**
 * Picks saved on this phone, made safe: anything unknown or mangled falls
 * back to everything. A column or sheet added since they were saved starts
 * picked, so a new one (Still estimate, Pay dates) isn't left out unseen.
 */
export function readExcelPicks(raw: string | null): ClaimExcelPicks {
  try {
    const saved = JSON.parse(raw ?? 'null');
    if (!saved || typeof saved !== 'object') return DEFAULT_EXCEL_PICKS;
    const texts = (v: unknown, fallback: string[]) => (Array.isArray(v) ? v.filter((x: unknown): x is string => typeof x === 'string') : fallback);
    const seen = new Set(texts(saved.seen, FIRST_COLUMNS).map(renamed));
    const seenSheets = new Set(texts(saved.seenSheets, FIRST_SHEETS));
    const withNew = (cols: string[], all: readonly string[]) => all.filter(c => cols.includes(c) || !seen.has(c));
    const sheets = strings(saved.sheets, CLAIM_SHEETS.map(s => s.id), DEFAULT_EXCEL_PICKS.sheets);
    const weekColumns = Array.isArray(saved.weekColumns) ? saved.weekColumns.map(renamed) : saved.weekColumns;
    return {
      sheets: CLAIM_SHEETS.map(s => s.id).filter(id => sheets.includes(id) || !seenSheets.has(id)),
      weekColumns: withNew(strings(weekColumns, WEEK_COLUMNS, DEFAULT_EXCEL_PICKS.weekColumns), WEEK_COLUMNS),
      paidColumns: withNew(strings(saved.paidColumns, PAID_COLUMNS, DEFAULT_EXCEL_PICKS.paidColumns), PAID_COLUMNS),
      employerColumns: withNew(strings(saved.employerColumns, EMPLOYER_COLUMNS, DEFAULT_EXCEL_PICKS.employerColumns), EMPLOYER_COLUMNS),
      leaveOut: Array.isArray(saved.leaveOut) ? saved.leaveOut.filter((v: unknown): v is string => typeof v === 'string') : [],
    };
  } catch {
    return DEFAULT_EXCEL_PICKS;
  }
}

/**
 * A work week line's pay dates for one cell, oldest first: "2026-03-13,
 * 2026-03-20". With weekEnd, the pay weeks those days fall in instead. Money
 * with no pay date says so: "not paid yet" (the app's estimate, no money in)
 * or "no pay date" (real money, a stub that doesn't say when).
 */
export function payDaysCell(by: ClaimLine['byPayDate'], gross = 0, estimated = 0, weekEnd?: WeekEnd): string {
  const parts = by && Object.keys(by).length > 0 ? by : { '': { gross, estimated } };
  const days = Object.keys(parts).filter(isClaimDay).map(d => (weekEnd === undefined ? d : weekEndingFor(d, weekEnd)));
  const none = parts[''];
  const noneText = none ? (none.estimated + 0.005 >= none.gross ? 'not paid yet' : 'no pay date') : '';
  return [...new Set(days)].sort().concat(noneText ? [noneText] : []).join(', ');
}

/**
 * The Pay dates sheet: one row for each employer on each pay date, and the
 * work weeks that pay was for. The money with no pay date yet comes last,
 * as "Not paid yet" (estimates) or "No pay date yet" (a stub with no date).
 */
export function payDateRows(groups: PayGroup[], weekEnd: WeekEnd = 6): ClaimRow[] {
  return groups.flatMap(g => g.lines.map((l): ClaimRow => {
    const dated = isClaimDay(g.key);
    const notDated = payGroupLabel(g.key, 'payDate', l.estimated + 0.005 >= l.gross).kind;
    return {
      __employer: l.employer,
      'Pay date': dated ? g.key : notDated,
      'Pay week ending': dated ? weekEndingFor(g.key, weekEnd) : '',
      Employer: l.employer,
      Gross: l.gross,
      Hours: l.hours,
      'For work weeks ending': [...l.workWeeks, ...l.spans.map(sp => `${sp.start} to ${sp.end} (not split by week)`)].join(', '),
      'Still estimate': l.estimated,
    };
  }));
}

/** A row as the page builds it: every column, and the employer it's about (none for a week with no work). */
export type ClaimRow = Record<string, string | number> & { __employer?: string };

/**
 * One sheet's rows, cut to the picks: only employers not left out, only the
 * columns picked, in the order given. A row about no employer (a week with no
 * work) stays only while every employer is in, since leaving some out would
 * make it say "no work" where there was work.
 */
export function shapeSheet(rows: ClaimRow[], order: readonly string[], picked: string[], leaveOut: string[]): Record<string, string | number>[] {
  const columns = order.filter(c => picked.includes(c));
  if (columns.length === 0) return [];
  // A stub typed "Odeum" is the same employer as the calendar's "odeum".
  const key = (name: string) => name.trim().toLowerCase();
  const out = new Set(leaveOut.map(key));
  return rows
    .filter(r => (r.__employer === undefined ? out.size === 0 : !out.has(key(r.__employer))))
    .map(r => Object.fromEntries(columns.map(c => [c, r[c] ?? ''])));
}

/**
 * The same sheets as the Excel, as text that pastes into Google Sheets as
 * cells (owner, 2026-12-07: the .xlsx opened as gibberish in Notepad on the
 * PC). Columns split by tabs, rows by lines; with more than one sheet, each
 * comes under its name with a blank line between. Money stays a plain number
 * so the sheet can add it up.
 */
export function sheetsAsText(sheets: { name: string; rows: Record<string, string | number>[] }[]): string {
  const cell = (v: string | number | undefined) => String(v ?? '').replace(/[\t\r\n]+/g, ' ').trim();
  const withRows = sheets.filter(s => s.rows.length > 0);
  return withRows.map(s => {
    const columns = Object.keys(s.rows[0]);
    const lines = [columns.map(cell).join('\t'), ...s.rows.map(r => columns.map(c => cell(r[c])).join('\t'))];
    return (withRows.length > 1 ? [s.name, ...lines] : lines).join('\n');
  }).join('\n\n');
}
