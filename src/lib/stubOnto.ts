import { differenceInCalendarDays, parseISO } from 'date-fns';
import type { Income } from './store';
import { proofKindOf, type MatchProof } from './paymentProof';

/**
 * One paycheck, filled in as its paperwork turns up (owner, 2026-12-04: "the
 * summaries should show estimate first, then overwritten by check (net), then
 * overwritten by pay stub (gross + net)"). A "Mark paid" tap is the estimate;
 * a check or deposit is what landed; the stub adds the gross to it. Each one
 * goes onto the paycheck already there, never beside it as a second one.
 */

type Read = NonNullable<MatchProof['read']>;

const isDay = (d: unknown): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(parseISO(d).getTime());

const daysApart = (a: string, b: string) => {
  if (!isDay(a) || !isDay(b)) return Infinity;
  return Math.abs(differenceInCalendarDays(parseISO(a), parseISO(b)));
};

/** How far apart a stub's pay date and the money it paid can be dated. */
const STUB_DAYS = 10;

/** A payment a stub can go onto whole: it has no stub of its own yet, and no other photo to lose. */
export function canTakeStub(p: Income): boolean {
  return p.matchProof?.kind !== 'stub' && !p.proofRef;
}

/**
 * The paycheck already recorded that a pay stub is the paperwork for: the
 * same take-home to the cent, dated within ten days, money in before money
 * still coming. Never a "Mark paid" tap: that's a guess at the estimate, and
 * the stub replaces it (guessMadeReal). Palace of Fine Arts, Oct 2026: the
 * $503.36 check was in, and its stub was saved again beside it.
 */
export function paycheckForStub(payments: Income[], stub: { amount: number; date: string }): Income | undefined {
  const cents = Math.round(Number(stub.amount) * 100);
  if (!(cents > 0)) return undefined;
  const same = payments.filter(p => Math.round(Number(p.amount) * 100) === cents
    && daysApart(p.date, stub.date) <= STUB_DAYS && proofKindOf(p) !== 'marked');
  return same.find(p => p.status === 'paid') ?? same[0];
}

/**
 * A stub's figures, put on the paycheck it belongs to: its gross beside the
 * take-home (what the claim counts, see knownGross), and who paid and when.
 * What the paycheck had read already stays: its check's date beats the
 * stub's pay date. A payment with no stub or photo becomes the stub, with
 * this photo; one with a photo of its own keeps it and its kind.
 */
export function stubOntoPaycheck(p: Income, read: Read, photo?: string, photoKind: 'stub' | 'check' | 'deposit' = 'stub'): Partial<Income> {
  const was = p.matchProof;
  const gross = Number(read.gross) > Number(p.amount) + 0.005 ? Math.round(Number(read.gross) * 100) / 100 : undefined;
  const whole = canTakeStub(p) && !!photo;
  // A gross under what landed was misread, so only a good one comes along.
  const { gross: _read, ...said } = read;
  return {
    matchProof: {
      ...(was ?? { at: new Date().toISOString() }),
      kind: whole ? photoKind : was?.kind ?? proofKindOf(p),
      read: { ...said, ...(was?.read ?? {}), ...(gross ? { gross } : {}) },
    },
    ...(whole ? { proofRef: photo } : {}),
  };
}

/**
 * A "Mark paid" guess that its paperwork has now turned up for, with nothing
 * else recorded for that paycheck: the guess becomes it, at what the stub or
 * check says landed. Kept as a guess, its estimate went on counting as money
 * beside the real figures (Palace of Fine Arts: $554.42 marked, a $503.36
 * stub photo added to it, and the claim counted the stub's gross twice).
 */
export function guessMadeReal(guess: Income, kind: 'stub' | 'check' | 'deposit', read: Read & { amount: number }, proof: MatchProof): Partial<Income> {
  return {
    amount: Math.round(read.amount * 100) / 100,
    date: isDay(read.date) ? read.date : guess.date,
    description: kind === 'stub' ? 'Pay stub' : kind === 'check' ? 'Check' : 'Bank deposit',
    enteredByHand: false,
    matchProof: { ...proof, kind, ...(guess.matchProof?.covers ? { covers: guess.matchProof.covers } : {}) },
  };
}
