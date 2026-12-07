import { describe, it, expect } from 'vitest';
import { DEFAULT_EXCEL_PICKS, EMPLOYER_COLUMNS, PAID_COLUMNS, WEEK_COLUMNS, payDateRows, payDaysCell, readExcelPicks, savedExcelPicks, shapeSheet, sheetsAsText, type ClaimRow } from './claimExcel';
import type { PayGroup } from './unemployment';

const weeks: ClaimRow[] = [
  { 'Work week ending': '2026-11-21', From: '2026-11-15', Through: '2026-11-21', 'Days worked': 2, Employer: 'FREEMAN', Hours: 9.5, Gross: 545.21, __employer: 'FREEMAN' },
  { 'Work week ending': '2026-11-21', From: '2026-11-15', Through: '2026-11-21', 'Days worked': 2, Employer: 'ODEUM', Hours: 8, Gross: 320, __employer: 'ODEUM' },
  { 'Work week ending': '2026-11-28', From: '2026-11-22', Through: '2026-11-28', 'Days worked': 0, Employer: 'No work', Hours: 0, Gross: 0 },
];

describe('the claim as Excel, cut to what you pick', () => {
  it('keeps every row and column when nothing is left out', () => {
    const rows = shapeSheet(weeks, WEEK_COLUMNS, [...WEEK_COLUMNS], []);
    expect(rows).toHaveLength(3);
    expect(Object.keys(rows[0])).toEqual([...WEEK_COLUMNS]);
    expect(rows[0]).not.toHaveProperty('__employer');
  });

  it('keeps only the columns picked, in the usual order, whatever order they were picked in', () => {
    const rows = shapeSheet(weeks, WEEK_COLUMNS, ['Gross', 'Work week ending'], []);
    expect(Object.keys(rows[0])).toEqual(['Work week ending', 'Gross']);
  });

  it('leaves out an employer, and a "no work" week with it, which would no longer be true', () => {
    const rows = shapeSheet(weeks, WEEK_COLUMNS, [...WEEK_COLUMNS], ['ODEUM']);
    expect(rows.map(r => r.Employer)).toEqual(['FREEMAN']);
  });

  it('gives an empty sheet when no column is picked', () => {
    expect(shapeSheet(weeks, WEEK_COLUMNS, [], [])).toEqual([]);
  });

  it('fills a column a row lacks with a blank, not "undefined"', () => {
    const rows = shapeSheet([{ Employer: 'X', __employer: 'X' }], EMPLOYER_COLUMNS, ['Employer', 'Phone'], []);
    expect(rows[0]).toEqual({ Employer: 'X', Phone: '' });
  });

  it('reads saved picks safely: bad or old values fall back to everything', () => {
    expect(readExcelPicks(null)).toEqual(DEFAULT_EXCEL_PICKS);
    expect(readExcelPicks('not json')).toEqual(DEFAULT_EXCEL_PICKS);
    expect(readExcelPicks('"Nov 5"')).toEqual(DEFAULT_EXCEL_PICKS);
    const odd = readExcelPicks(JSON.stringify({ sheets: ['weeks', 'nonsense'], weekColumns: ['Gross', 7], employerColumns: 'all', leaveOut: ['ODEUM', null] }));
    // Saved before columns were remembered: the ones added since start picked.
    expect(odd).toEqual({
      sheets: ['weeks', 'paid'], weekColumns: ['Gross', 'Still estimate', 'Pay date', 'Pay week ending'],
      paidColumns: [...PAID_COLUMNS], employerColumns: [...EMPLOYER_COLUMNS], leaveOut: ['ODEUM'],
    });
  });

  it('turns on a column added since the picks were saved, and keeps one you turned off off', () => {
    const old = readExcelPicks(JSON.stringify({ sheets: ['employers'], weekColumns: ['Gross'], employerColumns: ['Employer', 'Gross'], leaveOut: [] }));
    expect(old.employerColumns).toEqual(['Employer', 'Payroll names', 'Gross', 'Still estimate']);
    const again = readExcelPicks(savedExcelPicks({ ...old, employerColumns: ['Employer', 'Gross'] }));
    expect(again.employerColumns).toEqual(['Employer', 'Gross']);
    expect(again.weekColumns).toEqual(['Gross', 'Still estimate', 'Pay date', 'Pay week ending']);
  });

  it('reads "Week ending" picked before it was renamed as "Work week ending", on or off', () => {
    const before = ['Week ending', 'From', 'Through', 'Days worked', 'Employer', 'Hours', 'Gross', 'Still estimate'];
    const on = readExcelPicks(JSON.stringify({ sheets: ['weeks'], weekColumns: ['Week ending', 'Gross'], employerColumns: [], leaveOut: [], seen: before }));
    expect(on.weekColumns).toEqual(['Work week ending', 'Gross', 'Pay date', 'Pay week ending']);
    const off = readExcelPicks(JSON.stringify({ sheets: ['weeks'], weekColumns: ['Gross'], employerColumns: [], leaveOut: [], seen: before }));
    expect(off.weekColumns).toEqual(['Gross', 'Pay date', 'Pay week ending']);
  });

  it('turns the new Pay dates sheet on once, and keeps it off once you turn it off', () => {
    const old = readExcelPicks(JSON.stringify({ sheets: ['employers'], weekColumns: [], employerColumns: ['Employer'], leaveOut: [] }));
    expect(old.sheets).toEqual(['paid', 'employers']);
    const again = readExcelPicks(savedExcelPicks({ ...old, sheets: ['employers'] }));
    expect(again.sheets).toEqual(['employers']);
    expect(readExcelPicks(JSON.stringify({ sheets: ['paid', 7], seenSheets: 'x' })).sheets).toEqual(['paid']);
  });
});

