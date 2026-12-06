import type { Employer, Job } from './store';
import { jobPayBreakdown } from './payCalc';
import { netFromGross } from './paymentMatch';
import { EMPTY_PROFILE, type PayerProfile } from './payerProfile';

/**
 * A shift's gross, typed by you (owner, 2026-12-06: "make gross payment
 * editable, on the shift card and/or under unemployment benefits"): what it
 * was really paid, as its stub prints it, vacation in it. It beats any
 * estimate or worked-back figure, on the calendar and on the claim.
 *
 * Kept as the shift's "gross" stub correction (stubCorrections), the record
 * of a real figure over the app's, which already syncs: no new column.
 */
export function typedGross(job: Pick<Job, 'stubCorrections'> | undefined): number | undefined {
  const list = Array.isArray(job?.stubCorrections) ? job!.stubCorrections : [];
  const c = [...list].reverse().find(x => x && x.field === 'gross');
  const n = Number(c?.now);
  return n > 0 && Number.isFinite(n) ? Math.round(n * 100) / 100 : undefined;
}

/** The change that sets a shift's gross to what you typed, or clears it (undefined). `was` is what it showed before. */
export function withTypedGross(job: Pick<Job, 'stubCorrections'>, gross: number | undefined, was: number): Pick<Job, 'stubCorrections'> {
  const rest = (Array.isArray(job.stubCorrections) ? job.stubCorrections : []).filter(c => c && c.field !== 'gross');
  const ok = gross !== undefined && gross > 0 && Number.isFinite(gross);
  return {
    stubCorrections: ok
      ? [...rest, { field: 'gross', was: Math.round(was * 100) / 100, now: Math.round(gross! * 100) / 100, at: new Date().toISOString() }]
      : rest,
  };
}

/**
 * A shift's money as the app shows it before pay is in: the estimate, or
 * with a typed gross, that gross and the take-home it leaves at the
 * estimate's own rate of dues and tax.
 */
export function shiftFigures(job: Job, allJobs: Job[], employers: Employer[] = [], payer: PayerProfile = EMPTY_PROFILE): { gross: number; net: number; typed: boolean } {
  const b = jobPayBreakdown(job, allJobs, employers, payer);
  const typed = typedGross(job);
  if (typed === undefined) return { gross: b.gross, net: b.net, typed: false };
  const estimate = b.gross + b.vacation;
  const net = estimate > 0 ? netFromGross(typed, estimate, b.net) : undefined;
  return { gross: typed, net: net ?? typed, typed: true };
}
