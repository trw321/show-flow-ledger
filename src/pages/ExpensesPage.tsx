import { useState, useMemo } from 'react';
import { useData } from '@/lib/DataContext';
import SpacePageWrapper from '@/components/SpacePageWrapper';
import SectionSwitch from '@/components/SectionSwitch';
import ExpenseReceiptUpload from '@/components/ExpenseReceiptUpload';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Receipt, Mic, MicOff, Trash2, Pencil, ChevronRight, Filter, Plus } from 'lucide-react';
import { format, startOfMonth, endOfMonth, startOfWeek, endOfWeek, isWithinInterval } from 'date-fns';
import type { Expense } from '@/lib/store';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { useVoiceInput, parseExpenseSpeech } from '@/lib/useVoiceInput';
import { EXPENSE_CATEGORIES, expenseKind, mileageExpense, mileRate } from '@/lib/expenseKinds';
import { localToday, showDay } from '@/lib/today';
import QuarterlyTaxCard from '@/components/QuarterlyTaxCard';

const categories = EXPENSE_CATEGORIES;

type DateFilter = 'all' | 'this-week' | 'this-month' | 'custom';

// ── Edit form ──────────────────────────────────────────────────────────────

function ExpenseEditForm({ initial, jobs, onSubmit, onCancel }: {
  initial: Partial<Expense>;
  jobs: { id: string; name: string }[];
  onSubmit: (exp: Omit<Expense, 'id' | 'createdAt'>) => void;
  onCancel: () => void;
}) {
  const [description, setDescription] = useState(initial.description ?? '');
  const [amount, setAmount] = useState(initial.amount?.toString() ?? '');
  const [category, setCategory] = useState(initial.category ?? 'Travel');
  const [date, setDate] = useState(initial.date ?? localToday());
  const [jobId, setJobId] = useState(initial.jobId ?? '');

  return (
    <form
      onSubmit={e => {
        e.preventDefault();
        if (!description.trim() || !amount) return;
        onSubmit({ description: description.trim(), amount: parseFloat(amount), category, date, jobId: jobId || undefined });
      }}
      className="space-y-3"
    >
      <Input placeholder="description" value={description} onChange={e => setDescription(e.target.value)} required className="rounded-xl" />
      <div className="grid grid-cols-2 gap-3">
        <Input type="number" step="0.01" placeholder="amount" value={amount} onChange={e => setAmount(e.target.value)} required className="rounded-xl" />
        <Input type="date" value={date} onChange={e => setDate(e.target.value)} className="rounded-xl" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <select value={category} onChange={e => setCategory(e.target.value)} className="h-9 rounded-xl border border-input bg-background px-3 text-sm">
          {categories.map(c => <option key={c} value={c}>{c.toLowerCase()}</option>)}
        </select>
        <select value={jobId || 'none'} onChange={e => setJobId(e.target.value === 'none' ? '' : e.target.value)} className="h-9 rounded-xl border border-input bg-background px-3 text-sm">
          <option value="none">no linked job</option>
          {jobs.map(j => <option key={j.id} value={j.id}>{j.name}</option>)}
        </select>
      </div>
      <div className="flex gap-2 justify-end pt-1">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>cancel</Button>
        <Button type="submit" size="sm">{initial.id ? 'update' : 'add expense'}</Button>
      </div>
    </form>
  );
}

// ── Inline madlib add block ────────────────────────────────────────────────

