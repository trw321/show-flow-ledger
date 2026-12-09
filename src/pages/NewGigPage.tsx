import { Calendar } from '@/components/ui/calendar';
import { useNavigate } from 'react-router-dom';
import { handStubFiles, handStubText } from '@/lib/stubHandoff';
import { placePlansByWeekday, planToSave, repeatChoices, repeatDates, weeklyOnce } from '@/lib/eventDates';
import { resolveEmployer } from '@/lib/employerMatch';
import { isUnclearEmployer } from '@/lib/unemployment';
import { knownEmployers, suggestWho, type WhoSuggestion } from '@/lib/whoSuggest';
import { logParseFailure } from '@/lib/parseFailures';
import { useState, useRef, useCallback, useMemo, useEffect } from 'react';
import { useData } from '@/lib/DataContext';
import { useUserPrefs } from '@/lib/UserPrefsContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Upload, Loader2, Check, Plus, X, ChevronRight, ChevronDown, AlertTriangle, Trash2, Camera, PenLine, Phone, ChevronsUp, Clock } from 'lucide-react';
import { toast } from 'sonner';
import { asImage } from '@/lib/pdfImage';
import { addDays, differenceInCalendarDays, format, isValid, parseISO, startOfWeek } from 'date-fns';
import { cn } from '@/lib/utils';
import { isDuplicateJob, findLikelyDuplicate } from '@/lib/jobDedup';
import { findOfferMatch, mergeOffer, type OfferMerge } from '@/lib/offerMerge';
import { isCallback } from '@/lib/projectGrouping';
import { proofFromMatch } from '@/lib/paymentProof';
import { PARSER_MODELS, REASONING_EFFORTS, supportsReasoning, loadParserChoice, saveParserChoice, nextLevel, type ReasoningEffort } from '@/lib/parserModels';
import type { Job, CalendarEvent, EmployerRole } from '@/lib/store';
import { contractsWorked } from '@/lib/contracts';
import VortexCanvas from '@/components/VortexCanvas';
import EmployerCombobox from '@/components/EmployerCombobox';
import { MealChoice, MealPenaltyCounter } from '@/components/MealPick';
import ManualEmployerPanel from '@/components/ManualEmployerPanel';
import { useCelebration } from '@/components/Celebration';
import {
  hourUpdateToEntry, matchEntries as matchHourEntries, calcHours, reviewedMeal, type HoursMealEdit,
  type HoursEntry, type MatchResult as HoursMatchResult, type SmartImportHourUpdate,
} from '@/lib/hoursMatching';
import { useSwipe } from '@/lib/useSwipe';
import { localToday } from '@/lib/today';
import { aiFetch } from '@/lib/aiSwitch';
import { parseCopyRequest } from '@/lib/copyRequest';
import {
  type ParsedJob, splitJobRecords, expandCBRecord, expandThruNotesForBatch, isDispatchText, missingOffers,
} from '@/lib/dispatchParsing';

interface ManualEntry {
  client: string;
  name: string;
  date: string;
  startTime: string;
  position: string;
  hourlyRate: string;
  /** Set when the role picked is paid by the day. */
  dayRate: string;
  payrollCompany: string;
  venue: string;
  contract: string;
}

type VortexPhase = 'idle' | 'pulling' | 'vortex' | 'flash' | 'settling';
type Step = 'input' | 'review-jobs' | 'review-hours' | 'review-events';
type ParsedEvent = Omit<CalendarEvent, 'id' | 'createdAt'>;

async function callAPI(url: string, key: string, body: object): Promise<Response> {
  return aiFetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify(body),
  });
}

