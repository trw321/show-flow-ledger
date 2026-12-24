import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns';
import { toast } from 'sonner';
import { Minus, Pencil, Phone, Plus, SlidersVertical, Trash2 } from 'lucide-react';
import { useData } from '@/lib/DataContext';
import SpacePageWrapper from '@/components/SpacePageWrapper';
import SectionSwitch from '@/components/SectionSwitch';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { Equipment, GearRental, RentalItem } from '@/lib/store';
import { freeCount, itemsText, ownedOf, realDay, rentalDates, rentalDays, rentalPrice, rentalState, shortOn, type RentalState } from '@/lib/gearRental';
import { alreadyInvoiced, lineForRental, nextInvoiceNumber } from '@/lib/invoices';
import { localToday, showDay } from '@/lib/today';
import { cn } from '@/lib/utils';

/** Renting out your gear: who has what, what's free, and billing it. */

const money = (n: number) => '$' + n.toLocaleString(undefined, { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
const LABEL = 'neon-label text-[hsl(var(--sc-label))]';
const FIELD = 'h-11 text-base';
const num = (v: string) => { const n = parseFloat(v); return Number.isFinite(n) && n >= 0 ? n : undefined; };
const KINDS = ['Audio', 'Video', 'Lighting', 'Rigging', 'Staging', 'Cables', 'Tools', 'Other'];
const KIND_EMOJI: Record<string, string> = { Audio: '🎤', Video: '📽️', Lighting: '💡', Rigging: '⛓️', Staging: '🪜', Cables: '🔌', Tools: '🔧' };

const STATE: Record<RentalState, { label: string; tone: string }> = {
  late: { label: '⚠️ late', tone: 'text-dot-late' },
  pickup: { label: '👋 goes out', tone: 'text-warning' },
  out: { label: '🚚 out', tone: 'text-dot-pending' },
  booked: { label: '📅 booked', tone: 'text-dot-upcoming' },
  back: { label: '✅ back', tone: 'text-dot-paid' },
};
const ORDER: RentalState[] = ['late', 'pickup', 'out', 'booked', 'back'];

// ── A piece of gear ────────────────────────────────────────────────────────

function GearForm({ initial, onSave, onDelete, onCancel }: {
  initial?: Equipment;
  onSave: (g: Omit<Equipment, 'id' | 'createdAt'>) => void;
  onDelete?: () => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [category, setCategory] = useState(initial?.category || 'Audio');
  const [quantity, setQuantity] = useState(String(initial ? ownedOf(initial) : 1));
  const [day, setDay] = useState(initial?.dayRate?.toString() ?? '');
  const [week, setWeek] = useState(initial?.weekRate?.toString() ?? '');
  const [value, setValue] = useState(initial?.value?.toString() ?? '');
  const [serial, setSerial] = useState(initial?.serialNumber ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [repair, setRepair] = useState(initial?.status === 'maintenance');
  return (
    <form className="space-y-3" onSubmit={e => {
      e.preventDefault();
      if (!name.trim()) return;
      onSave({
        name: name.trim(), category, quantity: num(quantity) ?? 1, dayRate: num(day), weekRate: num(week), value: num(value),
        serialNumber: serial.trim() || undefined, notes: notes.trim(),
        status: repair ? 'maintenance' : initial?.status === 'maintenance' ? 'available' : initial?.status ?? 'available',
      });
    }}>
      <label className="flex flex-col gap-1"><span className={LABEL}>What is it *</span>
        <Input value={name} onChange={e => setName(e.target.value)} placeholder="Wireless mic" className={FIELD} data-testid="gear-name" /></label>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1"><span className={LABEL}>Kind</span>
          <select value={category} onChange={e => setCategory(e.target.value)} className="h-11 rounded-md border border-input bg-background px-2 text-base">
            {[...new Set([category, ...KINDS])].map(k => <option key={k}>{k}</option>)}
          </select></label>
        <label className="flex flex-col gap-1"><span className={LABEL}>How many</span>
          <Input type="number" inputMode="numeric" min="0" step="1" value={quantity} onChange={e => setQuantity(e.target.value)} className={FIELD} data-testid="gear-quantity" /></label>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1"><span className={LABEL}>$ a day, each</span>
          <Input type="number" inputMode="decimal" min="0" step="0.01" value={day} onChange={e => setDay(e.target.value)} placeholder="40" className={FIELD} data-testid="gear-day" /></label>
        <label className="flex flex-col gap-1"><span className={LABEL}>$ a week, each</span>
          <Input type="number" inputMode="decimal" min="0" step="0.01" value={week} onChange={e => setWeek(e.target.value)} placeholder="optional" className={FIELD} data-testid="gear-week" /></label>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1"><span className={LABEL}>Worth $</span>
          <Input type="number" inputMode="decimal" min="0" step="0.01" value={value} onChange={e => setValue(e.target.value)} className={FIELD} /></label>
        <label className="flex flex-col gap-1"><span className={LABEL}>Serial number</span>
          <Input value={serial} onChange={e => setSerial(e.target.value)} className={FIELD} /></label>
      </div>
      <label className="flex flex-col gap-1"><span className={LABEL}>Notes</span>
        <Input value={notes} onChange={e => setNotes(e.target.value)} className={FIELD} /></label>
      <label className="flex min-h-[44px] items-center gap-2 text-sm"><input type="checkbox" checked={repair} onChange={e => setRepair(e.target.checked)} /> 🛠️ In repair, not for rent</label>
      <div className="flex items-center gap-2">
        {onDelete && <Button type="button" variant="ghost" size="sm" onClick={onDelete} className="gap-1 text-destructive"><Trash2 size={13} /> Remove</Button>}
        <span className="flex-1" />
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>Cancel</Button>
        <Button type="submit" size="sm" disabled={!name.trim()}>Save</Button>
      </div>
    </form>
  );
}

// ── A rental ───────────────────────────────────────────────────────────────

function RentalForm({ initial, gear, rentals, clients, onSave, onDelete, onCancel }: {
  initial?: GearRental;
  gear: Equipment[];
  rentals: GearRental[];
  clients: string[];
  onSave: (r: Omit<GearRental, 'id' | 'createdAt'>) => void;
  onDelete?: () => void;
  onCancel: () => void;
}) {
  const today = localToday();
  const [client, setClient] = useState(initial?.client ?? '');
  const [phone, setPhone] = useState(initial?.phone ?? '');
  const [startDate, setStart] = useState(initial?.startDate ?? today);
  const [endDate, setEnd] = useState(initial?.endDate ?? today);
  const [items, setItems] = useState<RentalItem[]>(initial?.items ?? []);
  const [price, setPrice] = useState(initial?.price?.toString() ?? '');
  const [deposit, setDeposit] = useState(initial?.deposit?.toString() ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const draft = { id: initial?.id, startDate, endDate, items, price: num(price) };
  const days = rentalDays(draft);
  const atRates = rentalPrice({ ...draft, price: undefined });
  const short = shortOn(draft, gear, rentals, today);
  // Gear since removed stays on the rental it went out on.
  const gone = items.filter(i => !gear.some(g => g.id === i.equipmentId));
  const count = (id: string) => items.find(i => i.equipmentId === id)?.quantity ?? 0;
  const setCount = (g: Pick<Equipment, 'id' | 'name' | 'dayRate' | 'weekRate'>, n: number) => setItems(prev => {
    if (n <= 0) return prev.filter(i => i.equipmentId !== g.id);
    return prev.some(i => i.equipmentId === g.id)
      ? prev.map(i => (i.equipmentId === g.id ? { ...i, quantity: n } : i))
      : [...prev, { equipmentId: g.id, name: g.name, quantity: n, dayRate: g.dayRate, weekRate: g.weekRate }];
  });
  const stepper = (g: Pick<Equipment, 'id' | 'name' | 'dayRate' | 'weekRate'>) => (
    <div className="flex shrink-0 items-center">
      <button type="button" aria-label={`One less ${g.name}`} disabled={count(g.id) === 0} onClick={() => setCount(g, count(g.id) - 1)} className="flex h-11 w-9 items-center justify-center disabled:opacity-30"><Minus size={14} /></button>
      <span className="w-5 text-center text-sm font-bold text-mono">{count(g.id)}</span>
      <button type="button" aria-label={`One more ${g.name}`} onClick={() => setCount(g, count(g.id) + 1)} className="flex h-11 w-9 items-center justify-center"><Plus size={14} /></button>
    </div>
  );
  return (
    <div className="space-y-3">
      <label className="flex flex-col gap-1"><span className={LABEL}>Who's renting *</span>
        <Input list="rental-clients" value={client} onChange={e => setClient(e.target.value)} placeholder="Client or company" className={FIELD} data-testid="rental-client" />
        <datalist id="rental-clients">{clients.map(c => <option key={c} value={c} />)}</datalist></label>
      <label className="flex flex-col gap-1"><span className={LABEL}>Phone</span>
        <Input type="tel" value={phone} onChange={e => setPhone(e.target.value)} className={FIELD} /></label>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex min-w-0 flex-col gap-1"><span className={LABEL}>First day</span>
          <Input type="date" value={startDate} onChange={e => { setStart(e.target.value); if (!realDay(endDate) || endDate < e.target.value) setEnd(e.target.value); }} className={FIELD} data-testid="rental-start" /></label>
        <label className="flex min-w-0 flex-col gap-1"><span className={LABEL}>Last day</span>
          <Input type="date" min={startDate} value={endDate} onChange={e => setEnd(e.target.value)} className={FIELD} data-testid="rental-end" /></label>
      </div>
      <div>
        <span className={LABEL}>What they're taking *</span>
        <div className="divide-y divide-border/50">
          {gear.filter(g => g.status !== 'retired' || count(g.id) > 0).map(g => {
            const free = freeCount(g, rentals, startDate, endDate, today, initial?.id);
            return (
              <div key={g.id} className="flex items-center gap-2 py-1">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{g.name}</span>
                  <span className={cn('block text-[11px]', free > 0 ? 'text-muted-foreground' : 'text-warning')}>
                    {g.status === 'maintenance' ? 'in repair' : `${Math.max(0, free)} free`}{g.dayRate ? ` · ${money(g.dayRate)}/day` : ''}{g.weekRate ? ` · ${money(g.weekRate)}/week` : ''}
                  </span>
                </span>
                {stepper(g)}
              </div>
            );
          })}
          {gone.map(i => (
            <div key={i.equipmentId} className="flex items-center gap-2 py-1">
              <span className="min-w-0 flex-1 truncate text-sm">{i.name} <span className="text-[11px] text-muted-foreground">(removed from your gear)</span></span>
              {stepper({ ...i, id: i.equipmentId })}
            </div>
          ))}
        </div>
      </div>
      {short.length > 0 && (
        <p className="text-xs text-warning" data-testid="rental-short">⚠️ Not enough free those days: {short.map(s => `${s.name} (${s.short} short)`).join(', ')}.</p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1"><span className={LABEL}>Price $</span>
          <Input type="number" inputMode="decimal" min="0" step="0.01" value={price} onChange={e => setPrice(e.target.value)} placeholder={String(atRates)} className={FIELD} data-testid="rental-price" /></label>
        <label className="flex flex-col gap-1"><span className={LABEL}>Deposit $</span>
          <Input type="number" inputMode="decimal" min="0" step="0.01" value={deposit} onChange={e => setDeposit(e.target.value)} placeholder="none" className={FIELD} /></label>
      </div>
      <p className="text-[11px] text-muted-foreground" data-testid="rental-math">
        {days > 0 ? `${days} day${days === 1 ? '' : 's'}, first and last counted: ${money(atRates)} at your rates. Type a price to charge something else.` : 'The last day is before the first.'}
      </p>
      <label className="flex flex-col gap-1"><span className={LABEL}>Notes, damage</span>
        <Input value={notes} onChange={e => setNotes(e.target.value)} className={FIELD} /></label>
      <div className="flex items-center gap-2">
        {onDelete && <Button type="button" variant="ghost" size="sm" onClick={onDelete} className="gap-1 text-destructive"><Trash2 size={13} /> Delete</Button>}
        <span className="flex-1" />
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>Cancel</Button>
        <Button type="button" size="sm" disabled={!client.trim() || days === 0 || items.length === 0} data-testid="rental-save"
          onClick={() => onSave({
            client: client.trim(), phone: phone.trim() || undefined, startDate, endDate, items, price: num(price),
            deposit: num(deposit) || undefined, notes: notes.trim() || undefined,
            depositBack: initial?.depositBack, outOn: initial?.outOn, backOn: initial?.backOn,
          })}>Save</Button>
      </div>
    </div>
  );
}

// ── Page ───────────────────────────────────────────────────────────────────

export default function GearPage() {
  const {
    data, addEquipment, updateEquipment, deleteEquipment, addGearRental, updateGearRental, deleteGearRental, addInvoice, deleteInvoice,
  } = useData();
  const today = localToday();
  const gear = useMemo(() => [...(data.equipment ?? [])].sort((a, b) => (a.category ?? '').localeCompare(b.category ?? '') || (a.name ?? '').localeCompare(b.name ?? '')), [data.equipment]);
  const rentals = useMemo(() => data.gearRentals ?? [], [data.gearRentals]);
  const billed = useMemo(() => alreadyInvoiced(data.invoices ?? []).rentals, [data.invoices]);
  const clients = useMemo(() => [...new Set([...data.employers.map(e => e.name), ...data.jobs.map(j => j.client), ...rentals.map(r => r.client)].filter(Boolean))].sort((a, b) => a.localeCompare(b)), [data.employers, data.jobs, rentals]);
  const sorted = useMemo(() => {
    const at = (r: GearRental) => ORDER.indexOf(rentalState(r, today));
    return [...rentals].sort((a, b) => at(a) - at(b) || (a.startDate ?? '').localeCompare(b.startDate ?? '') * (a.backOn && b.backOn ? -1 : 1));
  }, [rentals, today]);
  const current = sorted.filter(r => !r.backOn);
  const done = sorted.filter(r => r.backOn);
  const [editingGear, setEditingGear] = useState<Equipment | 'new' | null>(null);
  const [editingRental, setEditingRental] = useState<GearRental | 'new' | null>(null);
  const [showDone, setShowDone] = useState(false);

  const outNow = current.filter(r => r.outOn);
  const late = current.filter(r => rentalState(r, today) === 'late').length;
  const unbilled = rentals.filter(r => !billed.has(r.id) && rentalPrice(r) > 0);

  /** A change that can be taken back from its toast. */
  const change = (r: GearRental, updates: Partial<GearRental>, said: string) => {
    void updateGearRental(r.id, updates);
    toast.success(said, {
      duration: 8000,
      action: { label: 'Undo', onClick: () => void updateGearRental(r.id, Object.fromEntries(Object.keys(updates).map(k => [k, r[k as keyof GearRental]]))) },
    });
  };

  const bill = async (r: GearRental) => {
    const invoice = await addInvoice({
      number: nextInvoiceNumber(data.invoices ?? []), client: r.client, issueDate: today,
      dueDate: format(addDays(parseISO(today), 30), 'yyyy-MM-dd'), lines: [lineForRental(r)], status: 'draft',
    });
    toast.success(`${invoice.number} started for ${r.client}. It's on Invoices, not sent yet.`, {
      duration: 8000, action: { label: 'Undo', onClick: () => void deleteInvoice(invoice.id) },
    });
  };

  const btn = 'pixel-button pick-off min-h-[44px] flex-1 px-2 text-xs font-bold';
  /** A step on a rental: lit once it's done, and a tap again takes it back. */
  const step = (on: boolean, label: string, onTap: () => void) => (
    <button type="button" aria-pressed={on} onClick={onTap} className={cn('pixel-button min-h-[44px] flex-1 px-2 text-xs font-bold', on ? 'pick-on' : 'pick-off')}>{label}</button>
  );
  const card = (r: GearRental) => {
    const state = rentalState(r, today);
    const days = state === 'late' ? differenceInCalendarDays(parseISO(today), parseISO(r.endDate)) : 0;
    const number = billed.get(r.id);
    const invoice = number ? (data.invoices ?? []).find(v => v.lines.some(l => l.rentalId === r.id)) : undefined;
    const short = r.backOn || state === 'out' || state === 'late' ? [] : shortOn(r, gear, rentals, today);
    return (
      <div key={r.id} className="pixel-panel space-y-2 p-3" data-testid="rental-card">
        <button type="button" onClick={() => setEditingRental(r)} className="flex w-full items-start gap-3 text-left" aria-label={`Change ${r.client}'s rental`}>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold">{r.client}</span>
            <span className={cn('block text-[11px]', STATE[state].tone)}>{STATE[state].label}{days > 0 ? ` ${days} day${days === 1 ? '' : 's'}` : ''} · {rentalDates(r)}</span>
            <span className="block text-xs text-muted-foreground">{itemsText(r.items)}</span>
            {r.notes && <span className="block text-[11px] text-muted-foreground">📝 {r.notes}</span>}
            {!!r.deposit && <span className="block text-[11px] text-muted-foreground">Deposit {money(r.deposit)} {r.depositBack ? 'given back' : 'held'}</span>}
          </span>
          <span className="shrink-0 text-right text-lg font-bold text-mono">{money(rentalPrice(r))}</span>
        </button>
        {short.length > 0 && <p className="text-[11px] text-warning">⚠️ Overbooked: {short.map(s => `${s.name} (${s.short} short)`).join(', ')}</p>}
        <div className="flex flex-wrap items-center gap-1.5">
          {!r.backOn && step(!!r.outOn, '🚚 Picked up', () => (r.outOn
            ? change(r, { outOn: undefined }, `${r.client} hasn't picked it up`)
            : change(r, { outOn: today }, `${r.client} has it`)))}
          {(r.outOn || r.backOn) && step(!!r.backOn, r.backOn ? "✅ It's back" : "📦 It's back", () => (r.backOn
            ? change(r, { backOn: undefined }, `Not back from ${r.client} yet`)
            : change(r, { backOn: today }, `Back from ${r.client}`)))}
          {(r.backOn || r.depositBack) && !!r.deposit && step(!!r.depositBack, '💵 Gave deposit back', () => (r.depositBack
            ? change(r, { depositBack: undefined }, `Still holding the ${money(r.deposit ?? 0)} deposit`)
            : change(r, { depositBack: true }, `${money(r.deposit ?? 0)} deposit given back`)))}
          {number
            ? <Link to="/invoices" className={cn(btn, 'inline-flex items-center justify-center')}>🧾 {number} · {!invoice || invoice.status === 'draft' ? 'not sent' : invoice.status}</Link>
            : rentalPrice(r) > 0 && <button type="button" className={btn} onClick={() => void bill(r)}>🧾 Bill it</button>}
          {r.phone && <a href={`tel:${r.phone}`} aria-label={`Call ${r.client}`} className="flex h-11 w-11 items-center justify-center text-muted-foreground"><Phone size={15} /></a>}
        </div>
        {r.backOn && <p className="text-[10px] text-muted-foreground">Came back {showDay(r.backOn)}</p>}
      </div>
    );
  };

  return (
    <SpacePageWrapper
      title={<div className="flex items-center gap-2.5"><SlidersVertical size={22} aria-hidden /><h1 className="text-lg font-display tracking-wide leading-none">Gear</h1></div>}
      description={`${gear.length} thing${gear.length === 1 ? '' : 's'} to rent out`}
      action={<SectionSwitch />}
    >
      <div className="mx-auto max-w-lg space-y-4">
        <div className="grid grid-cols-2 gap-2">
          <div className="pixel-panel p-3">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Out now</p>
            <p className="mt-1 text-2xl font-bold leading-none text-mono">{outNow.length}</p>
            <p className={cn('mt-1 text-[10px]', late > 0 ? 'text-dot-late' : 'text-muted-foreground')}>{late > 0 ? `${late} late` : 'none late'}</p>
          </div>
          <div className="pixel-panel p-3">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Not billed</p>
            <p className="mt-1 text-2xl font-bold leading-none text-mono">{money(unbilled.reduce((sum, r) => sum + rentalPrice(r), 0))}</p>
            <p className="mt-1 text-[10px] text-muted-foreground">{unbilled.length} rental{unbilled.length === 1 ? '' : 's'}</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Button className="pixel-button min-h-[44px] gap-1.5" disabled={gear.length === 0} onClick={() => setEditingRental('new')}><Plus size={15} /> Rent out</Button>
          <Button variant="outline" className="pixel-button min-h-[44px] gap-1.5" onClick={() => setEditingGear('new')}><Plus size={15} /> Gear</Button>
        </div>

        {current.length > 0 && <div className="space-y-2">{current.map(card)}</div>}

        {gear.length === 0 ? (
          <div className="neon-well p-8 text-center">
            <p className="text-2xl" aria-hidden>🎛️</p>
            <p className="mt-2 text-sm text-muted-foreground">No gear yet</p>
            <p className="mt-1 text-xs text-muted-foreground">Add what you own and its day rate, then rent it out.</p>
          </div>
        ) : (
          <div className="pixel-panel p-3">
            <p className={LABEL}>Your gear today</p>
            <div className="divide-y divide-border/50">
              {gear.map(g => {
                const free = Math.max(0, freeCount(g, rentals, today, today, today));
                return (
                  <button key={g.id} type="button" onClick={() => setEditingGear(g)} className="flex min-h-[48px] w-full items-center gap-2.5 py-1.5 text-left" data-testid="gear-row">
                    <span aria-hidden>{KIND_EMOJI[g.category] ?? '📦'}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm">{g.name}</span>
                      <span className="block text-[11px] text-muted-foreground">{g.dayRate ? `${money(g.dayRate)}/day` : g.weekRate ? '' : 'no rate yet'}{g.weekRate ? `${g.dayRate ? ' · ' : ''}${money(g.weekRate)}/week` : ''}</span>
                    </span>
                    <span className={cn('shrink-0 text-xs text-mono', free === 0 && 'text-warning')}>{g.status === 'maintenance' ? '🛠️ repair' : g.status === 'retired' ? 'retired' : `${free} of ${ownedOf(g)} free`}</span>
                    <Pencil size={12} className="shrink-0 text-muted-foreground" aria-hidden />
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {done.length > 0 && (
          <div className="space-y-2">
            <button type="button" onClick={() => setShowDone(o => !o)} aria-expanded={showDone} className="min-h-[44px] w-full text-xs text-muted-foreground">{showDone ? 'Hide' : 'Show'} {done.length} past rental{done.length === 1 ? '' : 's'}</button>
            {showDone && done.map(card)}
          </div>
        )}

        <Dialog open={!!editingGear} onOpenChange={o => !o && setEditingGear(null)}>
          <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto rounded-2xl">
            <DialogHeader><DialogTitle className="text-sm">{editingGear === 'new' ? 'Add gear' : 'Change gear'}</DialogTitle></DialogHeader>
            {editingGear && (
              <GearForm
                initial={editingGear === 'new' ? undefined : editingGear}
                onCancel={() => setEditingGear(null)}
                onSave={g => {
                  if (editingGear === 'new') void addEquipment(g); else void updateEquipment(editingGear.id, g);
                  setEditingGear(null);
                }}
                onDelete={editingGear === 'new' ? undefined : () => {
                  const { id, createdAt: _c, modifiedAt: _m, ...was } = editingGear;
                  void deleteEquipment(id);
                  setEditingGear(null);
                  toast.success(`${was.name} removed. Its rentals are kept.`, {
                    duration: 8000,
                    // It comes back under a new id, so its rentals are pointed at that one.
                    action: { label: 'Undo', onClick: () => void addEquipment(was).then(back => {
                      for (const r of rentals) if ((r.items ?? []).some(i => i.equipmentId === id)) void updateGearRental(r.id, { items: r.items.map(i => (i.equipmentId === id ? { ...i, equipmentId: back.id } : i)) });
                    }) },
                  });
                }}
              />
            )}
          </DialogContent>
        </Dialog>

        <Dialog open={!!editingRental} onOpenChange={o => !o && setEditingRental(null)}>
          <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto rounded-2xl">
            <DialogHeader><DialogTitle className="text-sm">{editingRental === 'new' ? 'Rent out gear' : 'Change rental'}</DialogTitle></DialogHeader>
            {editingRental && (
              <RentalForm
                initial={editingRental === 'new' ? undefined : editingRental}
                gear={gear} rentals={rentals} clients={clients}
                onCancel={() => setEditingRental(null)}
                onSave={r => {
                  if (editingRental === 'new') void addGearRental(r); else void updateGearRental(editingRental.id, r);
                  setEditingRental(null);
                }}
                onDelete={editingRental === 'new' ? undefined : () => {
                  const { id, createdAt: _c, modifiedAt: _m, ...was } = editingRental;
                  void deleteGearRental(id);
                  setEditingRental(null);
                  toast.success('Rental deleted', { duration: 8000, action: { label: 'Undo', onClick: () => void addGearRental(was) } });
                }}
              />
            )}
          </DialogContent>
        </Dialog>
      </div>
    </SpacePageWrapper>
  );
}
