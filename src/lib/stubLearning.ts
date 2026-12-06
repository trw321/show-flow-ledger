import type { Job, Employer } from './store';
import type { ClaimStub } from './unemployment';
import { resolveEmployer } from './employerMatch';
import { EMPTY_PROFILE, findLocalRates, shiftLocal, type ContractRule, type PayerProfile } from './payerProfile';
import { contractRuleFor, ruleKeyFor } from './premiums';
import { shiftContract } from './contracts';

/**
 * What the stubs teach about a contract's deductions (owner, 2026-12-06:
 * "when you know per contract what comes off, learn that.. if its a
 * taxation, follow the tax rules laid out in settings").
 *
 * So only the union's lines and vacation are learned, each as a percent of
 * the stub's whole gross (its vacation in it: a Local 8 stub took 3.5% dues
 * and 1% PAC of $453.65, 4% vacation included). Taxes are never learned:
 * they follow the tax settings. What's learned is filed under the shift's
 * contract, or its employer when it names none, ahead of the local's.
 */
export type LearnableField = 'unionDuesPercent' | 'pacPercent' | 'vacationPercent';

export interface Suggestion {
  /** The contract's name as the shift gives it, or its employer's. */
  contractName: string;
  field: LearnableField;
  label: string;
  /** What the app uses today (the contract's, else the local's or the employer's). */
  current?: number;
  /** What the stubs say it actually is. */
  suggested: number;
  /** How many stubs agree. One flags it; two or more is a strong signal. */
  sampleCount: number;
  strength: 'flag' | 'strong';
  evidence: string[];
}

const FIELD_LABELS: Record<LearnableField, string> = {
  unionDuesPercent: 'Union dues',
  pacPercent: 'PAC',
  vacationPercent: 'Vacation pay',
};

/** Below this the settings and the stub are effectively saying the same thing. */
const PERCENT_TOLERANCE = 0.25;

const round2 = (n: number) => Math.round(n * 100) / 100;
const PAC = /\bpac\b|political/i;

/** What a stub says, as either reader keeps it. */
interface StubFigures {
  grossPay?: number;
  duesAmount?: number;
  duesLines?: { label: string; amount: number }[];
  vacationAmount?: number;
  vacationPercent?: number;
}

/** Percentages one stub implies, each of its whole gross. */
function impliedPercents(stub: StubFigures): Partial<Record<LearnableField, number>> {
  const out: Partial<Record<LearnableField, number>> = {};
  const gross = Number(stub.grossPay);
  if (!(gross > 0)) return out;
  const pct = (n: number) => round2((n / gross) * 100);
  const lines = Array.isArray(stub.duesLines) ? stub.duesLines.filter(l => l && Number(l.amount) > 0) : [];
  if (lines.length > 0) {
    const pac = lines.filter(l => PAC.test(l.label ?? '')).reduce((t, l) => t + Number(l.amount), 0);
    const dues = lines.filter(l => !PAC.test(l.label ?? '')).reduce((t, l) => t + Number(l.amount), 0);
    if (dues > 0) out.unionDuesPercent = pct(dues);
    if (pac > 0) out.pacPercent = pct(pac);
  } else if (stub.duesAmount != null && Number(stub.duesAmount) >= 0) {
    out.unionDuesPercent = pct(Number(stub.duesAmount));
  }
  // Its own row's percent when it prints one (0.0400 is 4%).
  if (Number(stub.vacationPercent) > 0) out.vacationPercent = round2(Number(stub.vacationPercent));
  else if (Number(stub.vacationAmount) > 0) {
    // Vacation is a percent of the wages without it.
    const wages = gross - Number(stub.vacationAmount);
    if (wages > 0) out.vacationPercent = round2((Number(stub.vacationAmount) / wages) * 100);
  }
  return out;
}

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : round2((s[mid - 1] + s[mid]) / 2);
};

/** What the app uses for a field on this shift today, and where from. */
function currentFor(field: LearnableField, job: Job, employer: Employer | undefined, payer: PayerProfile, rule?: ContractRule): number | undefined {
  if (rule?.[field] != null) return rule[field];
  const local = findLocalRates(payer, shiftLocal(job, employer));
  if (field === 'pacPercent') return local?.pacPercent;
  return local?.[field] ?? employer?.[field];
}

/**
 * Where the stubs disagree with what the app uses, contract by contract.
 * Never applies anything: a suggestion is something you confirm. Stubs read
 * on a shift and claim stubs tied to shifts both count.
 */
export function learnFromStubs(jobs: Job[], employers: Employer[], payer: PayerProfile = EMPTY_PROFILE, claimStubs: ClaimStub[] = []): Suggestion[] {
  const groups = new Map<string, { name: string; job: Job; employer?: Employer; samples: Map<LearnableField, number[]> }>();
  const add = (job: Job, figures: StubFigures) => {
    const employer = resolveEmployer(job.client, employers);
    const key = ruleKeyFor(job, employer);
    if (!key) return;
    const implied = impliedPercents(figures);
    if (Object.keys(implied).length === 0) return;
    let g = groups.get(key);
    if (!g) {
      g = { name: shiftContract(job) ?? employer?.name ?? job.client?.trim() ?? key, job, employer, samples: new Map() };
      groups.set(key, g);
    }
    for (const [field, value] of Object.entries(implied) as [LearnableField, number][]) {
      g.samples.set(field, [...(g.samples.get(field) ?? []), value]);
    }
  };
  for (const job of jobs) if (job.stubParsed) add(job, job.stubParsed);
  const byId = new Map(jobs.map(j => [j.id, j]));
  for (const stub of claimStubs) {
    const job = stub.shiftIds?.map(id => byId.get(id)).find(Boolean);
    if (job) add(job, { grossPay: stub.gross, duesAmount: stub.dues, duesLines: stub.duesLines, vacationAmount: stub.vacation, vacationPercent: stub.vacationPercent });
  }

  const suggestions: Suggestion[] = [];
  for (const { name, job, employer, samples } of groups.values()) {
    const rule = contractRuleFor(job, employer, payer);
    for (const [field, values] of samples) {
      // Median rather than mean: one oddly-prorated stub shouldn't drag the rate.
      const suggested = round2(median(values));
      const current = currentFor(field, job, employer, payer, rule);
      if (current != null && Math.abs(current - suggested) <= PERCENT_TOLERANCE) continue;
      if (current == null && suggested === 0) continue;
      // Turned down: not asked again until another stub comes in.
      const skipped = rule?.dismissedSuggestions?.find(d => d.field === field);
      if (skipped && values.length <= skipped.atSamples) continue;
      suggestions.push({
        contractName: name, field, label: FIELD_LABELS[field],
        current: current ?? undefined, suggested,
        sampleCount: values.length, strength: values.length >= 2 ? 'strong' : 'flag',
        evidence: values.map(v => `${v}%`),
      });
    }
  }
  return suggestions.sort((a, b) =>
    (b.strength === 'strong' ? 1 : 0) - (a.strength === 'strong' ? 1 : 0) || b.sampleCount - a.sampleCount);
}

/** A suggestion taken: the contract's own figure from now on. */
export function acceptSuggestion(s: Suggestion): Partial<ContractRule> {
  return { [s.field]: s.suggested };
}

/** A suggestion turned down: asked again once another stub comes in. */
export function dismissSuggestion(rule: ContractRule | undefined, s: Suggestion): Partial<ContractRule> {
  const rest = (rule?.dismissedSuggestions ?? []).filter(d => d.field !== s.field);
  return { dismissedSuggestions: [...rest, { field: s.field, atSamples: s.sampleCount }] };
}