function ExpenseMadlib({ jobs, onAdd }: {
  jobs: { id: string; name: string }[];
  onAdd: (exp: Omit<Expense, 'id' | 'createdAt'>) => void;
}) {
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('Travel');
  const [date, setDate] = useState(localToday());

  const { listening, supported, start, stop } = useVoiceInput((text) => {
    const parsed = parseExpenseSpeech(text);
    if (parsed.amount) setAmount(parsed.amount.toString());
    if (parsed.description) setDescription(parsed.description);
    if (parsed.category) setCategory(parsed.category);
    toast.success(`heard: "${text}"`);
  });

  // Mileage takes miles, and works out the dollars at the IRS rate for that day.
  const driving = category === 'Mileage';
  const miles = driving ? parseFloat(amount) : 0;
  const mile = mileRate(date);
  const ready = driving ? miles > 0 && !!date : !!description.trim() && !!amount;

  const handleAdd = () => {
    if (!ready) return;
    onAdd(driving ? mileageExpense(miles, description, date) : { description: description.trim(), amount: parseFloat(amount), category, date });
    setAmount(''); setDescription('');
    setCategory('Travel');
    setDate(localToday());
  };

  const inputCls = "h-8 rounded-lg border-0 border-b border-border bg-transparent px-1 text-sm text-mono focus:outline-none focus:border-primary transition-colors w-full";

  return (
    <div className="rounded-2xl border border-border bg-card p-4 mb-4 space-y-3">
      <div className="flex items-center gap-2">
        {supported && (
          <button
            onClick={listening ? stop : start}
            className={cn(
              "rounded-full p-1.5 transition-colors shrink-0",
              listening ? "bg-destructive/15 text-destructive animate-pulse" : "bg-secondary text-muted-foreground hover:text-primary"
            )}
          >
            {listening ? <MicOff size={14} /> : <Mic size={14} />}
          </button>
        )}
        <span className="text-[10px] text-mono text-muted-foreground uppercase tracking-widest">
          {listening ? 'listening...' : 'quick add'}
        </span>
      </div>

      {/* Madlib sentence */}
      <div className="flex flex-wrap items-end gap-x-1.5 gap-y-2 text-sm">
        <span className="text-muted-foreground">{driving ? 'i drove' : 'i spent'}</span>
        <div className="w-20">
          <span className="text-[9px] text-muted-foreground block">{driving ? 'miles' : 'amount'}</span>
          <div className="flex items-center">
              {!driving && <span className="text-muted-foreground text-sm mr-0.5">$</span>}
              <input
              data-testid="expense-amount"
              value={amount}
              onChange={e => setAmount(e.target.value)}
              placeholder={driving ? '0' : '0.00'}
              type="number"
              min="0"
              step="0.01"
              className={cn(inputCls, "w-16")}
            />
          </div>
        </div>
        <span className="text-muted-foreground">on</span>
        <div className="flex-1 min-w-[120px]">
          <span className="text-[9px] text-muted-foreground block">what</span>
          <input
            value={description}
            onChange={e => setDescription(e.target.value)}
            placeholder={driving ? 'shop to the venue and back' : 'describe it'}
            className={inputCls}
          />
        </div>
        <span className="text-muted-foreground">·</span>
        <div className="w-36">
          <span className="text-[9px] text-muted-foreground block">category</span>
          <select
            data-testid="expense-category"
            value={category}
            onChange={e => setCategory(e.target.value)}
            className="h-8 w-full rounded-lg border-0 border-b border-border bg-transparent text-sm text-mono focus:outline-none"
          >
            {categories.map(c => <option key={c} value={c}>{c.toLowerCase()}</option>)}
          </select>
        </div>
        <span className="text-muted-foreground">on</span>
        <div className="w-32">
          <span className="text-[9px] text-muted-foreground block">date</span>
          <input
            type="date"
            value={date}
            onChange={e => setDate(e.target.value)}
            className={inputCls}
          />
        </div>
      </div>

      {driving && (
        <p className="text-[11px] text-muted-foreground" data-testid="mileage-note">
          {miles > 0 ? `${miles} × ${mile.rate * 100 % 1 ? (mile.rate * 100).toFixed(1) : Math.round(mile.rate * 100)}¢ = $${mileageExpense(miles, '', date).amount.toFixed(2)}. ` : `${mile.rate * 100 % 1 ? (mile.rate * 100).toFixed(1) : Math.round(mile.rate * 100)}¢ a mile. `}
          {!mile.known && 'The IRS rate for that year isn’t in the app yet, so this uses the closest one. '}
          Driving from home to a regular workplace usually doesn’t count.
        </p>
      )}

      <div className="flex justify-end pt-1">
        <Button size="sm" className="h-7 text-xs" disabled={!ready} onClick={handleAdd}>
          add
        </Button>
      </div>
    </div>
  );
}

// ── Page ───────────────────────────────────────────────────────────────────

