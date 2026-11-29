import { useUserPrefs } from '@/lib/UserPrefsContext';
import { shiftContract } from '@/lib/contracts';
import { isBgcaShift } from '@/lib/bgca';
import { billingStepHours, isLocal16Shift } from '@/lib/local16';
import type { ContractRule } from '@/lib/payerProfile';
import { contractRuleFor, withContractRule } from '@/lib/premiums';
import type { Employer, Job } from '@/lib/store';
import { cn } from '@/lib/utils';

type Step = NonNullable<ContractRule['billingStepHours']>;

const CHOICES: { value: Step; label: string }[] = [
  { value: 1, label: 'Whole hour' },
  { value: 0.5, label: 'Half hour' },
  { value: 0, label: 'To the minute' },
];

const SAYS: Record<Step, string> = {
  1: 'Any part of an hour is paid as a whole hour, at the end of the call: 6.5h is paid as 7h.',
  0.5: 'Any part of a half hour is paid as a whole half hour: 6h 10m is paid as 6.5h.',
  0: 'Paid to the minute: 6.5h is 6.5h.',
};

/**
 * How the shift's contract counts part hours, and a way to change it: whole
 * hour, half hour, or to the minute. Saved for the contract (or the employer,
 * when the shift names none), so every shift under it follows. Until it's
 * set, the usual: Local 16 breaks the hour, the Civic Auditorium the half
 * hour, other work as its employer says.
 */
export default function RoundingRule({ job, employer }: { job: Job; employer?: Employer }) {
  const { prefs, setPayer } = useUserPrefs();
  const under = shiftContract(job) ?? employer?.name ?? job.client;
  const set = contractRuleFor(job, employer, prefs.payer)?.billingStepHours;
  const usual = billingStepHours(job, employer) as Step;
  const step = set ?? usual;
  const why = isBgcaShift(job) ? 'the Civic Auditorium breaks the half hour'
    : isLocal16Shift(job) ? 'every Local 16 call breaks the hour unless its contract says otherwise'
    : employer?.roundUpToWholeHours ? `${employer.name} is set to break the hour`
    : 'paid to the minute';
  const save = (value: Step | undefined) => under && setPayer(withContractRule(prefs.payer, under, { billingStepHours: value }));

  return (
    <div className="rounded-md border border-primary/40 bg-primary/10 px-2.5 py-2 text-[11px] leading-tight" data-testid="rounding-rule">
      <span className="font-medium">Part hours{under ? ` under ${under}` : ''}</span>
      <span className="mt-0.5 block text-[10px] text-muted-foreground">
        {SAYS[step]} {set == null ? `The usual: ${why}.` : 'Set by you, for every shift under it.'}
      </span>
      <div className="mt-1.5 grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="How part hours are paid">
        {CHOICES.map(c => (
          <button key={c.value} type="button" role="radio" aria-checked={step === c.value} disabled={!under}
            onClick={() => save(c.value)} data-testid={`rounding-${c.value}`}
            className={cn('pixel-button py-1 text-[11px] font-bold', step === c.value ? 'pick-on' : 'pick-off')}>
            {c.label}
          </button>
        ))}
      </div>
      {set != null && set !== usual && (
        <button type="button" onClick={() => save(undefined)} className="mt-1.5 text-[10px] font-bold text-primary active:opacity-70" data-testid="rounding-usual">
          Back to the usual ({CHOICES.find(c => c.value === usual)?.label.toLowerCase()})
        </button>
      )}
    </div>
  );
}
