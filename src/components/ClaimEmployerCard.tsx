import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { addDays, format, parseISO } from 'date-fns';
import { ChevronDown, ChevronRight, Copy, Link2, Pencil, Plus, Trash2, Unlink } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import DateWheels from '@/components/DateWheels';
import ClaimStubForm, { stubDraftOf } from '@/components/ClaimStubForm';
import ShiftGrossEditor from '@/components/ShiftGrossEditor';
import { periodText } from '@/lib/stubPeriod';
import type { Job } from '@/lib/store';
import { useData } from '@/lib/DataContext';
import { useUserPrefs } from '@/lib/UserPrefsContext';
import { useRemoveClaimStub } from '@/lib/useRemoveClaimStub';
import { localToday } from '@/lib/today';
import { roundHours } from '@/lib/hoursFormat';
import { compareCalls, netHoursWorked } from '@/lib/payCalc';
import { splitShifts } from '@/lib/projectGrouping';
import {
  claimDay, claimEmployerKey, claimMoney, claimNameOf, claimWithoutEmployer, cleanPayrollNames, howLongText, weeklyHours, isClaimDay, isUnclearEmployer, payDatesText, payGroupLabel,
  renameClaimEmployer, shortDays, suggestEmployer, weekEndingFor, workWeeksText,
  type ClaimEmployer, type ClaimEmployerInfo, type ClaimLine, type ClaimStub, type ClaimUnsplit, type PayLine, type WeekEnd,
} from '@/lib/unemployment';
import { openDayAndReturn, openShiftAndReturn } from '@/lib/returnSpot';
import { cn } from '@/lib/utils';

const LABEL = 'neon-label text-[hsl(var(--sc-label))]';
const TAG = 'shrink-0 border px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider';

/** One week of work for one employer: its hours and gross, and whether a pay stub gave them. */
export interface EmployerWeek {
  weekEnding: string;
  hours: number;
  gross: number;
  fromStub: boolean;
  /** A pay stub covering its shifts says this, not counted (see ClaimLine.stubSays). */
  stubSays?: number;
  /** The pay stubs behind it: each one's pencil is on the week. */
  stubIds?: string[];
  /** Its money by the day it was paid (see ClaimLine.byPayDate). */
  byPayDate?: ClaimLine['byPayDate'];
  /** Two checks or stubs in the week: each one's amount, to see what was added (see lineParts). */
  parts?: { label: string; gross: number }[];
  /** The calendar shifts counted in it: each one's gross to type, or to take off the claim. */
  shiftIds?: string[];
}

/** One employer's money in a pay week or on a pay date: the group's key ('' for none yet), and the line. */
export type EmployerPayRow = PayLine & { key: string };

/**
 * One employer on the claim. Its pencil opens what the claim form needs
 * that the shifts don't say, right on the box: the name the state knows it
 * by, address, phone, a note, and the first and last day you worked for them
 * when that's outside the dates picked. An employer the app couldn't name
 * ("Unknown") shows its shifts as they were saved, with a guess from what's
 * written on them, and a box to say who it was for: that puts the shifts
 * themselves right.
 *
 * Tap the box (its name or its figures) to see its weeks: each week you
 * worked for them, with the hours and gross, ready to copy.
 *
 * Its Pay stub button opens the pay stub form right on the box, with this
 * employer picked in its list (another can be picked) and the week of its
 * last day to start from, or a photo or PDF of the stub to read.
 *
 * Edit changes what's on the box: its pay stubs, each one's figures and pay
 * period, and the details the claim form asks for. The arrow folds all of it
 * away, a form included, and opens it again.
 */
