import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { DEFAULT_LEDGER_PICKS, ledgerEmployers, ledgerTotals, ledgerWorkbook, pickColumns, pickRows, readLedgerPicks, type LedgerRow } from './ledgerExport';

const today = new Date(2026, 11, 4);
const base = { IATSE: '', 'Job #': '', 'Time In': '', 'Time Out': '', MPs: '', 'Premium Hours': '', Venue: '', 'Payroll Company': '', Rate: '', 'Hours Worked': '', 'Estimated Gross': '', 'Estimated Net': '', 'Actual Income': '', Taxes: '', Dues: '', Vacation: '', Status: '', 'Expense Amount': '', 'Expense Category': '', 'Invoice #': '', 'Income Status': '', Notes: '' };
const rows = [
  { ...base, Type: 'Job', Project: 'Big Expo', Date: '2026-12-01', Client: 'Odeum', 'Hours Worked': 8, 'Estimated Gross': '400.00', 'Estimated Net': '320.00', 'Actual Income': '330.00' },
  { ...base, Type: 'Job', Project: 'Gala', Date: '2026-11-20', Client: 'GSW', 'Hours Worked': 10, 'Estimated Gross': '550.00', 'Estimated Net': '440.00' },
  { ...base, Type: 'Job', Project: 'Old', Date: '2025-06-01', Client: 'Odeum', 'Hours Worked': 4, 'Estimated Gross': '200.00' },
  { ...base, Type: 'Expense', Project: 'Gloves', Date: '2026-12-02', Client: '', 'Expense Amount': '25.50', 'Expense Category': 'Gear' },
  { ...base, Type: 'Income', Project: 'Check', Date: '2026-12-03', Client: 'gsw', 'Actual Income': '100.00', 'Income Status': 'paid' },
  { ...base, Type: 'Job', Project: 'Messy', Date: 'Nov 5', Client: 'Odeum', 'Estimated Gross': 'abc' },
] as unknown as LedgerRow[];

describe('the ledger Excel, cut to your picks', () => {
  it('keeps the kinds, dates and employers picked; expenses stay when an employer is left out', () => {
    expect(pickRows(rows, { ...DEFAULT_LEDGER_PICKS, range: 'month' }, today).map(r => r.Project)).toEqual(['Big Expo', 'Gloves', 'Check']);
    expect(pickRows(rows, { ...DEFAULT_LEDGER_PICKS, range: 'all', kinds: ['Job'] }, today).map(r => r.Project)).toEqual(['Big Expo', 'Gala', 'Old', 'Messy']);
    expect(pickRows(rows, { ...DEFAULT_LEDGER_PICKS, range: 'year', leaveOut: ['GSW'] }, today).map(r => r.Project)).toEqual(['Big Expo', 'Gloves']);
  });

  it('lists each employer once, ignoring capitals, and not for expenses', () => {
    expect(ledgerEmployers(rows)).toEqual(['GSW', 'Odeum']);
  });

  it('puts Type first only when more than one kind is in, columns in the usual order', () => {
    expect(pickColumns({ ...DEFAULT_LEDGER_PICKS, columns: ['Estimated Gross', 'Date'] })).toEqual(['Type', 'Date', 'Estimated Gross']);
    expect(pickColumns({ ...DEFAULT_LEDGER_PICKS, kinds: ['Job'], columns: ['Estimated Gross', 'Date'] })).toEqual(['Date', 'Estimated Gross']);
  });

  it('writes money as real dollars Excel can add, with a Totals sheet', () => {
    const book = ledgerWorkbook(rows, { ...DEFAULT_LEDGER_PICKS, range: 'month', columns: ['Date', 'Project', 'Estimated Gross'] }, today);
    expect(book.SheetNames).toEqual(['Ledger', 'Totals']);
    const ledger = book.Sheets.Ledger;
    expect(ledger.A1.v).toBe('Type');
    expect(ledger.D2).toMatchObject({ t: 'n', v: 400, z: '"$"#,##0.00' });
    expect(ledger.A2.v).toBe('Shift');
    expect(ledger['!autofilter']).toBeTruthy();
    const totals = XLSX.utils.sheet_to_json<string[]>(book.Sheets.Totals, { header: 1 });
    expect(totals.find(r => r[0] === '🧾 Expenses')?.[1]).toBe(25.5);
    expect(totals.find(r => r[0] === '💵 Money in')?.[1]).toBe(430);
  });

  it('shrugs off a nonsense amount', () => {
    expect(ledgerTotals(pickRows(rows, { ...DEFAULT_LEDGER_PICKS, range: 'all', kinds: ['Job'] }, today)).gross).toBe(1150);
  });

  it('reads saved picks safely', () => {
    expect(readLedgerPicks(null)).toEqual(DEFAULT_LEDGER_PICKS);
    expect(readLedgerPicks('nope')).toEqual(DEFAULT_LEDGER_PICKS);
    expect(readLedgerPicks(JSON.stringify({ kinds: ['Job', 'Bogus'], range: 'decade', columns: ['Date', 7], leaveOut: ['GSW', null], totals: 'yes' })))
      .toEqual({ kinds: ['Job'], range: 'year', columns: ['Date'], leaveOut: ['GSW'], totals: true });
  });
});
