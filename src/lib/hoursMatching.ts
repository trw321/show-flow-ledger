import type { Job } from '@/lib/store';
import { clockSpanHours } from '@/lib/clock';

// Ported from the retired CatScratchButton's parser/matcher — the scoring
// and matching logic is unchanged, only the entry source changed (AI-parsed
// hourUpdates from smart-import, instead of a local regex parser).

export function parseTimeToMins(t: string): number {
  const m = t.match(/(\d{1,2}):?(\d{2})?\s*(am|pm|a|p)?/i);
  if (!m) return NaN;
  let h = parseInt(m[1]);
  const min = parseInt(m[2] || '0');
  const ap = (m[3] || '').toLowerCase();
  if (ap.startsWith('p') && h < 12) h += 12;
  if (ap.startsWith('a') && h === 12) h = 0;
  return h * 60 + min;
}

/** A bare "8" to "5" is 8 AM to 5 PM: see clock.ts. */
export function calcHours(start: string, end: string): number {
  return Math.max(0, clockSpanHours(start, end));
}

export interface HoursEntry {
  date: string;
  venue?: string;
  startTime?: string;
  endTime?: string;
  mealDuration?: 0 | 30 | 45 | 60;
  mealOnClock?: boolean;
  /**
   * A walk away was noted but its length was not, so nothing has been deducted
   * and mealDuration is still unset. The review step has to ask before this can
   * be accepted — guessing an hour is what it replaced.
   */
  mealDurationUnknown?: boolean;
  mealPenalties?: number;
  paid: boolean;
  grossPay?: number;
  netPay?: number;
  payrollCompany?: string;
  position?: string;
  minimumHours?: number;
  notes?: string;
  client?: string;
  hoursWorked?: number;
  hourlyRate?: number;
}

// Shape returned by smart-import's "hours" classification (supabase/functions/smart-import).
// mealMinutes/mealOnClock carry the actual duration + paid-or-not directly —
// this used to be a lossy YWA/NWA binary that couldn't represent something
// like "1/2 hr off" (30 min, unpaid), which isn't either of those two codes.
export interface SmartImportHourUpdate {
  date: string;
  startTime?: string;
  endTime?: string;
  hoursWorked?: number;
  venue?: string;
  steward?: string;
  hourlyRate?: number;
  mealMinutes?: 0 | 30 | 45 | 60 | null;
  mealOnClock?: boolean | null;
  mealDurationUnknown?: boolean | null;
  notes?: string;
}

/**
 * The raw clocked span for an imported hours note.
 *
 * smart-import returns hoursWorked ALREADY net of an off-the-clock meal —
 * "8am to 5pm, 1hr walk away" comes back as hoursWorked 8 with mealMinutes 60
 * and mealOnClock false. The app's own end-time path stores the RAW span (9),
 * and calculateDayPay subtracts the meal itself, so passing the model's number
 * through unchanged makes the hour come out twice and underpays the shift.
 *
 * So the meal gets added back — and the clock span is NOT used to second-guess
 * the result. hoursWorked also carries contractual adjustments no span can
 * express: a 5hr minimum call on a 4hr shift, or an "8+2" totalling 10 over an
 * 11hr spread (EXAMPLE 1 and EXAMPLE 3 in the smart-import prompt). Measuring
 * the span instead would quietly drop the minimum call and underpay it. The
 * span is only a fallback for a note that carried no hours at all.
 */
function rawClockedHours(u: SmartImportHourUpdate): number | undefined {
  if (u.hoursWorked !== undefined && u.hoursWorked !== null) {
    // An unstated walk away has had nothing deducted, so there is nothing to
    // add back — the hours are already the full span.
    const offClockMeal = !u.mealDurationUnknown && u.mealMinutes && !u.mealOnClock ? u.mealMinutes / 60 : 0;
    return u.hoursWorked + offClockMeal;
  }
  if (u.startTime && u.endTime) {
    const span = calcHours(u.startTime, u.endTime);
    if (span > 0) return span;
  }
  return undefined;
}

/** What you set on an hours row before saving it: the meal and meal penalties, over what was read. */
export interface HoursMealEdit {
  /** 0 is "no meal". Set only once tapped; tapping the same length again clears it. */
  duration?: 0 | 30 | 45 | 60;
  onClock?: boolean;
  penalties?: number;
}

/** No meal is owed before five hours, so a call that short with none noted had none. */
export const NO_MEAL_UNDER_HOURS = 5;

/** The hours a row covers: its saved hours, or its times. */
export function entryHours(entry: HoursEntry): number {
  if (entry.hoursWorked && entry.hoursWorked > 0) return entry.hoursWorked;
  return entry.startTime && entry.endTime ? calcHours(entry.startTime, entry.endTime) : 0;
}

/**
 * An hours row's meal as it will be saved: what you tapped, else what was
 * read, else "no meal" for a call under five hours. A walk away with no
 * length has none until you say (needsLength), since it comes off your pay.
 * edited: you changed it here, so it replaces what a shift already had.
 */
