/**
 * A pay stub as the reader returned it, checked line by line by the app
 * rather than trusted (owner, 2026-12-06, a Backstage Payroll stub read all
 * wrong: "Total Units/Hrs 444.20" taken as hours, no rate, the net read
 * 345.33 for 354.33, dues taken as 3.5%).
 *
 * The reader copies each earnings and deduction row as printed. Here:
 * - hours are the units on the hourly rows only (units × rate = amount at an
 *   hourly rate). A row whose rate is a fraction (Vacation at 0.0400) is a
 *   percentage, and its "units" are the dollars it was taken of, never hours;
 * - the straight rate is the Regular / Gross Wages row's;
 * - vacation's percent is that row's own rate (0.0400 is 4%);
 * - dues are every union line (dues, PAC), a printed total of them counted once;
 * - the net is checked against gross less every deduction: a net read with
 *   two digits swapped is put right, and any other difference is flagged.
 */

export interface StubEarning { label: string; amount: number; units?: number | null; rate?: number | null }
export interface StubDeduction { label: string; amount: number; kind?: 'tax' | 'dues' | 'other' | string | null }

/** What the reader may send, any of it missing or junk. */
export interface StubReadRaw {
  grossPay?: unknown;
  netPay?: unknown;
  totalHours?: unknown;
  hourlyRate?: unknown;
  duesAmount?: unknown;
  taxAmount?: unknown;
  vacationAmount?: unknown;
  otherDeductions?: unknown;
  earnings?: unknown;
  deductions?: unknown;
  weekOf?: unknown;
  payrollCompany?: unknown;
  job?: unknown;
}

export interface SettledStub {
  hours?: number;
  rate?: number;
  gross?: number;
  net?: number;
  /** The net as read had two digits swapped: put right from gross less deductions. */
  netFixed?: { read: number; worked: number };
  /** The net as read isn't gross less deductions, by more than a digit swap: worth a look. */
  netOff?: { read: number; worked: number };
  /** Every union line together (dues, PAC, assessments). */
  dues?: number;
  duesLines?: { label: string; amount: number }[];
  tax?: number;
  other?: number;
  vacation?: number;
  /** Vacation as a percent of the wages it was taken of, from its own row (0.0400 is 4). */
  vacationPercent?: number;
  payrollCompany?: string;
  job?: string;
  /** "PERIOD 7/14 WK": the week of that day. */
  weekOf?: string;
}

const num = (v: unknown): number | undefined => {
  const n = typeof v === 'string' ? Number(v.replace(/[$,\s]/g, '').replace(/-$/, '')) : Number(v);
  return v != null && v !== '' && Number.isFinite(n) ? n : undefined;
};
const pos = (v: unknown) => { const n = num(v); return n !== undefined && n > 0 ? n : undefined; };
const cents = (n: number) => Math.round(n * 100) / 100;
const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** units × rate comes to the amount: within a cent or two, or half a percent on a big row. */
const adds = (units: number, rate: number, amount: number) => Math.abs(units * rate - amount) <= Math.max(0.05, amount * 0.005);

/** The same digits in another order: "345.33" for "354.33". */
function swapped(a: number, b: number): boolean {
  const d = (n: number) => Math.round(Math.abs(n) * 100).toString().split('').sort().join('');
  return Math.round(a * 100) !== Math.round(b * 100) && d(a) === d(b);
}

function earningsOf(raw: unknown): StubEarning[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap(r => {
    if (!r || typeof r !== 'object') return [];
    const o = r as Record<string, unknown>;
    const amount = num(o.amount);
    if (amount === undefined || amount <= 0) return [];
    return [{ label: text(o.label) ?? '', amount, units: num(o.units) ?? null, rate: num(o.rate) ?? null }];
  });
}

