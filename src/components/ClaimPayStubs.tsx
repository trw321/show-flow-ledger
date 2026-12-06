import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns';
import { CalendarPlus, Camera, Check, ChevronDown, ChevronRight, FolderOpen, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import StubEditor from '@/components/StubEditor';
import StubPhoto from '@/components/StubPhoto';
import ClaimStubForm, { stubDraftOf, type StubDraft, type StubValues } from '@/components/ClaimStubForm';
import { multiWeek, outsideClaim, periodText, type ClaimRange } from '@/lib/stubPeriod';
import { aiFetch } from '@/lib/aiSwitch';
import { readFileAsDataUrl, resizeImageForStorage } from '@/lib/imageResize';
import { isPdf, pdfPageImages } from '@/lib/pdfImage';
import { canPickFolder, filesFromDrop, readableFiles } from '@/lib/pickedFiles';
import { useUserPrefs } from '@/lib/UserPrefsContext';
import { useRemoveClaimStub } from '@/lib/useRemoveClaimStub';
import { useAuth } from '@/lib/AuthContext';
import { saveClaimStubPhoto } from '@/lib/claimStubPhoto';
import { useData } from '@/lib/DataContext';
import { localToday } from '@/lib/today';
import {
  claimDay, claimMoney, claimShiftStubKey, grossDoubt, isClaimDay, OPEN_STUB_LIST_EVENT, readAmount, sameStub, settleGrossNet, stubsSavedTwice, stubDays, stubShifts, stubsAddedText, stubWeeks, weekEndingFor,
  type ClaimStub, type StubUse, type StubWeek, type WeekEnd,
} from '@/lib/unemployment';
import { openShiftAndReturn } from '@/lib/returnSpot';
import { paidShiftIds } from '@/lib/payPeriods';
import { nearestOutsidePeriod, outsideText, stubOfferWindow, stubShiftOffers, type OfferWindow, type StubShiftOffer } from '@/lib/stubShiftOffers';
import { stubPaidPayment } from '@/lib/markPaid';
import { settleStubRead, type SettledStub } from '@/lib/stubRead';
import { cn } from '@/lib/utils';

const LABEL = 'neon-label text-[hsl(var(--sc-label))]';
const TAG = 'shrink-0 border px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider';
const GOLD = 'border-[hsl(46_100%_58%)] text-[hsl(46_100%_58%)]';
const CYAN = 'border-[hsl(var(--sc-label))] text-[hsl(var(--sc-label))]';
const iso = (d: Date) => format(d, 'yyyy-MM-dd');
/** A PDF's pages read, at most: each is one read. */
const MAX_PDF_PAGES = 10;
/** The most pages read in one go, across every file: each page is one read. */
const MAX_BATCH_PAGES = 60;
/** Pages read at the same time: quicker than one by one, without crowding the reader. */
const READ_AT_ONCE = 3;
const STUB_LIST_OPEN_KEY = 'show-flow-claim-stubs-open';

/** One paycheck the reader found in a photo, before you've confirmed it. */
interface Found {
  key: string;
  employer: string;
  start?: string;
  end?: string;
  hours: number;
  gross: number;
  /** Kept when you confirm: on unless it's incomplete or already kept. */
  keep: boolean;
  /** The stub already kept for the same employer and pay period. */
  already?: ClaimStub;
  /** The days it lists hours for, and its rate: what lets it go on the calendar. */
  days?: { date: string; hours: number }[];
  rate?: number;
  /** Its own weeks, when it prints them. */
  weeks?: StubWeek[];
  /** The pay date read off it. */
  paidOn?: string;
  /** Which of the pictures read it was on: kept with it as its proof. */
  image?: number;
  /** Its take-home, read apart from the gross and never counted. */
  net?: number;
  /** Why its gross may be its take-home (grossDoubt): not ticked until looked at. */
  doubt?: string;
  /** Read off this payment's stub photo: its photo is the proof, not uploaded again. */
  fromPayment?: string;
  photoRef?: string;
  /** Typed in while checking it. */
  note?: string;
  noWeeks?: boolean;
  /** The calendar shifts you picked as what it paid: linked on their cards. */
  shiftIds?: string[];
  /** What the stub says beyond hours and gross, checked line by line (stubRead.ts). */
  more?: Pick<SettledStub, 'payrollCompany' | 'job' | 'dues' | 'duesLines' | 'tax' | 'vacation' | 'vacationPercent' | 'netFixed' | 'netOff'>;
  /** The suggested project picked, and what was read before it filled anything in. */
  offerKey?: string;
  read?: Pick<Found, 'employer' | 'start' | 'end' | 'hours' | 'note'>;
}

/** Enough to add: an employer, a pay period, and its hours or gross. */
/** A "picture" that is pasted text: sent as text, never saved as a photo. */
const PASTED = 'text:';

const isComplete = (f: Found) => !!f.employer && !!f.start && !!f.end && (f.hours > 0 || f.gross > 0);

/** Which kinds of evidence agreed, in a word or two each. */
const OFFER_TAGS: Record<string, string> = { Payer: 'same employer', Amount: 'pay fits', 'Pay period': 'in its pay period', 'Hours on the stub': 'days on the stub' };

/** A read paycheck as the stub form shows it, to be changed before it's added. */
const foundDraft = (f: Found): StubDraft => ({
  employer: f.employer, start: f.start ?? f.end ?? localToday(), end: f.end ?? f.start ?? localToday(),
  hours: f.hours ? String(f.hours) : '', gross: f.gross ? f.gross.toFixed(2) : '', net: f.net ? f.net.toFixed(2) : '',
  paidOn: f.paidOn ?? '', note: f.note ?? '', noWeeks: !!f.noWeeks,
});

/** What else the stub says: who ran the payroll, the show, the rate, vacation, union dues and taxes. None of it is counted. */
function StubMore({ more, rate, testId }: {
  more?: Partial<Pick<SettledStub, 'payrollCompany' | 'job' | 'dues' | 'duesLines' | 'tax' | 'vacation' | 'vacationPercent' | 'netFixed' | 'netOff'>>;
  rate?: number; testId: string;
}) {
  if (!more && !rate) return null;
  const m = more ?? {};
  const lines = [
    m.payrollCompany ? `Payroll: ${m.payrollCompany}` : '',
    m.job ? `Show: ${m.job}` : '',
    rate ? `Rate ${claimMoney(rate)}/h` : '',
    m.vacation ? `Vacation ${claimMoney(m.vacation)}${m.vacationPercent ? ` (${m.vacationPercent}%)` : ''}` : '',
    m.dues ? `Union dues ${claimMoney(m.dues)}${m.duesLines && m.duesLines.length > 1 ? ` (${m.duesLines.map(l => `${l.label} ${claimMoney(l.amount)}`).join(', ')})` : ''}` : '',
    m.tax ? `Taxes ${claimMoney(m.tax)}` : '',
  ].filter(Boolean);
  if (lines.length === 0 && !m.netFixed && !m.netOff) return null;
  return (
    <div className="text-[11px] text-mono text-muted-foreground" data-testid={testId}>
      {lines.length > 0 && <p>{lines.join(' · ')}</p>}
      {m.netFixed && <p data-testid="stub-net-fixed">Take-home read as {claimMoney(m.netFixed.read)}; gross less deductions is {claimMoney(m.netFixed.worked)}, so that's used.</p>}
      {m.netOff && <p className="text-dot-overdue" data-testid="stub-net-off">Take-home read as {claimMoney(m.netOff.read)}, but gross less deductions is {claimMoney(m.netOff.worked)}. Worth a look.</p>}
    </div>
  );
}

/** What a stub came to on the claim, in a tag and a few words. */
function StubStatus({ use, stub, range }: { use?: StubUse; stub: { start?: string; end?: string }; range?: ClaimRange }) {
  if (!use) {
    const why = outsideClaim(stub.start, stub.end, range);
    return <><span className={cn(TAG, 'border-border text-muted-foreground')}>Outside dates</span>{why && <span className="text-muted-foreground" data-testid="stub-outside-why">{why}</span>}</>;
  }
  if (use.status === 'counted') {
    return <><span className={cn(TAG, GOLD)}>Counted</span><span className="text-muted-foreground">nothing on the calendar for it</span></>;
  }
  if (use.status === 'calendar') {
    return (
      <>
        <span className={cn(TAG, use.usesPay ? GOLD : CYAN)}>{use.usesPay ? 'Believed' : 'Estimate used'}</span>
        <span className="text-muted-foreground">
          {use.usesPay
            ? <>its {claimMoney(use.stub.gross)} counts, placed by the {use.shifts} shift{use.shifts === 1 ? '' : 's'} on the calendar (their estimate {claimMoney(use.estimate)})</>
            : use.stub.gross > 0
              ? <>the calendar's estimate, {claimMoney(use.estimate)}, counts; the stub says {claimMoney(use.stub.gross)}</>
              : <>no gross on the stub yet: the calendar's estimate, {claimMoney(use.estimate)}, counts</>}
        </span>
      </>
    );
  }
  const other = use.matchedWith;
  const sameMoney = other && other.gross === use.stub.gross && other.hours === use.stub.hours;
  return use.status === 'duplicate' ? (
    <>
      <span className={cn(TAG, 'border-border text-muted-foreground')}>Duplicate</span>
      <span className="text-muted-foreground">
        same employer and pay period as another stub: counted once{other && !sameMoney ? `, and the amounts differ (${claimMoney(other.gross)} there): keep the right one` : ''}
      </span>
    </>
  ) : (
    <>
      <span className={cn(TAG, 'border-dot-overdue text-dot-overdue')}>Overlaps</span>
      <span className="text-muted-foreground">
        some of its days are on another {use.stub.employer} stub{other ? ` (${periodText(other.start, other.end)})` : ''}: not counted until the dates are right
      </span>
    </>
  );
}

/**
 * Pay stubs on the claim: for work that isn't on the calendar. Each is the
 * employer, the pay period, its hours and its gross. Nothing counts twice:
 * where the calendar has that work, its shifts count and the stub is matched
 * against them; the same stub twice counts once; stubs whose days overlap
 * count one until the dates are put right.
 *
 * A photo can hold many paychecks (a payroll site's list, several stubs):
 * you paint out anything private first, the reader lists every paycheck it
 * finds, and you see them all, with any you already have marked, and confirm
 * which to keep. Only the summaries are kept, never the photo. With AI-free
 * mode on, nothing is sent and stubs are typed in.
 */
export default function ClaimPayStubs({ uses, employerNames, weekEnd, colourOf, request, readRequest, filesRequest, textRequest }: {
  /** The stubs with pay periods in the claim's dates, and what became of each. */
  uses: StubUse[];
  employerNames: string[];
  weekEnd: WeekEnd;
  colourOf: (name: string) => string;
  /** A week's "+": open the form set to that week. */
  request?: { start: string; end: string; nonce: number } | null;
  /** A payment's stub photo to read for its gross: listed to confirm like any other. */
  readRequest?: { url: string; paymentId: string; photoRef: string; nonce: number } | null;
  /** Stub files given to the Calendar's box: read like files picked here. */
  filesRequest?: { files: File[]; nonce: number } | null;
  /** A pay stub pasted as text in the Calendar's box: read the same way. */
  textRequest?: { text: string; nonce: number } | null;
}) {
  const { prefs, setClaimStubs, setClaimShiftSkipped } = useUserPrefs();

  const { data, addJob, updateJob, addIncome, deleteIncome } = useData();
  const { user } = useAuth();
  const navigate = useNavigate();
  const stubs = prefs.claimStubs;
  /** Shifts a payment has reached: never offered to a stub, never marked paid again. */
  const paidIds = useMemo(() => paidShiftIds(data.jobs, data.income, data.employers, prefs.payer), [data.jobs, data.income, data.employers, prefs.payer]);
  // The stubs as they are now, for saving after the photos have gone up.
  const stubsNow = useRef(stubs);
  stubsNow.current = stubs;
  /** A covered shift's rate, changed right here: it changes on the calendar too. */
  const setRate = async (jobId: string, text: string) => {
    const job = data.jobs.find(j => j.id === jobId);
    const rate = readAmount(text);
    if (!job || !Number.isFinite(rate) || rate <= 0 || rate === Number(job.hourlyRate)) return;
    await updateJob(jobId, { hourlyRate: Math.round(rate * 100) / 100 });
    toast.success(`${claimDay(job.date, false)}: $${rate}/h, on the calendar too`);
  };
  /** A stub is believed; this one's shifts can count at the calendar's estimate instead. */
  const setUseEstimate = (s: ClaimStub, on: boolean) => {
    setClaimStubs(stubs.map(x => (x.id === s.id ? (on ? { ...x, useEstimate: true } : (({ useEstimate: _, ...rest }) => rest)(x)) : x)));
    toast.success(on ? `${s.employer}: the calendar's estimate counts` : `${s.employer}: the stub's ${claimMoney(s.gross)} counts`);
  };
  /**
   * Which calendar shifts a stub paid. The ones it didn't count from the
   * calendar. All of them again (or none named) goes back to the default.
   */
  const setShiftIds = (s: ClaimStub, ids: string[] | undefined, said: string) => {
    const before = stubs;
    setClaimStubs(stubs.map(x => (x.id === s.id ? (ids ? { ...x, shiftIds: ids } : (({ shiftIds: _, ...rest }) => rest)(x)) : x)));
    toast.success(said, { duration: 8000, action: { label: 'Undo', onClick: () => setClaimStubs(before) } });
  };
  const shiftDays = (ids: string[]) => [...new Set(ids.map(id => data.jobs.find(j => j.id === id)?.date).filter((d): d is string => !!d))]
    .sort().map(d => claimDay(d, false)).join(', ');
  const [editing, setEditing] = useState<{ id?: string; draft: StubDraft } | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  /** Which page of a PDF is being read, when it has more than one. */
  const [readingPage, setReadingPage] = useState<string | null>(null);
  /** What the found list was read from, to say so. */
  const [readFrom, setReadFrom] = useState('the photo');
  /**
   * Photos in a batch wait their turn to be painted over (anything private
   * out) before everything is read together: the pages ready so far, the
   * photos still to paint, and which one this is.
   */
  const [paintQueue, setPaintQueue] = useState<{ ready: string[]; photos: string[]; at: number; total: number } | null>(null);
  const folderRef = useRef<HTMLInputElement>(null);
  const [folderOk] = useState(canPickFolder);
  const [dropping, setDropping] = useState(false);
  // Stubs just added: said once the claim has placed them, naming the employer each went under.
  const [justAdded, setJustAdded] = useState<ClaimStub[] | null>(null);
  useEffect(() => {
    if (!justAdded) return;
    if (!justAdded.every(a => stubs.some(s => s.id === a.id))) return;
    setJustAdded(null);
    toast.success(stubsAddedText(justAdded, uses), { duration: 6000 });
  }, [justAdded, stubs, uses]);
  const [found, setFound] = useState<Found[] | null>(null);
  /** A read paycheck being changed in the list, before it's added. */
  const [fixing, setFixing] = useState<string | null>(null);
  /** The pictures the found list was read from: the photo, or each PDF page. */
  const [foundImages, setFoundImages] = useState<string[]>([]);
  /** Saving the confirmed stubs and their photos. */
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  /** The list of stubs, folded or open: remembered on this phone. */
  const [listOpen, setListOpen] = useState(() => {
    try { return localStorage.getItem(STUB_LIST_OPEN_KEY) === '1'; } catch { return false; }
  });
  useEffect(() => {
    try { localStorage.setItem(STUB_LIST_OPEN_KEY, listOpen ? '1' : '0'); } catch { /* only a convenience */ }
  }, [listOpen]);
  // Asked for from elsewhere (a stub's "show in the list"): open it.
  useEffect(() => {
    const open = () => setListOpen(true);
    window.addEventListener(OPEN_STUB_LIST_EVENT, open);
    return () => window.removeEventListener(OPEN_STUB_LIST_EVENT, open);
  }, []);

  // A week's "+": the form, set to that week, in view.
  useEffect(() => {
    if (!request) return;
    setFound(null);
    setEditing({ draft: { employer: '', start: request.start, end: request.end, hours: '', gross: '' } });
    sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [request?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  const readFor = useRef<{ paymentId: string; photoRef: string } | null>(null);
  const startNew = () => {
    // The last full week, to roll from.
    const lastWeek = iso(addDays(parseISO(weekEndingFor(localToday(), weekEnd)), -7));
    setFound(null);
    setEditing({ draft: { employer: '', start: iso(addDays(parseISO(lastWeek), -6)), end: lastWeek, hours: '', gross: '' } });
  };
  const edit = (s: ClaimStub) => setEditing({ id: s.id, draft: stubDraftOf(s) });
  /** A bulk stub: averaged over its weeks, or counted for its employer in no one week. */
  const setNoWeeks = (s: ClaimStub, on: boolean) => {
    setClaimStubs(stubs.map(x => (x.id === s.id ? (on ? { ...x, noWeeks: true } : (({ noWeeks: _, ...rest }) => rest)(x)) : x)));
    toast.success(on ? `${s.employer}: not averaged over its weeks` : `${s.employer}: averaged over its weeks`);
  };

  // The same as the trash on an employer's box.
  const remove = useRemoveClaimStub();

  /** What the reader finds on one picture. */
  const readOne = async (image: string): Promise<Record<string, unknown>[]> => {
    // Pasted text, not a picture.
    if (image.startsWith(PASTED)) {
      const resp = await aiFetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/parse-statement`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY}` },
        body: JSON.stringify({ text: image.slice(PASTED.length), type: 'paystubs' }),
      });
      const body = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(body.error || 'Could not read the stub');
      return Array.isArray(body.paystubs) ? body.paystubs : [];
    }
    const blob = await (await fetch(image)).blob();
    const small = await resizeImageForStorage(new File([blob], 'stubs.jpg', { type: blob.type || 'image/jpeg' }));
    const resp = await aiFetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/parse-statement`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY}` },
      body: JSON.stringify({ imageBase64: small.split(',')[1], mimeType: 'image/jpeg', type: 'paystubs' }),
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(body.error || 'Could not read the stubs');
    return Array.isArray(body.paystubs) ? body.paystubs : [];
  };

  /** Every paycheck in a photo, or on every page of a PDF, listed to confirm. */
  const readImages = async (images: string[]) => {
    setPhoto(null);
    setEditing(null);
    setReading(true);
    try {
      // One page that can't be read doesn't lose the others. A few are read
      // at once, and each keeps its place, so the list reads in page order.
      let failed: unknown = null;
      const results: Record<string, unknown>[][] = images.map(() => []);
      let next = 0;
      let done = 0;
      setReadingPage(images.length > 1 ? `0 of ${images.length} pages` : null);
      const worker = async () => {
        while (next < images.length) {
          const n = next++;
          try {
            results[n] = (await readOne(images[n])).map(r => ({ ...r, __image: n }));
          } catch (err) {
            failed = err;
          }
          done++;
          if (images.length > 1) setReadingPage(`${done} of ${images.length} pages`);
        }
      };
      await Promise.all(Array.from({ length: Math.min(READ_AT_ONCE, images.length) }, worker));
      const raw = results.flat();
      if (raw.length === 0 && failed) throw failed;
      const list: Found[] = raw.map((r, i) => {
        // Checked line by line, not trusted (owner, 2026-12-06): hours off the
        // hourly rows, the straight rate, every union line, the net against
        // gross less deductions, the payroll company, a "7/14 WK" period.
        const s = settleStubRead(r);
        // "PERIOD 7/14 WK": the claim week that day is in.
        const weekEnds = s.weekOf ? weekEndingFor(s.weekOf, weekEnd) : undefined;
        const start = isClaimDay(r.payPeriodStart) ? r.payPeriodStart : weekEnds ? iso(addDays(parseISO(weekEnds), -6)) : undefined;
        const end = isClaimDay(r.payPeriodEnd) ? r.payPeriodEnd : weekEnds;
        const [a, b] = start && end && end < start ? [end, start] : [start, end];
        const employer = (typeof r.employer === 'string' ? r.employer.trim() : '') || s.payrollCompany || '';
        const hours = s.hours && s.hours > 0 ? Math.round(s.hours * 1000) / 1000 : 0;
        // Gross and net read apart, and put right if read the wrong way round.
        const { gross, net } = settleGrossNet(Number(s.gross), s.net && s.net > 0 ? s.net : undefined);
        const more = Object.fromEntries(Object.entries({ payrollCompany: s.payrollCompany, job: s.job, dues: s.dues, duesLines: s.duesLines, tax: s.tax, vacation: s.vacation, vacationPercent: s.vacationPercent, netFixed: s.netFixed, netOff: s.netOff })
          .filter(([, v]) => v !== undefined)) as Found['more'];
        const paidOnRead = isClaimDay(r.checkDate) ? r.checkDate : undefined;
        const already = employer && a && b ? sameStub(stubs, { employer, start: a, end: b, paidOn: paidOnRead }) : undefined;
        const complete = !!employer && !!a && !!b && (hours > 0 || gross > 0);
        const days = a && b ? stubDays(r.hoursBreakdown, a, b) : undefined;
        const rate = s.rate && s.rate > 0 ? s.rate : undefined;
        const weeks = a && b ? stubWeeks(r.weekBreakdown, a, b) : undefined;
        const paidOn = isClaimDay(r.checkDate) ? r.checkDate : undefined;
        const image = Number.isInteger(r.__image) ? Number(r.__image) : undefined;
        const doubt = grossDoubt({ gross, net, hours, rate });
        return { key: `${i}`, employer, start: a, end: b, hours, gross, already, keep: complete && !already && !doubt, days, rate, weeks, paidOn, image, ...(more && Object.keys(more).length ? { more } : {}),
          ...(net ? { net } : {}), ...(doubt ? { doubt } : {}), ...(readFor.current ? { fromPayment: readFor.current.paymentId, photoRef: readFor.current.photoRef } : {}) };
      });
      // The same paycheck read twice off one image is one.
      const seen = new Set<string>();
      const unique = list.filter(f => {
        const k = `${f.employer.toLowerCase()}|${f.start}|${f.end}|${f.gross}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
      if (unique.length === 0) { toast.error("Couldn't find a paycheck in it. Add it by hand."); return; }
      setFoundImages(images);
      setFixing(null);
      setFound(unique);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not read the stubs');
    } finally {
      setReading(false);
      setReadingPage(null);
    }
  };

  // Painted over: read every paycheck in it, and list them to confirm.
  const readPhoto = (edited: string) => readImages([edited]);

  // A payment's stub photo: read for its gross, into the list to confirm.
  useEffect(() => {
    if (!readRequest) return;
    readFor.current = { paymentId: readRequest.paymentId, photoRef: readRequest.photoRef };
    setReadFrom("the payment's stub photo");
    sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    void readImages([readRequest.url]).finally(() => { readFor.current = null; });
  }, [readRequest?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps


  /**
   * Stubs in any number of files: PDFs, photos, or a whole folder. A PDF has
   * nothing to paint out on the phone, so its pages go straight to the reader,
   * as on a shift. Photos are painted over first, one at a time, and then
   * everything is read together into one list to confirm.
   */
  const readFiles = async (picked: File[]) => {
    if (reading || picked.length === 0) return;
    const { files, skipped } = readableFiles(picked);
    if (skipped > 0) toast.info(`Left out ${skipped} file${skipped === 1 ? '' : 's'} that ${skipped === 1 ? "isn't a PDF or a photo" : "aren't PDFs or photos"}`);
    if (files.length === 0) { toast.error('A photo, screenshot or PDF of the stubs, please.'); return; }
    // One photo: painted over, then read, as before.
    if (files.length === 1 && !isPdf(files[0])) {
      setReadFrom('the photo');
      setPhoto(await readFileAsDataUrl(files[0]));
      return;
    }
    setReadFrom(files.length === 1 ? 'the PDF' : `${files.length} files`);
    setFound(null);
    setEditing(null);
    setReading(true);
    const ready: string[] = [];
    const photos: string[] = [];
    let unopened = 0;
    let cut = false;
    for (const [n, file] of files.entries()) {
      const room = MAX_BATCH_PAGES - ready.length - photos.length;
      if (room <= 0) { cut = true; break; }
      setReadingPage(files.length > 1 ? `opening ${n + 1} of ${files.length}` : 'opening the PDF');
      try {
        if (isPdf(file)) {
          const { pages, total } = await pdfPageImages(file, Math.min(MAX_PDF_PAGES, room));
          if (pages.length === 0) throw new Error('empty');
          if (total > pages.length) {
            cut = true;
            if (files.length === 1) toast.info(`Reading the first ${pages.length} of its ${total} pages`);
          }
          ready.push(...pages);
        } else {
          photos.push(await readFileAsDataUrl(file));
        }
      } catch (err) {
        console.error(err);
        unopened++;
      }
    }
    setReading(false);
    setReadingPage(null);
    if (unopened > 0) toast.error(files.length === 1 ? 'Could not open that PDF. A screenshot of it works too.' : `Couldn't open ${unopened} of the files. A screenshot works too.`);
    if (cut && files.length > 1) toast.info(`Reading the first ${MAX_BATCH_PAGES} pages. Add the rest after.`);
    if (photos.length > 0) {
      setPaintQueue({ ready, photos: photos.slice(1), at: 1, total: photos.length });
      setPhoto(photos[0]);
      return;
    }
    if (ready.length > 0) await readImages(ready);
  };

  // Stub text pasted in the Calendar's box, read once.
  const textDone = useRef<number | null>(null);
  useEffect(() => {
    if (!textRequest?.text || textDone.current === textRequest.nonce || reading) return;
    textDone.current = textRequest.nonce;
    sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setReadFrom('the pasted text');
    void readImages([PASTED + textRequest.text]);
  }, [textRequest?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  // Stub files from the Calendar's box, read once each.
  const filesDone = useRef<number | null>(null);
  useEffect(() => {
    if (!filesRequest || filesDone.current === filesRequest.nonce) return;
    filesDone.current = filesRequest.nonce;
    sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    void readFiles(filesRequest.files);
  }, [filesRequest?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  /** A photo of the batch painted over (or skipped): on to the next, or read the lot. */
  const nextInQueue = (edited: string | null) => {
    if (!paintQueue) return;
    const ready = edited ? [...paintQueue.ready, edited] : paintQueue.ready;
    if (paintQueue.photos.length > 0) {
      setPaintQueue({ ready, photos: paintQueue.photos.slice(1), at: paintQueue.at + 1, total: paintQueue.total });
      setPhoto(paintQueue.photos[0]);
      return;
    }
    setPaintQueue(null);
    setPhoto(null);
    if (ready.length > 0) void readImages(ready);
  };

  const pickPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = [...(e.target.files ?? [])];
    e.target.value = '';
    void readFiles(picked);
  };

  /** Files or a folder dropped on the box, on a computer. */
  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDropping(false);
    void readFiles(await filesFromDrop(e.dataTransfer));
  };

  const confirmFound = async () => {
    if (!found || saving) return;
    setSaving(true);
    try {
      const now = new Date().toISOString();
      const kept = found.filter(f => f.keep && f.employer && f.start && f.end);
      // Each picture a kept stub was read from goes up once, private to the
      // account, and every stub read off it keeps it as its proof.
      const photos = new Map<number, string | null>();
      const pictures = [...new Set(kept.filter(f => !f.photoRef).map(f => f.image).filter((n): n is number => n != null && !!foundImages[n] && !foundImages[n].startsWith(PASTED)))];
      if (user) {
        for (const n of pictures) photos.set(n, await saveClaimStubPhoto(foundImages[n], user.id, `claim-${n}`));
        if ([...photos.values()].some(ref => !ref)) toast.error("Couldn't keep every photo. The stubs are added: add a photo from a stub's Stub tag.");
      } else if (pictures.length > 0) {
        toast.info('Sign in to keep the photos with your stubs');
      }
      let list = stubsNow.current;
      const added: ClaimStub[] = [];
      for (const f of kept) {
        if (!f.employer || !f.start || !f.end || sameStub(list, { employer: f.employer, start: f.start, end: f.end, paidOn: f.paidOn })) continue;
        const photo = f.photoRef ?? (f.image != null ? photos.get(f.image) : null);
        list = [...list, {
          id: crypto.randomUUID(), employer: f.employer, start: f.start, end: f.end, hours: f.hours, gross: f.gross, createdAt: now,
          ...(f.days ? { days: f.days } : {}), ...(f.rate ? { rate: f.rate } : {}),
          ...(f.weeks ? { weeks: f.weeks } : {}), ...(f.paidOn ? { paidOn: f.paidOn } : {}),
          ...(photo ? { photo } : {}),
          ...(f.net ? { net: f.net } : {}), ...(f.fromPayment ? { fromPayment: f.fromPayment } : {}),
          ...(f.note ? { note: f.note } : {}), ...(f.noWeeks ? { noWeeks: true } : {}),
          ...(f.shiftIds?.length ? { shiftIds: f.shiftIds } : {}),
          ...(f.more?.payrollCompany ? { payrollCompany: f.more.payrollCompany } : {}), ...(f.more?.job ? { job: f.more.job } : {}),
          ...(f.more?.dues ? { dues: f.more.dues } : {}), ...(f.more?.duesLines ? { duesLines: f.more.duesLines } : {}),
          ...(f.more?.tax ? { tax: f.more.tax } : {}), ...(f.more?.vacation ? { vacation: f.more.vacation } : {}),
          ...(f.more?.vacationPercent ? { vacationPercent: f.more.vacationPercent } : {}),
        }];
        added.push(list[list.length - 1]);
      }
      setClaimStubs(list);
      // The shifts a stub was picked as paying are paid, on its pay date
      // (owner, 2026-12-06: "Yes, mark them paid"), unless a payment has
      // reached them since. The same payment Mark paid makes, or the stub's
      // own take-home when it was read.
      const madeIds: string[] = [];
      let marked = 0;
      let undated = 0;
      for (const st of added) {
        if (!st.shiftIds?.length) continue;
        const worked = data.jobs.filter(j => st.shiftIds!.includes(j.id) && !paidIds.has(j.id));
        const payment = stubPaidPayment(worked, st, data.jobs, data.employers, prefs.payer);
        if (!payment) { if (worked.length > 0) undated++; continue; }
        madeIds.push((await addIncome(payment)).id);
        marked += worked.length;
      }
      if (madeIds.length > 0) {
        const days = [...new Set(added.filter(a => a.shiftIds?.length && a.paidOn).map(a => claimDay(a.paidOn!, false)))].join(', ');
        toast.success(`Marked ${marked} shift${marked === 1 ? '' : 's'} paid on ${days}`, {
          duration: 8000, action: { label: 'Undo', onClick: () => { for (const id of madeIds) void deleteIncome(id); } },
        });
      }
      if (undated > 0) toast.info("No pay date on it, so its shifts aren't marked paid. Mark paid on the calendar asks the day.");
      setFound(null);
      setFoundImages([]);
      if (added.length) setJustAdded(added);
      else toast.success('Nothing new to add');
    } finally {
      setSaving(false);
    }
  };

  // A read paycheck, changed right in the list: its employer, figures and
  // dates, kept with its photo, its days and weeks (while its dates hold),
  // and the payment it came from. Changed, it's been looked at: ticked,
  // unless it's now one already kept (owner, 2026-12-05: "sometimes it puts
  // the wrong employer or number and i'm not able to change it easy").
  const fixFound = (f: Found) => { setFixing(f.key); setEditing(null); };
  const applyFix = (f: Found, v: StubValues) => {
    const samePeriod = f.start === v.start && f.end === v.end;
    const already = sameStub(stubsNow.current, { employer: v.employer, start: v.start, end: v.end, paidOn: v.paidOn });
    const { doubt: _d, already: _a, net: _n, paidOn: _p, note: _o, noWeeks: _w, days, weeks, ...rest } = f;
    setFound(cur => cur && cur.map(x => (x.key !== f.key ? x : {
      ...rest, ...v, keep: !already,
      ...(already ? { already } : {}),
      ...(samePeriod && days ? { days } : {}),
      ...(samePeriod && weeks ? { weeks } : {}),
    })));
  };

  // A read paycheck missing its numbers: the calendar's unpaid shifts it may
  // have paid, from its pay period or the month before its date, matched the
  // way a payment is (owner, 2026-12-06). Not shifts a payment or another
  // stub already stands for, nor ones picked for another paycheck here.
  const offersFor = useMemo(() => {
    const out = new Map<string, { window: OfferWindow | null; offers: StubShiftOffer[]; nearest?: ReturnType<typeof nearestOutsidePeriod> }>();
    if (!found) return out;
    const tied = new Set([...stubs.flatMap(s => s.shiftIds ?? []), ...uses.flatMap(u => (u.covered ?? []).map(c => c.jobId))]);
    for (const f of found) {
      // A stub read in full is offered its shifts too: its employer may be
      // printed another way than the calendar's (a payroll company's stub),
      // and only a pick ties it to the shift card and marks it paid.
      if (f.already) continue;
      const taken = new Set([...tied, ...found.filter(o => o.key !== f.key).flatMap(o => o.shiftIds ?? [])]);
      // From what was read, not from what a pick filled in.
      const was = f.read ?? f;
      const stub = { employer: was.employer, payrollCompany: f.more?.payrollCompany, start: was.start, end: was.end, paidOn: f.paidOn, gross: f.gross, days: f.days?.map(d => d.date) };
      const ctx = { allJobs: data.jobs, employers: data.employers, payer: prefs.payer, paidJobIds: paidIds, taken };
      const offers = stubShiftOffers(stub, ctx);
      out.set(f.key, {
        window: stubOfferWindow(stub),
        offers,
        ...(offers.length === 0 ? { nearest: nearestOutsidePeriod(stub, ctx) } : {}),
      });
    }
    return out;
  }, [found, stubs, uses, data.jobs, data.employers, prefs.payer, paidIds]);

  /**
   * The project it paid, picked: it goes under that project's employer, its
   * missing dates and hours come from those shifts, and it's linked to them,
   * on the claim and on their cards. A gross not read stays empty: the
   * shifts' estimate counts until it's typed in.
   */
  const pickOffer = (f: Found, o: StubShiftOffer) => setFound(cur => cur && cur.map(x => {
    if (x.key !== f.key) return x;
    const read = x.read ?? { employer: x.employer, start: x.start, end: x.end, hours: x.hours, note: x.note };
    const period = !!(read.start && read.end);
    const start = period ? read.start! : o.shifts[0].date;
    const end = period ? read.end! : o.shifts[o.shifts.length - 1].date;
    const readName = read.employer.trim();
    const renamed = !!readName && readName.toLowerCase() !== o.employer.toLowerCase();
    const already = sameStub(stubsNow.current, { employer: o.employer, start, end, paidOn: x.paidOn });
    const { already: _a, ...rest } = x;
    return {
      ...rest, read, employer: o.employer, start, end, hours: read.hours > 0 ? read.hours : o.hours,
      shiftIds: o.shifts.map(j => j.id), offerKey: o.key,
      note: renamed && !read.note ? `Read as ${readName}` : read.note,
      keep: !already && !x.doubt, ...(already ? { already } : {}),
    };
  }));
  /** Picked again: back to what was read. */
  const unpick = (f: Found) => setFound(cur => cur && cur.map(x => {
    if (x.key !== f.key || !x.read) return x;
    const { read, shiftIds: _s, offerKey: _o, already: _a, ...rest } = x;
    return { ...rest, ...read, keep: false };
  }));

  /**
   * A counted stub onto the calendar: a past shift on each day it lists, so
   * its work is on the calendar too. It then matches them, so nothing counts
   * twice. A day that already has that shift isn't added again.
   */
  const toCalendar = async (stub: ClaimStub) => {
    const shifts = stubShifts(stub, new Date().toISOString());
    let added = 0;
    for (const job of shifts) if (await addJob(job)) added++;
    toast.success(added ? `Added ${added} shift${added === 1 ? '' : 's'} to the calendar, marked as from the pay stub` : 'Those days are already on the calendar');
  };

  const listed = [...stubs].sort((a, b) => b.end.localeCompare(a.end));
  /** One paycheck that looks saved under two names: said at the top, folded or not. */
  const twice = stubsSavedTwice(stubs);
  const [twicePhoto, setTwicePhoto] = useState<string | null>(null);
  const keeping = found?.filter(f => f.keep).length ?? 0;

  return (
    <section ref={sectionRef} data-testid="claim-stubs"
      className={cn('neon-well space-y-2.5 p-3', dropping && 'outline outline-2 outline-dashed outline-[hsl(var(--sc-label))]')}
      onDragOver={e => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); setDropping(true); } }}
      onDragLeave={e => { if (e.currentTarget === e.target) setDropping(false); }}
      onDrop={e => void onDrop(e)}>
      <div className="flex items-center justify-between gap-2">
        {/* The list folds away under its heading; the count shows either way. */}
        <button type="button" onClick={() => setListOpen(o => !o)} disabled={listed.length === 0} aria-expanded={listOpen}
          data-testid="stub-list-toggle" className="min-w-0 text-left">
          <p className="neon-heading flex items-center gap-1 text-[hsl(var(--sc-head))]">
            Pay stubs{stubs.length > 0 ? ` · ${stubs.length}` : ''}
            {listed.length > 0 && <ChevronDown size={13} className={cn('shrink-0 transition-transform', listOpen && 'rotate-180')} aria-hidden />}
          </p>
          <p className="mt-0.5 text-[11px] text-mono text-muted-foreground">
            {listed.length > 0 && !listOpen ? 'For work that isn\'t on the calendar. Tap to see them.' : 'For work that isn\'t on the calendar.'}
          </p>
        </button>
        <div className="flex shrink-0 gap-1.5">
          <button type="button" onClick={() => fileRef.current?.click()} data-testid="stub-photo" disabled={reading}
            className="pixel-button pick-off flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold text-mono">
            {reading ? <Loader2 size={13} className="animate-spin" aria-hidden /> : <Camera size={13} aria-hidden />} Photos/PDFs
          </button>
          {folderOk && (
            <button type="button" onClick={() => folderRef.current?.click()} data-testid="stub-folder" disabled={reading}
              title="Every PDF and photo in a folder" className="pixel-button pick-off flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold text-mono">
              <FolderOpen size={13} aria-hidden /> Folder
            </button>
          )}
          {!editing && (
            <button type="button" onClick={startNew} data-testid="stub-add"
              className="pixel-button pick-off flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold text-mono">
              <Plus size={13} aria-hidden /> Add
            </button>
          )}
        </div>
        <input ref={fileRef} type="file" multiple accept="image/*,application/pdf,.pdf" className="hidden" onChange={pickPhoto} data-testid="stub-file" />
        <input ref={folderRef} type="file" multiple className="hidden" onChange={pickPhoto} data-testid="stub-folder-input"
          {...({ webkitdirectory: '', directory: '' } as Record<string, string>)} />
      </div>

      {/* Paint out anything private before it's read. */}
      {photo && paintQueue && (
        <p className="text-[11px] text-mono text-muted-foreground" data-testid="stub-paint-count">
          Photo {paintQueue.at} of {paintQueue.total}. Paint out anything private, then tap Use. Cancel skips it.
        </p>
      )}
      {photo && (paintQueue
        ? <StubEditor key={paintQueue.at} source={photo} onCancel={() => nextInQueue(null)} onDone={edited => nextInQueue(edited)} />
        : <StubEditor source={photo} onCancel={() => setPhoto(null)} onDone={edited => void readPhoto(edited)} />)}
      {reading && <p className="text-[11px] text-mono text-muted-foreground" data-testid="stub-reading">Reading every paycheck in it…{readingPage ? ` (${readingPage})` : ''}</p>}

      {/* What the reader found: every paycheck, to confirm before it's kept. */}
      {found && (
        <div className="space-y-2 border-t border-[hsl(var(--sc-head)/0.3)] pt-2.5" data-testid="stub-found">
          <p className={LABEL}>Read from {readFrom} · {found.length} paycheck{found.length === 1 ? '' : 's'}</p>
          <p className="text-[11px] text-mono text-muted-foreground">Check each against {readFrom === 'the photo' || readFrom === 'the PDF' ? readFrom : 'the stubs'}. Ticked ones are added.{found.some(f => !isComplete(f) && !f.already) ? ' One missing its numbers: tap the shifts it paid, or its box to fill it in.' : ''}</p>
          <ul className="space-y-1.5">
            {found.map(f => {
              const complete = isComplete(f);
              return (
                <li key={f.key} className={cn('flex items-start gap-2.5 border px-2.5 py-2 text-[12px] text-mono', f.keep ? 'border-[hsl(140_100%_52%/0.6)]' : 'border-border/60 opacity-80')}
                  data-testid="stub-found-row" data-found-key={f.key}>
                  {/* Always tappable (owner, 2026-12-06: "i'm not able to highlight/check mark the entry"):
                      one still missing its numbers opens them to fill in. */}
                  <button type="button" disabled={!!f.already} aria-pressed={f.keep} data-testid="stub-found-keep"
                    aria-label={complete ? `${f.keep ? 'Keeping' : 'Not keeping'} ${f.employer || 'this paycheck'}` : `Fill in ${f.employer || 'this paycheck'} to keep it`}
                    onClick={() => (complete ? setFound(cur => cur && cur.map(x => (x.key === f.key ? { ...x, keep: !x.keep } : x))) : fixFound(f))}
                    className={cn('mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center border', f.keep
                      ? 'border-dot-paid bg-dot-paid/20 text-dot-paid' : complete ? 'border-[hsl(var(--sc-label)/0.6)] text-transparent' : 'border-dashed border-[hsl(46_100%_58%)] text-transparent', f.already && 'opacity-40')}>
                    <Check size={15} strokeWidth={3} aria-hidden />
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate font-bold" style={{ color: f.employer ? colourOf(f.employer) : undefined }}>{f.employer || 'No employer read'}</span>
                      <span className="flex shrink-0 items-baseline gap-1">
                        <span className="neon-title font-bold">{f.gross ? claimMoney(f.gross) : 'no gross'}</span>
                        <button type="button" onClick={() => (fixing === f.key ? setFixing(null) : fixFound(f))} aria-expanded={fixing === f.key}
                          aria-label={`Change what was read for ${f.employer || 'this paycheck'}`} data-testid="stub-found-edit"
                          className="self-center p-1 text-[hsl(var(--sc-label))] active:opacity-70">
                          <Pencil size={13} aria-hidden />
                        </button>
                      </span>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      {f.start && f.end ? periodText(f.start, f.end) : f.end ? `period ending ${claimDay(f.end, false)}` : 'no pay period read'}
                      {' · '}{f.hours ? `${f.hours} h` : 'no hours'}
                      {f.days && ` · lists ${f.days.length} day${f.days.length === 1 ? '' : 's'}`}
                      {f.weeks && ` · ${f.weeks.length} week${f.weeks.length === 1 ? '' : 's'} on it`}
                      {f.paidOn && ` · paid ${claimDay(f.paidOn, false)}`}
                    </p>
                    {(() => {
                      const why = outsideClaim(f.start, f.end, prefs.claimRange);
                      return why && (
                        <p className="text-[11px] text-mono" data-testid="stub-found-outside">
                          <span className={cn(TAG, GOLD)}>Outside your dates</span> <span className="text-muted-foreground">{why}</span>
                        </p>
                      );
                    })()}
                    {f.net ? <p className="text-[11px] text-muted-foreground" data-testid="stub-found-net">Take-home {claimMoney(f.net)} · not counted (the claim is gross)</p> : null}
                    <StubMore more={f.more} rate={f.rate} testId="stub-found-more" />
                    {f.doubt && (
                      <button type="button" onClick={() => fixFound(f)} className="mt-0.5 block text-left text-[11px] text-dot-overdue underline" data-testid="stub-found-doubt">
                        <span className={cn(TAG, 'border-dot-overdue text-dot-overdue')}>Gross?</span> {f.doubt} Tap to fix it.
                      </button>
                    )}
                    {f.already && <p className="text-[11px] text-muted-foreground"><span className={cn(TAG, 'border-border text-muted-foreground')}>Already have it</span> not added twice</p>}
                    {f.note && <p className="text-[11px] text-muted-foreground">“{f.note}”</p>}
                    {fixing === f.key && (
                      <ClaimStubForm initial={foundDraft(f)} employerNames={employerNames} onSubmit={v => applyFix(f, v)} className="mt-2"
                        // The form folds away: back to the paycheck just changed, or Safari is left far below it.
                        onDone={() => { setFixing(null); requestAnimationFrame(() => document.querySelector(`[data-found-key="${f.key}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })); }} />
                    )}
                    {!complete && !f.already && fixing !== f.key && (
                      <button type="button" onClick={() => fixFound(f)} className="mt-0.5 text-[11px] text-[hsl(var(--sc-label))] underline">
                        Missing {[!f.employer && 'employer', !(f.start && f.end) && 'pay period', !(f.hours || f.gross) && 'hours or gross'].filter(Boolean).join(', ')}: fill in
                      </button>
                    )}
                    {f.offerKey && (
                      <p className="mt-0.5 text-[11px] text-muted-foreground" data-testid="stub-found-paid">
                        {f.paidOn && f.paidOn <= localToday()
                          ? <>Adding it marks {f.shiftIds?.length === 1 ? 'that shift' : `those ${f.shiftIds?.length ?? 0} shifts`} paid on {claimDay(f.paidOn, false)}{f.net ? `, at its take-home ${claimMoney(f.net)}` : ': their estimate until the real check comes in'}.</>
                          : <>No pay date read: add it (pencil) to mark those shifts paid too.</>}
                      </p>
                    )}
                    {f.offerKey && !(f.gross > 0) && (
                      <p className="mt-0.5 text-[11px] text-muted-foreground" data-testid="stub-found-estimate">No gross read: the shifts' estimate counts on the claim until you type it in (pencil).</p>
                    )}
                    {(() => {
                      const o = offersFor.get(f.key);
                      if (!o?.window || fixing === f.key || (isComplete(f) && !f.offerKey && o.offers.length === 0 && !o.nearest)) return null;
                      const where = o.window.by === 'period' ? `in its pay period, ${periodText(o.window.from, o.window.through)}` : `in the month before ${claimDay(o.window.date, false)}`;
                      // Nothing in the period: the nearest shift outside it, so it's plain why.
                      const near = o.offers.length === 0 ? o.nearest : undefined;
                      return (
                        <div className="mt-1.5 space-y-1" data-testid="stub-offers">
                          <p className="text-[11px] text-muted-foreground">{o.offers.length > 0 ? `Unpaid shifts ${where}. Tap the one it paid:` : `No unpaid shifts on the calendar ${where}.`}</p>
                          {near && (
                            <p className="text-[11px] text-dot-overdue" data-testid="stub-offer-near">
                              Nearest: {near.job.name?.trim() || near.job.client} on {claimDay(near.job.date, false)}, {outsideText(near.days)}{near.paid ? ', and a payment already covers it' : ''}.
                              {' '}If the stub's dates were read wrong, fix them (pencil).
                            </p>
                          )}
                          {o.offers.map(offer => {
                            const on = f.offerKey === offer.key;
                            const first = offer.shifts[0].date;
                            const last = offer.shifts[offer.shifts.length - 1].date;
                            const agreed = offer.match.parts.filter(p => p.points > 0 && OFFER_TAGS[p.label]).map(p => OFFER_TAGS[p.label]);
                            return (
                              <button key={offer.key} type="button" aria-pressed={on} data-testid="stub-offer"
                                onClick={() => (on ? unpick(f) : pickOffer(f, offer))}
                                className={cn('block w-full border px-2 py-1.5 text-left text-[11px] text-mono active:opacity-70',
                                  on ? 'border-dot-paid bg-dot-paid/10' : 'border-[hsl(var(--sc-label)/0.5)]')}>
                                <span className="flex items-baseline gap-1.5">
                                  {on && <Check size={12} strokeWidth={3} className="shrink-0 self-center text-dot-paid" aria-hidden />}
                                  <span className="min-w-0 truncate font-bold">{offer.name}</span>
                                  <span className="ml-auto shrink-0 font-bold">est. {claimMoney(offer.estimate)}</span>
                                </span>
                                <span className="block text-muted-foreground">
                                  {offer.employer} · {first === last ? claimDay(first, false) : `${claimDay(first, false)} to ${claimDay(last, false)}`} · {offer.shifts.length} shift{offer.shifts.length === 1 ? '' : 's'} · {offer.hours} h
                                </span>
                                {agreed.length > 0 && <span className="block text-dot-paid">{agreed.join(' · ')}</span>}
                              </button>
                            );
                          })}
                        </div>
                      );
                    })()}
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="flex gap-2">
            <button type="button" onClick={() => setFound(null)} className="pixel-button pick-off flex-1 py-1.5 text-[11px] font-bold text-mono">Cancel</button>
            <button type="button" onClick={() => void confirmFound()} disabled={keeping === 0 || saving} data-testid="stub-found-confirm"
              className="pixel-button pick-on flex-1 py-1.5 text-[11px] font-bold text-mono disabled:opacity-40">
              {saving ? 'Saving the stubs and photos…' : `Add ${keeping} stub${keeping === 1 ? '' : 's'}`}
            </button>
          </div>
        </div>
      )}

      {twice.length > 0 && (
        <div className="space-y-2 border border-dot-overdue p-2.5" role="alert" data-testid="stubs-saved-twice">
          <p className="text-[11px] text-mono leading-snug">
            <span className={cn(TAG, 'border-dot-overdue text-dot-overdue')}>Saved twice?</span>{' '}
            {twice.length === 1 ? 'Two stubs have' : `${twice.length} pairs of stubs have`} the same gross and pay period under different employer names:
            likely one paycheck. Both are on the claim until one is removed. Check what each stub says and keep the right one.
          </p>
          {twice.map(([a, b]) => (
            <ul key={a.id + b.id} className="space-y-2 border-t border-border/60 pt-2" data-testid="stubs-twice-pair">
              {[a, b].map(s => (
                <li key={s.id} className="space-y-1 text-[11px] text-mono">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="min-w-0 truncate font-bold" style={{ color: colourOf(s.employer) }}>{s.employer}</span>
                    <span className="shrink-0 font-bold">{claimMoney(s.gross)}</span>
                  </div>
                  <p className="text-muted-foreground">{periodText(s.start, s.end)} · {s.hours} h{s.paidOn ? ` · paid ${claimDay(s.paidOn, false)}` : ''}{s.net ? ` · take-home ${claimMoney(s.net)}` : ''}</p>
                  <div className="flex gap-1.5">
                    <button type="button" disabled={!s.photo} onClick={() => setTwicePhoto(p => (p === s.id ? null : s.id))} data-testid="twice-photo"
                      className={cn('pixel-button flex-1 py-1 text-[11px] font-bold', twicePhoto === s.id ? 'pick-on' : 'pick-off')}>
                      {s.photo ? (twicePhoto === s.id ? 'Hide stub' : 'See stub') : 'No photo saved'}
                    </button>
                    <button type="button" onClick={() => remove(s)} data-testid="twice-remove"
                      className="pixel-button pick-off flex-1 py-1 text-[11px] font-bold">Remove this one</button>
                  </div>
                  {twicePhoto === s.id && s.photo && <StubPhoto photoRef={s.photo} />}
                </li>
              ))}
            </ul>
          ))}
        </div>
      )}

      {editing && (
        <ClaimStubForm key={JSON.stringify(editing)} initial={editing.draft} id={editing.id} employerNames={employerNames} onDone={() => setEditing(null)} />
      )}

      {listed.length > 0 && listOpen && (
        <ul className="divide-y divide-[hsl(var(--sc-head)/0.2)] border-t border-[hsl(var(--sc-head)/0.3)]" data-testid="stub-list">
          {listed.map(s => (
            <li key={s.id} id={`claim-stub-${s.id}`} className="py-2 transition-colors">
              <div className="flex items-baseline justify-between gap-2">
                <span className="neon-soft min-w-0 truncate text-[13px] font-bold text-mono" style={{ color: colourOf(s.employer) }}>{s.employer}</span>
                <span className="neon-title shrink-0 text-[13px] font-bold text-mono">{claimMoney(s.gross)}</span>
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] text-mono text-muted-foreground">
                <span className="min-w-0 truncate">Worked {periodText(s.start, s.end)} · {s.hours} h{s.paidOn ? ` · paid ${claimDay(s.paidOn, false)}` : ''}</span>
                <span className="flex shrink-0 items-center gap-1">
                  <button type="button" onClick={() => edit(s)} aria-label={`Edit the ${s.employer} stub`} className="p-1 hover:text-foreground"><Pencil size={13} /></button>
                  <button type="button" onClick={() => remove(s)} aria-label={`Remove the ${s.employer} stub`} className="p-1 hover:text-dot-late"><Trash2 size={13} /></button>
                </span>
              </div>
              {s.note && <p className="text-[11px] text-mono text-muted-foreground" data-testid="stub-note-shown">“{s.note}”</p>}
              {s.net ? <p className="text-[11px] text-mono text-muted-foreground">Take-home {claimMoney(s.net)} · not counted</p> : null}
              <StubMore more={s} testId="stub-list-more" />
              {grossDoubt(s) && (
                <button type="button" onClick={() => edit(s)} className="mt-0.5 block text-left text-[11px] text-mono text-dot-overdue underline" data-testid="stub-doubt">
                  <span className={cn(TAG, 'border-dot-overdue text-dot-overdue')}>Gross?</span> {grossDoubt(s)} Tap to fix it.
                </button>
              )}
              <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-mono" data-testid="stub-status">
                <StubStatus use={uses.find(u => u.stub.id === s.id)} stub={s} range={prefs.claimRange} />
              </p>
              {/* Far from the calendar: worth a look, and why. */}
              {(() => {
                const c = uses.find(u => u.stub.id === s.id)?.check;
                if (!c?.farOff) return null;
                const why = c.hours !== undefined && c.hours >= 1
                  ? `${c.hours} h on the stub aren't on the calendar: a shift may be missing`
                  : c.hours !== undefined && c.hours <= -1
                    ? `the calendar has ${-c.hours} h more than the stub: a shift may be on the wrong stub, or the stub is for part of it`
                    : `${claimMoney(Math.abs(c.gross))} ${c.gross > 0 ? 'more' : 'less'} than the calendar's estimate for the same hours: a rate may be off`;
                return (
                  <p className="mt-0.5 flex flex-wrap items-baseline gap-1.5 text-[11px] text-mono" data-testid="stub-far-off">
                    <span className={cn(TAG, 'border-dot-overdue text-dot-overdue')}>Check</span>
                    <span className="text-dot-overdue">{why}</span>
                  </p>
                );
              })()}
              {/* Its hours fit only some of the shifts in its dates: offer to keep it to those. */}
              {(() => {
                const use = uses.find(u => u.stub.id === s.id);
                if (!use?.fits?.length || !use.covered?.length) return null;
                const others = use.covered.length - use.fits.length;
                return (
                  <div className="mt-1.5 space-y-1.5 border border-[hsl(46_100%_58%/0.5)] p-2" data-testid="stub-fits">
                    <p className="text-[11px] text-mono leading-snug">
                      The stub's {s.hours} h fit <span className="font-bold">{shiftDays(use.fits)}</span>. The other {others} shift{others === 1 ? '' : 's'} in its dates look like they were on another check, and would count from the calendar.
                    </p>
                    <button type="button" onClick={() => setShiftIds(s, use.fits, `${s.employer}: the stub pays ${shiftDays(use.fits!)} only`)} data-testid="stub-fits-keep"
                      className="pixel-button pick-on w-full py-1.5 text-[11px] font-bold text-mono">
                      Keep this stub to {shiftDays(use.fits)}
                    </button>
                  </div>
                );
              })()}
              {/* Shifts in its dates you said it didn't pay: they count from the calendar. */}
              {(() => {
                const use = uses.find(u => u.stub.id === s.id);
                if (!use?.left?.length) return null;
                return (
                  <div className="mt-1.5 space-y-1 border border-[hsl(var(--sc-label)/0.25)] p-2" data-testid="stub-left">
                    <p className={LABEL}>Not on this stub · count from the calendar</p>
                    {use.left.map(c => (
                      <div key={c.jobId} className="flex items-center justify-between gap-2 text-[12px] text-mono" data-testid="stub-left-shift">
                        <span>{claimDay(c.date)} · {c.hours} h · est. {claimMoney(c.estimate)}</span>
                        <button type="button" onClick={() => {
                          const next = [...(s.shiftIds ?? []), c.jobId];
                          const all = next.length >= (use.covered?.length ?? 0) + use.left!.length;
                          setShiftIds(s, all ? undefined : next, `${claimDay(c.date, false)} is on the ${s.employer} stub again`);
                        }} className="shrink-0 text-[11px] font-bold text-[hsl(var(--sc-head))] active:opacity-70" data-testid="stub-left-add">
                          On this stub
                        </button>
                      </div>
                    ))}
                  </div>
                );
              })()}
              {/* On the calendar: each shift it covers, its estimate and its part of the stub, and which counts. */}
              {(() => {
                const use = uses.find(u => u.stub.id === s.id);
                if (use?.status !== 'calendar' || !use.covered?.length) return null;
                const diff = s.gross - use.estimate;
                return (
                  <details className="group mt-1.5 border border-[hsl(var(--sc-label)/0.35)]" data-testid="stub-covered">
                    {/* Folded until tapped: which figure counts shows either way. */}
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-2 p-2 [&::-webkit-details-marker]:hidden" data-testid="stub-covered-toggle">
                      <span className="min-w-0">
                        <span className={cn(LABEL, 'block')}>Shifts it covers · {use.covered.length}</span>
                        <span className="block text-[11px] text-mono text-muted-foreground">
                          Counted: {use.usesPay ? `the stub's ${claimMoney(s.gross)} (estimate ${claimMoney(use.estimate)})` : `the estimate, ${claimMoney(use.estimate)} · stub says ${claimMoney(s.gross)}`}
                        </span>
                      </span>
                      <ChevronDown size={15} className="shrink-0 text-[hsl(var(--sc-label))] transition-transform group-open:rotate-180" aria-hidden />
                    </summary>
                    <div className="space-y-1.5 px-2 pb-2">
                    <ul className="divide-y divide-[hsl(var(--sc-label)/0.15)]">
                      {use.covered.map(c => (
                        <li key={c.jobId} className="space-y-0.5 py-1.5 text-[12px] text-mono" data-testid="stub-covered-shift">
                          <div className="flex items-baseline justify-between gap-2">
                            <button type="button" onClick={() => openShiftAndReturn(navigate, c.jobId, { path: '/benefits/unemployment' })} className="flex min-w-0 items-center gap-0.5 text-left font-bold text-[hsl(var(--sc-label))]"
                              aria-label={`Open the shift on ${claimDay(c.date, false)}`}>
                              <span className="truncate">{claimDay(c.date)} · {c.hours} h</span><ChevronRight size={13} className="shrink-0" aria-hidden />
                            </button>
                            <span className={cn('shrink-0', use.usesPay ? 'text-muted-foreground line-through' : 'neon-title font-bold')}>est. {claimMoney(c.estimate)}</span>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <label className="flex items-center gap-1 text-muted-foreground">
                              Rate $
                              <input key={`${c.jobId}-${c.rate ?? ''}`} defaultValue={c.rate ?? ''} inputMode="decimal" aria-label={`Rate for ${claimDay(c.date, false)}`}
                                onBlur={e => void setRate(c.jobId, e.target.value)} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                                data-testid="stub-covered-rate"
                                className="w-16 border border-[hsl(var(--sc-label)/0.4)] bg-background px-1.5 py-0.5 text-base text-foreground" />
                              /h
                            </label>
                            <span className={cn('shrink-0', use.usesPay ? 'neon-title font-bold text-[hsl(46_100%_58%)]' : 'text-[hsl(46_100%_58%)]')}>stub {claimMoney(c.share)}</span>
                          </div>
                          <button type="button" data-testid="stub-covered-drop"
                            onClick={() => setShiftIds(s, use.covered!.map(x => x.jobId).filter(id => id !== c.jobId), `${claimDay(c.date, false)} counts from the calendar, not the ${s.employer} stub`)}
                            className="text-[11px] font-bold text-[hsl(var(--sc-head))] active:opacity-70">
                            Not on this stub
                          </button>
                        </li>
                      ))}
                    </ul>
                    <p className="flex flex-wrap justify-between gap-x-2 border-t border-[hsl(var(--sc-label)/0.25)] pt-1 text-[11px] text-mono">
                      <span>Estimate {claimMoney(use.estimate)} · stub {claimMoney(s.gross)}</span>
                      <span className={diff >= 0 ? 'text-dot-paid' : 'text-warning'}>{diff >= 0 ? '+' : '−'}{claimMoney(Math.abs(diff))}</span>
                    </p>
                    <p className="text-[11px] text-mono font-bold" data-testid="stub-covered-counts">
                      Counted: {use.usesPay ? `the stub's ${claimMoney(s.gross)}` : `the estimate, ${claimMoney(use.estimate)}`}. Never both.
                    </p>
                    <button type="button" onClick={() => setUseEstimate(s, !s.useEstimate)} aria-pressed={!!s.useEstimate} data-testid="stub-use-estimate"
                      className={cn('pixel-button flex w-full items-center justify-center gap-1.5 py-1.5 text-[11px] font-bold text-mono', s.useEstimate ? 'pick-on' : 'pick-off')}>
                      {s.useEstimate ? `Believe the stub (${claimMoney(s.gross)}) again` : `Use the calendar's estimate (${claimMoney(use.estimate)}) instead`}
                    </button>
                    </div>
                  </details>
                );
              })()}
              {/* A bulk stub over many weeks: averaged over them, or not. */}
              {uses.find(u => u.stub.id === s.id)?.status === 'counted' && multiWeek(s.start, s.end) && (
                <div className="mt-1.5 space-y-1">
                  <button type="button" onClick={() => setNoWeeks(s, !s.noWeeks)} aria-pressed={!!s.noWeeks} data-testid="stub-no-weeks"
                    className={cn('pixel-button flex w-full items-center justify-center gap-1.5 py-1.5 text-[11px] font-bold text-mono', s.noWeeks ? 'pick-on' : 'pick-off')}>
                    {s.noWeeks && <Check size={13} aria-hidden />} {s.noWeeks ? 'Not averaged over weeks' : "Don't average over weeks"}
                  </button>
                  <p className="text-[11px] text-mono text-muted-foreground">
                    {s.noWeeks
                      ? `Counted for ${s.employer} and in the totals, in no one week.`
                      : `Averaged: about ${claimMoney(s.gross / Math.max(1, (differenceInCalendarDays(parseISO(s.end), parseISO(s.start)) + 1) / 7))} a week.`}
                  </p>
                </div>
              )}
              {/* Counted, so its work isn't on the calendar: put it there, from the days it lists. */}
              {uses.find(u => u.stub.id === s.id)?.status === 'counted' && (
                s.days?.length ? (
                  <button type="button" onClick={() => void toCalendar(s)} data-testid="stub-to-calendar"
                    className="pixel-button pick-off mt-1.5 flex w-full items-center justify-center gap-1.5 py-1.5 text-[11px] font-bold text-mono">
                    <CalendarPlus size={13} aria-hidden /> Add {s.days.length} day{s.days.length === 1 ? '' : 's'} to the calendar
                  </button>
                ) : (
                  <p className="mt-1 text-[11px] text-mono text-muted-foreground">
                    It doesn't list which days, so it isn't put on the calendar. Add those shifts on the days you worked and it'll match them.
                  </p>
                )
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
