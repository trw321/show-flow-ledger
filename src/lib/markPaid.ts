import type { Employer, Income, Job } from './store';
import { jobPayBreakdown } from './payCalc';
import { netFromGross } from './paymentMatch';
import { proofFromMatch } from './paymentProof';
import { EMPTY_PROFILE, type PayerProfile } from './payerProfile';
import { localToday } from './today';

export type NewPayment = Omit<Income, 'id' | 'createdAt'>;

const cents = (n: number) => Math.round(n * 100) / 100;

/** What shifts were expected to pay, by the app's own pay math: the take-home and the gross. */
export function expectedPay(worked: Job[], allJobs: Job[], employers: Employer[], payer: PayerProfile = EMPTY_PROFILE): { net: number; gross: number } {
  let net = 0;
  let gross = 0;
  for (const j of worked) {
    const b = jobPayBreakdown(j, allJobs, employers, payer);
    net += Number.isFinite(b.net) ? b.net : 0;
    gross += Number.isFinite(b.gross) ? b.gross : 0;
  }
  return { net: cents(net), gross: cents(gross) };
}

/**
 * Mark paid's payment: these shifts paid, on the day given, at the amount
 * given (their expected take-home). It covers exactly those shifts, and a
 * real paycheck for their project later takes its place.
 */
export function markedPaidPayment(worked: Job[], amount: number, day: string): NewPayment {
  return {
    jobId: worked[0].id, client: worked[0].client, description: 'Marked paid', amount,
    matchProof: { ...proofFromMatch('marked'), covers: worked.map(j => j.id) },
    date: day, status: 'paid', enteredByHand: true,
  };
}

/** A pay stub as far as it was read, picked as what paid some shifts. */
export interface PickedStub {
  employer: string;
  /** Its pay date. */
  paidOn?: string;
  gross?: number;
  /** Its take-home, when read. */
  net?: number;
  /** Its photo in the account's stub storage. */
  photo?: string;
}

/**
 * The payment for shifts a pay stub was picked as paying (owner, 2026-12-06:
 * linking a stub marks them paid), on its pay date. A take-home read off it
 * is what came in: a stub's own record, with its photo as proof. Without
 * one it's Mark paid, the same as the button: their expected take-home (or,
 * with only the gross read, that gross as take-home by the shifts' own
 * share), replaced once a real paycheck comes in.
 *
 * None without a pay date that has come, or without shifts or an amount.
 */
export function stubPaidPayment(worked: Job[], stub: PickedStub, allJobs: Job[], employers: Employer[], payer: PayerProfile = EMPTY_PROFILE, today: string = localToday()): NewPayment | null {
  const day = stub.paidOn;
  if (worked.length === 0 || !day || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day > today) return null;
  const net = Number(stub.net);
  const gross = Number(stub.gross);
  if (net > 0) {
    return {
      jobId: worked[0].id, client: stub.employer || worked[0].client, description: 'Pay stub', amount: cents(net),
      matchProof: { ...proofFromMatch('stub', null, { amount: cents(net), payer: stub.employer || undefined, date: day, ...(gross > 0 ? { gross: cents(gross) } : {}) }), covers: worked.map(j => j.id) },
      date: day, status: 'paid', ...(stub.photo ? { proofRef: stub.photo } : {}),
    };
  }
  const expected = expectedPay(worked, allJobs, employers, payer);
  const amount = gross > 0 ? netFromGross(gross, expected.gross, expected.net) ?? expected.net : expected.net;
  if (!(amount > 0)) return null;
  return markedPaidPayment(worked, cents(amount), day);
}
