import { useEffect, useMemo, useRef, useState } from 'react';
import { Banknote, Camera, CircleHelp, FileText, Landmark, Loader2, PenLine, Receipt, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import PayEstimateCard from '@/components/PayEstimateCard';
import StubEditor from '@/components/StubEditor';
import { useAuth } from '@/lib/AuthContext';
import { useData } from '@/lib/DataContext';
import { useUserPrefs } from '@/lib/UserPrefsContext';
import { readFileAsDataUrl, resizeImageForStorage } from '@/lib/imageResize';
import { asImage } from '@/lib/pdfImage';
import { explainPay } from '@/lib/payExplain';
import { matchPaymentToProject } from '@/lib/paymentMatch';
import { effectiveHoursWorked } from '@/lib/payCalc';
import { paidShiftIds, shiftsPaidBy } from '@/lib/payPeriods';
import { isDocumented, photoAgrees, photoForOlderPayment, PROOF_LABELS, proofFromMatch, proofKindOf, type ProofKind } from '@/lib/paymentProof';
import { projectOf } from '@/lib/projectGrouping';
import type { Income } from '@/lib/store';
import { stubViewUrl, uploadStub } from '@/lib/stubStorage';
import { guessMadeReal, paycheckForStub, stubOntoPaycheck } from '@/lib/stubOnto';
import { showDay as day } from '@/lib/today';
import { cn } from '@/lib/utils';
import { aiFetch } from '@/lib/aiSwitch';

const money = (n: number) => '$' + n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const METHODS: { value: NonNullable<Income['paymentMethod']>; label: string }[] = [
  { value: 'direct_deposit', label: 'Direct deposit' },
  { value: 'check', label: 'Check' },
  { value: 'cash', label: 'Cash' },
  { value: 'other', label: 'Other' },
];
const FIELD = 'h-9 w-full rounded-md border border-input bg-background px-2 text-sm';

/**
 * Changing a payment itself: the amount, the day, who paid, how, and whether
 * it's in. Also taking it off this project (it goes back to Payments with no
 * shift, to link where it belongs) or removing it, with an undo.
 */
function PaymentEdit({ payment, onDone, onRemoved }: { payment: Income; onDone: () => void; onRemoved: () => void }) {
  const { updateIncome, deleteIncome, restoreIncome } = useData();
  const [amount, setAmount] = useState(String(payment.amount));
  const [date, setDate] = useState(payment.date);
  const [client, setClient] = useState(payment.client ?? '');
  const [method, setMethod] = useState<Income['paymentMethod']>(payment.paymentMethod);
  const [status, setStatus] = useState<Income['status']>(payment.status);
  const value = parseFloat(amount);
  const ok = Number.isFinite(value) && value > 0 && /^\d{4}-\d{2}-\d{2}$/.test(date);
  const save = async () => {
    if (!ok) return;
    await updateIncome(payment.id, { amount: Math.round(value * 100) / 100, date, client: client.trim(), paymentMethod: method, status });
    toast.success('Payment updated');
    onDone();
  };
  const unlink = async () => {
    await updateIncome(payment.id, { jobId: undefined });
    toast.success('Taken off this project: link it from Payments with no shift', {
      duration: 8000, action: { label: 'Undo', onClick: () => void updateIncome(payment.id, { jobId: payment.jobId }) },
    });
    onRemoved();
  };
  const remove = async () => {
    await deleteIncome(payment.id);
    toast.success('Payment removed', { duration: 8000, action: { label: 'Undo', onClick: () => void restoreIncome(payment) } });
    onRemoved();
  };
  return (
    <div className="space-y-2 border border-border p-3" data-testid="payment-edit">
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1">
          <span className="neon-label text-[hsl(var(--sc-label))]">Amount</span>
          <input type="number" inputMode="decimal" min="0" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} className={cn(FIELD, 'text-mono')} data-testid="payment-edit-amount" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="neon-label text-[hsl(var(--sc-label))]">Paid on</span>
          <input type="date" value={date} onChange={e => setDate(e.target.value)} className={FIELD} />
        </label>
      </div>
      <label className="flex flex-col gap-1">
        <span className="neon-label text-[hsl(var(--sc-label))]">Who paid</span>
        <input value={client} onChange={e => setClient(e.target.value)} className={FIELD} />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1">
          <span className="neon-label text-[hsl(var(--sc-label))]">How</span>
          <select value={method ?? ''} onChange={e => setMethod((e.target.value || undefined) as Income['paymentMethod'])} className={FIELD}>
            <option value="">Not said</option>
            {METHODS.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="neon-label text-[hsl(var(--sc-label))]">In yet?</span>
          <select value={status} onChange={e => setStatus(e.target.value as Income['status'])} className={FIELD}>
            <option value="paid">Money in</option>
            <option value="pending">Coming</option>
            <option value="overdue">Late</option>
          </select>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button type="button" disabled={!ok} onClick={() => void save()} className="pixel-button px-3 py-1.5 text-xs font-bold disabled:opacity-50" data-testid="payment-edit-save">Save</button>
        <button type="button" onClick={onDone} className="px-2 py-1.5 text-xs text-muted-foreground">Cancel</button>
        <span className="flex-1" />
        {payment.jobId && (
          <button type="button" onClick={() => void unlink()} className="text-[11px] text-muted-foreground underline underline-offset-2" data-testid="payment-edit-unlink">Not this project</button>
        )}
        <button type="button" onClick={() => void remove()} className="text-[11px] text-destructive underline underline-offset-2" data-testid="payment-edit-remove">Remove</button>
      </div>
    </div>
  );
}

const KIND_ICON: Record<ProofKind, typeof Wallet> = {
  stub: Receipt, check: Banknote, statement: FileText, deposit: Landmark, invoice: FileText, manual: PenLine, marked: Wallet, unknown: CircleHelp,
};

const LEVEL_TONE = { high: 'text-dot-paid', medium: 'text-dot-pending', low: 'text-warning' } as const;
const LEVEL_BAR = { high: 'bg-dot-paid', medium: 'bg-dot-pending', low: 'bg-warning' } as const;

/**
 * One payment, in a line: what it is, and how well it's known to be this
 * project's. Tapping it opens the proof.
 */
/**
 * Where a payment came from, as a tag: a check, a pay stub, a deposit, typed
 * in, marked paid, or not recorded. Documents someone else made are solid;
 * your own word for it is outlined, so the difference reads at a glance.
 */
/**
 * Who the work was for and who paid, side by side. They're the same for
 * Odeum (it says Odeum twice) but on most union work a payroll company pays
 * for the employer, and the two need keeping straight.
 */
export function WhoPaid({ employer, payer, className }: { employer?: string; payer?: string; className?: string }) {
  if (!employer && !payer) return null;
  return (
    <p className={cn('text-[10px] text-mono text-muted-foreground', className)} data-testid="who-paid">
      <span className="text-foreground/75">Employer</span> {employer || '—'}
      <span className="mx-1.5">·</span>
      <span className="text-foreground/75">Paid by</span> {payer || '—'}
    </p>
  );
}

export function SourceTag({ income, className, openable = true }: { income: Income; className?: string; openable?: boolean }) {
  const [open, setOpen] = useState(false);
  const kind = proofKindOf(income);
  const Icon = KIND_ICON[kind];
  const look = cn(
    'inline-flex shrink-0 items-center gap-1 px-1.5 py-0.5 text-[10px] font-bold text-mono uppercase tracking-wide',
    isDocumented(kind) ? 'bg-foreground/90 text-background' : 'border border-current text-muted-foreground',
    className,
  );
  const inside = (
    <>
      <Icon size={11} aria-hidden />
      {PROOF_LABELS[kind]}
      {income.proofRef && <Camera size={11} aria-label="with photo" />}
    </>
  );
  if (!openable) return <span className={look}>{inside}</span>;
  // A tap shows its proof: the stub, check or deposit itself, and why it's this one's.
  return (
    <>
      <button type="button" onClick={e => { e.stopPropagation(); setOpen(true); }} className={cn(look, 'active:opacity-70')}
        aria-label={`See the proof: ${PROOF_LABELS[kind]}, ${money(income.amount)}`} data-testid="source-tag">
        {inside}
      </button>
      <ProofOpen income={income} open={open} onClose={() => setOpen(false)} />
    </>
  );
}

/**
 * The proof, opened from something inside a row that opens a shift of its
 * own: a tap inside the proof stays inside it. (React carries clicks out of
 * a pop-up to whatever it was opened from.)
 */
export function ProofOpen({ income, open, onClose }: { income: Income | null | undefined; open: boolean; onClose: () => void }) {
  if (!open || !income) return null;
  return (
    <span className="contents" onClick={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()}>
      <PaymentProof income={income} onClose={onClose} />
    </span>
  );
}

export function ProofRow({ income, onOpen }: { income: Income; onOpen: () => void }) {
  const kind = proofKindOf(income);
  const Icon = KIND_ICON[kind];
  const m = income.matchProof;
  const level = m?.level && m.level in LEVEL_TONE ? m.level : undefined;
  const verdict = !isDocumented(kind)
    ? 'no proof'
    : level ? `${m!.percent}% ${level}`
    : income.proofRef ? 'photo' : 'not scored';
  return (
    <button
      type="button"
      data-testid="proof-row"
      onClick={e => { e.stopPropagation(); onOpen(); }}
      className="flex w-full items-center gap-1.5 text-left text-[11px] text-mono hover:underline"
    >
      <Icon size={12} aria-hidden className="shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate">{PROOF_LABELS[kind]} · {money(income.amount)}</span>
      <span className={cn('shrink-0 uppercase', level && isDocumented(kind) ? LEVEL_TONE[level] : 'text-muted-foreground')}>{verdict}</span>
      <span className="shrink-0 text-muted-foreground">Proof ›</span>
    </button>
  );
}

/**
 * Everything that shows a payment was made and that it paid this project: the
 * stub or check itself, whether its amount agrees, every reason it was matched,
 * the estimate beside what came in, and the days it paid for.
 */
export default function PaymentProof({ income, onClose }: { income: Income; onClose: () => void }) {
  const { data, updateIncome } = useData();
  const { prefs } = useUserPrefs();
  const { user } = useAuth();
  const live = data.income.find(i => i.id === income.id) ?? income;
  const kind = proofKindOf(live);
  const Icon = KIND_ICON[kind];
  const shift = data.jobs.find(j => j.id === live.jobId);
  const project = useMemo(() => (shift ? projectOf(shift, data.jobs, data.employers) : []), [shift, data.jobs, data.employers]);
  const covers = useMemo(() => shiftsPaidBy(live, data.jobs, data.income, data.employers, prefs.payer), [live, data.jobs, data.income, data.employers, prefs.payer]);
  const paidIds = useMemo(() => paidShiftIds(data.jobs, data.income, data.employers, prefs.payer), [data.jobs, data.income, data.employers, prefs.payer]);
  // Picking the days it paid: every worked day of its project, oldest first.
  const projectWorked = useMemo(() => project.filter(j => effectiveHoursWorked(j) > 0).sort((a, b) => a.date.localeCompare(b.date)), [project]);
  const coverIds = useMemo(() => new Set(covers.map(j => j.id)), [covers]);
  const [pickingDays, setPickingDays] = useState(false);
  const [changing, setChanging] = useState(false);
  const saveCovers = async (ids: string[] | undefined) => {
    const base = live.matchProof ?? { kind: proofKindOf(live), at: new Date().toISOString() };
    await updateIncome(live.id, { matchProof: { ...base, covers: ids && ids.length ? ids : undefined } });
  };
  const toggleDay = (id: string) => {
    const next = new Set(coverIds);
    if (next.has(id)) next.delete(id); else next.add(id);
    void saveCovers(projectWorked.map(j => j.id).filter(x => next.has(x)));
  };

  // The photo: its own, or for an older payment one on the project that says the same amount.
  const older = photoForOlderPayment(live, project);
  const photoRef = live.proofRef ?? older?.payStub;
  const [photo, setPhoto] = useState<string | null>(null);
  const [big, setBig] = useState(false);
  useEffect(() => {
    let current = true;
    setPhoto(null);
    void stubViewUrl(photoRef).then(url => { if (current) setPhoto(url); });
    return () => { current = false; };
  }, [photoRef]);

  // Why it's this project: as scored when it was linked, or for an older one worked out now.
  const saved = Array.isArray(live.matchProof?.reasons) && live.matchProof!.level! in LEVEL_TONE ? live.matchProof : undefined;
  const now = useMemo(() => (
    saved || kind === 'marked' || project.length === 0 ? null
      : matchPaymentToProject({ amount: live.amount, date: live.date, payer: live.client }, project, { allJobs: data.jobs, employers: data.employers, payer: prefs.payer, paidJobIds: paidIds })
  ), [saved, kind, project, live, data.jobs, data.employers, prefs.payer, paidIds]);
  const why = saved ?? (now ? { percent: now.percent, level: now.level, reasons: now.reasons } : undefined);

  const stubOnFile = older?.stubParsed ?? covers.find(j => j.stubParsed?.netPay != null && Math.abs(j.stubParsed.netPay - live.amount) < 0.005)?.stubParsed;
  const explanation = covers.length > 0
    ? explainPay({ received: live.amount, stub: stubOnFile ?? null, jobs: covers, allJobs: data.jobs, employers: data.employers, payer: prefs.payer })
    : null;
  const agrees = photoAgrees(live);

  // Adding the stub or check to a payment that has none.
  const fileRef = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState<'stub' | 'check' | 'deposit' | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const attach = async (edited: string) => {
    setEditing(null);
    if (!user) { toast.error('Sign in to keep photos with payments'); return; }
    setBusy(true);
    try {
      const blob = await (await fetch(edited)).blob();
      const small = await resizeImageForStorage(new File([blob], 'proof.jpg', { type: blob.type || 'image/jpeg' }));
      const ref = await uploadStub(small, user.id, `proof-${live.id}`);
      if (!ref) { toast.error("Couldn't save the photo. Try again."); return; }
      // Read it, so its amount can be checked against the payment's.
      const resp = await aiFetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/parse-statement`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY}` },
        body: JSON.stringify({ imageBase64: small.split(',')[1], mimeType: 'image/jpeg', type: 'income' }),
      }).catch(() => null);
      const txn = resp?.ok ? (await resp.json()).transactions?.[0] : undefined;
      // A stub's gross rides beside its net, never in its place (see knownGross).
      const read = txn ? { amount: Math.abs(Number(txn.amount)), payer: txn.client, date: txn.date, ...(Number(txn.grossPay) > Math.abs(Number(txn.amount)) ? { gross: Math.round(Number(txn.grossPay) * 100) / 100 } : {}) } : undefined;
      const hoursOn = (txn?.breakdown ?? []).map((b: { date: string }) => b.date);
      const match = project.length > 0
        ? matchPaymentToProject({ amount: live.amount, date: live.date, payer: txn?.client ?? live.client, hoursOn: hoursOn.length ? hoursOn : undefined }, project, { allJobs: data.jobs, employers: data.employers, payer: prefs.payer, paidJobIds: paidIds })
        : null;
      const proof = proofFromMatch(adding ?? 'stub', match, read);
      if (kind === 'marked') {
        // A "Mark paid" guess is the estimate; its paperwork replaces it, never
        // stands beside it as a second paycheck (Palace of Fine Arts, Oct 2026:
        // $554.42 marked, a $503.36 stub added, the stub's gross counted twice).
        const amount = Number(read?.amount);
        if (!(amount > 0)) {
          // Nothing read: the photo is kept, and it's still a guess.
          await updateIncome(live.id, { proofRef: ref });
          toast.error("Photo added, but no amount could be read off it. Is it upright? Tap Change this payment to put in what came in.");
          return;
        }
        const projectIds = new Set(project.map(j => j.id));
        const others = data.income.filter(i => i.id !== live.id && i.jobId && projectIds.has(i.jobId) && (i.status === 'paid' || i.status === 'pending'));
        const already = paycheckForStub(others, { amount, date: read?.date ?? live.date });
        if (already) {
          // That paycheck is in already: the stub's figures go onto it, and the guess stays a guess.
          const onto = stubOntoPaycheck(already, read!, ref, adding ?? 'stub');
          await updateIncome(already.id, onto);
          if (!onto.proofRef) await updateIncome(live.id, { proofRef: ref });
          toast.success(`That's the ${money(already.amount)} already in (${day(already.date, 'MMM d')})${read?.gross ? `: its gross, ${money(read.gross)}, is kept with it` : ''}.`);
          return;
        }
        await updateIncome(live.id, { proofRef: ref, ...guessMadeReal(live, adding ?? 'stub', { ...read!, amount }, proof) });
        toast.success(`Mark paid's ${money(live.amount)} guess is now the ${money(amount)} on the ${adding === 'check' ? 'check' : adding === 'deposit' ? 'deposit' : 'stub'}.`);
        return;
      }
      await updateIncome(live.id, { proofRef: ref, matchProof: proof });
      toast.success(read?.amount != null && Math.abs(read.amount - live.amount) >= 0.005
        ? `Photo added. It says ${money(read.amount)}, not ${money(live.amount)}.`
        : 'Photo added');
    } finally {
      setBusy(false);
      setAdding(null);
    }
  };

  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto rounded-2xl" data-testid="payment-proof">
        <DialogHeader>
          <DialogTitle className="text-mono text-sm uppercase tracking-widest">Payment proof</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-2xl font-bold text-mono">{money(live.amount)}</p>
              <span className="flex shrink-0 items-center gap-1 text-[11px] text-mono text-muted-foreground"><Icon size={12} aria-hidden /> {PROOF_LABELS[kind]}</span>
            </div>
            <p className="text-[11px] text-mono text-muted-foreground">
              {day(live.date)} · {live.status === 'paid' ? 'money in' : 'coming'}
            </p>
            <WhoPaid employer={shift?.client} payer={live.client} className="mt-0.5" />
            {!changing && (
              <button type="button" onClick={() => setChanging(true)} className="mt-1 text-[11px] text-primary underline underline-offset-2" data-testid="payment-change">
                Change this payment
              </button>
            )}
          </div>

          {changing && <PaymentEdit payment={live} onDone={() => setChanging(false)} onRemoved={onClose} />}

          {/* The document itself. */}
          {photoRef ? (
            <div className="space-y-1">
              {photo ? (
                <button type="button" onClick={() => setBig(b => !b)} className="block w-full">
                  <img src={photo} alt="The stub or check for this payment" className={cn('w-full border border-border object-contain', big ? '' : 'max-h-56')} />
                </button>
              ) : (
                <div className="flex h-24 items-center justify-center border border-border text-[11px] text-muted-foreground">Loading the photo…</div>
              )}
              <p className="text-[10px] text-muted-foreground">
                {live.proofRef ? 'The photo it was added with.' : `On the ${day(older!.date)} shift. Its amount matches this payment to the cent.`}
                {photo ? (big ? ' Tap to shrink.' : ' Tap to enlarge.') : ''}
              </p>
            </div>
          ) : (
            <div className="space-y-2 border border-dashed border-border p-3">
              <p className="text-[11px] text-muted-foreground">
                {kind === 'marked'
                  ? 'Marked paid by you, at the estimate. Nothing was checked against a stub or a check.'
                  : kind === 'manual' ? (() => {
                    const typed = live.matchProof?.typed;
                    const gross = Number(typed?.gross);
                    if (typed?.as === 'gross' && gross > 0) {
                      return typed.netWorkedOut
                        ? `Typed in by you as ${money(gross)} gross. The ${money(live.amount)} that landed was worked out from it with the shift's dues and taxes. No stub or check photo with it.`
                        : `Typed in by you: ${money(gross)} gross, ${money(live.amount)} landed. No stub or check photo with it.`;
                    }
                    return typed?.as === 'net' ? 'Typed in by you as the net that landed. No stub or check photo with it.' : 'Typed in by you. No stub or check photo with it.';
                  })()
                  : 'No photo of this one was kept.'}
              </p>
              {busy ? (
                <p className="flex items-center gap-2 text-[11px] text-muted-foreground"><Loader2 size={13} className="animate-spin" /> Reading the photo…</p>
              ) : (
                <>
                <div className="grid grid-cols-3 gap-2">
                  {(['stub', 'check', 'deposit'] as const).map(k => (
                    <button key={k} type="button" onClick={() => { setAdding(k); fileRef.current?.click(); }}
                      className="pixel-button pick-off flex items-center justify-center gap-1 py-1.5 text-[11px] font-bold">
                      <Camera size={12} /> {k === 'stub' ? 'Pay stub' : k === 'check' ? 'Check' : 'Deposit'}
                    </button>
                  ))}
                </div>
                <p className="text-[10px] text-muted-foreground">Pay stub: earnings and deductions. Check: the check. Deposit: the bank showing what landed.</p>
                </>
              )}
              <input ref={fileRef} type="file" accept="image/*,application/pdf,.pdf" className="hidden" onChange={async e => {
                const picked = e.target.files?.[0];
                e.currentTarget.value = '';
                // A PDF is kept and read as a picture of its pages.
                const file = picked && await asImage(picked);
                if (file) setEditing(await readFileAsDataUrl(file));
              }} />
            </div>
          )}

          {agrees !== undefined && (
            <p className={cn('text-[11px] font-semibold', agrees ? 'text-dot-paid' : 'text-warning')}>
              {agrees
                ? `✓ Read off the ${PROOF_LABELS[kind].toLowerCase()}: ${money(Number(live.matchProof!.read!.amount))}, the same as the payment.`
                : `Read off the ${PROOF_LABELS[kind].toLowerCase()}: ${money(Number(live.matchProof!.read!.amount))}. The payment is ${money(live.amount)}.`}
            </p>
          )}

          {/* Why it's this project. */}
          <div className="space-y-1.5">
            <p className="neon-label text-[hsl(var(--sc-label))]">Why this project</p>
            {why?.level ? (
              <>
                <div className="flex items-center gap-2">
                  <div className="h-1.5 flex-1 bg-secondary" aria-hidden>
                    <div className={cn('h-full', LEVEL_BAR[why.level])} style={{ width: `${why.percent ?? 0}%` }} />
                  </div>
                  <span className={cn('shrink-0 text-[11px] text-mono font-bold uppercase', LEVEL_TONE[why.level])}>{why.percent}% {why.level}</span>
                </div>
                <ul className="space-y-0.5 text-[11px]">
                  {(why.reasons ?? []).map(r => (
                    <li key={r.text} className={r.good ? 'text-foreground/85' : 'text-warning'}>{r.good ? '✓' : '✗'} {r.text}</li>
                  ))}
                </ul>
                <p className="text-[10px] text-muted-foreground">
                  {saved ? (saved.at ? `Scored ${day(String(saved.at).slice(0, 10))}, when it was matched.` : 'Scored when it was matched.') : 'Worked out now. This payment is from before reasons were kept.'}
                </p>
              </>
            ) : (
              <p className="text-[11px] text-muted-foreground">
                {kind === 'marked' ? 'Nothing to score: it was marked paid by hand.' : 'Not linked to a shift, so there is no project to score it against.'}
              </p>
            )}
          </div>

          {explanation && (
            <div className="space-y-1">
              <p className="neon-label text-[hsl(var(--sc-label))]">Estimate against what came in</p>
              <PayEstimateCard explanation={explanation} covers={covers} />
            </div>
          )}

          {/* Which days it paid: worked out from the amount, or picked here. */}
          {projectWorked.length > 0 && live.status === 'paid' && (
            <div className="space-y-1" data-testid="days-it-paid">
              <div className="flex items-baseline justify-between gap-2">
                <p className="neon-label text-[hsl(var(--sc-label))]">The days it paid</p>
                <button type="button" onClick={() => setPickingDays(v => !v)} className="text-[10px] text-primary underline underline-offset-2">
                  {pickingDays ? 'Done' : 'Change'}
                </button>
              </div>
              {pickingDays ? (
                <div className="space-y-1">
                  {projectWorked.map(j => (
                    <label key={j.id} className="flex cursor-pointer items-center gap-2 text-[11px] text-mono">
                      <input type="checkbox" checked={coverIds.has(j.id)} onChange={() => toggleDay(j.id)} className="rounded border-border" />
                      {day(j.date, 'EEE MMM d')} · {j.name}
                    </label>
                  ))}
                  {live.matchProof?.covers?.length ? (
                    <button type="button" onClick={() => void saveCovers(undefined)} className="text-[10px] text-muted-foreground underline underline-offset-2">
                      Go back to working it out from the amount
                    </button>
                  ) : null}
                </div>
              ) : (
                <p className="text-[11px] text-mono">{covers.length > 0 ? covers.map(j => day(j.date)).join(' · ') : 'None yet'}</p>
              )}
              <p className="text-[10px] text-muted-foreground">
                {live.matchProof?.covers?.length ? 'Picked by you.' : 'Worked out from the amount: the oldest days first. Change it if it paid others.'}
              </p>
            </div>
          )}
        </div>

        {editing && <StubEditor source={editing} onCancel={() => { setEditing(null); setAdding(null); }} onDone={edited => void attach(edited)} />}
      </DialogContent>
    </Dialog>
  );
}
