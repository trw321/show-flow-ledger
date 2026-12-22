import { format, parseISO } from 'date-fns';
import type { CrewMember, CrewShift, Employer, GearRental, Invoice, InvoiceLine, Job } from './store';
import { jobPayBreakdown, netHoursWorked } from './payCalc';
import { EMPTY_PROFILE, type PayerProfile } from './payerProfile';
import { projectKeysFor } from './projectGrouping';
import { itemsText, rentalDates, rentalPrice } from './gearRental';
import { crewShiftBillRate, crewShiftHours } from './crew';

const round2 = (n: number) => Math.round(n * 100) / 100;
const day = (iso: string) => format(parseISO(iso), 'EEE MMM d');

export function invoiceTotal(invoice: Pick<Invoice, 'lines'>): number {
  return round2(invoice.lines.reduce((sum, l) => sum + (Number(l.amount) || 0), 0));
}

/** The next number in your own run: INV-0001, INV-0002… whatever came last, plus one. */
export function nextInvoiceNumber(invoices: Invoice[]): string {
  const highest = invoices.reduce((max, v) => {
    const n = Number(v.number.match(/(\d+)\s*$/)?.[1] ?? 0);
    return Number.isFinite(n) && n > max ? n : max;
  }, 0);
  return `INV-${String(highest + 1).padStart(4, '0')}`;
}

/** Shifts and crew shifts already on an invoice, so they are not billed twice. */
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The days an invoice bills, oldest first: each line's shift (yours or your
 * crew's) on the calendar. A line typed by hand has no day, and a shift with a
 * date the calendar can't place ("Nov 5" from an old import) is left out
 * rather than guessed.
 */
export function invoiceDays(v: Pick<Invoice, 'lines'>, jobs: Job[], crewShifts: CrewShift[] = []): string[] {
  const days = new Set<string>();
  for (const l of v.lines) {
    const date = l.jobId ? jobs.find(j => j.id === l.jobId)?.date
      : l.crewShiftId ? crewShifts.find(c => c.id === l.crewShiftId)?.date : undefined;
    if (date && DAY.test(date)) days.add(date);
  }
  return [...days].sort();
}

/** Which invoice bills each of your shifts, for the calendar's cards. */
export function invoiceOfJob(invoices: Invoice[]): Map<string, Invoice> {
  const out = new Map<string, Invoice>();
  for (const v of invoices) for (const l of v.lines) if (l.jobId && !out.has(l.jobId)) out.set(l.jobId, v);
  return out;
}

export function alreadyInvoiced(invoices: Invoice[], except?: string): { jobs: Map<string, string>; crewShifts: Map<string, string>; rentals: Map<string, string> } {
  const jobs = new Map<string, string>();
  const crewShifts = new Map<string, string>();
  const rentals = new Map<string, string>();
  for (const v of invoices) {
    if (v.id === except) continue;
    for (const l of v.lines) {
      if (l.jobId) jobs.set(l.jobId, v.number);
      if (l.crewShiftId) crewShifts.set(l.crewShiftId, v.number);
      if (l.rentalId) rentals.set(l.rentalId, v.number);
    }
  }
  return { jobs, crewShifts, rentals };
}

/**
 * A shift of yours as an invoice line: its day and name, the hours and the
 * rate shown, and what the pay engine says it earned — overtime, minimums and
 * all — as the amount. A day rate bills as one day.
 */
export function lineForShift(job: Job, allJobs: Job[], employers: Employer[] = [], payer: PayerProfile = EMPTY_PROFILE): InvoiceLine {
  const b = jobPayBreakdown(job, allJobs, employers, payer);
  const hours = netHoursWorked(job);
  const byDay = !job.hourlyRate && !!job.dayRate;
  return {
    description: `${day(job.date)} · ${job.name}${job.venue ? ` @ ${job.venue}` : ''}`,
    quantity: byDay ? 1 : hours || undefined,
    rate: byDay ? job.dayRate : job.hourlyRate,
    amount: round2(b.gross),
    jobId: job.id,
  };
}

