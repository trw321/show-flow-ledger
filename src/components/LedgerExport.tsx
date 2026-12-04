import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Download } from 'lucide-react';
import * as XLSX from 'xlsx';
import { toast } from 'sonner';
import type { Employer, Expense, Income, Job } from '@/lib/store';
import type { PayerProfile } from '@/lib/payerProfile';
import { ledgerRows } from '@/lib/exportWeekly';
import {
  LEDGER_GROUPS, LEDGER_KINDS, LEDGER_RANGES, ledgerEmployers, ledgerFileName, ledgerWorkbook, pickColumns, pickRows,
  readLedgerPicks, type LedgerKind, type LedgerPicks,
} from '@/lib/ledgerExport';
import { cn } from '@/lib/utils';

const PICKS_KEY = 'show-flow-ledger-excel';

/** A pick-box: lit when it's in. Tap as many as you like. */
const chip = (on: boolean) => cn(
  'rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-all active:scale-95',
  on
    ? 'border-dot-upcoming bg-dot-upcoming/20 text-foreground shadow-[0_0_10px_hsl(var(--dot-upcoming)/0.5)] before:mr-1 before:content-["✓"] before:text-dot-upcoming'
    : 'border-border/60 text-muted-foreground hover:text-foreground',
);
const HEAD = 'text-[11px] font-bold uppercase tracking-wider text-[hsl(var(--sc-label))]';

/**
 * The calendar's Excel download, made friendly: tap "Export to Excel" and pick
 * what goes in, in little boxes (as many as you like): shifts, expenses or
 * payments, which dates, which employers, which columns. It says how many rows
 * that comes to before you download. Picks are remembered on this phone.
 */