export default function ExpensesPage() {
  const { data, addExpense, updateExpense, deleteExpense } = useData();
  const [editId, setEditId] = useState<string | null>(null);
  const [dateFilter, setDateFilter] = useState<DateFilter>('all');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [openCategories, setOpenCategories] = useState<Set<string>>(new Set());

  const editingExp = editId ? data.expenses.find(e => e.id === editId) : undefined;
  const jobs = data.jobs.map(j => ({ id: j.id, name: j.name }));

  const filteredExpenses = useMemo(() => {
    if (dateFilter === 'all') return data.expenses;
    const now = new Date();
    let start: Date, end: Date;
    if (dateFilter === 'this-week') {
      start = startOfWeek(now, { weekStartsOn: 1 });
      end = endOfWeek(now, { weekStartsOn: 1 });
    } else if (dateFilter === 'this-month') {
      start = startOfMonth(now);
      end = endOfMonth(now);
    } else {
      if (!customFrom || !customTo) return data.expenses;
      start = new Date(customFrom);
      end = new Date(customTo);
    }
    return data.expenses.filter(e => isWithinInterval(new Date(e.date), { start, end }));
  }, [data.expenses, dateFilter, customFrom, customTo]);

  const grouped = useMemo(() => {
    const map: Record<string, Expense[]> = {};
    for (const cat of categories) map[cat] = [];
    for (const exp of filteredExpenses) {
      const cat = categories.includes(exp.category) ? exp.category : 'Other';
      map[cat].push(exp);
    }
    return Object.entries(map).filter(([, exps]) => exps.length > 0);
  }, [filteredExpenses]);

  const total = filteredExpenses.reduce((s, e) => s + e.amount, 0);
  const [addOpen, setAddOpen] = useState(false);

  // What an expenses page is opened to answer: what this month has cost, and
  // what the year has — the year being the figure that matters at tax time.
  const thisMonth = format(new Date(), 'yyyy-MM');
  const thisYear = format(new Date(), 'yyyy');
  const monthSpent = data.expenses.filter(e => e.date?.startsWith(thisMonth)).reduce((sum, e) => sum + e.amount, 0);
  const yearSpent = data.expenses.filter(e => e.date?.startsWith(thisYear)).reduce((sum, e) => sum + e.amount, 0);
  const money = (n: number) => '$' + n.toLocaleString(undefined, { maximumFractionDigits: 0 });
  // The header counts everything, so changing the filter below does not
  // change what the page says has been logged.
  const allLogged = data.expenses.reduce((sum, e) => sum + e.amount, 0);

  const toggleCategory = (cat: string) => {
    setOpenCategories(prev => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat); else next.add(cat);
      return next;
    });
  };

  return (
    <SpacePageWrapper
      title={
        /* In the header row with the lamp, like Calendar and Money. */
        <div className="flex items-center gap-2.5">
          <span className="text-2xl leading-none" aria-hidden="true">🧾</span>
          <h1 className="text-lg font-display tracking-wide leading-none">Expenses</h1>
        </div>
      }
      description={money(allLogged) + ' logged'}
      action={<SectionSwitch />}
    >
      <div className="max-w-lg mx-auto">

      {/* The two figures first, then the tools. The receipt scanner and the
          quick-add form used to sit open at the top whether or not anything
          was being added — most of a screen spent on nothing. */}
      <div className="grid grid-cols-2 gap-2 mb-4">
        <div className="pixel-panel p-3">
          <p className="text-[10px] text-muted-foreground text-mono uppercase tracking-wider">This month</p>
          <p className="text-2xl font-bold text-mono mt-1 leading-none">{money(monthSpent)}</p>
        </div>
        <div className="pixel-panel p-3">
          <p className="text-[10px] text-muted-foreground text-mono uppercase tracking-wider">This year</p>
          <p className="text-2xl font-bold text-mono mt-1 leading-none">{money(yearSpent)}</p>
          <p className="text-[10px] text-mono text-muted-foreground mt-1">for tax time</p>
        </div>
      </div>

      <QuarterlyTaxCard />

      {!addOpen ? (
        <Button onClick={() => setAddOpen(true)} className="pixel-button w-full mb-4 gap-1.5">
          <Plus size={15} /> Add expense
        </Button>
      ) : (
        <div className="pixel-panel mb-4 p-3 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-body uppercase tracking-widest text-muted-foreground">Add expense</p>
            <button type="button" onClick={() => setAddOpen(false)} className="text-[11px] text-muted-foreground hover:text-foreground">Close</button>
          </div>
          <ExpenseReceiptUpload />
          <ExpenseMadlib
            jobs={jobs}
            onAdd={(exp) => { addExpense(exp); toast.success('Expense added'); setAddOpen(false); }}
          />
        </div>
      )}

      {/* Date Filter Bar */}
      <div className="flex items-center gap-2 mb-4 flex-wrap">
        <Filter size={14} className="text-muted-foreground" />
        {(['all', 'this-week', 'this-month', 'custom'] as DateFilter[]).map(f => (
          <Button
            key={f}
            size="sm"
            variant={dateFilter === f ? 'default' : 'outline'}
            className="text-xs h-7 px-3"
            onClick={() => setDateFilter(f)}
          >
            {f === 'all' ? 'all' : f === 'this-week' ? 'this week' : f === 'this-month' ? 'this month' : 'custom'}
          </Button>
        ))}
        {dateFilter === 'custom' && (
          <div className="flex gap-2 items-center">
            <Input type="date" className="h-7 text-xs w-auto" value={customFrom} onChange={e => setCustomFrom(e.target.value)} />
            <span className="text-muted-foreground text-xs">to</span>
            <Input type="date" className="h-7 text-xs w-auto" value={customTo} onChange={e => setCustomTo(e.target.value)} />
          </div>
        )}
      </div>

      {data.expenses.length === 0 ? (
        <div className="neon-well p-8 text-center">
          <Receipt size={28} className="text-muted-foreground/30 mx-auto mb-3" />
          <p className="text-sm text-muted-foreground">No expenses yet</p>
          <p className="text-xs text-muted-foreground mt-1">Tap Add expense to scan a receipt or type one in.</p>
        </div>
      ) : grouped.length === 0 ? (
        <p className="text-center text-muted-foreground py-8 text-sm">Nothing in that range.</p>
      ) : (
        <div className="space-y-3">
          {grouped.map(([cat, exps]) => {
            const catTotal = exps.reduce((s, e) => s + e.amount, 0);
            return (
              <Collapsible key={cat} open={openCategories.has(cat)} onOpenChange={() => toggleCategory(cat)}>
                <CollapsibleTrigger className="flex items-center w-full gap-3 px-4 py-3 rounded-2xl bg-secondary/40 hover:bg-secondary/70 transition-colors">
                  <ChevronRight size={15} className={cn("text-muted-foreground transition-transform duration-200 shrink-0", openCategories.has(cat) && "rotate-90")} />
                  <span className="text-lg leading-none shrink-0">{expenseKind(cat).emoji}</span>
                  <span className="font-semibold text-sm flex-1 text-left lowercase">{cat}</span>
                  <span className="text-xs text-muted-foreground">{exps.length} item{exps.length !== 1 ? 's' : ''}</span>
                  <span className="text-sm font-bold text-destructive text-mono">-${catTotal.toLocaleString()}</span>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <div className="mt-1.5 space-y-1.5 pl-2">
                    {exps.map(exp => {
                      const job = data.jobs.find(j => j.id === exp.jobId);
                      return (
                        <div key={exp.id} className="rounded-xl border border-border bg-card px-3 py-2.5 flex items-center gap-3 hover:border-primary/20 transition-colors">
                          <div className="flex-1 min-w-0">
                            <p className="font-medium text-sm truncate">{exp.description}</p>
                            <p className="text-[10px] text-mono text-muted-foreground mt-0.5">
                              {showDay(exp.date, 'MMM d, yyyy')}
                              {job && <span className="ml-1.5">· {job.name}</span>}
                            </p>
                          </div>
                          <span className="text-sm font-bold text-destructive text-mono shrink-0">-${exp.amount.toLocaleString()}</span>
                          <div className="flex gap-0.5 shrink-0">
                            <button onClick={() => setEditId(exp.id)} className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors">
                              <Pencil size={13} />
                            </button>
                            <button onClick={() => deleteExpense(exp.id)} className="p-1.5 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors">
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </CollapsibleContent>
              </Collapsible>
            );
          })}
        </div>
      )}

      {/* Edit dialog */}
      <Dialog open={!!editId} onOpenChange={o => !o && setEditId(null)}>
        <DialogContent className="max-w-md rounded-2xl">
          <DialogHeader><DialogTitle className="text-mono text-sm">edit expense</DialogTitle></DialogHeader>
          {editingExp && (
            <ExpenseEditForm
              jobs={jobs}
              initial={editingExp}
              onSubmit={updates => { updateExpense(editId!, updates); setEditId(null); toast.success('updated'); }}
              onCancel={() => setEditId(null)}
            />
          )}
        </DialogContent>
      </Dialog>
      </div>
    </SpacePageWrapper>
  );
}
