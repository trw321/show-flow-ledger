import { forwardRef, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { BellRing, Check, Copy } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import DateWheels from '@/components/DateWheels';
import { useData } from '@/lib/DataContext';
import { useUserPrefs } from '@/lib/UserPrefsContext';
import { localToday } from '@/lib/today';
import { afterCertifying, certifiedAlready, undoCertifying, certifyCalendar, certifyPeriod, certifyWindow, certifyStatus, certifyText, reminderOn, startCertify } from '@/lib/reminders';
import { claimDay, claimMoney, claimSummary, weeksAsText, type WeekEnd } from '@/lib/unemployment';
import { cn } from '@/lib/utils';

/**
 * Certifying for unemployment: the state wants an update every two weeks
 * (every week in some places). Set when the next one opens, and Preamp
 * reminds you from the day before until it's done; the days you can certify
 * on and the weeks it covers are here, with their hours and pay ready to
 * copy. "I certified" moves it on a cycle. The reminder can be switched off
 * here or in Settings.
 */
const CertifyPanel = forwardRef<HTMLElement, { weekEnd: WeekEnd }>(function CertifyPanel({ weekEnd }, ref) {
  const { data } = useData();
  const { prefs, setCertify, setReminder } = useUserPrefs();
  const today = localToday();
  const schedule = prefs.certify;
  const on = !!schedule && reminderOn(prefs.reminders, 'certify');
  const status = schedule ? certifyStatus(schedule, today, weekEnd) : null;
  const period = schedule ? certifyPeriod(schedule, weekEnd) : null;
  const weeks = useMemo(
    () => (period ? claimSummary(data.jobs, data.employers, prefs.payer, period.from, period.through, weekEnd, [], {}, false, data.income).weeks : []),
    [period?.from, period?.through, data.jobs, data.employers, data.income, prefs.payer, weekEnd], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const thisYear = Number(today.slice(0, 4));

  const toggle = (want: boolean) => {
    if (want && !schedule) setCertify(startCertify(today, weekEnd), true);
    else setReminder('certify', want);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(weeksAsText(weeks));
      toast.success(`Copied ${weeks.length} week${weeks.length === 1 ? '' : 's'}`);
    } catch {
      toast.error("Couldn't copy here.");
    }
  };

  // One alert on the phone itself, from its own calendar: a single buzz on
  // each due date, even with the app closed. No sign-in or server needed.
  const phoneAlert = () => {
    if (!schedule) return;
    const ics = certifyCalendar(schedule, new Date(), `${window.location.origin}/benefits/unemployment`);
    const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'certify-reminder.ics';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    toast.success('Open it to add the alert to your calendar');
  };

  const [changing, setChanging] = useState(false);
  const certified = () => {
    if (!schedule) return;
    const before = schedule;
    const next = afterCertifying(schedule, today, weekEnd);
    setCertify(next);
    toast.success(`Saved: certified for ${claimDay(schedule.next, false)}. Next one opens ${claimDay(certifyWindow(next, weekEnd).opens, false)}`,
      { duration: 8000, action: { label: 'Undo', onClick: () => setCertify(before) } });
  };
  const done = schedule?.done ?? [];
  const already = !!schedule && certifiedAlready(schedule, today, weekEnd);

  return (
    <section ref={ref} className="space-y-3 border border-[hsl(var(--sc-label)/0.5)] bg-[#0b0614]/70 p-3" data-testid="certify">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="neon-heading text-[hsl(var(--sc-head))]">Certify</p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            {on ? `Every ${schedule.every === 14 ? '2 weeks' : 'week'}` : 'A reminder when your update to the state is due'}
          </p>
        </div>
        <label className="flex shrink-0 items-center gap-2 text-[11px] text-mono">
          Remind me
          <Switch checked={on} onCheckedChange={toggle} aria-label="Remind me to certify" data-testid="certify-switch" />
        </label>
      </div>

      {/* Switched off, it folds up; the schedule is kept for switching back on. */}
      {on && schedule && status && period && (
        <>
          <p className={cn('text-sm font-bold text-mono', status.state === 'late' ? 'text-dot-late' : status.remind ? 'text-primary' : 'text-foreground')} data-testid="certify-status">
            {status.state === 'before' ? 'Next one ' : 'This one is '}{certifyText(status)}
            {schedule.every === 7 && <> · {claimDay(schedule.next)}</>}
            {' '}
            <button type="button" onClick={() => setChanging(c => !c)} aria-expanded={changing} data-testid="certify-change"
              className="text-[11px] font-normal text-[hsl(var(--sc-label))] underline underline-offset-2">{changing ? 'done' : 'change'}</button>
          </p>
          {/* The state's window to certify in (owner, 2026-12-20). */}
          {schedule.every === 14 && (
            <p className="text-[12px] text-mono text-foreground" data-testid="certify-window">
              Certify any day from {claimDay(status.opens, false)} to {claimDay(status.closes, false)}.
            </p>
          )}
          {/* The date, how often and the phone alert: folded until asked for (owner, 2026-12-07: too much info). */}
          {changing && (<>
          <DateWheels label={schedule.every === 14 ? 'Next one opens (or any day that week)' : 'Next one due'} value={schedule.next} firstYear={thisYear - 1} lastYear={thisYear + 1}
            onChange={next => setCertify({ ...schedule, next })} testId="certify-next" />
          <div className="flex gap-2">
            {([14, 7] as const).map(every => (
              <button key={every} type="button" onClick={() => setCertify({ ...schedule, every })}
                className={cn('pixel-button flex-1 py-1.5 text-[11px] font-bold', schedule.every === every ? 'pick-on' : 'pick-off')}>
                Every {every === 14 ? '2 weeks' : 'week'}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-3">
            <button type="button" onClick={phoneAlert} data-testid="certify-phone-alert"
              className="pixel-button pick-off flex shrink-0 items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-bold">
              <BellRing size={13} aria-hidden /> Phone alert
            </button>
            <p className="text-[10px] text-mono text-muted-foreground">A 9 AM alert every {schedule.every === 14 ? '2 weeks' : 'week'} from {claimDay(schedule.next, false)}, in your phone's calendar.</p>
          </div>
          </>)}

          <div>
            <p className="mb-1 text-[11px] text-muted-foreground">
              It covers {claimDay(period.from, false)} to {claimDay(period.through, false)}:
            </p>
            <ul className="divide-y divide-border/60 border border-border text-[12px] text-mono" data-testid="certify-weeks">
              {weeks.map(w => (
                <li key={w.weekEnding} className="flex items-baseline justify-between gap-2 px-2.5 py-1.5">
                  <span className="min-w-0 truncate">Week ending {claimDay(w.weekEnding, false)}</span>
                  <span className={cn('shrink-0', w.lines.length === 0 && 'text-muted-foreground')}>
                    {w.lines.length === 0 ? 'No work' : `${w.hours} h · ${claimMoney(w.gross)}`}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="flex gap-2">
            <button type="button" onClick={() => void copy()} className="pixel-button pick-off flex flex-1 items-center justify-center gap-1.5 py-1.5 text-[11px] font-bold">
              <Copy size={13} aria-hidden /> Copy these weeks
            </button>
            <button type="button" onClick={certified} disabled={already} data-testid="certify-done"
              className="pixel-button pick-on flex flex-1 items-center justify-center gap-1.5 py-1.5 text-[11px] font-bold disabled:opacity-50">
              <Check size={13} aria-hidden /> {!already ? 'I certified' : done.length > 0 ? 'Done for now' : 'Not open yet'}
            </button>
          </div>
          {/* Where the taps go: each due date you certified, the last one undoable. */}
          {done.length > 0 && (
            <p className="text-[11px] text-mono text-muted-foreground" data-testid="certify-history">
              Certified: {done.slice(-3).map(d => claimDay(d, false)).join(', ')}
              {' · '}
              <button type="button" onClick={() => setCertify(undoCertifying(schedule))} data-testid="certify-undo"
                className="text-[hsl(var(--sc-label))] underline underline-offset-2">undo {claimDay(done[done.length - 1], false)}</button>
            </p>
          )}

        </>
      )}
    </section>
  );
});

export default CertifyPanel;