function deductionsOf(raw: unknown): StubDeduction[] {
  if (!Array.isArray(raw)) return [];
  const list = raw.flatMap(r => {
    if (!r || typeof r !== 'object') return [];
    const o = r as Record<string, unknown>;
    const amount = num(o.amount);
    if (amount === undefined || amount === 0) return [];
    const label = text(o.label) ?? '';
    const said = typeof o.kind === 'string' ? o.kind : undefined;
    const kind: StubDeduction['kind'] = said === 'tax' || said === 'dues' || said === 'other' ? said
      : /dues|pac\b|assess|local\s*\d/i.test(label) ? 'dues'
        : /\b(fit|fica|soc|medi|sit|sui|sdi|tax|w\/h|withholding)\b/i.test(label) ? 'tax' : 'other';
    return [{ label, amount: Math.abs(amount), kind }];
  });
  // A printed total beside its parts (UNION DUES 20.42 beside PAC 4.54 and
  // Union Dues 15.88) is the same money once.
  return list.filter((d, i) => {
    const rest = list.filter((o, j) => j !== i && o.kind === d.kind);
    return !(rest.length >= 2 && Math.abs(rest.reduce((t, o) => t + o.amount, 0) - d.amount) <= 0.01);
  });
}

export function settleStubRead(r: StubReadRaw | null | undefined): SettledStub {
  if (!r || typeof r !== 'object') return {};
  const out: SettledStub = {};
  const earnings = earningsOf(r.earnings);
  const hourly = earnings.filter(e => e.units != null && e.units > 0 && e.rate != null && e.rate >= 1 && adds(e.units, e.rate, e.amount));
  const percent = earnings.filter(e => e.units != null && e.units > 0 && e.rate != null && e.rate > 0 && e.rate < 1 && adds(e.units, e.rate, e.amount));

  // Hours: the hourly rows' units. A total that took in a percentage row's
  // dollar base isn't hours; with no hourly rows, it's the total less that base.
  const readHours = pos(r.totalHours);
  if (hourly.length > 0) out.hours = cents(hourly.reduce((t, e) => t + e.units!, 0));
  else if (readHours !== undefined) {
    const base = percent.reduce((t, e) => t + e.units!, 0);
    const less = readHours - base;
    out.hours = base > 0 && readHours >= base ? (less > 0 ? cents(less) : undefined) : readHours;
    if (out.hours === undefined) delete out.hours;
  }

  // The straight rate: the Regular / Gross Wages row's, else the lowest hourly one.
  const straight = hourly.find(e => /regular|straight|gross wages|\bst\b|\breg\b/i.test(e.label)) ?? [...hourly].sort((a, b) => a.rate! - b.rate!)[0];
  const rate = straight?.rate ?? pos(r.hourlyRate);
  if (rate !== undefined) out.rate = cents(rate);

  // Vacation: its own row, with its percent when it prints one.
  const vacRows = earnings.filter(e => /vac/i.test(e.label));
  const vacPercent = percent.find(e => /vac/i.test(e.label));
  const vacation = vacRows.length > 0 ? vacRows.reduce((t, e) => t + e.amount, 0) : pos(r.vacationAmount);
  if (vacPercent) out.vacationPercent = Math.round(vacPercent.rate! * 100 * 1000) / 1000;

  // Gross: as printed, else the earnings rows added up.
  const sum = earnings.reduce((t, e) => t + e.amount, 0);
  const gross = pos(r.grossPay) ?? (sum > 0 ? sum : undefined);
  if (gross !== undefined) out.gross = cents(gross);
  // Vacation is part of the gross, never all of it: one read as the whole
  // gross is the gross misread (a Creative Technology stub, 2026-12-06).
  if (vacation !== undefined && !(gross !== undefined && vacation >= gross - 0.005)) out.vacation = cents(vacation);

  // Deductions: each line, else the totals read.
  const deductions = deductionsOf(r.deductions);
  const total = (kind: string) => deductions.filter(d => d.kind === kind).reduce((t, d) => t + d.amount, 0);
  if (deductions.length > 0) {
    const dues = deductions.filter(d => d.kind === 'dues');
    if (dues.length > 0) { out.dues = cents(total('dues')); out.duesLines = dues.map(d => ({ label: d.label, amount: cents(d.amount) })); }
    if (total('tax') > 0) out.tax = cents(total('tax'));
    if (total('other') > 0) out.other = cents(total('other'));
  } else {
    const dues = pos(r.duesAmount); if (dues !== undefined) out.dues = cents(dues);
    const tax = pos(r.taxAmount); if (tax !== undefined) out.tax = cents(tax);
    const other = pos(r.otherDeductions); if (other !== undefined) out.other = cents(other);
  }

  // The net, checked against gross less every deduction.
  const readNet = pos(r.netPay);
  const worked = gross !== undefined && deductions.length > 0 ? cents(gross - deductions.reduce((t, d) => t + d.amount, 0)) : undefined;
  if (readNet !== undefined && worked !== undefined && worked > 0 && Math.abs(readNet - worked) > 0.01) {
    if (swapped(readNet, worked)) { out.net = worked; out.netFixed = { read: cents(readNet), worked }; }
    else { out.net = cents(readNet); out.netOff = { read: cents(readNet), worked }; }
  } else if (readNet !== undefined) out.net = cents(readNet);
  else if (worked !== undefined && worked > 0) out.net = worked;

  const payroll = text(r.payrollCompany); if (payroll) out.payrollCompany = payroll;
  const job = text(r.job); if (job) out.job = job;
  if (typeof r.weekOf === 'string' && ISO.test(r.weekOf)) out.weekOf = r.weekOf;
  return out;
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A shift's stub as read (the single-stub reader), with what the checks above
 * found put in: its figures as the app reads its lines. Null-safe; anything
 * the lines don't settle stays as read.
 */
export function settledPaystub(raw: unknown): NonNullable<import('./store').Job['stubParsed']> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const s = settleStubRead(r as StubReadRaw);
  const { earnings: _e, deductions: _d, ...rest } = r;
  const out = { ...rest } as NonNullable<import('./store').Job['stubParsed']> & Record<string, unknown>;
  for (const k of Object.keys(out)) if (out[k] === null && k !== 'holidayAmount' && k !== 'holidayHours') delete out[k];
  if (s.hours !== undefined) out.totalHours = s.hours;
  if (s.rate !== undefined) out.hourlyRate = s.rate;
  if (s.gross !== undefined) out.grossPay = s.gross;
  if (s.net !== undefined) out.netPay = s.net;
  if (s.dues !== undefined) out.duesAmount = s.dues;
  if (s.duesLines) out.duesLines = s.duesLines;
  if (s.tax !== undefined) out.taxAmount = s.tax;
  if (s.other !== undefined) out.otherDeductions = s.other;
  if (s.vacation !== undefined) out.vacationAmount = s.vacation; else delete out.vacationAmount;
  if (s.vacationPercent !== undefined) out.vacationPercent = s.vacationPercent;
  if (s.payrollCompany) out.payrollCompany = s.payrollCompany; else delete out.payrollCompany;
  if (s.job) out.job = s.job; else delete out.job;
  if (s.weekOf) out.weekOf = s.weekOf; else delete out.weekOf;
  if (typeof out.checkDate !== 'string' || !ISO_DAY.test(out.checkDate)) delete out.checkDate;
  if (!out.employer && s.payrollCompany) out.employer = s.payrollCompany;
  return out;
}

/**
 * The take-home to believe when a shift's stub is read twice (as a stub, and
 * as a payment) and the two disagree: the one that fits the gross less the
 * deductions read, else the one at or under the gross nearest it. A digit
 * dropped in one reading (40.81 for 407.81, Creative Technology, 2026-12-06)
 * is how they come to disagree.
 */
export function fittingNet(stub: { grossPay?: unknown; netPay?: unknown; duesAmount?: unknown; taxAmount?: unknown; otherDeductions?: unknown } | undefined, other: unknown): number | undefined {
  const a = pos(stub?.netPay), b = pos(other);
  if (a === undefined || b === undefined || Math.abs(a - b) <= 0.01) return a ?? b;
  const gross = pos(stub?.grossPay);
  if (gross === undefined) return a;
  const under = [a, b].filter(n => n <= gross + 0.005);
  if (under.length === 0) return a;
  if (under.length === 1) return under[0];
  const taken = [stub?.duesAmount, stub?.taxAmount, stub?.otherDeductions].map(pos).filter((n): n is number => n !== undefined);
  const target = taken.length > 0 ? gross - taken.reduce((t, n) => t + n, 0) : gross;
  return Math.abs(a - target) <= Math.abs(b - target) ? a : b;
}