describe('work week and pay date in the spreadsheet (owner, 2026-12-05)', () => {
  it("puts a work week's pay dates in one cell, oldest first, and says when some isn't paid", () => {
    const by = { '2026-03-20': { gross: 300, estimated: 0 }, '2026-03-13': { gross: 200, estimated: 0 }, '': { gross: 100, estimated: 100 } };
    expect(payDaysCell(by)).toBe('2026-03-13, 2026-03-20, not paid yet');
    // Fridays Mar 13 and 20 fall in the weeks ending Saturday the 14th and 21st.
    expect(payDaysCell(by, 0, 0, 6)).toBe('2026-03-14, 2026-03-21, not paid yet');
    // Two pay days in one pay week: that week once.
    expect(payDaysCell({ '2026-03-13': { gross: 1, estimated: 0 }, '2026-03-14': { gross: 1, estimated: 0 } }, 0, 0, 6)).toBe('2026-03-14');
    // Weeks end on Sunday: Saturday the 14th is in the week ending the 15th.
    expect(payDaysCell({ '2026-03-14': { gross: 1, estimated: 0 } }, 0, 0, 0)).toBe('2026-03-15');
  });

  it('tells money not paid yet from real money with no pay date, and ignores a junk date', () => {
    expect(payDaysCell(undefined, 50, 50)).toBe('not paid yet');
    expect(payDaysCell(undefined, 50, 0)).toBe('no pay date');
    expect(payDaysCell({}, 80, 0)).toBe('no pay date');
    expect(payDaysCell({ '': { gross: 80, estimated: 0 } })).toBe('no pay date');
    expect(payDaysCell({ 'Nov 5': { gross: 80, estimated: 0 }, '2026-11-06': { gross: 20, estimated: 0 } })).toBe('2026-11-06');
  });

  it('makes the Pay dates sheet: a row per employer per pay date, the work it paid for, the undated last', () => {
    const line = (employer: string, gross: number, hours: number, estimated: number, workWeeks: string[], spans: { start: string; end: string }[] = []) =>
      ({ employer, gross, hours, estimated, payDates: [], workWeeks, spans });
    const groups: PayGroup[] = [
      { key: '2026-03-13', gross: 545.21, hours: 9.5, estimated: 0, lines: [line('FREEMAN', 545.21, 9.5, 0, ['2026-03-07', '2026-02-28'])] },
      { key: '', gross: 420, hours: 8, estimated: 320, lines: [line('ODEUM', 320, 8, 320, ['2026-03-14']), line('GSW', 100, 0, 0, [], [{ start: '2026-01-01', end: '2026-02-28' }])] },
    ];
    const rows = payDateRows(groups, 6);
    expect(rows).toEqual([
      { __employer: 'FREEMAN', 'Pay date': '2026-03-13', 'Pay week ending': '2026-03-14', Employer: 'FREEMAN', Gross: 545.21, Hours: 9.5, 'For work weeks ending': '2026-03-07, 2026-02-28', 'Still estimate': 0 },
      { __employer: 'ODEUM', 'Pay date': 'Not paid yet', 'Pay week ending': '', Employer: 'ODEUM', Gross: 320, Hours: 8, 'For work weeks ending': '2026-03-14', 'Still estimate': 320 },
      { __employer: 'GSW', 'Pay date': 'No pay date yet', 'Pay week ending': '', Employer: 'GSW', Gross: 100, Hours: 0, 'For work weeks ending': '2026-01-01 to 2026-02-28 (not split by week)', 'Still estimate': 0 },
    ]);
    // Cut like any sheet: leaving FREEMAN out leaves its pay date out.
    expect(shapeSheet(rows, PAID_COLUMNS, ['Employer', 'Pay date'], ['freeman']).map(r => r.Employer)).toEqual(['ODEUM', 'GSW']);
  });
});

describe('leaving an employer out', () => {
  it('ignores capitals and spaces, so a stub typed another way goes too', () => {
    const rows = shapeSheet([{ Employer: 'Odeum ', __employer: 'Odeum ' }, { Employer: 'GSW', __employer: 'GSW' }], ['Employer'], ['Employer'], ['odeum']);
    expect(rows).toEqual([{ Employer: 'GSW' }]);
  });
});

describe('copied for Google Sheets', () => {
  it('one sheet: a header line, then tab-split rows, money as plain numbers', () => {
    const text = sheetsAsText([{ name: 'Employers', rows: [{ Employer: 'X CO', Gross: 1086.3 }, { Employer: 'Y\tCO\nINC', Gross: 0 }] }]);
    expect(text).toBe('Employer\tGross\nX CO\t1086.3\nY CO INC\t0');
  });
  it('several sheets: each under its name, a blank line between; empty ones left out', () => {
    const text = sheetsAsText([
      { name: 'Work weeks', rows: [{ Gross: 1 }] },
      { name: 'Pay dates', rows: [] },
      { name: 'Employers', rows: [{ Employer: 'X', Note: undefined as unknown as string }] },
    ]);
    expect(text).toBe('Work weeks\nGross\n1\n\nEmployers\nEmployer\tNote\nX\t');
  });
});