/** A crew shift as an invoice line: who, which day, their hours at the rate you bill them at. */
export function lineForCrewShift(shift: CrewShift, member: CrewMember | undefined, job?: Job): InvoiceLine {
  const hours = crewShiftHours(shift);
  const rate = crewShiftBillRate(shift, member);
  return {
    description: `${day(shift.date)} · ${member?.name ?? 'Crew'}${member?.role ? ` (${member.role})` : ''}${job ? ` — ${job.name}` : shift.place ? ` — ${shift.place}` : ''}`,
    quantity: hours || undefined,
    rate: rate || undefined,
    amount: round2(hours * rate),
    crewShiftId: shift.id,
    jobId: shift.jobId,
  };
}

/** A gear rental as an invoice line: its days, what went out, and the price. */
export function lineForRental(r: GearRental): InvoiceLine {
  return { description: `${rentalDates(r)} · Gear rental: ${itemsText(r.items)}`, amount: rentalPrice(r), rentalId: r.id };
}

/**
 * A draft as it stands now: each line billing a shift of yours or a crew
 * shift worked out again from that shift, so changing the shift's hours,
 * date or rate changes the draft too (owner, 2026-12-01). A line changed by
 * hand stays as typed, as does one whose shift is gone. Sent and paid
 * invoices stay as they were written: Mark sent and Mark paid save the
 * figures as they are then.
 */
export function liveInvoice<V extends Pick<Invoice, 'status' | 'lines'>>(invoice: V, ctx: {
  jobs: Job[];
  employers?: Employer[];
  payer?: PayerProfile;
  crew?: CrewMember[];
  crewShifts?: CrewShift[];
  gearRentals?: GearRental[];
}): V {
  if (invoice.status !== 'draft') return invoice;
  let changed = false;
  const lines = invoice.lines.map(l => {
    if (l.byHand) return l;
    let fresh: InvoiceLine | undefined;
    if (l.rentalId) {
      const r = ctx.gearRentals?.find(x => x.id === l.rentalId);
      if (r) fresh = lineForRental(r);
    } else if (l.crewShiftId) {
      const s = ctx.crewShifts?.find(x => x.id === l.crewShiftId);
      if (s) fresh = lineForCrewShift(s, ctx.crew?.find(m => m.id === s.crewId), s.jobId ? ctx.jobs.find(j => j.id === s.jobId) : undefined);
    } else if (l.jobId) {
      const job = ctx.jobs.find(j => j.id === l.jobId);
      if (job) fresh = lineForShift(job, ctx.jobs, ctx.employers ?? [], ctx.payer ?? EMPTY_PROFILE);
    }
    if (!fresh || (fresh.description === l.description && fresh.quantity === l.quantity && fresh.rate === l.rate && fresh.amount === l.amount)) return l;
    changed = true;
    return fresh;
  });
  return changed ? { ...invoice, lines } : invoice;
}

/** Sent, not paid, and past its due date. */
export function invoiceOverdue(invoice: Invoice, today: string): boolean {
  return invoice.status === 'sent' && !!invoice.dueDate && invoice.dueDate < today;
}

/**
 * The payments marking an invoice paid should record: one per project it
 * billed, on one of that project's shifts — so the calendar shows each of
 * them paid — and one, on no shift, for anything billed that is not a shift.
 */
export function paymentsForInvoice(invoice: Invoice, allJobs: Job[], employers: Employer[] = []): { jobId?: string; amount: number }[] {
  const keys = projectKeysFor(allJobs, employers);
  const known = new Set(allJobs.map(j => j.id));
  const byProject = new Map<string, { jobId?: string; amount: number }>();
  for (const line of invoice.lines) {
    const jobId = line.jobId && known.has(line.jobId) ? line.jobId : undefined;
    const key = jobId ? keys.get(jobId) ?? jobId : '';
    const entry = byProject.get(key) ?? { jobId, amount: 0 };
    entry.amount = round2(entry.amount + (Number(line.amount) || 0));
    byProject.set(key, entry);
  }
  return [...byProject.values()].filter(p => p.amount > 0);
}