export default function ClaimEmployerCard({ employer: e, colour, longest, shifts, weeks, knownEmployers, onCopy, unsplit = [], stubs = [], onPhotos, linkChoices = [], weekEnd = 6, focus = 0, startOpen = false, stubFits = [], onStub, onLeaveOff, sameName = [], probablySame = [], claimShiftIds = [], payBy = null, payRows = [] }: {
  /**
   * Its rows by when the money was paid, by pay week or by pay date, in
   * place of its work weeks (owner, 2026-12-05). Null: by work week.
   */
  payBy?: 'payWeek' | 'payDate' | null;
  payRows?: EmployerPayRow[];
  /**
   * Its shifts on the claim, under any name linked to it: left off the claim
   * when it's deleted. Never deleted from the calendar.
   */
  claimShiftIds?: string[];
  /** Its pay stubs on the claim: each one changed right on the box. */
  stubs?: ClaimStub[];
  /** Photos or PDFs of a new stub, picked on the box: read by the Pay stubs reader. */
  onPhotos?: (files: File[]) => void;
  /**
   * Other employers on the claim showing the same name as this one (a name
   * on the claim typed the same as another's): two boxes the state would
   * read as one. Said on the box, with a link to make them one; nothing is
   * joined by itself, since they may be different companies.
   */
  sameName?: string[];
  /**
   * Other employers on the claim it's probably the same as: their name with
   * only "AV", "Productions" and the like added (see probablySameEmployer).
   * Offered as a link into theirs, never made by itself.
   */
  probablySame?: string[];
  /** A week's Stub tag, tapped: the pay stubs behind it, with their photos. */
  onStub?: (weekEnding: string) => void;
  /** A shift's estimate taken off the claim from its week (owner, 2026-12-06: "deleteable individually from the unemployment summary cards"). */
  onLeaveOff?: (job: Job) => void;
  /** Its pay stubs standing in for more days than their hours cover, with the days each fits. */
  stubFits?: { stub: ClaimStub; fits: string[]; days: number }[];
  /** Open from the start: coming back from one of its shifts. */
  startOpen?: boolean;
  /** Goes up when the employer is picked in the page's box: the box opens and comes into view. */
  focus?: number;
  employer: ClaimEmployer;
  colour: string;
  /** Its badge, when it's the one worked for longest. */
  longest?: 'stretch' | 'days';
  /** Its shifts in the dates picked, to show when the app couldn't name it. */
  shifts: Job[];
  knownEmployers: string[];
  onCopy: (amount: number) => void;
  /** Its weeks with work, most recent first. */
  weeks: EmployerWeek[];
  /** Its bulk stubs not averaged over weeks: in no week. */
  unsplit?: ClaimUnsplit[];
  /** The employers it can be linked to: the same one under another name. */
  linkChoices?: string[];
  /** The claim's week end: a new pay stub starts on the week of its last day. */
  weekEnd?: WeekEnd;
}) {
  const [open, setOpen] = useState(startOpen);
  // Average hours a week, from its work weeks (pay weeks don't say when it was worked).
  const perWeek = weeklyHours(weeks);
  const { updateJob } = useData();
  const { prefs, setClaimEmployers, setClaimStubs, setClaimPrefs } = useUserPrefs();
  const { data: ledger } = useData();
  const dayList = (ids: string[]) => [...new Set(ids.map(id => ledger.jobs.find(j => j.id === id)?.date).filter((d): d is string => !!d))]
    .sort().map(d => claimDay(d, false)).join(', ');
  /** Keep a stub to the days its hours fit: the rest count from the calendar. */
  const keepStubTo = (stub: ClaimStub, ids: string[]) => {
    const before = prefs.claimStubs;
    setClaimStubs(before.map(x => (x.id === stub.id ? { ...x, shiftIds: ids } : x)));
    toast.success(`${stub.employer}: the stub pays ${dayList(ids)} only`, { duration: 8000, action: { label: 'Undo', onClick: () => setClaimStubs(before) } });
  };
  const key = claimEmployerKey(e.name);
  const [draft, setDraft] = useState<ClaimEmployerInfo | null>(null);
  /** The payroll names being typed, one a line: split when saved, so a line can be started. */
  const [payrollText, setPayrollText] = useState('');
  const [who, setWho] = useState('');
  /** Picking the employer this one is the same as. */
  const [linking, setLinking] = useState(false);
  const [linkTarget, setLinkTarget] = useState('');
  /** A pay stub being added on the box. */
  const [addingStub, setAddingStub] = useState(false);
  /** One of its pay stubs being changed, right where it's listed. */
  const [editingStub, setEditingStub] = useState<string | null>(null);
  // The week whose shifts are open to change: their gross, or an estimate taken off.
  const [grossWeek, setGrossWeek] = useState<string | null>(null);
  /** Asking before it's deleted from the claim. */
  const [deleting, setDeleting] = useState(false);
  // The question opens under the button, at the foot of the box: into view, above the tab bar.
  const askRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (deleting) askRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, [deleting]);
  // Anything open below the name: the arrow points up, and folds it all.
  const showing = open || !!draft || addingStub || linking;
  const fold = () => { setOpen(false); setDraft(null); setAddingStub(false); setLinking(false); setEditingStub(null); setDeleting(false); };
  /** Its edit form: from the pencil on top, or the Edit button under its weeks (one job, one flow). */
  const startEdit = () => {
    setDraft({ ...(e.info ?? {}), claimName: claimNameOf(e) }); setPayrollText((e.info?.payrollNames ?? []).join('\n'));
    setOpen(true); setAddingStub(false); setLinking(false); setEditingStub(null); setDeleting(false);
  };
  /** A stub's line: tap the pencil and it's the form, set to that stub. */
  const stubForm = (stub: ClaimStub) => (
    <ClaimStubForm key={stub.id} initial={stubDraftOf(stub)} id={stub.id} employerSet
      employerNames={[e.name, ...(e.linked ?? []), ...linkChoices, ...knownEmployers]} onDone={() => setEditingStub(null)} className="mt-1" />
  );
  const stubLine = (stub: ClaimStub | undefined, row: ReactNode) => (stub && editingStub === stub.id ? stubForm(stub) : row);
  /** One of its stubs, by id: as the claim has it, else as saved. */
  const stubOf = (id: string) => stubs.find(s => s.id === id) ?? prefs.claimStubs.find(s => s.id === id);
  const removeStub = useRemoveClaimStub();
  /** A stub's pencil: its gross, take-home, employer and dates, changed right there. */
  const pencil = (stub: ClaimStub) => (
    <button type="button" onClick={() => { setEditingStub(stub.id); setAddingStub(false); setLinking(false); }}
      aria-label={`Change the ${stub.employer} stub for ${periodText(stub.start, stub.end)}`}
      data-testid="employer-stub-edit" className="shrink-0 p-1 text-[hsl(var(--sc-label))] active:opacity-70">
      <Pencil size={13} aria-hidden />
    </button>
  );
  /** A stub's pencil, and its trash (Undo on the toast). */
  const editButton = (stub: ClaimStub) => (
    <>
      {pencil(stub)}
      <button type="button" onClick={() => removeStub(stub)} aria-label={`Remove the ${stub.employer} stub for ${periodText(stub.start, stub.end)}`}
        data-testid="employer-stub-remove" className="shrink-0 p-1 text-[hsl(var(--sc-label))] hover:text-dot-late active:opacity-70">
        <Trash2 size={13} aria-hidden />
      </button>
    </>
  );
  const stubWeekEnd = weekEndingFor(isClaimDay(e.lastDay) ? e.lastDay : localToday(), weekEnd);
  const stubStart = format(addDays(parseISO(stubWeekEnd), -6), 'yyyy-MM-dd');
  // The likeliest first: the names most like this one.
  // A to Z, like every employer list (owner, 2026-12-02).
  const choices = [...new Map(linkChoices.map(n => [n.trim().toLowerCase(), n.trim()])).values()]
    .filter(Boolean).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  const unclear = isUnclearEmployer(e.name);
  const guess = unclear ? shifts.map(j => suggestEmployer(j, knownEmployers)).find(Boolean) : undefined;
  const thisYear = Number(localToday().slice(0, 4));
  const navigate = useNavigate();
  // Its shifts, newest first, a split day's calls as one.
  const shiftDays = splitShifts([...shifts].sort((a, b) => b.date.localeCompare(a.date) || compareCalls(a, b)));
  // Picked in the page's employer box: open, and in view.
  const boxRef = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (!focus) return;
    setOpen(true);
    boxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [focus]);

  const save = () => {
    if (!draft) return;
    const clean = Object.fromEntries(Object.entries(draft).filter(([, v]) => typeof v === 'string' && v.trim())) as ClaimEmployerInfo;
    const payrollNames = cleanPayrollNames(payrollText.split(/\n|;/));
    if (payrollNames) clean.payrollNames = payrollNames;
    // The name it already has, shown to be changed: not another name.
    if (clean.claimName?.trim() === e.name) delete clean.claimName;
    // A new name (owner, 2026-12-04: "make the employer editable"): renamed,
    // its stubs and details with it, and its shifts linked, left as they are.
    // Another employer's name joins the two, spelled as that one is.
    const typed = (clean.claimName ?? '').trim().replace(/\s+/g, ' ');
    if (!unclear && typed && typed !== claimNameOf(e).trim() && claimEmployerKey(typed) !== key) {
      const to = choices.find(n => claimEmployerKey(n) === claimEmployerKey(typed)) ?? typed;
      const { claimName: _, ...details } = clean;
      const before = { claimEmployers: prefs.claimEmployers, claimStubs: prefs.claimStubs };
      setClaimPrefs(renameClaimEmployer(prefs.claimEmployers, prefs.claimStubs, e.name, to, details));
      setDraft(null);
      toast.success(to === typed && !choices.some(n => claimEmployerKey(n) === claimEmployerKey(to)) ? `Renamed ${to}` : `${claimNameOf(e)} is now under ${to}`,
        { duration: 8000, action: { label: 'Undo', onClick: () => setClaimPrefs(before) } });
      return;
    }
    const next = { ...prefs.claimEmployers };
    if (Object.keys(clean).length) next[key] = clean; else delete next[key];
    setClaimEmployers(next);
    setDraft(null);
    toast.success(`Saved ${clean.claimName || e.name}`);
  };

  /**
   * Deleted from the claim (owner, 2026-12-04): its pay stubs deleted, its
   * shifts left off the claim and listed there to put back, never off the
   * calendar. Undo on the message.
   */
  const remove = () => {
    const before = { claimStubs: prefs.claimStubs, claimLeftOut: prefs.claimLeftOut, claimShiftSkipped: prefs.claimShiftSkipped ?? [] };
    setClaimPrefs(claimWithoutEmployer(prefs, stubs.map(x => x.id), claimShiftIds));
    setDeleting(false);
    setDraft(null);
    toast(`Deleted ${claimNameOf(e)} from the claim`, { duration: 10000, action: { label: 'Undo', onClick: () => setClaimPrefs(before) } });
  };
  const deleteAsk = (
    <div ref={askRef} className="mt-2 space-y-2 border border-dot-late/60 p-2.5" data-testid="employer-delete-confirm">
      <p className="text-[12px] font-bold text-mono">Delete {claimNameOf(e)} from the claim?</p>
      <ul className="space-y-0.5 text-[11px] text-mono text-muted-foreground">
        {stubs.length > 0 && <li>Its {stubs.length} pay stub{stubs.length === 1 ? ' is' : 's are'} deleted.</li>}
        {claimShiftIds.length > 0 && <li>Its {claimShiftIds.length} shift{claimShiftIds.length === 1 ? ' stays' : 's stay'} on your calendar, left off the claim. Put {claimShiftIds.length === 1 ? 'it' : 'them'} back any time under Left off the claim.</li>}
        {(e.linked?.length ?? 0) > 0 && <li>{e.linked!.join(', ')} {e.linked!.length === 1 ? 'goes' : 'go'} with it.</li>}
      </ul>
      <div className="flex gap-2">
        <button type="button" onClick={() => setDeleting(false)} className="pixel-button pick-off flex-1 py-1.5 text-[11px] font-bold text-mono">Keep it</button>
        <button type="button" onClick={remove} data-testid="employer-delete-yes"
          className="pixel-button pick-off flex-1 py-1.5 text-[11px] font-bold text-mono text-dot-late">Delete</button>
      </div>
    </div>
  );
  const deleteButton = (
    <button type="button" onClick={() => setDeleting(d => !d)} aria-expanded={deleting} data-testid="employer-delete"
      className="pixel-button pick-off flex min-w-[5.5rem] flex-1 items-center justify-center gap-1.5 py-1.5 text-[11px] font-bold text-mono text-dot-late">
      <Trash2 size={12} aria-hidden /> Delete
    </button>
  );

  // The same employer under another name: everything under this one counts
  // there on the claim. The shifts and stubs themselves aren't changed.
  const link = () => {
    const to = linkTarget.trim();
    if (!to) return;
    const before = prefs.claimEmployers;
    setClaimEmployers({ ...before, [key]: { ...(before[key] ?? {}), linkTo: to } });
    setLinking(false);
    setLinkTarget('');
    toast.success(`${e.name} now counts under ${to}`, { action: { label: 'Undo', onClick: () => setClaimEmployers(before) } });
  };
  const unlink = (name: string) => {
    const before = prefs.claimEmployers;
    const k = claimEmployerKey(name);
    const { linkTo: _, ...rest } = before[k] ?? {};
    const next = { ...before };
    if (Object.keys(rest).length) next[k] = rest; else delete next[k];
    setClaimEmployers(next);
    toast.success(`${name} is its own employer again`, { action: { label: 'Undo', onClick: () => setClaimEmployers(before) } });
  };

  // Who an unnamed employer's shifts were for: set on the shifts themselves.
  const assign = async (name: string) => {
    const to = name.trim();
    if (!to) { toast.error('Put in who it was for.'); return; }
    for (const j of shifts) await updateJob(j.id, { client: to });
    toast.success(`${shifts.length} shift${shifts.length === 1 ? '' : 's'} now for ${to}`);
    setWho('');
  };

  const copyText = async (text: string) => {
    try { await navigator.clipboard.writeText(text); toast.success('Copied'); } catch { toast.error("Couldn't copy here."); }
  };

  return (
    <li ref={boxRef} className={cn('neon-well scroll-mt-20 p-3', unclear && 'shadow-[inset_0_0_0_1px_hsl(var(--dot-overdue))]')} data-testid="claim-employer">
      <div className="flex items-baseline justify-between gap-2">
        <button type="button" onClick={() => (showing ? fold() : setOpen(true))} aria-expanded={showing} data-testid="employer-toggle"
          aria-label={`${claimNameOf(e)}: ${showing ? 'fold up' : 'show week by week'}`}
          className="flex min-w-0 items-center gap-1.5 text-left">
          <span className="neon-soft truncate text-base font-bold text-mono" style={{ color: colour }}>{claimNameOf(e)}</span>
          <ChevronDown size={15} className={cn('shrink-0 text-[hsl(var(--sc-label))] transition-transform', showing && 'rotate-180')} aria-hidden />
        </button>
        <span className="flex shrink-0 items-center gap-2">
          <button type="button" onClick={() => onCopy(e.gross)} aria-label={`Copy ${claimMoney(e.gross)}`} data-testid="copy-amount"
            className="neon-title flex items-center gap-1 text-base font-bold text-mono active:opacity-70">
            {claimMoney(e.gross)} <Copy size={11} className="text-[hsl(var(--sc-label))]" aria-hidden />
          </button>
          {/* Its edit form, from the top: the Edit button sits under all its weeks. */}
          <button type="button" onClick={() => (draft ? setDraft(null) : startEdit())} aria-expanded={!!draft}
            aria-label={`Edit ${claimNameOf(e)}`} data-testid="employer-edit-top"
            className={cn('flex h-7 w-7 items-center justify-center border', draft
              ? 'border-[hsl(var(--sc-head))] bg-[hsl(var(--sc-head)/0.2)] text-[hsl(var(--sc-head))]'
              : 'border-[hsl(var(--sc-head)/0.6)] text-[hsl(var(--sc-head))]')}>
            <Pencil size={13} aria-hidden />
          </button>
          {/* Add a pay stub for this employer, right here on its box. */}
          <button type="button" onClick={() => { setAddingStub(a => !a); setLinking(false); setDraft(null); setEditingStub(null); }} aria-expanded={addingStub}
            aria-label={`Add a pay stub for ${claimNameOf(e)}`} data-testid="employer-add-stub"
            className={cn('flex h-7 w-7 items-center justify-center border', addingStub
              ? 'border-[hsl(var(--sc-head))] bg-[hsl(var(--sc-head)/0.2)] text-[hsl(var(--sc-head))]'
              : 'border-[hsl(var(--sc-head)/0.6)] text-[hsl(var(--sc-head))]')}>
            <Plus size={15} aria-hidden />
          </button>
        </span>
      </div>
      {e.info?.claimName && <p className="text-[11px] text-mono text-muted-foreground">On the calendar as {e.name}</p>}
      {!!e.info?.payrollNames?.length && (
        <p className="text-[11px] text-mono text-muted-foreground" data-testid="employer-payroll-shown">Payroll: {e.info.payrollNames.join(' · ')}</p>
      )}
      <p className="mt-1 flex flex-wrap items-center gap-1.5">
        {longest === 'stretch' && <span className={cn(TAG, 'border-[hsl(46_100%_58%)] text-[hsl(46_100%_58%)]')}>Longest</span>}
        {longest === 'days' && <span className={cn(TAG, 'border-[hsl(46_100%_58%)] text-[hsl(46_100%_58%)]')}>Most days</span>}
        {unclear && <span className={cn(TAG, 'border-dot-overdue text-dot-overdue')} data-testid="unclear-tag">Not sure who this is</span>}
        {e.datesSet && <span className={cn(TAG, 'border-border text-muted-foreground')}>Days set by you</span>}
        {sameName.length > 0 && <span className={cn(TAG, 'border-[hsl(46_100%_58%)] text-[hsl(46_100%_58%)]')} data-testid="same-name-tag">Same name twice</span>}
      </p>
      {sameName.length > 0 && (
        <p className="mt-1 text-[11px] text-mono text-muted-foreground" data-testid="same-name">
          {sameName.join(', ')} {sameName.length === 1 ? 'shows' : 'show'} under this name too. One company (renamed, bought, or a payroll name)? Link them.
          Not sure? Look at the employer ID (EIN) on their pay stubs or W-2s: the same number is the same employer.{' '}
          <button type="button" data-testid="same-name-link"
            onClick={() => { setLinkTarget(sameName[0]); setLinking(true); setAddingStub(false); }}
            className="font-bold text-[hsl(var(--sc-head))] underline underline-offset-2">Link</button>
        </p>
      )}
      {probablySame.length > 0 && !linking && (
        <p className="mt-1 text-[11px] text-mono text-muted-foreground" data-testid="probably-same">
          Probably {probablySame[0]}: the same name, with more words on it. One company?{' '}
          <button type="button" data-testid="probably-same-link"
            onClick={() => { setLinkTarget(probablySame[0]); setLinking(true); setOpen(true); setAddingStub(false); setEditingStub(null); setDraft(null); }}
            className="font-bold text-[hsl(var(--sc-head))] underline underline-offset-2">Link to {probablySame[0]}</button>
        </p>
      )}
      {/* Folded: the dates, days and hours in a line. The rest opens with a tap. */}
      {!showing && (
        <button type="button" onClick={() => setOpen(true)} data-testid="employer-folded"
          className="mt-0.5 block w-full text-left text-[11px] text-mono text-muted-foreground active:opacity-70">
          {e.firstDay === e.lastDay ? claimDay(e.firstDay, false) : `${claimDay(e.firstDay, false)} – ${claimDay(e.lastDay, false)}`} · {e.days} day{e.days === 1 ? '' : 's'}{e.fromStub ? ' + stubs' : ''} · {e.hours} h
          {perWeek && <span data-testid="employer-avg-folded"> · avg {perWeek.worked} h/wk</span>}
          <ProofNote e={e} />
        </button>
      )}
      {open && e.paidBy && <p className="text-[11px] text-mono text-muted-foreground">Paid by {e.paidBy}</p>}
      {/* A stub standing in for more days than its hours cover: its figures replace them all, so say so, and offer the days it fits. */}
      {stubFits.map(({ stub, fits, days }) => (
        <div key={stub.id} className="mt-2 space-y-1.5 border border-[hsl(46_100%_58%/0.55)] p-2" data-testid="employer-stub-fits">
          <p className="text-[11px] text-mono leading-snug">
            <span className="font-bold text-[hsl(46_100%_58%)]">Check:</span> the pay stub for {claimDay(stub.start, false)} to {claimDay(stub.end, false)} ({stub.hours} h, {claimMoney(stub.gross)}) is standing in for all {days} days of {claimNameOf(e)} in its dates. Its {stub.hours} h fit <span className="font-bold">{dayList(fits)}</span>; the other days look like another check.
          </p>
          <button type="button" onClick={() => keepStubTo(stub, fits)} data-testid="employer-stub-fits-keep"
            className="pixel-button pick-on w-full py-1.5 text-[11px] font-bold text-mono">
            Keep the stub to {dayList(fits)}
          </button>
        </div>
      ))}
      {/* Other names counted here: each can be unlinked. */}
      {open && e.linked && e.linked.length > 0 && (
        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-mono text-muted-foreground" data-testid="employer-linked">
          <span>Also counts:</span>
          {e.linked.map(n => (
            <button key={n} type="button" onClick={() => unlink(n)} aria-label={`Unlink ${n}`}
              className="inline-flex items-center gap-1 border border-[hsl(var(--sc-label)/0.5)] px-1.5 py-0.5 text-[hsl(var(--sc-label))]">
              {n} <Unlink size={11} aria-hidden />
            </button>
          ))}
        </div>
      )}
      {open && (e.info?.address || e.info?.phone) && (
        <p className="mt-1 text-[11px] text-mono">{[e.info.address, e.info.phone].filter(Boolean).join(' · ')}</p>
      )}
      {open && e.info?.note && <p className="text-[11px] text-mono text-muted-foreground">{e.info.note}</p>}

      {/* An employer the app couldn't name: what it was going on, and the fix. */}
      {unclear && shifts.length > 0 && (
        <div className="mt-2 space-y-2 border-t border-[hsl(var(--sc-head)/0.3)] pt-2" data-testid="unclear-detail">
          <p className="text-[11px] text-mono text-muted-foreground">The shift{shifts.length === 1 ? '' : 's'} didn't say who paid. What was saved:</p>
          <ul className="space-y-1.5 text-[11px] text-mono">
            {shifts.map(j => (
              <li key={j.id} className="border-l-2 border-dot-overdue/60 pl-2">
                <span className="font-bold">{claimDay(j.date)}</span>
                {j.name && <> · {j.name}</>}{j.venue && j.venue !== j.name && <> · {j.venue}</>}
                {' · '}{roundHours(netHoursWorked(j))} h{j.startTime ? ` · ${j.startTime}${j.endTime ? `–${j.endTime}` : ''}` : ''}
                {j.notes && <span className="block text-muted-foreground">“{j.notes}”</span>}
              </li>
            ))}
          </ul>
          {guess && (
            <button type="button" onClick={() => void assign(guess)} data-testid="unclear-guess"
              className="pixel-button pick-on w-full px-2 py-1.5 text-left text-[11px] font-bold text-mono">
              It says it was {guess}: set that
            </button>
          )}
          <div className="flex gap-2">
            <Input value={who} onChange={ev => setWho(ev.target.value)} list="claim-known-employers" placeholder="Who was it for?"
              className="h-9 text-mono text-[13px]" data-testid="unclear-who" />
            <button type="button" onClick={() => void assign(who)} className="pixel-button pick-off shrink-0 px-2.5 text-[11px] font-bold text-mono">Set</button>
          </div>
          <datalist id="claim-known-employers">{knownEmployers.filter(n => !isUnclearEmployer(n)).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' })).map(n => <option key={n} value={n} />)}</datalist>
        </div>
      )}

      {!draft ? (open || addingStub || linking) && (
        <>
          {open && <dl onClick={() => setOpen(o => !o)} className="mt-2 grid cursor-pointer grid-cols-[auto_1fr] items-baseline gap-x-3 gap-y-1.5 text-[12px] text-mono">
            <dt className={LABEL}>First day</dt><dd className="text-right">{claimDay(e.firstDay, false)}</dd>
            <dt className={LABEL}>Last day</dt><dd className="text-right">{claimDay(e.lastDay, false)}</dd>
            <dt className={LABEL}>How long</dt><dd className="text-right" data-testid="how-long">{howLongText(e.firstDay, e.lastDay)}</dd>
            <dt className={LABEL}>Days worked</dt><dd className="text-right">{e.days}{e.fromStub ? ' + pay stubs' : ''}</dd>
            <dt className={LABEL}>Hours</dt><dd className="text-right">{e.hours}</dd>
            {perWeek && (
              <>
                <dt className={LABEL}>Avg hours / week</dt>
                <dd className="text-right" data-testid="employer-avg">
                  {perWeek.worked} h <span className="text-muted-foreground">over {perWeek.weeksWorked} week{perWeek.weeksWorked === 1 ? '' : 's'} worked</span>
                  {perWeek.spanWeeks > perWeek.weeksWorked && (
                    <span className="block text-[11px] text-muted-foreground">{perWeek.overall} h over all {perWeek.spanWeeks} weeks, first to last</span>
                  )}
                </dd>
              </>
            )}
            <dt className={LABEL}>Gross from</dt>
            <dd className="text-right" data-testid="employer-proof-open">
              {!(e.gross > 0.005)
                ? <span className="text-warning">nothing yet: add the rate on its shift, or its pay stub</span>
                : e.estimated > 0.005
                ? <span className="text-warning">{e.estimated + 0.005 >= e.gross ? 'all estimate' : `${claimMoney(e.gross - e.estimated)} proof · ${claimMoney(e.estimated)} estimate`}</span>
                : 'stubs and money in, no estimate'}
            </dd>
            {/* Pay stubs for shifts on the calendar: what they say, beside the estimate that's counted. */}
            {e.stubSays && (
              <>
                <dt className={LABEL}>{e.stubSays.stubs === 1 ? 'Pay stub says' : 'Pay stubs say'}</dt>
                <dd className="text-right text-[hsl(46_100%_58%)]" data-testid="employer-stub-says">
                  {claimMoney(e.stubSays.gross)}{e.stubSays.hours > 0 ? ` · ${e.stubSays.hours} h` : ''}
                  <span className="block text-[11px] text-muted-foreground">calendar estimate {claimMoney(e.stubSays.estimate)} is counted</span>
                </dd>
              </>
            )}
          </dl>}

          {/* Its weeks, opened by a tap on the box. */}
          {open && (
            <div className="mt-2 border-t border-[hsl(var(--sc-head)/0.3)] pt-2" data-testid="employer-weeks">
              <div className="mb-1 flex items-center justify-between gap-2">
                <p className={LABEL}>{payBy === 'payWeek' ? 'Pay weeks' : payBy === 'payDate' ? 'Pay dates' : 'Work weeks'} · {payBy ? payRows.length : weeks.length}</p>
                {(payBy ? payRows.length : weeks.length) > 0 && (
                  <button type="button" data-testid="employer-weeks-copy"
                    onClick={() => void copyText(payBy
                      ? payRows.map(r => `${payGroupLabel(r.key, payBy, r.estimated + 0.005 >= r.gross).kind}${r.key ? ` ${claimDay(r.key, false)}` : ''}: ${claimMoney(r.gross)}${workWeeksText(r.workWeeks, r.spans) ? ` (${workWeeksText(r.workWeeks, r.spans)})` : ''}`).join('\n')
                      : weeks.map(w => `Work week ending ${claimDay(w.weekEnding, false)}: ${claimMoney(w.gross)}`).join('\n'))}
                    className="flex items-center gap-1 text-[11px] text-mono text-[hsl(var(--sc-label))]">
                    <Copy size={11} aria-hidden /> {payBy === 'payDate' ? 'Date + gross' : 'Week + gross'}
                  </button>
                )}
              </div>
              {payBy ? (
                payRows.length === 0 ? (
                  <p className="text-[11px] text-mono text-muted-foreground">No money in your dates.</p>
                ) : (
                  <ul className="divide-y divide-[hsl(var(--sc-head)/0.15)]" data-testid="employer-pay-rows">
                    {payRows.map(r => {
                      const name = payGroupLabel(r.key, payBy, r.estimated + 0.005 >= r.gross);
                      return (
                        <li key={r.key || 'none'} className="flex flex-wrap items-baseline justify-between gap-x-2 py-1 text-[12px] text-mono" data-testid="employer-pay-row">
                          <span className={cn('min-w-0 truncate', !r.key && 'text-warning')}>{name.kind}{r.key ? ` ${claimDay(r.key, false)}` : ''}</span>
                          <span className="flex shrink-0 items-center gap-1.5">
                            <span className="text-muted-foreground">{r.hours} h ·</span>
                            <span className="neon-title font-bold">{claimMoney(r.gross)}</span>
                          </span>
                          <span className="basis-full text-[11px] text-muted-foreground">
                            {[payBy === 'payWeek' && r.payDates.length ? `paid ${shortDays(r.payDates)}` : '', workWeeksText(r.workWeeks, r.spans), r.estimated > 0.005 ? `${claimMoney(r.estimated)} estimate` : ''].filter(Boolean).join(' · ')}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )
              ) : weeks.length === 0 ? (
                <p className="text-[11px] text-mono text-muted-foreground">No weeks with work in your dates.</p>
              ) : (
                <ul className="divide-y divide-[hsl(var(--sc-head)/0.15)]">
                  {weeks.map(w => (
                    <li key={w.weekEnding} className="flex flex-wrap items-baseline justify-between gap-x-2 py-1 text-[12px] text-mono">
                      <span className="min-w-0 truncate">Work week ending {claimDay(w.weekEnding, false)}</span>
                      <span className="flex shrink-0 items-center gap-1.5">
                        {w.fromStub && (onStub ? (
                          <button type="button" onClick={() => onStub(w.weekEnding)} data-testid="employer-week-stub"
                            aria-label={`The pay stub for the week ending ${claimDay(w.weekEnding, false)}, with its photo`}
                            className="border border-[hsl(46_100%_58%)] px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase leading-tight tracking-wider text-[hsl(46_100%_58%)] active:opacity-70">
                            Stub ›
                          </button>
                        ) : <span className="border border-[hsl(46_100%_58%)] px-1 font-mono text-[9px] font-bold uppercase leading-tight tracking-wider text-[hsl(46_100%_58%)]">Stub</span>)}
                        <span className="text-muted-foreground">{w.hours} h ·</span>
                        <span className="neon-title font-bold">{claimMoney(w.gross)}</span>
                        {/* Its stubs, each changed right here (Reliant, Dec 2026: no way to its gross from its week). */}
                        {(w.stubIds ?? []).map(stubOf).filter((s): s is ClaimStub => !!s).map(s => <Fragment key={s.id}>{pencil(s)}</Fragment>)}
                      </span>
                      {/* Its shifts: each one's gross to type, or its estimate to take off. */}
                      {(w.shiftIds?.length ?? 0) > 0 && (() => {
                        const est = Object.values(w.byPayDate ?? {}).reduce((t, p) => t + (p?.estimated ?? 0), 0);
                        return (
                          <button type="button" onClick={() => setGrossWeek(g => (g === w.weekEnding ? null : w.weekEnding))} aria-expanded={grossWeek === w.weekEnding}
                            data-testid="employer-week-shifts" aria-label={`The shifts in the week ending ${claimDay(w.weekEnding, false)}: type their gross or take an estimate off`}
                            className={cn('basis-full text-right text-[11px] underline-offset-2 active:underline', est > 0.005 ? 'text-warning' : 'text-[hsl(var(--sc-label))]')}>
                            {est > 0.005 ? `${claimMoney(est)} estimate: change or take off ›` : 'Shifts: change the gross ›'}
                          </button>
                        );
                      })()}
                      {grossWeek === w.weekEnding && (
                        <div className="basis-full py-1">
                          <ShiftGrossEditor shifts={(w.shiftIds ?? []).map(id => ledger.jobs.find(j => j.id === id)).filter((j): j is Job => !!j)}
                            onDone={() => setGrossWeek(null)} onLeaveOff={onLeaveOff} />
                        </div>
                      )}
                      {/* When it was paid: another thing from the week it was worked. */}
                      <span className="basis-full text-right text-[11px] text-muted-foreground" data-testid="employer-week-paid">{payDatesText(w.byPayDate, w.gross)}</span>
                      {/* Two checks in the week (owner, 2026-12-06): each one's amount, added up. */}
                      {(w.parts?.length ?? 0) >= 2 && (
                        <span className="basis-full text-right text-[11px] text-muted-foreground" data-testid="employer-week-parts">
                          {w.parts!.map(p => `${claimMoney(p.gross)} ${p.label}`).join(' + ')} = {claimMoney(w.gross)}
                        </span>
                      )}
                      {w.stubSays != null && (onStub ? (
                        <button type="button" onClick={() => onStub(w.weekEnding)} data-testid="employer-week-stub-says"
                          className="basis-full text-right text-[11px] text-[hsl(46_100%_58%)] underline-offset-2 active:underline">
                          pay stub says {claimMoney(w.stubSays)} ›
                        </button>
                      ) : <span className="basis-full text-right text-[11px] text-[hsl(46_100%_58%)]">pay stub says {claimMoney(w.stubSays)}</span>)}
                      {(() => {
                        const editing = editingStub && w.stubIds?.includes(editingStub) ? stubOf(editingStub) : undefined;
                        return editing ? <div className="basis-full" data-testid="employer-week-stub-form">{stubForm(editing)}</div> : null;
                      })()}
                    </li>
                  ))}
                </ul>
              )}
              {/* Bulk stubs in no week: each with its pay period, and a pencil to change it. */}
              {unsplit.length > 0 && (
                <ul className="mt-1 divide-y divide-[hsl(var(--sc-head)/0.15)] border-t border-[hsl(var(--sc-head)/0.15)]" data-testid="employer-unsplit">
                  {unsplit.map(u => {
                    const stub = stubs.find(s => s.id === u.stubId) ?? prefs.claimStubs.find(s => s.id === u.stubId);
                    return (
                      <li key={u.stubId} className="py-1 text-[12px] text-mono">
                        {stubLine(stub, (
                          <div className="flex items-center justify-between gap-2">
                            <span className="min-w-0">
                              <span className="block text-muted-foreground">Pay stub, not split by week</span>
                              <span className="block text-[11px] text-muted-foreground" data-testid="employer-unsplit-period">
                                {periodText(stub?.start ?? u.start, stub?.end ?? u.end)}{u.hours ? ` · ${u.hours} h` : ''}
                              </span>
                            </span>
                            <span className="flex shrink-0 items-center gap-1">
                              <span className="neon-title font-bold">{claimMoney(u.gross)}</span>
                              {stub && editButton(stub)}
                            </span>
                          </div>
                        ))}
                      </li>
                    );
                  })}
                </ul>
              )}
              {/* Its shifts, newest first, each a tap from its card on the calendar. A split day is one. */}
              {shiftDays.length > 0 && (
                <div className="mt-2 border-t border-[hsl(var(--sc-head)/0.3)] pt-2" data-testid="employer-shifts">
                  <p className={cn(LABEL, 'mb-1')}>Shifts · {shiftDays.length}</p>
                  <ul className="divide-y divide-[hsl(var(--sc-head)/0.15)]">
                    {shiftDays.map(calls => {
                      const j = calls[0];
                      const hours = calls.reduce((sum, c) => sum + netHoursWorked(c), 0);
                      return (
                        <li key={j.id}>
                          <button type="button" onClick={() => (calls.length > 1
                            // A split day opens on the day, with every call on it.
                            ? openDayAndReturn(navigate, j.date, { path: '/benefits/unemployment', employer: e.name })
                            : openShiftAndReturn(navigate, j.id, { path: '/benefits/unemployment', employer: e.name }))} data-testid="employer-shift"
                            className="flex w-full items-baseline justify-between gap-2 py-1.5 text-left text-[12px] text-mono active:opacity-70">
                            <span className="min-w-0 truncate">
                              <span className="font-bold text-[hsl(var(--sc-label))]">{claimDay(j.date, false)}</span>
                              {j.name && <span className="text-muted-foreground"> · {j.name}</span>}
                              {calls.length > 1 && <span className="text-muted-foreground"> · split</span>}
                            </span>
                            <span className="flex shrink-0 items-center gap-0.5 text-muted-foreground">
                              {hours > 0 ? `${roundHours(hours)} h` : 'no hours'} <ChevronRight size={13} aria-hidden />
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </div>
          )}
          {open && <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" onClick={startEdit} data-testid="employer-edit"
              className="pixel-button pick-off flex min-w-[5.5rem] flex-1 items-center justify-center gap-1.5 py-1.5 text-[11px] font-bold text-mono">
              <Pencil size={12} aria-hidden /> Edit
            </button>
            {linkChoices.length > 0 && (
              <button type="button" onClick={() => { setLinking(l => !l); setAddingStub(false); }} aria-expanded={linking} data-testid="employer-link"
                className={cn('pixel-button flex min-w-[5.5rem] flex-1 items-center justify-center gap-1.5 py-1.5 text-[11px] font-bold text-mono', linking ? 'pick-on' : 'pick-off')}>
                <Link2 size={12} aria-hidden /> Link to…
              </button>
            )}
            {(e.info?.address || e.info?.phone) && (
              <button type="button" onClick={() => void copyText([claimNameOf(e), ...(e.info?.payrollNames ?? []).map(p => `Payroll: ${p}`), e.info?.address, e.info?.phone].filter(Boolean).join('\n'))}
                className="pixel-button pick-off flex min-w-[5.5rem] flex-1 items-center justify-center gap-1.5 py-1.5 text-[11px] font-bold text-mono">
                <Copy size={12} aria-hidden /> Copy details
              </button>
            )}
            {deleteButton}
          </div>}
          {open && deleting && deleteAsk}
          {/* A pay stub for this employer, typed in right here. */}
          {addingStub && (
            // This box's employer, already in: asked only when the app couldn't name it.
            <ClaimStubForm initial={{ employer: unclear ? '' : e.name, start: stubStart, end: stubWeekEnd, hours: '', gross: '' }} employerSet={!unclear}
              employerNames={[e.name, ...(e.linked ?? []), ...linkChoices, ...knownEmployers]} onDone={() => setAddingStub(false)} className="mt-2"
              onPhotos={onPhotos && (files => { setAddingStub(false); onPhotos(files); })} />
          )}
          {/* The same employer under another name: picked, and this one counts there. */}
          {linking && (
            <div className="mt-2 space-y-2 border-t border-[hsl(var(--sc-head)/0.3)] pt-2.5" data-testid="employer-link-form">
              <p className="text-[11px] text-mono text-muted-foreground">
                The same employer under another name (renamed, or typed another way)? Pick it, and {e.name} counts under it. Its shifts and stubs aren't changed.
              </p>
              <select value={linkTarget} onChange={ev => setLinkTarget(ev.target.value)} data-testid="employer-link-choice" aria-label={`Link ${e.name} to`}
                className="w-full border border-[hsl(var(--sc-label)/0.5)] bg-background p-2 text-base text-mono text-foreground">
                <option value="">Pick the employer…</option>
                {choices.map(n => <option key={n} value={n}>{n}</option>)}
              </select>
              <div className="flex gap-2">
                <button type="button" onClick={() => { setLinking(false); setLinkTarget(''); }} className="pixel-button pick-off flex-1 py-1.5 text-[11px] font-bold text-mono">Cancel</button>
                <button type="button" onClick={link} disabled={!linkTarget} data-testid="employer-link-save"
                  className="pixel-button pick-on flex-1 py-1.5 text-[11px] font-bold text-mono disabled:opacity-40">Link</button>
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="mt-2 space-y-2.5 border-t border-[hsl(var(--sc-head)/0.3)] pt-2.5" data-testid="employer-form">
          {/* What's on the box, to change: each pay stub, figures and pay period. */}
          <div data-testid="employer-form-stubs">
            <p className={LABEL}>Pay stubs · {stubs.length}</p>
            {stubs.length === 0 ? (
              <p className="text-[11px] text-mono text-muted-foreground">None on this box. Add one with the +.</p>
            ) : (
              <ul className="divide-y divide-[hsl(var(--sc-head)/0.15)]">
                {[...stubs].sort((a, b) => b.start.localeCompare(a.start)).map(s => (
                  <li key={s.id} className="py-1 text-[12px] text-mono" data-testid="employer-form-stub">
                    {stubLine(s, (
                      <div className="flex items-center justify-between gap-2">
                        <span className="min-w-0">
                          <span className="block">{periodText(s.start, s.end)}</span>
                          <span className="block text-[11px] text-muted-foreground">
                            {s.hours ? `${s.hours} h` : 'no hours'}{s.net ? ` · take-home ${claimMoney(s.net)}` : ''}{s.noWeeks ? ' · not split by week' : ''}{s.photo ? ' · photo' : ''}
                          </span>
                        </span>
                        <span className="flex shrink-0 items-center gap-1">
                          <span className="neon-title font-bold">{claimMoney(s.gross)}</span>
                          {editButton(s)}
                        </span>
                      </div>
                    ))}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <p className={cn(LABEL, 'border-t border-[hsl(var(--sc-head)/0.3)] pt-2.5')}>For the claim form</p>
          {([
            ['claimName', 'Employer name', e.name],
            ['address', 'Address', 'e.g. 123 Main St, San Francisco, CA'],
            ['phone', 'Phone', 'e.g. (415) 555-0100'],
          ] as const).map(([field, label, placeholder]) => (
            <label key={field} className="block space-y-1">
              <span className={LABEL}>{label}</span>
              <Input value={draft[field] ?? ''} placeholder={placeholder} inputMode={field === 'phone' ? 'tel' : undefined}
                onChange={ev => setDraft({ ...draft, [field]: ev.target.value })} className="text-mono text-[13px]" data-testid={`employer-${field}`} />
              {field === 'claimName' && !unclear && (
                <span className="block text-[11px] text-mono text-muted-foreground">
                  Renames it on the claim, its pay stubs too. Another employer's name puts the two together. Your shifts keep their name on the calendar.
                </span>
              )}
            </label>
          ))}
          <label className="block space-y-1">
            <span className={LABEL}>Payroll names</span>
            <Textarea value={payrollText} rows={2} placeholder={'Other official names on its stubs, one a line\nCast & Crew Production Services'}
              onChange={ev => setPayrollText(ev.target.value)} className="text-mono text-[13px]" data-testid="employer-payroll-names" />
            <span className="block text-[11px] text-mono text-muted-foreground">Payroll companies or employers of record it pays you through. A stub under one of these names counts here.</span>
          </label>
          <label className="block space-y-1">
            <span className={LABEL}>Note</span>
            <Textarea value={draft.note ?? ''} rows={2} placeholder="Reason for leaving, who to ask for"
              onChange={ev => setDraft({ ...draft, note: ev.target.value })} className="text-mono text-[13px]" />
          </label>
          <div className="space-y-2">
            <p className="text-[11px] text-mono text-muted-foreground">Started or finished outside your dates? Set the real days.</p>
            <DateWheels label="First day" value={draft.firstDay ?? e.firstDay} firstYear={thisYear - 20} lastYear={thisYear}
              onChange={firstDay => setDraft({ ...draft, firstDay })} testId="employer-first" />
            <DateWheels label="Last day" value={draft.lastDay ?? e.lastDay} firstYear={thisYear - 20} lastYear={thisYear}
              onChange={lastDay => setDraft({ ...draft, lastDay })} testId="employer-last" />
            {(draft.firstDay || draft.lastDay) && (
              <button type="button" onClick={() => setDraft({ ...draft, firstDay: undefined, lastDay: undefined })}
                className="text-[11px] text-mono text-[hsl(var(--sc-label))] underline">Use the days from your shifts</button>
            )}
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => setDraft(null)} className="pixel-button pick-off flex-1 py-1.5 text-[11px] font-bold text-mono">Cancel</button>
            <button type="button" onClick={save} data-testid="employer-save" className="pixel-button pick-on flex-1 py-1.5 text-[11px] font-bold text-mono">Save</button>
          </div>
          <div className="flex border-t border-[hsl(var(--sc-head)/0.3)] pt-2.5">{deleteButton}</div>
          {deleting && deleteAsk}
        </div>
      )}
    </li>
  );
}

/**
 * How much of an employer's gross is still the app's estimate, beside the
 * real money and stubs (owner, 2026-12-03: "make it clear that something has
 * estimates over full cold hard proof").
 */
function ProofNote({ e }: { e: ClaimEmployer }) {
  // Nothing counted isn't proof: a shift with no rate and no money in
  // (Palace of Fine Arts, Feb 8 2026: 5 h, $0.00, read "all proof").
  if (!(e.gross > 0.005)) return <span className="text-warning" data-testid="employer-proof"> · $0: no rate or pay on it</span>;
  if (!(e.estimated > 0.005)) return <span className="text-[hsl(46_100%_58%)]" data-testid="employer-proof"> · all proof</span>;
  return (
    <span className="text-warning" data-testid="employer-proof">
      {' · '}{e.estimated + 0.005 >= e.gross ? 'all estimate' : `est. ${claimMoney(e.estimated)}`}
    </span>
  );
}
