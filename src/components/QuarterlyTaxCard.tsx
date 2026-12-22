import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { differenceInCalendarDays, format, parseISO } from 'date-fns';
import { ChevronDown, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useData } from '@/lib/DataContext';
import { useUserPrefs } from '@/lib/UserPrefsContext';
import { quarterlyTax } from '@/lib/quarterlyTax';
import { localToday, paidDayOk, showDay } from '@/lib/today';
import { cn } from '@/lib/utils';

const dollars = (n: number) => '$' + Math.round(n).toLocaleString();

/** The next estimated tax payment on 1099 work: how much, when, and marking it paid. The app never pays it. */
export default function QuarterlyTaxCard() {
  const { data } = useData();
  const { prefs, setTaxPayments } = useUserPrefs();
  const today = localToday();
  const payments = prefs.taxPayments;
  const t = useMemo(() => quarterlyTax({
    jobs: data.jobs, employers: data.employers, expenses: data.expenses, payouts: data.payouts, invoices: data.invoices,
    payer: prefs.payer, taxPayments: payments, today,
  }), [data, prefs.payer, payments, today]);
  const [open, setOpen] = useState(false);
  const [paying, setPaying] = useState(false);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today);

  if (t.earned <= 0 && t.paid <= 0) {
    return (
      <div className="pixel-panel mb-4 p-3 text-xs text-muted-foreground" data-testid="quarterly-tax">
        <p className="font-semibold text-foreground">🏛️ Quarterly tax</p>
        <p className="mt-1">No 1099 pay in {t.year}. If a client pays you on a 1099, mark it on that employer in <Link to="/settings" className="underline">Settings</Link> and what to set aside shows here.</p>
      </div>
    );
  }

  const days = differenceInCalendarDays(parseISO(t.due), parseISO(today));
  const mine = payments.filter(p => p.year === t.year).sort((a, b) => b.date.localeCompare(a.date));
  const typed = parseFloat(amount);
  const save = () => {
    if (!(typed > 0) || !paidDayOk(date, today)) return;
    const before = payments;
    setTaxPayments([...before, { id: crypto.randomUUID(), date, amount: Math.round(typed * 100) / 100, year: t.year }]);
    setPaying(false);
    toast.success(`${dollars(typed)} marked paid toward ${t.year} tax`, { duration: 8000, action: { label: 'Undo', onClick: () => setTaxPayments(before) } });
  };
  const remove = (id: string) => {
    const before = payments;
    setTaxPayments(before.filter(p => p.id !== id));
    toast.success('Tax payment removed', { duration: 8000, action: { label: 'Undo', onClick: () => setTaxPayments(before) } });
  };
  const row = (label: string, value: string) => <p className="flex justify-between gap-3"><span>{label}</span><span className="text-mono text-foreground">{value}</span></p>;

  return (
    <div className="pixel-panel mb-4 p-3" data-testid="quarterly-tax">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold">🏛️ Quarterly tax</p>
          <p className={cn('mt-0.5 text-[11px]', days <= 14 ? 'text-warning' : 'text-muted-foreground')}>
            due {format(parseISO(t.due), 'EEE MMM d')} · {days === 0 ? 'today' : days === 1 ? 'tomorrow' : `${days} days`}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-2xl font-bold leading-none text-mono" data-testid="quarterly-amount">{t.toPay > 0 ? dollars(t.toPay) : 'covered'}</p>
          <p className="mt-1 text-[10px] text-muted-foreground">estimate{t.through > today ? ', so far' : ''}</p>
        </div>
      </div>
      {!prefs.payer.tax?.federalEffectivePercent && (
        <p className="mt-2 text-[11px] text-warning">No federal rate set, so income tax isn't in this. Add yours in <Link to="/settings" className="underline">Settings</Link>.</p>
      )}

      {paying ? (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <label className="flex min-w-[90px] flex-1 flex-col gap-1 text-[10px] text-muted-foreground">You paid $
            <Input type="number" inputMode="decimal" min="0" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} className="h-11 text-base" data-testid="tax-paid-amount" /></label>
          <label className="flex min-w-[130px] flex-1 flex-col gap-1 text-[10px] text-muted-foreground">On
            <Input type="date" max={today} value={date} onChange={e => setDate(e.target.value)} className="h-11 text-base" /></label>
          <Button className="h-11" disabled={!(typed > 0) || !paidDayOk(date, today)} onClick={save}>Save</Button>
          <Button className="h-11" variant="ghost" onClick={() => setPaying(false)}>Cancel</Button>
        </div>
      ) : (
        <div className="mt-2 flex items-center gap-2">
          <Button variant="outline" className="min-h-[44px] flex-1 text-xs" onClick={() => { setAmount(t.toPay > 0 ? t.toPay.toFixed(2) : ''); setDate(today); setPaying(true); }}>✅ I paid some</Button>
          <Button variant="ghost" className="min-h-[44px] flex-1 gap-1 text-xs" aria-expanded={open} onClick={() => setOpen(o => !o)}>
            The math <ChevronDown size={13} className={cn('transition-transform', open && 'rotate-180')} />
          </Button>
        </div>
      )}

      {open && (
        <div className="mt-2 space-y-1 text-[11px] text-muted-foreground" data-testid="quarterly-math">
          {row(`1099 income since Jan 1, ${t.year}`, dollars(t.earned))}
          {row('Expenses taken off', `−${dollars(t.deducted)}`)}
          {row('Profit', dollars(t.profit))}
          {row('Self-employment tax', dollars(t.selfEmployment))}
          {row('Federal income tax', dollars(t.federal))}
          {row('State income tax (paid to your state)', dollars(t.state))}
          {row('Marked paid', `−${dollars(t.paid)}`)}
          {mine.map(p => (
            <p key={p.id} className="flex items-center justify-between gap-2">
              <span>✅ {showDay(p.date)} · {dollars(p.amount)}</span>
              <button type="button" aria-label={`Remove the ${dollars(p.amount)} payment`} onClick={() => remove(p.id)} className="flex h-11 w-11 items-center justify-center"><X size={13} /></button>
            </p>
          ))}
          {t.notes.map(n => <p key={n.name}>{n.name}: {n.why}.</p>)}
          <p className="pt-1">Counts work by the day you did it. Pay that lands in January goes on next year's taxes. W2 jobs aren't in this. It's an estimate, so check it with a tax preparer.</p>
        </div>
      )}
    </div>
  );
}
