import { useUserPrefs } from '@/lib/UserPrefsContext';
import { useData } from '@/lib/DataContext';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Plus, Trash2, AlertTriangle } from 'lucide-react';
import { estimateYearFromEarnings, FILING_STATUS_LABELS, SOCIAL_SECURITY_WAGE_BASE, type FilingStatus } from '@/lib/taxEstimate';
import { checkTaxPercent, FICA_PERCENT, type ContractRule, type LocalRates } from '@/lib/payerProfile';
import { withContractRule } from '@/lib/premiums';
import { cn } from '@/lib/utils';
import { Link } from 'react-router-dom';
import { useMemo } from 'react';
import { taxSoFar } from '@/lib/taxSoFar';
import { roundHours } from '@/lib/hoursFormat';

/**
 * The numbers that are yours rather than any employer's, and the ones that
 * belong to your local.
 *
 * Nothing here is guessed on your behalf. The dependent credits change every
 * year, so they are fields with the figure visible. The Social Security wage
 * base is published by the SSA for each year, so a blank field uses that
 * year's figure — and says which — rather than charging on everything.
 */

const FIELD = 'h-9 text-sm text-mono';
const LABEL = 'neon-label text-[hsl(var(--sc-label))]';

export default function TaxAndLocalsSettings() {
  const { prefs, setPayer } = useUserPrefs();
  const { data, updateEmployer } = useData();
  const payer = prefs.payer;
  const tax = payer.tax ?? {};

  const setTax = (patch: Record<string, unknown>) =>
    setPayer({ ...payer, tax: { ...tax, ...patch } });

  // Exempt was one switch for every employer. It is each employer's now —
  // the W-4 is filed with each — so the old switch is handed to every W2
  // employer that has not said otherwise, and then cleared.
  const w2Employers = data.employers.filter(e => e.workerStatus !== '1099');
  const moveExemptToEmployers = () => {
    for (const e of w2Employers) if (e.w4Exempt === undefined) void updateEmployer(e.id, { w4Exempt: true });
    setTax({ federalExempt: undefined });
  };

  const num = (v: string): number | undefined => {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : undefined;
  };

  const thisYear = new Date().getFullYear();
  const ssaBase = SOCIAL_SECURITY_WAGE_BASE[thisYear];
  const budgetYear = tax.budgetYear ?? thisYear;
  const hasAnnualBudget = (tax.expectedAnnualW2Income ?? 0) > 0 || (tax.expectedAnnual1099Income ?? 0) > 0;
  // From the shifts worked this year, with the pay the calendar shows.
  const soFar = useMemo(() => taxSoFar(data.jobs, data.employers, payer), [data.jobs, data.employers, payer]);
  const soFarOwed = soFar.estimate.stillOwed;
  const dollars = (n: number) => '$' + Math.round(n).toLocaleString();
  const worked = soFar.w2 > 0 || soFar.selfEmployed > 0;
  const budgetEstimate = estimateYearFromEarnings(
    tax.expectedAnnualW2Income ?? 0,
    tax.expectedAnnual1099Income ?? 0,
    tax,
    budgetYear,
    tax.expectedAnnualFederalWithholding,
  );

  // What comes off each check for tax (owner, 2026-12-06): the default,
  // your own percent, W-4 exempt, or 1099. Unset is the default.
  const mode = tax.checkTax === 'custom' || tax.checkTax === 'exempt' || tax.checkTax === '1099' ? tax.checkTax : 'standard';
  const MODES: { key: NonNullable<typeof tax.checkTax>; label: string }[] = [
    { key: 'standard', label: 'Standard' }, { key: 'custom', label: 'My own %' }, { key: 'exempt', label: 'Exempt' }, { key: '1099', label: '1099' },
  ];
  const pctText = (n: number) => `${Math.round(n * 100) / 100}%`;
  const perCheck = checkTaxPercent(undefined, { ...payer, tax: { ...tax, checkTax: mode } });
  const ownSettings = data.employers.filter(e => e.workerStatus === '1099' || e.w4Exempt !== undefined || e.estimatedTaxPercent !== undefined || e.taxProfiles?.length);
  // A contract's own deductions, learned off its stubs or typed here.
  const contractDeductions = (payer.contractRules ?? []).filter(r => r && typeof r.name === 'string' && r.name.trim()).filter(r => r.unionDuesPercent != null || r.pacPercent != null || r.vacationPercent != null);
  const setContract = (r: ContractRule, change: Partial<ContractRule>) => setPayer(withContractRule(payer, r.name, change));

  const setLocal = (index: number, patch: Partial<LocalRates>) =>
    setPayer({ ...payer, locals: payer.locals.map((l, i) => (i === index ? { ...l, ...patch } : l)) });

  return (
    <div className="space-y-6">
      {/* ── Tax off each check ────────────────────────────────────────── */}
      <section className="neon-well space-y-2.5 px-3 py-2.5" data-testid="check-tax">
        <div className="flex items-baseline justify-between gap-2">
          <p className="neon-heading text-[hsl(var(--sc-head))]">Tax off each check</p>
          <span className="text-mono text-sm font-bold" data-testid="check-tax-total">{pctText(perCheck)}</span>
        </div>
        <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="Tax off each check">
          {MODES.map(m => (
            <button key={m.key} type="button" role="radio" aria-checked={mode === m.key} data-testid={`check-tax-${m.key}`}
              onClick={() => setTax({ checkTax: m.key === 'standard' ? undefined : m.key })}
              className={cn('pixel-button py-1.5 text-[11px] font-bold', mode === m.key ? 'pick-on' : 'pick-off')}>
              {m.label}
            </button>
          ))}
        </div>
        {mode === 'standard' || mode === 'exempt' ? (
          <div className="space-y-2">
            <p className="text-[11px] text-muted-foreground">
              Social Security and Medicare ({FICA_PERCENT}%, by law){mode === 'exempt' ? ', no federal income tax (W-4 exempt)' : ', your federal rate'}, and your state and local rates. A blank rate takes nothing.
            </p>
            <div className="grid grid-cols-3 gap-2">
              {mode === 'standard' && (
                <label className="flex flex-col gap-1">
                  <span className={LABEL}>Federal %</span>
                  <Input type="number" step="0.1" min="0" className={FIELD} placeholder="0" data-testid="check-tax-federal"
                    value={tax.federalEffectivePercent ?? ''} onChange={e => setTax({ federalEffectivePercent: num(e.target.value) })} />
                </label>
              )}
              <label className="flex flex-col gap-1">
                <span className={LABEL}>State %</span>
                <Input type="number" step="0.01" min="0" className={FIELD} placeholder="0" data-testid="check-tax-state"
                  value={tax.stateTaxPercent ?? ''} onChange={e => setTax({ stateTaxPercent: num(e.target.value) })} />
              </label>
              <label className="flex flex-col gap-1">
                <span className={LABEL}>City / local %</span>
                <Input type="number" step="0.01" min="0" className={FIELD} placeholder="0" data-testid="check-tax-local"
                  value={tax.localTaxPercent ?? ''} onChange={e => setTax({ localTaxPercent: num(e.target.value) })} />
              </label>
            </div>
          </div>
        ) : mode === 'custom' ? (
          <label className="flex flex-col gap-1">
            <span className={LABEL}>Every tax together, % of the gross</span>
            <Input type="number" step="0.1" min="0" className={FIELD} placeholder="17.4" data-testid="check-tax-custom"
              value={tax.customCheckTaxPercent ?? ''} onChange={e => setTax({ customCheckTaxPercent: num(e.target.value) })} />
          </label>
        ) : (
          <div className="space-y-2">
            <p className="text-[11px] text-muted-foreground">Nothing comes off your checks. What you owe on it, self-employment tax included, shows in the year-end estimate below.</p>
            <label className="flex flex-col gap-1">
              <span className={LABEL}>Federal % (for the year-end estimate)</span>
              <Input type="number" step="0.1" min="0" className={FIELD} placeholder="0"
                value={tax.federalEffectivePercent ?? ''} onChange={e => setTax({ federalEffectivePercent: num(e.target.value) })} />
            </label>
          </div>
        )}
        <p className="text-[10px] text-muted-foreground" data-testid="check-tax-employers">
          {ownSettings.length > 0
            ? <>Set on the employer, and used there instead: {ownSettings.map(e => e.name).join(', ')}.</>
            : <>An employer can have its own (1099, exempt, its own %): set it on the employer.</>}
        </p>
      </section>

      {/* ── Your tax ──────────────────────────────────────────────────── */}
      <details className="group neon-well px-3 py-2.5">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 neon-heading text-[hsl(var(--sc-head))]">
          Tax & year-end budget
          <span className="text-[10px] font-normal normal-case tracking-normal">
            {worked && !tax.federalEffectivePercent ? `${dollars(soFar.w2 + soFar.selfEmployed)} earned so far` : worked ? (soFarOwed > 1 ? `${dollars(soFarOwed)} to pay so far` : soFarOwed < -1 ? `refund ~${dollars(-soFarOwed)} so far` : 'covered so far') : `${budgetYear} estimate`}
          </span>
        </summary>
        <div className="space-y-4 pt-3">
          {worked && (
            <section className="space-y-1.5" data-testid="tax-so-far">
              <p className="text-xs font-semibold">So far in {soFar.year}</p>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs text-muted-foreground">Still to pay at tax time</span>
                <span className={`text-lg font-bold text-mono ${soFarOwed > 1 ? 'text-dot-overdue' : 'text-dot-paid'}`}>
                  {soFarOwed > 1 ? dollars(soFarOwed) : soFarOwed < -1 ? `refund ~${dollars(-soFarOwed)}` : 'covered'}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Earned {dollars(soFar.w2 + soFar.selfEmployed)} · {soFar.shifts} shift{soFar.shifts === 1 ? '' : 's'} · {roundHours(soFar.hours)}h
              </p>
              <p className="text-[11px] text-muted-foreground">
                W2 {dollars(soFar.w2)}{soFar.selfEmployed > 0 && <> · 1099 {dollars(soFar.selfEmployed)} · self-employment tax {dollars(soFar.estimate.selfEmployment)}</>}
              </p>
              {soFar.exemptAt.length > 0 && (
                <p className="text-[11px] text-warning">W-4 exempt at {soFar.exemptAt.join(', ')}: no federal tax is withheld there. It's counted above.</p>
              )}
              {!tax.federalEffectivePercent && (
                <p className="text-[11px] text-muted-foreground">Fill in your tax profile below for a real figure.</p>
              )}
            </section>
          )}
          <section className="space-y-3">
            <p className="text-xs font-semibold">Your tax profile</p>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1">
              <span className={LABEL}>Filing status</span>
              <Select
                value={tax.filingStatus ?? 'single'}
                onValueChange={v => setTax({ filingStatus: v as FilingStatus })}
              >
                <SelectTrigger className={FIELD}><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(Object.keys(FILING_STATUS_LABELS) as FilingStatus[]).map(k => (
                    <SelectItem key={k} value={k}>{FILING_STATUS_LABELS[k]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <label className="flex flex-col gap-1">
              <span className={LABEL}>State</span>
              <Input
                className={FIELD}
                maxLength={2}
                placeholder="CA"
                value={tax.state ?? ''}
                onChange={e => setTax({ state: e.target.value.toUpperCase() })}
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1">
              <span className={LABEL}>Children under 17</span>
              <Input type="number" min="0" className={FIELD} value={tax.dependentsUnder17 ?? ''}
                onChange={e => setTax({ dependentsUnder17: num(e.target.value) })} />
            </label>
            <label className="flex flex-col gap-1">
              <span className={LABEL}>Other dependents</span>
              <Input type="number" min="0" className={FIELD} value={tax.otherDependents ?? ''}
                onChange={e => setTax({ otherDependents: num(e.target.value) })} />
            </label>
          </div>

          <p className="text-[10px] text-muted-foreground">
            Your federal, state and local rates are under Tax off each check, above. Federal is your
            <em> effective</em> rate across the year, not your top bracket: the year-end estimate uses it too.
          </p>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1">
              <span className={LABEL}>State disability %</span>
              <Input type="number" step="0.1" className={FIELD} placeholder="1.1"
                value={tax.stateDisabilityPercent ?? ''}
                onChange={e => setTax({ stateDisabilityPercent: num(e.target.value) })} />
            </label>
            <label className="flex flex-col gap-1">
              <span className={LABEL}>Soc. Sec. wage base</span>
              <Input type="number" className={FIELD} placeholder={ssaBase ? String(ssaBase) : ''}
                value={tax.socialSecurityWageBase ?? ''}
                onChange={e => setTax({ socialSecurityWageBase: num(e.target.value) })} />
            </label>
          </div>

          <p className="text-[10px] text-muted-foreground">
            Social Security only comes out of the first {ssaBase ? <>${ssaBase.toLocaleString()}</> : 'part'} you earn in {thisYear} —
            past that it stops until January. Medicare never stops. Leave it blank to use the
            SSA's figure for each year.
          </p>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1">
              <span className={LABEL}>Credit per child</span>
              <Input type="number" className={FIELD} placeholder="2000"
                value={tax.creditPerChild ?? ''}
                onChange={e => setTax({ creditPerChild: num(e.target.value) })} />
            </label>
            <label className="flex flex-col gap-1">
              <span className={LABEL}>Credit per other</span>
              <Input type="number" className={FIELD} placeholder="500"
                value={tax.creditPerOtherDependent ?? ''}
                onChange={e => setTax({ creditPerOtherDependent: num(e.target.value) })} />
            </label>
          </div>
          <p className="text-[10px] text-muted-foreground">
            The credits change every year — they are fields rather than built in, so they
            can be kept right.
          </p>

          {/* Exempt used to live here, for every employer at once. */}
          {tax.federalExempt && (
            <div className="flex items-start gap-2 border border-warning/50 bg-warning/5 p-2.5 text-[11px]">
              <AlertTriangle size={12} className="shrink-0 mt-0.5 text-warning" />
              <div className="space-y-1.5">
                <p>
                  W-4 exempt is switched on here, for every employer at once. It's set on each
                  employer now{w2Employers.length ? '' : ' — add your employers below first'}.
                </p>
                {w2Employers.length > 0 && (
                  <button type="button" onClick={moveExemptToEmployers} className="pixel-button pick-off px-2 py-1 text-[11px] font-bold">
                    Move it to {w2Employers.length === 1 ? w2Employers[0].name : `all ${w2Employers.length} W2 employers`}
                  </button>
                )}
              </div>
            </div>
          )}
          </section>

          <section className="space-y-2 border-t border-border/60 pt-3">
            <div>
              <p className="text-xs font-semibold">Year-end tax budget</p>
              <p className="text-[10px] text-muted-foreground">Enter your expected full-year income and federal withholding. This is a planning estimate, not a filed return.</p>
            </div>
            <label className="flex flex-col gap-1">
              <span className={LABEL}>Budget year</span>
              <Input type="number" min="2020" max="2100" step="1" className={FIELD}
                value={budgetYear}
                onChange={e => setTax({ budgetYear: num(e.target.value) ?? thisYear })} />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1">
                <span className={LABEL}>Expected annual W-2 wages</span>
                <Input type="number" min="0" step="1000" className={FIELD} placeholder="0"
                  value={tax.expectedAnnualW2Income ?? ''}
                  onChange={e => setTax({ expectedAnnualW2Income: num(e.target.value) })} />
              </label>
              <label className="flex flex-col gap-1">
                <span className={LABEL}>Expected annual 1099 income</span>
                <Input type="number" min="0" step="1000" className={FIELD} placeholder="0"
                  value={tax.expectedAnnual1099Income ?? ''}
                  onChange={e => setTax({ expectedAnnual1099Income: num(e.target.value) })} />
              </label>
            </div>
            <label className="flex flex-col gap-1">
              <span className={LABEL}>Expected federal withholding across W-2 jobs</span>
              <Input type="number" min="0" step="100" className={FIELD} placeholder="Uses your effective rate if blank"
                value={tax.expectedAnnualFederalWithholding ?? ''}
                onChange={e => setTax({ expectedAnnualFederalWithholding: num(e.target.value) })} />
            </label>
            {hasAnnualBudget && (
              <div className="rounded-md border border-primary/25 bg-primary/5 p-3 space-y-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs text-muted-foreground">Estimated total tax for {budgetYear}</span>
                  <span className="text-sm font-bold text-mono">${Math.round(budgetEstimate.totalOwed).toLocaleString()}</span>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs text-muted-foreground">Expected amount to reserve after withholding</span>
                  <span className="text-sm font-bold text-mono">${Math.round(Math.max(0, budgetEstimate.stillOwed)).toLocaleString()}</span>
                </div>
                <p className="text-[10px] text-muted-foreground">
                  Includes federal, Social Security, Medicare, state and self-employment tax where configured. W-4 filing status is recorded per employer; withholding is estimated from your rate or the annual amount above.
                </p>
              </div>
            )}
          </section>
        </div>
      </details>

      {/* ── Your locals ───────────────────────────────────────────────── */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <p className="neon-heading text-[hsl(var(--sc-head))]">
            Your locals
          </p>
          <button
            type="button"
            onClick={() => setPayer({ ...payer, locals: [...payer.locals, { local: '' }] })}
            className="flex items-center gap-1 text-[11px] text-primary hover:underline"
          >
            <Plus size={11} /> Add a local
          </button>
        </div>

        <p className="text-[10px] text-muted-foreground mb-2">
          Dues, PAC and vacation are the local's, not the employer's: IA16 takes 3.5% and pays 8%
          vacation whoever you worked for that week. All are of the whole gross, vacation in it.
        </p>

        {payer.locals.length === 0 ? (
          <p className="text-[11px] text-muted-foreground italic">
            None yet. Without one, dues and vacation fall back to whatever each employer has.
          </p>
        ) : (
          <div className="space-y-2">
            {payer.locals.map((l, i) => (
              <div key={i} className="grid grid-cols-[1fr_1fr_1fr_1fr_auto] gap-1.5 items-end">
                <label className="flex flex-col gap-1">
                  <span className={LABEL}>Local</span>
                  <Input className={FIELD} placeholder="ia16" value={l.local}
                    onChange={e => setLocal(i, { local: e.target.value })} />
                </label>
                <label className="flex flex-col gap-1">
                  <span className={LABEL}>Dues %</span>
                  <Input type="number" step="0.1" className={FIELD} placeholder="3.5"
                    value={l.unionDuesPercent ?? ''}
                    onChange={e => setLocal(i, { unionDuesPercent: num(e.target.value) })} />
                </label>
                <label className="flex flex-col gap-1">
                  <span className={LABEL}>PAC %</span>
                  <Input type="number" step="0.1" className={FIELD} placeholder="1"
                    value={l.pacPercent ?? ''}
                    onChange={e => setLocal(i, { pacPercent: num(e.target.value) })} />
                </label>
                <label className="flex flex-col gap-1">
                  <span className={LABEL}>Vac. %</span>
                  <Input type="number" step="0.1" className={FIELD} placeholder="8"
                    value={l.vacationPercent ?? ''}
                    onChange={e => setLocal(i, { vacationPercent: num(e.target.value) })} />
                </label>
                <Button
                  size="sm" variant="ghost"
                  aria-label={'Remove ' + (l.local || 'this local')}
                  onClick={() => setPayer({ ...payer, locals: payer.locals.filter((_, j) => j !== i) })}
                  className="h-9 w-9 p-0 text-destructive"
                >
                  <Trash2 size={14} />
                </Button>
              </div>
            ))}
          </div>
        )}

        {contractDeductions.length > 0 && (
          <div className="mt-4 space-y-2" data-testid="contract-deductions">
            <p className="text-xs font-semibold">Contracts' own</p>
            <p className="text-[10px] text-muted-foreground">Learned off their stubs. Used ahead of the local's for that contract's work.</p>
            {contractDeductions.map(r => (
              <div key={r.name} className="space-y-1">
                <p className="truncate text-[11px] font-bold text-mono">{r.name}</p>
                <div className="grid grid-cols-[1fr_1fr_1fr_auto] gap-1.5 items-end">
                  {(['unionDuesPercent', 'pacPercent', 'vacationPercent'] as const).map(f => (
                    <label key={f} className="flex flex-col gap-1">
                      <span className={LABEL}>{f === 'unionDuesPercent' ? 'Dues %' : f === 'pacPercent' ? 'PAC %' : 'Vacation %'}</span>
                      <Input type="number" step="0.1" className={FIELD} value={r[f] ?? ''}
                        onChange={e => setContract(r, { [f]: num(e.target.value) })} />
                    </label>
                  ))}
                  <Button size="sm" variant="ghost" aria-label={`Stop using ${r.name}'s own deductions`}
                    onClick={() => setContract(r, { unionDuesPercent: undefined, pacPercent: undefined, vacationPercent: undefined })}
                    className="h-9 w-9 p-0 text-destructive">
                    <Trash2 size={14} />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}

        <Link to="/benefits" className="mt-3 flex items-center justify-between rounded-md border border-primary/40 bg-primary/5 px-3 py-2.5 text-xs font-medium hover:bg-primary/10">
          <span>Local 16 health &amp; welfare, Local 8 Year of Service and the Local 8 portal are on the Benefits tab</span>
          <span aria-hidden>→</span>
        </Link>
      </section>
    </div>
  );
}