export function reviewedMeal(entry: HoursEntry, edit: HoursMealEdit = {}): {
  duration?: 0 | 30 | 45 | 60; onClock: boolean; penalties: number; needsLength: boolean; edited: { meal: boolean; penalties: boolean };
} {
  const mealEdited = 'duration' in edit || 'onClock' in edit;
  const hours = entryHours(entry);
  const read = entry.mealDurationUnknown ? undefined
    : entry.mealDuration ?? (hours > 0 && hours < NO_MEAL_UNDER_HOURS ? 0 : undefined);
  const duration = 'duration' in edit ? edit.duration : read;
  // A walk away is off the clock unless you say it was paid.
  const onClock = edit.onClock ?? (entry.mealDurationUnknown ? false : entry.mealOnClock ?? false);
  const penalties = Math.max(0, Math.round(edit.penalties ?? entry.mealPenalties ?? 0));
  return {
    duration, onClock: duration ? onClock : false, penalties,
    needsLength: !!entry.mealDurationUnknown && duration === undefined,
    edited: { meal: mealEdited, penalties: 'penalties' in edit },
  };
}

export function hourUpdateToEntry(u: SmartImportHourUpdate): HoursEntry {
  return {
    date: u.date,
    venue: u.venue,
    startTime: u.startTime,
    endTime: u.endTime,
    mealDuration: u.mealMinutes ?? undefined,
    mealOnClock: u.mealOnClock ?? undefined,
    // Only carried when actually true — a false from the model is the normal case
    // and should not look like a set field to anything reading the entry.
    mealDurationUnknown: u.mealDurationUnknown || undefined,
    paid: false,
    position: u.steward,
    notes: u.notes,
    hoursWorked: rawClockedHours(u),
    hourlyRate: u.hourlyRate,
  };
}

export interface MatchResult {
  entry: HoursEntry;
  matchedJob: Job | null;
  score: number;
  confidence: 'high' | 'medium' | 'low' | 'none';
  conflicts: string[];
}

/**
 * A shift whose notes call it a callback, in any form, "CB SAME DAY" included.
 * It starts when the show needs you rather than when the first call did, so a
 * start time that disagrees is the normal case, not evidence against the match,
 * and it is not compared at all. This is only for that: what is really a
 * callback comes from the dates, see isCallback.
 */
export function notedAsCallback(job: Job): boolean {
  // Word-bounded, so "CBS Television City" stays a venue, not a callback.
  return /\bcb\b|\bcall[\s-]?backs?\b/i.test(`${job.notes ?? ''} ${job.name ?? ''}`);
}

export function scoreMatch(entry: HoursEntry, job: Job): { score: number; possible: number; conflicts: string[] } {
  let score = 0;
  // Only the checks that could actually run count toward the total. A shift
  // with no venue recorded used to score the same as one whose venue
  // disagreed, because both simply missed the points.
  let possible = 50;
  const conflicts: string[] = [];

  // Date match is prerequisite
  if (job.date !== entry.date) return { score: 0, possible: 50, conflicts: [] };
  score += 50;

  // Venue fuzzy match
  if (entry.venue && job.venue) {
    possible += 30;
    const ev = entry.venue.toLowerCase();
    const jv = job.venue.toLowerCase();
    const evWords = ev.split(/\s+/);
    const jvWords = jv.split(/\s+/);
    const shared = evWords.filter(w => w.length > 2 && jvWords.some(jw => jw.includes(w) || w.includes(jw)));
    if (shared.length > 0) score += Math.min(30, shared.length * 15);
    else if (ev.length > 2 && jv.includes(ev.slice(0, 4))) score += 10;
    else conflicts.push(`Venue: note says "${entry.venue}", job says "${job.venue}"`);
  } else if (entry.venue && job.client) {
    const ev = entry.venue.toLowerCase();
    const jc = job.client.toLowerCase();
    if (ev.includes(jc.slice(0, 4)) || jc.includes(ev.slice(0, 4))) score += 15;
  }

  // Start time match — skipped entirely for a callback, which is expected to
  // start at its own time.
  if (entry.startTime && job.startTime && !notedAsCallback(job)) {
    const em = parseTimeToMins(entry.startTime);
    const jm = parseTimeToMins(job.startTime);
    if (!isNaN(em) && !isNaN(jm)) {
      possible += 20;
      const diff = Math.abs(em - jm);
      if (diff === 0) score += 20;
      else if (diff <= 30) score += 10;
      else conflicts.push(`Start time: note says ${entry.startTime}, job says ${job.startTime}`);
    }
  }

  return { score, possible, conflicts };
}

export function matchEntries(entries: HoursEntry[], jobs: Job[]): MatchResult[] {
  return entries.map(entry => {
    const candidates = jobs.filter(j => j.date === entry.date);
    if (candidates.length === 0) {
      return { entry, matchedJob: null, score: 0, confidence: 'none', conflicts: [] };
    }

    let best: Job | null = null;
    let bestScore = 0;
    let bestPossible = 50;
    let bestConflicts: string[] = [];

    for (const job of candidates) {
      const { score, possible, conflicts } = scoreMatch(entry, job);
      if (score > bestScore) { best = job; bestScore = score; bestPossible = possible; bestConflicts = conflicts; }
    }

    // Scored against what could be checked rather than a fixed total, so a
    // shift that simply has nothing to compare is not punished for it. The
    // date alone can never be high confidence though — on a day with two
    // calls it does not tell them apart — so high needs something else to
    // have agreed as well.
    const ratio = bestPossible > 0 ? bestScore / bestPossible : 0;
    const corroborated = bestPossible > 50;
    const confidence: MatchResult['confidence'] =
      bestScore === 0 ? 'none' :
      ratio >= 0.9 && corroborated ? 'high' :
      ratio >= 0.6 ? 'medium' : 'low';

    return { entry, matchedJob: best, score: bestScore, confidence, conflicts: bestConflicts };
  });
}