function ShiftCard({
  job, index, selected, conflict, existingMatch, merge, callback, onToggle, onChange,
}: {
  job: ParsedJob;
  index: number;
  selected: boolean;
  conflict: boolean;
  existingMatch?: Job;
  /** This offer is a shift already logged, and what it adds to it. */
  merge?: OfferMerge;
  /** A later day of the job than its first. */
  callback: boolean;
  onToggle: () => void;
  onChange: (field: keyof ParsedJob, value: string | number | undefined) => void;
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className={cn(
      'rounded-md border transition-colors overflow-hidden',
      selected
        ? existingMatch ? 'border-destructive/50 bg-destructive/5' : conflict ? 'border-warning/50 bg-warning/5' : 'border-primary/30 bg-primary/5'
        : 'border-border bg-card opacity-50',
    )}>
      <div className="flex items-center gap-2 p-3">
        <input
          type="checkbox"
          checked={selected}
          onChange={onToggle}
          className="rounded border-border shrink-0"
          aria-label={`Select shift on ${job.date}`}
        />
        <button
          className="flex-1 flex items-center justify-between gap-2 text-left min-w-0"
          onClick={() => setExpanded(e => !e)}
          aria-expanded={expanded}
        >
          <div className="min-w-0">
            <p className="text-sm font-medium flex items-center gap-1.5">
              <span className="truncate">{job.date ? format(new Date(job.date + 'T12:00:00'), 'EEE, MMM d') : '—'}</span>
              {callback && <Phone size={12} className="text-destructive shrink-0" aria-label="Callback" />}
              {conflict && (
                <span className="text-[10px] text-warning font-normal shrink-0">
                  <AlertTriangle size={10} className="inline mr-0.5" />same date
                </span>
              )}
            </p>
            <p className="text-xs text-muted-foreground truncate">
              {[
                callback ? 'Callback' : null,
                job.name,
                job.client,
                job.venue,
              ].filter(Boolean).join(' · ')}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {job.hourlyRate && (
              <span className="text-xs text-mono text-muted-foreground">${job.hourlyRate}/hr</span>
            )}
            {expanded
              ? <ChevronDown size={14} className="text-muted-foreground" />
              : <ChevronRight size={14} className="text-muted-foreground" />}
          </div>
        </button>
      </div>

      {merge && (
        <div className="mx-3 mb-3 rounded-lg border border-primary/40 bg-primary/10 px-2.5 py-2 text-[11px] text-foreground flex items-start gap-1.5" data-testid="offer-merge">
          <Check size={12} className="shrink-0 mt-0.5" />
          <span>
            {merge.changes.length > 0
              ? <>Already on your calendar. This fills in: <span className="font-medium">{merge.changes.join(', ')}</span>.</>
              : 'Already on your calendar, with nothing new to add.'}
          </span>
        </div>
      )}

      {existingMatch && (
        <div className="mx-3 mb-3 rounded-lg border border-destructive/30 bg-destructive/10 px-2.5 py-2 text-[11px] text-destructive flex items-start gap-1.5">
          <AlertTriangle size={12} className="shrink-0 mt-0.5" />
          <span>
            Possible duplicate — you already have <span className="font-medium">"{existingMatch.name}"</span>{existingMatch.jobNumber ? ` for job #${existingMatch.jobNumber}` : ''} on this date. Uncheck this one to skip it, or leave it checked if it's really a separate call.
          </span>
        </div>
      )}

      {expanded && (
        <div className="border-t border-border px-3 pb-3 pt-3 flex flex-col gap-2">
          <div className="flex flex-col gap-1">
            <label className="neon-label text-[hsl(var(--sc-label))]">Employer</label>
            <EmployerCombobox
              value={job.client}
              onChange={v => onChange('client', v)}
              onSelectEmployer={emp => {
                if (!job.hourlyRate && emp.defaultHourlyRate) onChange('hourlyRate', emp.defaultHourlyRate);
                if (!job.payrollCompany && emp.payrollCompany) onChange('payrollCompany', emp.payrollCompany);
              }}
              className="[&>input]:h-8 [&>input]:text-xs [&>input]:font-mono"
            />
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {[
              { label: 'Job #', field: 'jobNumber' as const, value: job.jobNumber ?? '', type: 'text' },
              { label: 'Date', field: 'date' as const, value: job.date, type: 'date' },
              { label: 'Call time', field: 'startTime' as const, value: job.startTime ?? '', type: 'text', placeholder: '08:00 AM' },
              { label: 'End time', field: 'endTime' as const, value: job.endTime ?? '', type: 'text', placeholder: '05:00 PM' },
              { label: 'Event', field: 'name' as const, value: job.name, type: 'text' },
              { label: 'Venue', field: 'venue' as const, value: job.venue, type: 'text' },
              { label: 'Role', field: 'role' as const, value: job.role ?? '', type: 'text' },
              { label: 'Contract', field: 'contract' as const, value: job.contract ?? '', type: 'text' },
              { label: 'Payroll co.', field: 'payrollCompany' as const, value: job.payrollCompany ?? '', type: 'text' },
              { label: 'Rate ($/hr)', field: 'hourlyRate' as const, value: job.hourlyRate?.toString() ?? '', type: 'number' },
              { label: 'Steward', field: 'steward' as const, value: job.steward ?? '', type: 'text' },
            ].map(({ label, field, value, type, placeholder }) => (
              <div key={field} className="flex flex-col gap-1">
                <label className="neon-label text-[hsl(var(--sc-label))]">
                  {label}
                </label>
                <Input
                  type={type}
                  value={value}
                  placeholder={placeholder}
                  step={type === 'number' ? '0.01' : undefined}
                  onChange={e => {
                    const raw = e.target.value;
                    // parkingCost used to be editable here and no longer is;
                    // hourlyRate is the only numeric field left in this list.
                    if (field === 'hourlyRate') {
                      onChange(field, raw === '' ? undefined : parseFloat(raw));
                    } else {
                      onChange(field, raw);
                    }
                  }}
                  className="h-8 text-xs font-mono"
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function confidenceBadge(c: HoursMatchResult['confidence']) {
  if (c === 'high') return <span className="text-[10px] font-body px-1.5 py-0.5 rounded bg-success/20 text-success">🟢 High</span>;
  if (c === 'medium') return <span className="text-[10px] font-body px-1.5 py-0.5 rounded bg-warning/20 text-warning">🟡 Medium</span>;
  if (c === 'low') return <span className="text-[10px] font-body px-1.5 py-0.5 rounded bg-destructive/20 text-destructive">🔴 Low</span>;
  return <span className="text-[10px] font-body px-1.5 py-0.5 rounded bg-secondary text-muted-foreground">No match</span>;
}

// Shared by every batch-edit box so the "varies" placeholder is one size and one
// face across all four — the rate box keeps mono digits without a mono placeholder.
const BATCH_FIELD = 'text-xs placeholder:font-body placeholder:text-xs placeholder:text-muted-foreground/60 placeholder:italic';
// EmployerCombobox takes a class for its wrapper, so the same rules have to be
// aimed at the input inside it or they would style the div and miss the box.
const BATCH_FIELD_COMBO = '[&>input]:h-8 [&>input]:text-xs [&>input]:placeholder:font-body [&>input]:placeholder:text-xs [&>input]:placeholder:text-muted-foreground/60 [&>input]:placeholder:italic';

const EMPTY_MANUAL: ManualEntry = {
  client: '',
  name: '',
  date: '',
  startTime: '',
  position: '',
  hourlyRate: '',
  dayRate: '',
  payrollCompany: '',
  venue: '',
  contract: '',
};

/**
 * Rendered both as its own route and inside the Calendar page's "add an offer"
 * dialog. onComplete is how the dialog host learns a save actually landed, so
 * it can close itself — the route has no host and simply leaves it undefined.
 */
export default function NewGigPage({ onComplete, startAs, forDate, initialText, initialPhoto, startManual, onStatement }: {
  onComplete?: () => void;
  /**
   * A picture of pay that's a bank statement, not a pay stub: handed to the
   * statement reader, which matches each deposit to its shift (owner,
   * 2026-12-08: "cant that one button do it all?").
   */
  onStatement?: (file: File) => void;
  /** Typed or pasted into the Calendar's catch-all box: read straight away. */
  initialText?: string;
  /** A photo or PDF given to the catch-all box: read straight away. */
  initialPhoto?: File;
  /** Opened to enter a shift by hand: the form, not the paste box. */
  startManual?: boolean;
  /** Opened from "add hours", so Parse means hours and says so. */
  startAs?: 'hours';
  /** Opened from a day on the calendar: the paste box opens, and Manual is set to that date. */
  forDate?: string;
} = {}) {
  const { data, addJob, updateJob: updateExistingJob, addIncome, addEvent } = useData();
  const navigate = useNavigate();
  const { prefs } = useUserPrefs();
  const { fire: fireCelebration, Burst } = useCelebration();
  /** A picture read as pay: which kind is asked, since the reader can't tell a stub from a statement. */
  const [payPick, setPayPick] = useState<File | null>(null);

  const [text, setText] = useState(initialText ?? '');
  const [isParsing, setIsParsing] = useState(false);
  const [hasParsed, setHasParsed] = useState(false);
  const [parserModel, setParserModel] = useState(() => loadParserChoice().model);
  const [parserEffort, setParserEffort] = useState<ReasoningEffort>(() => loadParserChoice().effort);
  const [parseProgress, setParseProgress] = useState('');
  const [jobs, setJobs] = useState<ParsedJob[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [batchEdit, setBatchEdit] = useState({ client: '', payrollCompany: '', venue: '', hourlyRate: '' });
  const [batchOpen, setBatchOpen] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [step, setStep] = useState<Step>('input');
  const [vortexPhase, setVortexPhase] = useState<VortexPhase>('idle');
  // It opens on the Job Log paste box, from a calendar day too; Manual is one
  // tap away and already set to that day. With AI off there's nothing to
  // read a paste, so it opens straight on the form, from anywhere.
  const [manualOpen, setManualOpen] = useState(!!prefs.aiFreeMode || !!startManual);
  const [manual, setManual] = useState<ManualEntry>(() => (forDate ? { ...EMPTY_MANUAL, date: forDate } : EMPTY_MANUAL));
  const [extraDates, setExtraDates] = useState<string[]>([]);
  // Days added to a parsed job on the review screen (see toggleAddedDay).
  const [addDaysOpen, setAddDaysOpen] = useState(false);
  const [addDaysWeeks, setAddDaysWeeks] = useState(3);
  const [addedDates, setAddedDates] = useState<string[]>([]);
  const [calendarMonth, setCalendarMonth] = useState<Date>(() => (forDate ? new Date(forDate + 'T12:00:00') : new Date()));
  const [hoursResults, setHoursResults] = useState<HoursMatchResult[]>([]);
  const [hoursAccepted, setHoursAccepted] = useState<Set<number>>(new Set());
  // Each row's meal and meal penalties as you set them: none, a length on or
  // off the clock, MPs. An unstated walk away still has to be answered, since an
  // hour off the clock is an hour of pay (the parser used to assume one).
  const [mealEdits, setMealEdits] = useState<Record<number, HoursMealEdit>>({});
  const editMeal = (idx: number, change: HoursMealEdit) => setMealEdits(prev => ({ ...prev, [idx]: { ...prev[idx], ...change } }));
  // A suggested employer turned down, by the hours card it was on.
  const [whoDeclined, setWhoDeclined] = useState<Record<number, boolean>>({});
  /**
   * Who a new shift from hours was for, when what you typed didn't name
   * someone you've worked for: "ybca" is YBCA YERBA BUENA CENTER FOR THE
   * ARTS, with the payroll company it was paid through. Null when it already
   * names one, or nothing comes close.
   */
  const whoFor = (entry: HoursEntry): WhoSuggestion | null => {
    const named = entry.client?.trim();
    if (named && !isUnclearEmployer(named) && knownEmployers(data.jobs, data.employers).some(k => k.name.toLowerCase() === named.toLowerCase())) return null;
    return suggestWho([entry.client, entry.payrollCompany, entry.venue], text, data.jobs, data.employers);
  };
  const [events, setEvents] = useState<ParsedEvent[]>([]);
  const [selectedEvents, setSelectedEvents] = useState<Set<number>>(new Set());
  // A weekly schedule: which plans repeat, and through what day (owner, 2026-12-04:
  // "the dates shall continue for the rest of the month or however long").
  const [eventWeekly, setEventWeekly] = useState<boolean[]>([]);
  const [repeatUntil, setRepeatUntil] = useState(() => repeatChoices()[0].until);
  /** Every plan the Save button saves: a weekly one on each of its weeks, none already on the calendar. */
  const eventsToSave = useMemo(() => {
    const have = new Set((Array.isArray(data.events) ? data.events : []).map(e => `${e.date}|${String(e.title ?? '').trim().toLowerCase()}|${e.startTime ?? ''}`));
    return events.flatMap((ev, i) => (!selectedEvents.has(i) ? [] : eventWeekly[i] ? repeatDates(ev.date, repeatUntil).map(date => ({ ...ev, date })) : [ev]))
      .filter(ev => !have.has(`${ev.date}|${ev.title.trim().toLowerCase()}|${ev.startTime ?? ''}`));
  }, [events, selectedEvents, eventWeekly, repeatUntil, data.events]);
  const [isImportingEvents, setIsImportingEvents] = useState(false);
  const swipe = useSwipe(
    () => setCalendarMonth(m => new Date(m.getFullYear(), m.getMonth() - 1)),
    () => setCalendarMonth(m => new Date(m.getFullYear(), m.getMonth() + 1)),
  );
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

  const handleTextChange = useCallback((e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setText(e.target.value);
    if (e.target.value.trim() && vortexPhase === 'idle') setVortexPhase('pulling');
    else if (!e.target.value.trim()) setVortexPhase('idle');
  }, [vortexPhase]);

  const handleManualChange = (field: keyof ManualEntry, value: string) =>
    setManual(prev => ({ ...prev, [field]: value }));

  // Picking a role takes its pay; picking it again puts the employer's back.
  const pickManualRole = (role: EmployerRole | null) => {
    const employer = resolveEmployer(manual.client, data.employers);
    setManual(prev => ({
      ...prev,
      position: role?.name ?? '',
      hourlyRate: role ? (role.hourlyRate?.toString() ?? '') : (employer?.defaultHourlyRate?.toString() ?? ''),
      dayRate: role?.dayRate?.toString() ?? '',
    }));
  };

  // Every day tapped on the one calendar, in order. The first is the shift's
  // date; the rest are copies of it, one per day.
  const pickedDays = [manual.date, ...extraDates].filter(Boolean);
  const pickDays = (days: Date[] | undefined) => {
    const list = [...new Set((days ?? []).map(d => format(d, 'yyyy-MM-dd')))].sort();
    handleManualChange('date', list[0] ?? '');
    setExtraDates(list.slice(1));
  };

  const handleManualSubmit = () => {
    const dates = [manual.date, ...extraDates].filter(Boolean);
    const uniqueDates = [...new Set(dates)];
    if (uniqueDates.length === 0) { toast.error('Pick at least one date'); return; }

    const makeJob = (date: string): ParsedJob => ({
      name: manual.name.trim() || manual.client.trim() || 'Untitled shift',
      client: manual.client.trim() || 'Unknown',
      venue: manual.venue.trim(),
      date,
      startTime: manual.startTime.trim() || undefined,
      status: 'upcoming',
      payrollCompany: manual.payrollCompany.trim() || undefined,
      hourlyRate: manual.hourlyRate ? parseFloat(manual.hourlyRate) : undefined,
      dayRate: manual.dayRate ? parseFloat(manual.dayRate) : undefined,
      role: manual.position.trim() || undefined,
      contract: manual.contract.trim() || undefined,
    });

    const newJobs = uniqueDates.map(makeJob);

    setJobs(newJobs);
    setSelected(new Set(newJobs.map((_, i) => i)));
    setExtraDates([]);
    setManualOpen(false);
    setVortexPhase('flash');
    setTimeout(() => {
      setVortexPhase('settling');
      setStep('review-jobs');
      setTimeout(() => setVortexPhase('idle'), 1200);
    }, 400);
  };

  // Applies the jobs branch of a smart-import (or structured-format) result:
  // dedup-aware, THRU-expanding, shared by both the text and photo paths.
  const finishJobsParse = (allJobs: ParsedJob[], fromPicture = false) => {
    if (allJobs.length === 0) {
      toast.error(fromPicture ? "Couldn't find a shift in that picture. Try a clearer screenshot, or type it." : 'No jobs found — check the pasted text');
      setVortexPhase('pulling');
      return;
    }

    // Deterministic backstop for any "CB THRU X..." the AI left unexpanded
    const expandedJobs = expandThruNotesForBatch(allJobs);
    expandedJobs.sort((a, b) => a.date.localeCompare(b.date));

    const dateCounts = new Map<string, number>();
    for (const j of expandedJobs) dateCounts.set(j.date, (dateCounts.get(j.date) ?? 0) + 1);
    const conflicts = [...dateCounts.entries()].filter(([, n]) => n > 1).map(([d]) => d);
    if (conflicts.length) toast.warning(`Multiple jobs on ${conflicts.join(', ')} — review highlighted cards`);

    setJobs(expandedJobs);
    setSelected(new Set(expandedJobs.map((_, i) => i)));

    setVortexPhase('flash');
    setTimeout(() => {
      setVortexPhase('settling');
      setStep('review-jobs');
      setTimeout(() => setVortexPhase('idle'), 1200);
    }, 400);

    toast.success(`Found ${expandedJobs.length} shift${expandedJobs.length === 1 ? '' : 's'}`);
  };

  // Applies the hours branch of a smart-import result: matches each parsed
  // entry against existing jobs (same scoring CatScratchButton used) and
  // drops into a review-and-apply list instead of a job-creation review.
  const finishHoursParse = (updates: SmartImportHourUpdate[]) => {
    if (updates.length === 0) {
      toast.error('No hours found — check the pasted text');
      setVortexPhase('pulling');
      return;
    }
    const entries = updates.map(hourUpdateToEntry);
    const results = matchHourEntries(entries, data.jobs);
    setHoursResults(results);
    setHoursAccepted(new Set());
    setWhoDeclined({});
    setMealEdits({});
    setVortexPhase('flash');
    setTimeout(() => {
      setVortexPhase('settling');
      setStep('review-hours');
      setTimeout(() => setVortexPhase('idle'), 1200);
    }, 400);
    toast.success(`Found ${entries.length} entr${entries.length === 1 ? 'y' : 'ies'}`);
  };

  // Applies the events branch of a smart-import result: a non-work personal
  // schedule (gym classes, appointments, a printed month calendar) — drops
  // into its own review-and-select list, same shape as the jobs review but
  // creating CalendarEvent records instead of Job records.
  const finishEventsParse = (parsedEvents: ParsedEvent[]) => {
    if (parsedEvents.length === 0) {
      toast.error('No events found — check the pasted text');
      setVortexPhase('pulling');
      return;
    }
    // A weekly schedule's dates are worked out here: the reader's own date math slips (see placePlansByWeekday).
    // Each weekly class is listed once and repeats through the day picked.
    const once = weeklyOnce(placePlansByWeekday(parsedEvents))
      .map(({ plan, weekly }) => ({ plan: planToSave(plan), weekly }))
      .sort((a, b) => a.plan.date.localeCompare(b.plan.date));
    const sorted = once.map(x => x.plan);
    setEvents(sorted);
    setEventWeekly(once.map(x => x.weekly));
    setRepeatUntil(repeatChoices()[0].until);
    setSelectedEvents(new Set(sorted.map((_, i) => i)));
    setVortexPhase('flash');
    setTimeout(() => {
      setVortexPhase('settling');
      setStep('review-events');
      setTimeout(() => setVortexPhase('idle'), 1200);
    }, 400);
    toast.success(`Found ${sorted.length} event${sorted.length === 1 ? '' : 's'}`);
  };

  const handleImportEvents = async () => {
    const toImport = eventsToSave;
    if (toImport.length === 0) { toast.error(selectedEvents.size > 0 ? 'Those are already on your calendar' : 'Select at least one event'); return; }
    setIsImportingEvents(true);
    let imported = 0;
    for (const ev of toImport) {
      try { await addEvent(ev); imported++; }
      catch { /* skip failures, report the count below */ }
    }
    setIsImportingEvents(false);
    if (imported > 0) fireCelebration();
    toast.success(`Added ${imported} event${imported !== 1 ? 's' : ''}`);
    setEvents([]); setSelectedEvents(new Set()); setText(''); setStep('input'); setVortexPhase('idle');
    if (imported > 0) onComplete?.();
  };

  // Levelling up has to pass the new setting in rather than rely on state,
  // which React hasn't committed yet when the retry fires.
  /**
   * What the pasted text is. Telling it beats guessing: the one call the
   * classifier gets wrong often enough to matter is a future offer written
   * casually, which reads a lot like a note about hours already worked — and
   * the person pasting it always knows which it is.
   */
  const handleParse = async (override?: { model: string; effort: ReasoningEffort }, forceType?: 'jobs' | 'hours') => {
    if (prefs.aiFreeMode) { toast.info('AI is off. Use Manual entry or import a spreadsheet.'); return; }
    if (!text.trim()) { toast.error('Paste dispatch text first'); return; }

    // "Add to today and yesterday the same Odeum shift I logged on Monday" is
    // about a shift already here, which the parser never sees — it found
    // nothing in it. Copied here instead, through the same review as any
    // other new shift.
    const copy = parseCopyRequest(text, data.jobs);
    if (copy) {
      const today = localToday();
      const drafts: ParsedJob[] = copy.dates.flatMap(date => copy.sources.map(src => ({
        jobNumber: src.jobNumber, name: src.name, client: src.client, venue: src.venue, date,
        startTime: src.startTime, endTime: src.endTime, status: 'upcoming' as const,
        payrollCompany: src.payrollCompany, local: src.local, hourlyRate: src.hourlyRate,
        steward: src.steward, parkingCost: src.parkingCost, notes: src.notes, contract: src.contract,
        mealDuration: src.mealDuration, mealOnClock: src.mealOnClock, minimumHours: src.minimumHours,
        // Hours logged on the copied shift are that day's work; they carry to
        // days that have happened, never to ones that have not.
        hoursWorked: date <= today ? src.hoursWorked : undefined,
      })));
      setJobs(drafts);
      setSelected(new Set(drafts.map((_, i) => i)));
      setHasParsed(true);
      setVortexPhase('flash');
      setTimeout(() => {
        setVortexPhase('settling');
        setStep('review-jobs');
        setTimeout(() => setVortexPhase('idle'), 1200);
      }, 400);
      toast.success(`Copying ${copy.sources[0].client} ${copy.sources.length > 1 ? `(${copy.sources.length} calls) ` : ''}to ${copy.dates.length} day${copy.dates.length === 1 ? '' : 's'}`);
      return;
    }
    const useModel = override?.model ?? parserModel;
    const useEffort = override?.effort ?? parserEffort;
    setIsParsing(true);
    setHasParsed(true);
    setVortexPhase('vortex');
    setParseProgress('');

    try {
      if (isDispatchText(text)) {
        const records = splitJobRecords(text);
        const expanded: string[] = [];
        for (const rec of records) expanded.push(...expandCBRecord(rec));
        const BATCH = 5;
        const batches: string[][] = [];
        for (let i = 0; i < expanded.length; i += BATCH) batches.push(expanded.slice(i, i + BATCH));
        const allJobs: ParsedJob[] = [];
        for (let b = 0; b < batches.length; b++) {
          setParseProgress(`Parsing ${b + 1} of ${batches.length}…`);
          const resp = await callAPI(`${supabaseUrl}/functions/v1/parse-jobs`, supabaseKey, {
            text: batches[b].join('\n\n'),
            model: useModel,
            reasoningEffort: useEffort,
          });
          if (!resp.ok) {
            const errMsg = await resp.json().then(d => d.error).catch(() => null);
            throw new Error(errMsg || `Batch ${b + 1} of ${batches.length} failed to parse`);
          }
          const d = await resp.json();
          allJobs.push(...(d.jobs || []));
        }
        // A skipped offer throws nothing and looks like nothing, and a shift
        // goes missing. Each one is looked for, and asked about on its own.
        for (const rec of missingOffers(records, allJobs)) {
          const resp = await callAPI(`${supabaseUrl}/functions/v1/parse-jobs`, supabaseKey, {
            text: expandCBRecord(rec).join('\n\n'),
            model: useModel,
            reasoningEffort: useEffort,
          });
          if (resp.ok) allJobs.push(...((await resp.json()).jobs || []));
        }
        const lost = missingOffers(records, allJobs).map(r => r.split(/\s/)[0]);
        if (lost.length > 0) toast.warning(`Couldn't read ${lost.join(', ')}. Paste it on its own to try again.`);
        finishJobsParse(allJobs);
        return;
      }

      setParseProgress('Classifying…');
      const resp = await callAPI(`${supabaseUrl}/functions/v1/smart-import`, supabaseKey, { text, model: useModel, reasoningEffort: useEffort, forceType });
      if (!resp.ok) throw new Error((await resp.json()).error || 'Failed to parse');
      const result = await resp.json();

      if (result.type === 'hours') finishHoursParse(result.hourUpdates || []);
      else if (result.type === 'events') finishEventsParse(result.events || []);
      else if (result.type === 'income') {
        // Pay stub text: read by the stub reader, as a stub's picture is
        // (owner, 2026-12-06: it was turned away here).
        setVortexPhase('idle');
        toast.info('That looks like pay: reading it as a pay stub');
        navigate('/benefits/unemployment', { state: { stubText: handStubText(text) } });
      } else finishJobsParse(result.jobs || []);
    } catch (err) {
      void logParseFailure({
        source: 'smart-import',
        kind: 'error',
        inputText: text,
        model: useModel,
        effort: useEffort,
        errorMessage: err instanceof Error ? err.message : String(err),
      });
      toast.error(err instanceof Error ? err.message : 'Failed to parse');
      setVortexPhase('pulling');
    } finally {
      setIsParsing(false);
      setParseProgress('');
    }
  };

  const handleApplyHours = async (result: HoursMatchResult, idx: number) => {
    const { matchedJob } = result;
    // The meal as set on the row. hoursWorked stays the full span —
    // calculateDayPay is what does the deduction.
    const meal = reviewedMeal(result.entry, mealEdits[idx]);
    if (meal.needsLength) return;
    const entry: HoursEntry = {
      ...result.entry, mealDuration: meal.duration, mealOnClock: meal.duration ? meal.onClock : undefined,
      mealPenalties: meal.penalties, mealDurationUnknown: undefined,
    };
    if (matchedJob) {
      const updates: Partial<Job> = {};
      if (entry.endTime && !matchedJob.endTime) updates.endTime = entry.endTime;
      // What you set here replaces the shift's; what was only read fills a blank.
      if (entry.mealDuration !== undefined && (meal.edited.meal || matchedJob.mealDuration === undefined)) {
        updates.mealDuration = entry.mealDuration;
        updates.mealOnClock = entry.mealOnClock;
      }
      if (meal.edited.penalties ? meal.penalties !== (matchedJob.mealPenalties ?? 0) : entry.mealPenalties && !matchedJob.mealPenalties) updates.mealPenalties = entry.mealPenalties;
      if (entry.minimumHours && !matchedJob.minimumHours) updates.minimumHours = entry.minimumHours;
      if (entry.payrollCompany && !matchedJob.payrollCompany) updates.payrollCompany = entry.payrollCompany;
      if (entry.startTime && !matchedJob.startTime) updates.startTime = entry.startTime;
      if (entry.hourlyRate && !matchedJob.hourlyRate) updates.hourlyRate = entry.hourlyRate;
      if (entry.hoursWorked && !matchedJob.hoursWorked) {
        updates.hoursWorked = entry.hoursWorked;
        updates.status = 'completed';
      } else if (entry.endTime && entry.startTime) {
        const h = calcHours(entry.startTime, entry.endTime);
        if (h > 0 && !matchedJob.hoursWorked) { updates.hoursWorked = h; updates.status = 'completed'; }
      }
      await updateExistingJob(matchedJob.id, updates);
      if (entry.paid && entry.grossPay) {
        await addIncome({
          jobId: matchedJob.id,
          client: matchedJob.client,
          description: `Add hours — ${format(new Date(entry.date + 'T12:00:00'), 'MMM d')}`,
          amount: entry.grossPay,
          date: entry.date,
          status: 'paid',
          matchProof: proofFromMatch('manual'),
        });
      }
    } else {
      // Who it was for, from your past shifts, unless you said not them.
      const who = whoDeclined[idx] ? null : whoFor(entry);
      await addJob({
        name: entry.venue || 'New shift',
        client: who?.client || entry.client || entry.payrollCompany || 'Unknown',
        venue: entry.venue || '',
        date: entry.date,
        startTime: entry.startTime,
        endTime: entry.endTime,
        hoursWorked: entry.hoursWorked,
        hourlyRate: entry.hourlyRate,
        status: entry.hoursWorked ? 'completed' : 'upcoming',
        mealDuration: entry.mealDuration,
        mealOnClock: entry.mealOnClock,
        mealPenalties: entry.mealPenalties,
        minimumHours: entry.minimumHours ?? resolveEmployer(entry.client || entry.payrollCompany || '', data.employers)?.minimumCallHours,
        payrollCompany: entry.payrollCompany || who?.payrollCompany,
        notes: entry.notes || '',
        has6th7thDayRule: false,
      });
    }
    const nextAccepted = new Set(hoursAccepted).add(idx);
    setHoursAccepted(nextAccepted);
    fireCelebration();
    toast.success(matchedJob ? 'Job updated' : 'New job created');

    if (nextAccepted.size === hoursResults.length) {
      setTimeout(() => {
        setStep('input');
        setText('');
        setHoursResults([]);
        setHoursAccepted(new Set());
        setMealEdits({});
        onComplete?.();
      }, 900);
    }
  };

  const parseAs = (forceType: 'jobs' | 'hours') => handleParse(undefined, forceType);

  /**
   * Asked for again, harder. Reaching for this means the first answer was
   * wrong, which is worth recording even though nothing threw — a wrong
   * answer that looks fine is the kind that costs a shift.
   */
  const retryHarder = () => {
    if (!upLevel) return;
    void logParseFailure({
      source: 'smart-import',
      kind: 'retry',
      inputText: text,
      model: parserModel,
      effort: parserEffort,
      resultCount: jobs.length || hoursResults.length || events.length,
    });
    setParserModel(upLevel.model);
    setParserEffort(upLevel.effort);
    saveParserChoice(upLevel.model, upLevel.effort);
    handleParse({ model: upLevel.model, effort: upLevel.effort });
  };

  // Offers that are shifts already logged: the photo first, the whole offer
  // later. Saving fills those in rather than skipping them or doubling the day.
  // Only text can correct anything: it is the dispatch's own word.
  const offerMerges = useMemo(() => {
    const map = new Map<number, OfferMerge>();
    const taken = new Set<string>();
    const fullText = isDispatchText(text);
    jobs.forEach((job, i) => {
      const target = findOfferMatch(job, data.jobs, taken);
      if (!target) return;
      taken.add(target.id);
      map.set(i, mergeOffer(target, job, fullText));
    });
    return map;
  }, [jobs, data.jobs, text]);

  // Which of these are callbacks, against the rest of this paste and whatever
  // is already logged for the job: a later date on a job that started earlier.
  const callbacks = useMemo(() => {
    const offers = jobs.map((j, i) => ({ ...j, id: `offer-${i}` }) as unknown as Job);
    const everything = [...data.jobs, ...offers];
    return offers.map(o => isCallback(o, everything, data.employers));
  }, [jobs, data.jobs, data.employers]);

  const handleImport = async () => {
    if (selected.size === 0) { toast.error('Select at least one shift'); return; }
    setIsImporting(true);
    const onFile: Parameters<typeof isDuplicateJob>[1] = [...data.jobs];
    let imported = 0, merged = 0, skipped = 0, failed = 0;

    for (const [i, j] of jobs.entries()) {
      if (!selected.has(i)) continue;
      const merge = offerMerges.get(i);
      if (merge) {
        if (Object.keys(merge.updates).length === 0) { skipped++; continue; }
        try { await updateExistingJob(merge.target.id, merge.updates); merged++; }
        catch { failed++; }
        continue;
      }
      // An offer usually names an employer and no separate payroll company,
      // and in that case the employer is who pays you. Assuming it beats
      // leaving it blank, but it IS an assumption, so the shift gets flagged
      // for review rather than quietly presented as something you were told.
      const payrollAssumed = !j.payrollCompany?.trim() && !!j.client?.trim();
      // A day-rate employer's new shift starts on their day rate — but only
      // when the offer itself named no hourly rate. A rate on the offer is the
      // contract for that job and wins over any default.
      const employerRecord = resolveEmployer(j.client, data.employers);
      const startsOnDayRate = !j.hourlyRate && !j.dayRate && !!employerRecord?.defaultDayRate;
      // A shift whose day has already passed, entered with its call and wrap
      // times, is a record of work done — saving after the day is what
      // confirms hours. Left "upcoming", one half of a past split said
      // upcoming and the other said needs hours. Today's stays a plan.
      const alreadyWorked = (j.date < localToday() && !!j.startTime && !!j.endTime)
        || (!!j.hoursWorked && j.date <= localToday());
      const draft = {
        jobNumber: j.jobNumber, name: j.name, client: j.client, venue: j.venue,
        date: j.date, startTime: j.startTime, endTime: j.endTime,
        status: alreadyWorked && j.status !== 'cancelled' ? 'completed' as const : j.status,
        payrollCompany: j.payrollCompany?.trim() || j.client,
        dayRate: j.dayRate ?? (startsOnDayRate ? employerRecord?.defaultDayRate : undefined),
        dayRateHours: j.dayRate || startsOnDayRate ? employerRecord?.dayRateHours : undefined,
        role: j.role,
        local: j.local, needsReview: payrollAssumed || undefined,
        hourlyRate: j.hourlyRate, steward: j.steward, contract: j.contract?.trim() || undefined,
        parkingCost: j.parkingCost, notes: j.notes || '',
        mealDuration: j.mealDuration, mealOnClock: j.mealOnClock,
        minimumHours: j.minimumHours ?? employerRecord?.minimumCallHours, hoursWorked: j.hoursWorked,
        has6th7thDayRule: false,
      };
      if (isDuplicateJob(draft, onFile)) { skipped++; continue; }
      try { await addJob(draft); onFile.push(draft); imported++; }
      catch { failed++; }
    }

    setIsImporting(false);
    if (imported + merged === 0 && failed > 0) { toast.error('Save failed — check your connection'); return; }
    if (imported + merged > 0) fireCelebration();
    toast.success(
      [imported || !merged ? `Saved ${imported} shift${imported !== 1 ? 's' : ''}` : '', merged ? `filled in ${merged}` : ''].filter(Boolean).join(' · ') +
      (skipped ? ` · skipped ${skipped} duplicate${skipped !== 1 ? 's' : ''}` : '') +
      (failed ? ` · ${failed} failed` : '')
    );
    setText(''); setJobs([]); setSelected(new Set()); setAddedDates([]); setStep('input'); setVortexPhase('idle');
    setManual(EMPTY_MANUAL); setManualOpen(false);
    if (imported + merged > 0) onComplete?.();
  };

  const handleClear = () => {
    setText(''); setJobs([]); setSelected(new Set()); setAddedDates([]); setStep('input');
    setVortexPhase('idle'); setManualOpen(!!prefs.aiFreeMode); setManual(EMPTY_MANUAL); setExtraDates([]);
    setHoursResults([]); setHoursAccepted(new Set()); setMealEdits({}); setWhoDeclined({});
    setEvents([]); setSelectedEvents(new Set());
  };

  const readPhoto = async (picked: File) => {
    if (prefs.aiFreeMode) { toast.info('AI is off. Use Manual entry or import a spreadsheet.'); return; }
    // A PDF offer is read as a picture of its pages.
    const file = await asImage(picked);
    if (!file) { if (fileInputRef.current) fileInputRef.current.value = ''; return; }
    setIsParsing(true);
    setVortexPhase('vortex');
    setParseProgress('Reading image…');

    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = reader.result as string;
          resolve(result.split(',')[1]);
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });

      setParseProgress('Parsing with AI…');
      const mimeType = file.type || 'image/jpeg';

      // smart-import handles images too (classifies jobs/income/hours like the
      // text path), but it hasn't reliably been reachable from the browser in
      // the past (CORS preflight failures) — parse-job-image is the fallback
      // that's always worked, at the cost of only ever producing jobs.
      let result: { type?: string; incomeKind?: 'stub' | 'deposit' | null; jobs?: ParsedJob[]; hourUpdates?: SmartImportHourUpdate[]; events?: ParsedEvent[] };
      try {
        const resp = await callAPI(`${supabaseUrl}/functions/v1/smart-import`, supabaseKey, {
          imageBase64: base64, imageMimeType: mimeType,
        });
        if (!resp.ok) throw new Error('smart-import unreachable');
        result = await resp.json();
      } catch {
        const resp = await callAPI(`${supabaseUrl}/functions/v1/parse-job-image`, supabaseKey, { base64, mimeType });
        if (!resp.ok) throw new Error((await resp.json()).error || 'Failed to parse image');
        result = await resp.json();
      }

      if (result.type === 'hours') finishHoursParse(result.hourUpdates || []);
      else if (result.type === 'events') finishEventsParse(result.events || []);
      else if (result.type === 'income') {
        // A pay stub (or a check): read by the stub reader, which lists every
        // paycheck on it to confirm, saves it for the claim and shows it on
        // the calendar. The original file goes, so a PDF keeps all its pages.
        // The reader says which when it can tell (a stub has a period,
        // gross, net and deductions; money in is one amount on a date); only
        // when it can't is the question asked.
        setVortexPhase('idle');
        if (result.incomeKind === 'deposit' && onStatement) { onComplete?.(); onStatement(picked); }
        else if (result.incomeKind === 'stub' || !onStatement) {
          toast.info('Reading it as a pay stub');
          navigate('/benefits/unemployment', { state: { stubFiles: handStubFiles([picked]) } });
        } else setPayPick(picked);
      } else finishJobsParse(result.jobs || [], true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to parse image');
      setVortexPhase('idle');
    } finally {
      setIsParsing(false);
      setParseProgress('');
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handlePhotoSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    if (picked) void readPhoto(picked);
  };

  // Given something from the Calendar's catch-all box: read it once, straight
  // away, as if it had been pasted here and Parse tapped. The reader sorts it
  // into shifts, hours or plans; the review below is the same as ever.
  const seedRead = useRef(false);
  useEffect(() => {
    if (seedRead.current || prefs.aiFreeMode) return;
    if (initialPhoto) { seedRead.current = true; void readPhoto(initialPhoto); }
    else if (initialText?.trim()) { seedRead.current = true; void handleParse(); }
    // Only ever on opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const updateParsedJob = (idx: number, field: keyof ParsedJob, value: string | number | undefined) =>
    setJobs(prev => prev.map((j, i) => i === idx ? { ...j, [field]: value } : j));

  // What the selected shifts already agree on, field by field: the value when
  // they all match, null when they differ. The batch boxes used to start blank
  // no matter what, so you could not tell an empty field from a shared one, and
  // retyping a value every shift already had was the normal case.
  const sharedSelected = useMemo(() => {
    const picked = jobs.filter((_, i) => selected.has(i));
    const shared = (read: (j: ParsedJob) => string): string | null => {
      if (picked.length === 0) return '';
      const first = read(picked[0]);
      return picked.every(j => read(j) === first) ? first : null;
    };
    return {
      client: shared(j => j.client ?? ''),
      payrollCompany: shared(j => j.payrollCompany ?? ''),
      venue: shared(j => j.venue ?? ''),
      hourlyRate: shared(j => j.hourlyRate === undefined ? '' : String(j.hourlyRate)),
    };
  }, [jobs, selected]);

  const selectionKey = useMemo(() => [...selected].sort((a, b) => a - b).join(','), [selected]);
  const sharedKey = JSON.stringify(sharedSelected);
  const prevShared = useRef(sharedSelected);
  const prevSelectionKey = useRef(selectionKey);

  // Reseed the boxes whenever what the shifts share changes — not just when the
  // selection does. Editing one shift's client inside its own card changes jobs
  // but not selected, so keying this on the selection alone left the box holding
  // the old shared value, and Apply would then quietly write it back over the
  // edit. A box the user has typed into is left alone; changing the selection
  // outright discards that and starts from the new shifts.
  useEffect(() => {
    const previous = prevShared.current;
    const selectionChanged = prevSelectionKey.current !== selectionKey;
    prevShared.current = sharedSelected;
    prevSelectionKey.current = selectionKey;
    setBatchEdit(current => {
      const next = { ...current };
      for (const field of Object.keys(next) as (keyof typeof next)[]) {
        const untouched = next[field] === (previous[field] ?? '');
        if (selectionChanged || untouched) next[field] = sharedSelected[field] ?? '';
      }
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharedKey, selectionKey]);

  const batchUpdateJobs = (field: keyof ParsedJob, value: string | number | undefined) =>
    setJobs(prev => prev.map((j, i) => selected.has(i) ? { ...j, [field]: value } : j));

  // More days of the same job, tapped on a calendar before saving: the offer
  // said Sunday but there's a Saturday load-in too. Each tapped day is a copy
  // of the nearest parsed day, call times left blank (a load-in's call is
  // rarely the show's), checked to be saved with the rest.
  const toggleAddedDay = (iso: string) => {
    const at = jobs.findIndex(j => j.date === iso);
    if (at >= 0) {
      // Only a day added here comes off again; the parsed ones have their own checkbox.
      if (!addedDates.includes(iso)) return;
      setJobs(prev => prev.filter((_, i) => i !== at));
      setSelected(prev => new Set([...prev].filter(i => i !== at).map(i => (i > at ? i - 1 : i))));
      setAddedDates(prev => prev.filter(d => d !== iso));
      return;
    }
    const dated = jobs.filter(j => /^\d{4}-\d{2}-\d{2}$/.test(j.date ?? ''));
    const nearest = (dated.length ? dated : jobs).reduce((best, j) =>
      Math.abs(differenceInCalendarDays(parseISO(j.date), parseISO(iso))) < Math.abs(differenceInCalendarDays(parseISO(best.date), parseISO(iso))) ? j : best);
    if (!nearest) return;
    const { hoursWorked: _h, startTime: _s, endTime: _e, ...rest } = nearest;
    const copy: ParsedJob = { ...rest, date: iso, status: 'upcoming' };
    setSelected(prev => new Set([...prev, jobs.length]));
    setJobs(prev => [...prev, copy]);
    setAddedDates(prev => [...prev, iso]);
  };

  const removeSelectedJobs = () => {
    const gone = new Set(jobs.filter((_, i) => selected.has(i)).map(j => j.date));
    setAddedDates(prev => prev.filter(d => !gone.has(d)));
    setJobs(prev => prev.filter((_, i) => !selected.has(i)));
    setSelected(new Set());
  };

  const applyBatchEdit = () => {
    if (batchEdit.client.trim()) batchUpdateJobs('client', batchEdit.client.trim());
    if (batchEdit.payrollCompany.trim()) batchUpdateJobs('payrollCompany', batchEdit.payrollCompany.trim());
    if (batchEdit.venue.trim()) batchUpdateJobs('venue', batchEdit.venue.trim());
    if (batchEdit.hourlyRate.trim()) batchUpdateJobs('hourlyRate', parseFloat(batchEdit.hourlyRate));
    toast.success(`Updated ${selected.size} shift${selected.size !== 1 ? 's' : ''}`);
    // Left as-is rather than blanked: the boxes now hold exactly what every
    // selected shift shares, which is what they are supposed to show.
  };

  // A filled box only counts as a change when it differs from what the shifts
  // already share — otherwise prefilling would leave Apply permanently lit up
  // offering to write back values nothing would change.
  const batchEditChangesSomething = (Object.keys(batchEdit) as (keyof typeof batchEdit)[])
    .some(k => batchEdit[k].trim() !== '' && batchEdit[k].trim() !== (sharedSelected[k] ?? ''));

  const upLevel = useMemo(() => nextLevel(parserModel, parserEffort), [parserModel, parserEffort]);

  const conflictDates = useMemo(() => {
    const counts: Record<string, number> = {};
    jobs.forEach(j => { counts[j.date] = (counts[j.date] ?? 0) + 1; });
    return new Set(Object.entries(counts).filter(([, n]) => n > 1).map(([d]) => d));
  }, [jobs]);

  // Catches re-parsing the same dispatch a second time (e.g. once via paste,
  // once via photo) even when the two parses came out with different
  // completeness — flagged for review, not silently skipped, since they may
  // genuinely be a distinct callback under the same job number.
  const existingMatches = useMemo(() => {
    const map = new Map<number, Job>();
    jobs.forEach((job, i) => {
      if (offerMerges.has(i)) return;
      const match = findLikelyDuplicate(job, data.jobs);
      if (match) map.set(i, match);
    });
    return map;
  }, [jobs, data.jobs, offerMerges]);

  const hasContent = text.trim().length > 0 || step === 'review-jobs' || step === 'review-hours' || step === 'review-events';
  const manualHasContent = Object.values(manual).some(v => v.trim() !== '');

  if (payPick) {
    return (
      <div className="space-y-3 py-2" data-testid="pay-pick">
        <p className="text-sm font-semibold">That looks like pay. Which is it?</p>
        <div className="flex flex-col gap-2">
          <button type="button" data-testid="pay-pick-stub" className="pixel-button pick-on py-2.5 text-sm font-bold"
            onClick={() => { const f = payPick; setPayPick(null); onComplete?.(); navigate('/benefits/unemployment', { state: { stubFiles: handStubFiles([f]) } }); }}>
            🧾 A pay stub (pay statement)
          </button>
          <button type="button" data-testid="pay-pick-statement" className="pixel-button pick-off py-2.5 text-sm font-bold"
            onClick={() => { const f = payPick; setPayPick(null); onComplete?.(); onStatement?.(f); }}>
            🏦 Money in: a deposit or a check
          </button>
        </div>
        <p className="text-[12px] text-muted-foreground">A pay stub says what you earned: it's read for the claim and tied to its shifts. A deposit or check is the money landing: each one is matched to the shift it paid.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 pb-8">
      <Burst />

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,application/pdf,.pdf"
        className="hidden"
        onChange={handlePhotoSelect}
      />

      <div className="relative rounded-lg overflow-hidden" style={{ minHeight: 220 }}>
        <div className="absolute inset-0 rounded-lg overflow-hidden">
          <VortexCanvas phase={vortexPhase} className="w-full h-full" />
        </div>
        <div className="relative z-10 p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h1 className="text-xs text-mono uppercase tracking-widest text-foreground/75 font-medium">
              Job Log
            </h1>
            {(hasContent || manualHasContent || manualOpen) && (
              <button onClick={handleClear} className="text-muted-foreground hover:text-foreground/70 transition-colors p-1" aria-label="Clear">
                <X size={14} />
              </button>
            )}
          </div>

          {/* Manual entry — collapsed fallback, not the primary path */}
          {manualOpen && step === 'input' && (
            <div className="flex flex-col gap-3 py-2">
              {/* With AI off the paste box can't read anything, so no way back to it. */}
              {!prefs.aiFreeMode && (
                <button
                  type="button"
                  onClick={() => setManualOpen(false)}
                  className="self-start text-[11px] text-muted-foreground hover:text-foreground/70 transition-colors"
                >
                  ← Back to paste
                </button>
              )}

              {/* Employer — full width, up top */}
              <div className="flex flex-col gap-1">
               <label className="neon-label text-[hsl(var(--sc-label))]">Employer</label>
                <EmployerCombobox
                  value={manual.client}
                  onChange={v => handleManualChange('client', v)}
                  onSelectEmployer={emp => {
                    if (!manual.hourlyRate && emp.defaultHourlyRate) handleManualChange('hourlyRate', emp.defaultHourlyRate.toString());
                    if (!manual.payrollCompany && emp.payrollCompany) handleManualChange('payrollCompany', emp.payrollCompany);
                  }}
                  placeholder="e.g. Fillmore Philadelphia"
                />
              </div>

              {/* The same employer as in Settings: its details, its roles, one Edit away. */}
              <ManualEmployerPanel
                name={manual.client}
                role={manual.position}
                prefill={{ defaultHourlyRate: manual.hourlyRate, payrollCompany: manual.payrollCompany }}
                onPickRole={pickManualRole}
              />

              {/* Calendar + right-column fields side by side on desktop */}
              <div className="flex flex-col sm:flex-row gap-3">

                {/* Left — calendar */}
                <div className="flex flex-col gap-1 flex-shrink-0">
                  <label className="neon-label text-[hsl(var(--sc-label))]">
                    Days <span className="text-lime-400">*</span> <span className="normal-case tracking-normal">— tap one or more</span>
                  </label>
                  <div
                    className="rounded-md overflow-hidden border border-border bg-background/40"
                    {...swipe}
                  >
                    <Calendar
                      mode="multiple"
                      month={calendarMonth}
                      onMonthChange={setCalendarMonth}
                      selected={pickedDays.map(d => new Date(d + 'T12:00:00'))}
                      onSelect={pickDays}
                      classNames={{
                        cell: "h-9 w-9 text-center text-sm p-0 relative focus-within:relative focus-within:z-20",
                      }}
                      className="text-foreground/80 [&_button]:text-foreground/70 [&_button:hover]:bg-foreground/10 [&_button[aria-selected]]:!bg-transparent [&_button[aria-selected]]:text-white [&_button[aria-selected]]:outline [&_button[aria-selected]]:outline-[3px] [&_button[aria-selected]]:outline-yellow-300 [&_button[aria-selected]]:-outline-offset-2 [&_button[aria-selected]]:!rounded-full [&_button[aria-selected]:hover]:!bg-transparent [&_button[data-today]]:!bg-blue-500 [&_button[data-today]]:!text-white [&_button[data-today][aria-selected]]:!bg-transparent [&_button[data-today][aria-selected]]:outline-yellow-300"
                    />
                  </div>
                  {pickedDays.length > 1 && (
                    <p className="max-w-[17rem] text-[10px] text-muted-foreground">
                      {pickedDays.length} days, same details on each: {pickedDays.map(d => format(new Date(d + 'T12:00:00'), 'MMM d')).join(', ')}
                    </p>
                  )}
                </div>

                {/* Right — fields stacked */}
                <div className="flex flex-col gap-2 flex-1 sm:pt-6">
                  <div className="flex flex-col gap-1">
                    <label className="neon-label text-[hsl(var(--sc-label))]">Call time <span className="inline-block w-1.5 h-1.5 rounded-full bg-lime-400 mb-0.5 ml-0.5" /></label>
                    <Input
                      value={manual.startTime}
                      onChange={e => handleManualChange('startTime', e.target.value)}
                      placeholder="4:00 PM"
                      className="h-9 text-xs font-mono bg-background/40 border-border text-foreground/80 placeholder:text-muted-foreground/60 focus:border-primary/40"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="neon-label text-[hsl(var(--sc-label))]">Rate ($/hr) <span className="inline-block w-1.5 h-1.5 rounded-full bg-lime-400 mb-0.5 ml-0.5" /></label>
                    <Input
                      type="number"
                      step="0.01"
                      value={manual.hourlyRate}
                      onChange={e => handleManualChange('hourlyRate', e.target.value)}
                      placeholder="0.00"
                      className="h-9 text-xs font-mono bg-background/40 border-border text-foreground/80 placeholder:text-muted-foreground/60 focus:border-primary/40"
                    />
                    {manual.dayRate && <p className="text-[10px] text-mono text-muted-foreground">${manual.dayRate} a day for this role</p>}
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="neon-label text-[hsl(var(--sc-label))]">Role</label>
                    <Input
                      value={manual.position}
                      onChange={e => handleManualChange('position', e.target.value)}
                      placeholder="e.g. A1, Followspot"
                      className="h-9 text-xs font-mono bg-background/40 border-border text-foreground/80 placeholder:text-muted-foreground/60 focus:border-primary/40"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="neon-label text-[hsl(var(--sc-label))]">Event name</label>
                    <Input
                      value={manual.name}
                      onChange={e => handleManualChange('name', e.target.value)}
                      placeholder="e.g. Olivia Rodrigo"
                      className="h-9 text-xs font-mono bg-background/40 border-border text-foreground/80 placeholder:text-muted-foreground/60 focus:border-primary/40"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="neon-label text-[hsl(var(--sc-label))]">Venue</label>
                    <Input
                      value={manual.venue}
                      onChange={e => handleManualChange('venue', e.target.value)}
                      placeholder="e.g. The Met"
                      className="h-9 text-xs font-mono bg-background/40 border-border text-foreground/80 placeholder:text-muted-foreground/60 focus:border-primary/40"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="neon-label text-[hsl(var(--sc-label))]">Payroll co.</label>
                    <Input
                      value={manual.payrollCompany}
                      onChange={e => handleManualChange('payrollCompany', e.target.value)}
                      placeholder="e.g. AVTS"
                      className="h-9 text-xs font-mono bg-background/40 border-border text-foreground/80 placeholder:text-muted-foreground/60 focus:border-primary/40"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="neon-label text-[hsl(var(--sc-label))]">Contract</label>
                    <Input
                      value={manual.contract}
                      onChange={e => handleManualChange('contract', e.target.value)}
                      list="manual-contracts"
                      placeholder="As the dispatch names it"
                      className="h-9 text-xs font-mono bg-background/40 border-border text-foreground/80 placeholder:text-muted-foreground/60 focus:border-primary/40"
                    />
                    <datalist id="manual-contracts">{contractsWorked(data.jobs).map(c => <option key={c.name} value={c.name} />)}</datalist>
                  </div>
                </div>
              </div>

              <Button
                onClick={handleManualSubmit}
                disabled={pickedDays.length === 0}
                size="sm"
                className="w-full gap-1.5 bg-primary hover:bg-primary/90 text-primary-foreground border-0 font-medium mt-1"
              >
                <Check size={13} /> Add shift{pickedDays.length > 1 ? 's' : ''}
              </Button>
            </div>
          )}

          {/* Paste-or-photo intake. Offers and schedules by default; "Add hours"
              below says the text is about work already done, which is the one
              call the classifier is not reliable on. */}
          {!manualOpen && (
            <>
              <textarea
                ref={textareaRef}
                value={text}
                onChange={handleTextChange}
                disabled={isParsing}
                rows={6}
                placeholder={
                  step !== 'input'
                    ? 'Paste more to add it…'
                    : 'Paste a dispatch offer, a schedule, or any text about upcoming work…'
                }
                className={cn(
                  'w-full bg-background/40 backdrop-blur-sm border border-border rounded-md',
                  'px-3 py-2.5 text-xs text-mono text-foreground/80 placeholder:text-muted-foreground/60',
                  'focus:outline-none focus:border-primary/40 focus:bg-background/50',
                  'resize-none transition-colors leading-relaxed',
                  isParsing && 'opacity-50 cursor-not-allowed',
                )}
                aria-label="Paste a dispatch offer or schedule"
              />
              <div className="flex items-center gap-2 flex-wrap">
                {!prefs.aiFreeMode && <Button
                  onClick={() => handleParse(undefined, startAs)}
                  disabled={isParsing || !text.trim()}
                  size="sm"
                  className="gap-1.5 bg-primary hover:bg-primary/90 text-primary-foreground border-0 font-medium"
                >
                  {isParsing ? <><Loader2 size={13} className="animate-spin" />{parseProgress || 'Parsing…'}</> : <><Upload size={13} />Parse</>}
                </Button>}
                {/* Telling it beats guessing. A future offer written casually
                    reads a lot like a note about hours already worked, and that
                    is the one call the classifier gets wrong often enough to
                    matter — while the person pasting always knows which it is. */}
                {!prefs.aiFreeMode && <Button
                  onClick={() => parseAs('hours')}
                  disabled={isParsing || !text.trim()}
                  size="sm"
                  variant="outline"
                  className="gap-1.5 bg-background/40 border-border text-foreground/80 hover:bg-background/60 hover:text-foreground"
                  title="A note about hours already worked, not an offer"
                >
                  <Clock size={13} /> Add hours
                </Button>}
                {!prefs.aiFreeMode && <Button
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isParsing}
                  size="sm"
                  variant="outline"
                  className="gap-1.5 bg-background/40 border-border text-foreground/80 hover:bg-background/60 hover:text-white"
                >
                  <Camera size={13} /> Photo
                </Button>}
                {step === 'input' && (
                  <Button
                    onClick={() => setManualOpen(true)}
                    size="sm"
                    variant="outline"
                    className="gap-1.5 bg-secondary border-border text-muted-foreground hover:bg-secondary/70 hover:text-foreground"
                  >
                    <PenLine size={13} /> Manual
                  </Button>
                )}
                {step === 'review-jobs' && (
                  <span className="text-[11px] text-muted-foreground text-mono ml-auto">
                    {jobs.length} shift{jobs.length !== 1 ? 's' : ''} ready
                  </span>
                )}
                {step === 'review-hours' && (
                  <span className="text-[11px] text-muted-foreground text-mono ml-auto">
                    {hoursResults.length - hoursAccepted.size} of {hoursResults.length} left
                  </span>
                )}
                {step === 'review-events' && (
                  <span className="text-[11px] text-muted-foreground text-mono ml-auto">
                    {events.length} event{events.length !== 1 ? 's' : ''} ready
                  </span>
                )}
              </div>

              {/* Which model reads the offer. Only the models that can actually
                  return a strict tool call are listed — most of the ~130 the
                  API exposes are speech or image models. */}
              {/* No model picker. Choosing one was a question about machinery
                  that nobody pasting a dispatch offer should have to answer —
                  what matters is whether the result is right, and if it is not,
                  trying harder. Every retry is recorded so the prompt or a
                  fixture can be fixed rather than the failure just retried
                  away. */}
              {!prefs.aiFreeMode && hasParsed && text.trim() && !isParsing && (
                <div className="flex items-center gap-2 flex-wrap">
                  {upLevel ? (
                    <button
                      onClick={() => retryHarder()}
                      className="flex items-center gap-1 rounded-md border border-accent/40 bg-accent/10 hover:bg-accent/20 text-accent px-2 py-1 text-[10px] font-medium text-mono transition-colors"
                    >
                      <ChevronsUp size={12} /> Not right? Try a smarter model
                    </button>
                  ) : (
                    <span className="text-[10px] text-muted-foreground text-mono">
                      Already on the smartest model — logged so it can be looked at
                    </span>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {step === 'review-jobs' && jobs.length > 0 && (
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs text-mono uppercase tracking-wider text-muted-foreground">Review shifts</h2>
            <button
              onClick={() => setSelected(selected.size === jobs.length ? new Set() : new Set(jobs.map((_, i) => i)))}
              className="text-[11px] text-muted-foreground hover:text-foreground transition-colors"
            >
              {selected.size === jobs.length ? 'Deselect all' : 'Select all'}
            </button>
          </div>

          <div className="flex flex-col gap-2">
            {jobs.map((job, i) => (
              <ShiftCard
                key={i}
                job={job}
                index={i}
                selected={selected.has(i)}
                conflict={conflictDates.has(job.date)}
                existingMatch={existingMatches.get(i)}
                merge={offerMerges.get(i)}
                callback={callbacks[i]}
                onToggle={() => setSelected(prev => { const next = new Set(prev); next.has(i) ? next.delete(i) : next.add(i); return next; })}
                onChange={(field, value) => updateParsedJob(i, field, value)}
              />
            ))}
          </div>

          {/* More days of this job, right here before saving: the week before the
              first day and a few after, tapped on and off. */}
          <div className="rounded-md border border-border overflow-hidden" data-testid="review-add-days">
            <button type="button" onClick={() => setAddDaysOpen(o => !o)} aria-expanded={addDaysOpen}
              className="w-full flex items-center gap-2 px-3 py-2.5 text-left hover:bg-secondary/30 transition-colors">
              <Plus size={14} className="text-muted-foreground shrink-0" />
              <span className="text-xs font-medium flex-1">Add more days to this job</span>
              <ChevronDown size={14} className={cn('text-muted-foreground transition-transform', addDaysOpen && 'rotate-180')} />
            </button>
            {addDaysOpen && (() => {
              const dated = jobs.map(j => parseISO(j.date ?? '')).filter(isValid).sort((a, b) => a.getTime() - b.getTime());
              const from = startOfWeek(addDays(dated[0] ?? new Date(), -7));
              const days = Array.from({ length: (addDaysWeeks + 1) * 7 }, (_, i) => addDays(from, i));
              const listed = new Set(jobs.map(j => j.date));
              return (
                <div className="border-t border-border p-3 space-y-2">
                  <p className="text-[10px] text-muted-foreground">Same job, employer, venue and rate. Tap a day to add it; call times are left for you to fill in.</p>
                  <div className="grid grid-cols-7 gap-1" data-testid="review-add-days-grid">
                    {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
                      <span key={i} className="text-center text-[9px] text-mono text-muted-foreground">{d}</span>
                    ))}
                    {days.map((d, i) => {
                      const iso = format(d, 'yyyy-MM-dd');
                      const added = addedDates.includes(iso);
                      const parsed = listed.has(iso) && !added;
                      return (
                        <button key={iso} type="button" disabled={parsed} aria-pressed={added}
                          aria-label={`${format(d, 'EEE, MMM d')}${parsed ? ', from the offer' : added ? ', added' : ''}`}
                          onClick={() => toggleAddedDay(iso)}
                          className={cn('flex h-10 flex-col items-center justify-center rounded-md border text-mono text-xs leading-none transition-colors',
                            added ? 'border-primary bg-primary font-bold text-primary-foreground'
                              : parsed ? 'border-primary/70 text-primary'
                              : 'border-border bg-secondary/20 text-foreground hover:border-primary/40')}>
                          {(i === 0 || d.getDate() === 1) && <span className="text-[8px] uppercase">{format(d, 'MMM')}</span>}
                          <span>{d.getDate()}</span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                    <span>Outlined: from the offer · filled: added</span>
                    <button type="button" onClick={() => setAddDaysWeeks(w => w + 2)} className="flex items-center gap-1 text-[11px] text-primary hover:underline">
                      <Plus size={11} /> 2 more weeks
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>

          {selected.size >= 2 && (
            <div className="rounded-md border border-primary/30 bg-primary/5">
              <button
                type="button"
                onClick={() => setBatchOpen(o => !o)}
                className="w-full flex items-center justify-between p-3 text-left"
              >
                <span className="text-[11px] text-mono uppercase tracking-wider text-primary">
                  Batch edit {selected.size} selected
                </span>
                {batchOpen
                  ? <ChevronDown size={14} className="text-primary shrink-0" />
                  : <ChevronRight size={14} className="text-primary shrink-0" />}
              </button>
              {batchOpen && (
                <div className="px-3 pb-3 flex flex-col gap-2">
                  {/* Every box keeps a label of its own. The category used to live in
                      the placeholder, so showing "varies" there left no way to tell
                      which box was which. */}
                  <div className="grid grid-cols-2 gap-2">
                    <div className="flex flex-col gap-1 min-w-0">
                      <label className="neon-label text-[hsl(var(--sc-label))]">Employer</label>
                      <EmployerCombobox
                        value={batchEdit.client}
                        onChange={v => setBatchEdit(b => ({ ...b, client: v }))}
                        onSelectEmployer={emp => {
                          // Prefilling used to defeat this: the defaults only applied to an
                          // empty box, so picking an employer kept the previous batch's rate.
                          const untouched = (field: 'hourlyRate' | 'payrollCompany') =>
                            !batchEdit[field] || batchEdit[field] === (sharedSelected[field] ?? '');
                          if (emp.defaultHourlyRate && untouched('hourlyRate')) setBatchEdit(b => ({ ...b, hourlyRate: emp.defaultHourlyRate!.toString() }));
                          if (emp.payrollCompany && untouched('payrollCompany')) setBatchEdit(b => ({ ...b, payrollCompany: emp.payrollCompany! }));
                        }}
                        placeholder={sharedSelected.client === null ? 'varies' : ''}
                        className={BATCH_FIELD_COMBO}
                      />
                    </div>
                    <div className="flex flex-col gap-1 min-w-0">
                      <label className="neon-label text-[hsl(var(--sc-label))]">Payroll co.</label>
                      <Input
                        placeholder={sharedSelected.payrollCompany === null ? 'varies' : ''}
                        value={batchEdit.payrollCompany}
                        onChange={e => setBatchEdit(b => ({ ...b, payrollCompany: e.target.value }))}
                        className={cn('h-8', BATCH_FIELD)}
                      />
                    </div>
                    <div className="flex flex-col gap-1 min-w-0">
                      <label className="neon-label text-[hsl(var(--sc-label))]">Venue</label>
                      <Input
                        placeholder={sharedSelected.venue === null ? 'varies' : ''}
                        value={batchEdit.venue}
                        onChange={e => setBatchEdit(b => ({ ...b, venue: e.target.value }))}
                        className={cn('h-8', BATCH_FIELD)}
                      />
                    </div>
                    <div className="flex flex-col gap-1 min-w-0">
                      <label className="neon-label text-[hsl(var(--sc-label))]">Rate ($/hr)</label>
                      <Input
                        type="number"
                        step="0.01"
                        placeholder={sharedSelected.hourlyRate === null ? 'varies' : ''}
                        value={batchEdit.hourlyRate}
                        onChange={e => setBatchEdit(b => ({ ...b, hourlyRate: e.target.value }))}
                        className={cn('h-8 font-mono', BATCH_FIELD)}
                      />
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={applyBatchEdit}
                    disabled={!batchEditChangesSomething}
                  >
                    Apply to {selected.size} shift{selected.size !== 1 ? 's' : ''}
                  </Button>
                  <button
                    onClick={removeSelectedJobs}
                    className="text-[11px] text-destructive hover:underline flex items-center gap-1 self-start"
                  >
                    <Trash2 size={12} /> Remove selected
                  </button>
                </div>
              )}
            </div>
          )}
          <Button onClick={handleImport} disabled={isImporting || selected.size === 0} className="w-full gap-1.5">
            {isImporting
              ? <><Loader2 size={14} className="animate-spin" />Saving…</>
              : <><Check size={14} />Save {selected.size} shift{selected.size !== 1 ? 's' : ''}</>}
          </Button>
        </div>
      )}

      {step === 'review-hours' && hoursResults.length > 0 && (
        <div className="flex flex-col gap-3">
          <h2 className="text-xs text-mono uppercase tracking-wider text-muted-foreground">Match hours to shifts</h2>
          {hoursResults.map((result, idx) => {
            const accepted = hoursAccepted.has(idx);
            if (accepted) return null;
            return (
              <div key={idx} className="rounded-md border border-border bg-card p-3 space-y-2 transition-colors">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-xs font-mono text-muted-foreground shrink-0">
                      {format(new Date(result.entry.date + 'T12:00:00'), 'MMM d')}
                    </span>
                    {result.entry.venue && <span className="text-xs font-medium truncate">{result.entry.venue}</span>}
                  </div>
                  {confidenceBadge(result.confidence)}
                </div>

                {(result.entry.startTime || result.entry.hoursWorked) && (
                  <p className="text-[11px] text-mono text-muted-foreground">
                    {result.entry.startTime && `${result.entry.startTime}${result.entry.endTime ? ` – ${result.entry.endTime}` : ''} · `}
                    {result.entry.hoursWorked ? `${result.entry.hoursWorked}h` : ''}
                    {result.entry.hourlyRate ? ` · $${result.entry.hourlyRate}/hr` : ''}
                  </p>
                )}
                {result.entry.notes && !result.entry.startTime && (
                  <p className="text-[11px] text-muted-foreground italic">{result.entry.notes}</p>
                )}

                {/* A new shift: who it was for, matched against everyone you've worked for. */}
                {!result.matchedJob && (() => {
                  const who = whoFor(result.entry);
                  if (!who) return null;
                  const using = !whoDeclined[idx];
                  const direct = !who.payrollCompany || who.payrollCompany.toLowerCase() === who.client.toLowerCase();
                  return (
                    <div className={cn('rounded-md border px-2.5 py-2 space-y-1', using ? 'border-[hsl(152_86%_56%/0.5)] bg-[hsl(152_86%_56%/0.08)]' : 'border-border')} data-testid="who-suggest">
                      <p className="neon-label text-[hsl(var(--sc-label))]">{using ? 'Employer · from your past shifts' : 'Was it them?'}</p>
                      <p className={cn('text-xs font-bold', !using && 'text-muted-foreground line-through')}>{who.client}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {who.payrollCompany ? (direct ? 'Paid by them directly' : `Paid through ${who.payrollCompany}`) : 'No payroll company on file'}
                        {who.lastDate ? ` · last worked ${format(new Date(who.lastDate + 'T12:00:00'), 'MMM d')}` : ''}
                      </p>
                      <button type="button" onClick={() => setWhoDeclined(prev => ({ ...prev, [idx]: using }))} data-testid="who-toggle"
                        className="text-[11px] font-bold text-[hsl(var(--sc-head))] active:opacity-70">
                        {using ? 'Not them' : 'Use them'}
                      </button>
                    </div>
                  );
                })()}

                {result.matchedJob && (
                  <div className="rounded-lg bg-secondary/30 px-2.5 py-1.5 text-[11px]">
                    <p className="font-medium">{result.matchedJob.name}</p>
                    <p className="text-muted-foreground">{result.matchedJob.client}{result.matchedJob.venue ? ` · ${result.matchedJob.venue}` : ''}</p>
                  </div>
                )}

                {result.conflicts.length > 0 && (
                  <div className="space-y-0.5">
                    {result.conflicts.map((c, ci) => (
                      <p key={ci} className="text-[10px] text-warning flex items-center gap-1">
                        <AlertTriangle size={10} /> {c}
                      </p>
                    ))}
                  </div>
                )}

                {/* The meal, every row: none, a length on or off the clock, and MPs. Saved with the hours. */}
                {(() => {
                  const meal = reviewedMeal(result.entry, mealEdits[idx]);
                  const rate = result.entry.hourlyRate || result.matchedJob?.hourlyRate || 0;
                  return (
                    <div className={cn('rounded-md border p-2.5 space-y-2', meal.needsLength ? 'border-warning/40 bg-warning/5' : 'border-border')} data-testid="hours-meal">
                      {result.entry.mealDurationUnknown ? (
                        <p className="text-[11px] flex items-start gap-1.5">
                          <AlertTriangle size={11} className="text-warning shrink-0 mt-0.5" />
                          <span>The note says a walk away but not how long. Off the clock it comes off your pay, so it is not guessed. How long was it?</span>
                        </p>
                      ) : (
                        <p className="text-[11px] text-muted-foreground">Meal</p>
                      )}
                      <MealChoice withNone duration={meal.duration} onClock={meal.onClock}
                        onDuration={value => editMeal(idx, { duration: value })} onOnClock={value => editMeal(idx, { onClock: value })} />
                      <MealPenaltyCounter count={meal.penalties} rate={rate} onChange={n => editMeal(idx, { penalties: n })} />
                    </div>
                  );
                })()}

                <button
                  disabled={reviewedMeal(result.entry, mealEdits[idx]).needsLength}
                  onClick={() => handleApplyHours(result, idx)}
                  className={cn(
                    "w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-body transition-colors",
                    reviewedMeal(result.entry, mealEdits[idx]).needsLength && "opacity-40 cursor-not-allowed",
                    result.matchedJob
                      ? "bg-primary/10 text-primary border border-primary/20 hover:bg-primary/20"
                      : "bg-accent/10 text-accent border border-accent/20 hover:bg-accent/20"
                  )}
                >
                  {result.matchedJob ? <><Check size={12} /> Apply to shift</> : <><Plus size={12} /> Create new shift</>}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {step === 'review-events' && events.length > 0 && (
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs text-mono uppercase tracking-wider text-muted-foreground">Review plans</h2>
            <button
              onClick={() => setSelectedEvents(selectedEvents.size === events.length ? new Set() : new Set(events.map((_, i) => i)))}
              className="text-[11px] text-muted-foreground hover:text-foreground transition-colors"
            >
              {selectedEvents.size === events.length ? 'Deselect all' : 'Select all'}
            </button>
          </div>
          {/* A weekly schedule repeats: pick how long. */}
          {eventWeekly.some(Boolean) && (
            <div className="rounded-xl border-2 border-[hsl(var(--sc-head)/0.5)] bg-[hsl(var(--sc-head)/0.06)] p-3" data-testid="repeat-until">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[hsl(var(--sc-head))]">🔁 Repeats every week until</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {repeatChoices().map(c => (
                  <button key={c.id} type="button" onClick={() => setRepeatUntil(c.until)} aria-pressed={repeatUntil === c.until}
                    data-testid={`repeat-${c.id}`}
                    className={cn('rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors',
                      repeatUntil === c.until
                        ? 'border-dot-upcoming bg-dot-upcoming/20 text-foreground shadow-[0_0_10px_hsl(var(--dot-upcoming)/0.5)] before:mr-1 before:content-["✓"] before:text-dot-upcoming'
                        : 'border-border text-muted-foreground hover:text-foreground')}>
                    {c.label}
                  </button>
                ))}
              </div>
              <label className="mt-2 flex items-center gap-2 text-[11px] text-muted-foreground">
                or the day:
                <input type="date" value={repeatUntil} min={events[0]?.date}
                  onChange={e => { if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) setRepeatUntil(e.target.value); }}
                  className="rounded-md border border-border bg-transparent px-2 py-1 text-base md:text-xs text-foreground" data-testid="repeat-date" />
              </label>
            </div>
          )}
          <div className="flex flex-col gap-2">
            {events.map((ev, i) => {
              const isSelected = selectedEvents.has(i);
              const day = new Date(ev.date + 'T12:00:00');
              const dayOk = !Number.isNaN(day.getTime());
              const times = eventWeekly[i] ? repeatDates(ev.date, repeatUntil).length : 1;
              return (
                <div
                  key={i}
                  className={cn(
                    'rounded-md border transition-colors overflow-hidden p-3',
                    isSelected ? 'border-info/40 bg-info/5' : 'border-border bg-card opacity-50'
                  )}
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => setSelectedEvents(prev => { const next = new Set(prev); next.has(i) ? next.delete(i) : next.add(i); return next; })}
                      className="rounded border-border shrink-0"
                      aria-label={`Select event on ${ev.date}`}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium truncate">{ev.title}</p>
                      <p className="text-xs text-muted-foreground truncate">
                        {eventWeekly[i] && dayOk
                          ? `Every ${format(day, 'EEE')} from ${format(day, 'MMM d')} · ${times} time${times === 1 ? '' : 's'}`
                          : dayOk ? format(day, 'EEE, MMM d') : ev.date}
                        {ev.startTime ? ` · ${ev.startTime}${ev.endTime ? ` – ${ev.endTime}` : ''}` : ''}
                        {ev.location ? ` · ${ev.location}` : ''}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <Button onClick={handleImportEvents} disabled={isImportingEvents || eventsToSave.length === 0} className="w-full gap-1.5">
            {isImportingEvents
              ? <><Loader2 size={14} className="animate-spin" />Saving…</>
              : <><Check size={14} />Save {eventsToSave.length} event{eventsToSave.length !== 1 ? 's' : ''}</>}
          </Button>
        </div>
      )}

      {data.jobs.length === 0 && step === 'input' && (
        <p className="text-center text-sm text-muted-foreground py-8">
          Paste a dispatch offer above to add your first shift.
        </p>
      )}
    </div>
  );
}