export default function LedgerExport({ jobs, expenses, income, employers, payer }: {
  jobs: Job[]; expenses: Expense[]; income: Income[]; employers: Employer[]; payer: PayerProfile;
}) {
  const [open, setOpen] = useState(false);
  const [picks, setPicks] = useState<LedgerPicks>(() => {
    try { return readLedgerPicks(localStorage.getItem(PICKS_KEY)); } catch { return readLedgerPicks(null); }
  });
  useEffect(() => {
    try { localStorage.setItem(PICKS_KEY, JSON.stringify(picks)); } catch { /* only a convenience */ }
  }, [picks]);

  // Worked out only once it's open: every shift's pay is figured.
  const rows = useMemo(() => (open ? ledgerRows(jobs, expenses, income, employers, payer) : []), [open, jobs, expenses, income, employers, payer]);
  const names = useMemo(() => ledgerEmployers(rows), [rows]);
  const kept = useMemo(() => pickRows(rows, picks), [rows, picks]);
  const columns = pickColumns(picks);

  const flip = <K extends 'kinds' | 'columns' | 'leaveOut'>(key: K, value: string) =>
    setPicks(p => ({ ...p, [key]: (p[key] as string[]).includes(value) ? (p[key] as string[]).filter(v => v !== value) : [...p[key], value] }));
  const flipGroup = (cols: string[]) => setPicks(p => {
    const all = cols.every(c => p.columns.includes(c));
    return { ...p, columns: all ? p.columns.filter(c => !cols.includes(c)) : [...new Set([...p.columns, ...cols])] };
  });
  const leftOut = new Set(picks.leaveOut.map(n => n.toLowerCase()));

  const download = () => {
    try {
      XLSX.writeFile(ledgerWorkbook(rows, picks), ledgerFileName(picks));
      toast.success(`Saved ${kept.length} row${kept.length === 1 ? '' : 's'} to Excel 🎉`);
    } catch {
      toast.error("Couldn't make the Excel file");
    }
  };

  return (
    <div className="mt-2 w-full" data-testid="ledger-export">
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} data-testid="ledger-export-open"
        className={cn('flex w-full items-center justify-center gap-2 rounded-2xl border-2 px-4 py-2.5 text-xs font-bold transition-colors',
          open ? 'border-[hsl(var(--sc-head))] bg-[hsl(var(--sc-head)/0.12)] text-[hsl(var(--sc-head))] shadow-[0_0_14px_hsl(var(--sc-head)/0.4)]'
            : 'border-border/50 bg-secondary/10 text-foreground hover:bg-secondary/20')}>
        <span aria-hidden>📊</span> Export to Excel
        <ChevronDown size={14} className={cn('transition-transform', open && 'rotate-180')} aria-hidden />
      </button>

      {open && (
        <div className="mt-2 space-y-4 rounded-2xl border-2 border-[hsl(var(--sc-head)/0.45)] bg-[hsl(var(--sc-well)/0.85)] p-3 shadow-[0_0_18px_hsl(var(--sc-head)/0.25)]">
          <p className="text-[12px] text-muted-foreground">Tap the boxes for what you want in it. Pick as many as you like ✨</p>

          <section className="space-y-1.5">
            <p className={HEAD}>🗂️ What</p>
            <div className="flex flex-wrap gap-1.5">
              {LEDGER_KINDS.map(k => (
                <button key={k.id} type="button" aria-pressed={picks.kinds.includes(k.id)} onClick={() => flip('kinds', k.id as LedgerKind)} className={chip(picks.kinds.includes(k.id))} data-testid="ledger-kind">{k.label}</button>
              ))}
            </div>
          </section>

          <section className="space-y-1.5">
            <p className={HEAD}>📅 When</p>
            <div className="flex flex-wrap gap-1.5">
              {LEDGER_RANGES.map(r => (
                <button key={r.id} type="button" aria-pressed={picks.range === r.id} onClick={() => setPicks(p => ({ ...p, range: r.id }))} className={chip(picks.range === r.id)} data-testid="ledger-range">{r.label}</button>
              ))}
            </div>
          </section>

          {names.length > 0 && (
            <section className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <p className={HEAD}>🏢 Employers · {names.filter(n => !leftOut.has(n.toLowerCase())).length} of {names.length}</p>
                <button type="button" className="text-[11px] font-bold text-[hsl(var(--sc-head))]" data-testid="ledger-employers-all"
                  onClick={() => setPicks(p => ({ ...p, leaveOut: p.leaveOut.length === 0 ? [...names] : [] }))}>
                  {picks.leaveOut.length === 0 ? 'None' : 'All'}
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {names.map(n => (
                  <button key={n} type="button" aria-pressed={!leftOut.has(n.toLowerCase())} className={chip(!leftOut.has(n.toLowerCase()))} data-testid="ledger-employer"
                    onClick={() => setPicks(p => ({ ...p, leaveOut: leftOut.has(n.toLowerCase()) ? p.leaveOut.filter(x => x.toLowerCase() !== n.toLowerCase()) : [...p.leaveOut, n] }))}>
                    {n}
                  </button>
                ))}
              </div>
            </section>
          )}

          <section className="space-y-2.5">
            <p className={HEAD}>📋 Columns</p>
            {LEDGER_GROUPS.map(g => {
              const all = g.columns.every(c => picks.columns.includes(c));
              return (
                <div key={g.label} className="space-y-1">
                  <button type="button" onClick={() => flipGroup(g.columns)} aria-pressed={all} data-testid="ledger-group"
                    className={cn('text-[11px] font-bold', all ? 'text-foreground' : 'text-muted-foreground')}>
                    {g.label} <span className="font-normal text-muted-foreground">· {all ? 'all' : 'tap for all'}</span>
                  </button>
                  <div className="flex flex-wrap gap-1.5">
                    {g.columns.map(c => (
                      <button key={c} type="button" aria-pressed={picks.columns.includes(c)} onClick={() => flip('columns', c)} className={chip(picks.columns.includes(c))} data-testid="ledger-column">{c}</button>
                    ))}
                  </div>
                </div>
              );
            })}
          </section>

          <button type="button" aria-pressed={picks.totals} onClick={() => setPicks(p => ({ ...p, totals: !p.totals }))} className={chip(picks.totals)} data-testid="ledger-totals">
            ➕ Totals sheet
          </button>

          <div className="space-y-2 border-t border-border/40 pt-3">
            <p className="text-center text-[12px] text-mono text-muted-foreground" data-testid="ledger-count">
              {kept.length} row{kept.length === 1 ? '' : 's'} · {columns.length} column{columns.length === 1 ? '' : 's'}
            </p>
            <button type="button" onClick={download} disabled={kept.length === 0 || columns.length === 0} data-testid="ledger-download"
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-dot-upcoming py-2.5 text-xs font-bold text-[hsl(var(--sc-page))] shadow-[0_0_16px_hsl(var(--dot-upcoming)/0.6)] transition-transform active:scale-[0.98] disabled:opacity-40 disabled:shadow-none">
              <Download size={14} aria-hidden /> Download my Excel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
