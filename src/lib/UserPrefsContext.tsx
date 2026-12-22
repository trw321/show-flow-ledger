import { cleanTaxPayments, type TaxPayment } from '@/lib/quarterlyTax';
import { cleanPlanTheme, DEFAULT_PLAN_THEME, type PlanTheme } from '@/lib/planEmoji';
import { cleanCrewAnswers, type CrewAnswer } from '@/lib/crewSchedule';
import React, { createContext, useContext, useState, useEffect } from 'react';
import { EMPTY_PROFILE, type PayerProfile } from '@/lib/payerProfile';
import type { NetworkContact } from '@/lib/network';
import { cleanConferences, type Conference } from '@/lib/conferences';
import { cleanCertify, cleanReminders, type CertifySchedule, type ReminderKind, type Reminders } from '@/lib/reminders';
import { cleanCoverageStart } from './healthWelfare';
import { cleanChecked, cleanClaimEmployers, cleanClaimRange, cleanLeftOut, cleanStubs, type ClaimEmployerInfo, type ClaimStub } from '@/lib/unemployment';
import { supabase } from '@/integrations/supabase/client';
import { prefsKeyFor } from '@/lib/store';
import { PREFS_CHANGED_EVENT, PREFS_SYNCED_EVENT } from '@/lib/sync';
import { stampNow } from '@/lib/ledgerDiff';
import { setAIOff } from '@/lib/aiSwitch';

// Calendar/log/reconciliation/equipment/taxes/discover/scheduling used to be
// keys here too, but nothing in the app ever actually read those tabs (only
// expenses/income are checked anywhere) and their pages are gone — Log &
// Calendar and Pay are core to the app now, not something to hide. Down to
// just the genuinely optional secondary features.
// 'income' was the Money page, gone 2026-12-01: an old saved one is ignored.
export type TabKey = 'expenses' | 'payouts' | 'crew' | 'invoices' | 'gear' | 'network' | 'benefits';

export type WorkerType = 'w2' | '1099' | 'boss' | 'custom';

/** Who an invoice is from: you, or your business. */
export interface InvoiceFrom {
  name?: string;
  business?: string;
  email?: string;
  phone?: string;
  address?: string;
}

export interface UserPrefs {
  workerType: WorkerType;
  tabs: Record<TabKey, boolean>;
  /** Tax, exempt status and what each local charges — see payerProfile. */
  payer: PayerProfile;
  /** Your details at the top of every invoice. */
  invoiceFrom?: InvoiceFrom;
  /** Which estimate the calendar shows. Unset is take-home. */
  calendarPay?: 'net' | 'gross';
  /** Turns off every AI-powered reader; manual entry remains available. */
  aiFreeMode: boolean;
  /** The people on your Network map. */
  contacts: NetworkContact[];
  /** Conferences to look out for, year after year. */
  conferences: Conference[];
  /** Which of Preamp's reminders are off. Unset is on. */
  reminders: Reminders;
  /** When unemployment certification is next due, and how often, once set. */
  certify?: CertifySchedule;
  /** Pay stubs summed up for an unemployment claim: work that isn't on the calendar. */
  claimStubs: ClaimStub[];
  /** Employers as the claim should show them (name, address, phone, days), by claimEmployerKey. */
  claimEmployers: Record<string, ClaimEmployerInfo>;
  /** Weeks ticked off as checked on the claim, by the day each ends. */
  claimChecked: string[];
  /** Shifts kept on the calendar but left off the unemployment claim, by id. */
  claimLeftOut: string[];
  /** Shift pay stubs taken off the claim after going on it by themselves: left off (see claimShiftStubKey). */
  claimShiftSkipped?: string[];
  /** The unemployment claim's dates and the day its weeks end, kept so every device opens on them. */
  claimRange?: { from: string; through: string; weekEnd: number };
  /** On the claim, a pay stub's own pay for shifts already on the calendar, instead of their estimates. Off unless chosen. */
  claimUseStubPay?: boolean;
  /** The month Local 16 health coverage started ('2026-04'): the dental and vision countdown runs from it. */
  hwCoverageStart?: string;
  /** Estimated tax you've paid on 1099 work, for the quarterly card. */
  taxPayments: TaxPayment[];
  /** What each crew booking was answered, by the booking's id: asked, yes or no. */
  crewAnswers: Record<string, CrewAnswer>;
  /** The emoji plans wear on the calendar. */
  planTheme: PlanTheme;
}

export const TAB_LABELS: Record<TabKey, { label: string; description: string }> = {
  expenses: { label: 'Expenses', description: 'Deductible business expenses (1099). On the Business tab, with Invoices' },
  payouts:  { label: 'Pay Outs', description: 'What you have paid your crew. On the Crew tab' },
  crew:     { label: 'Crew',     description: 'Your people and their schedules (boss)' },
  invoices: { label: 'Invoices', description: 'Bill clients for your shifts and your crew (1099, boss). On the Business tab' },
  gear:     { label: 'Gear', description: 'Rent out your equipment (1099, boss). On the Business tab' },
  network:  { label: 'Network',  description: 'The people you know in the business, on a map' },
  benefits: { label: 'Benefits', description: 'Union health & welfare coverage, and Year of Service' },
};

export const WORKER_PRESETS: Record<'w2' | '1099' | 'boss', Record<TabKey, boolean>> = {
  w2:     { expenses: false, payouts: false, crew: false, invoices: false, gear: false, network: true, benefits: true },
  '1099': { expenses: true,  payouts: false, crew: false, invoices: true, gear: true, network: true, benefits: true },
  boss:   { expenses: true,  payouts: true,  crew: true,  invoices: true, gear: true, network: true, benefits: true },
};

const DEFAULT_PREFS: UserPrefs = { workerType: '1099', tabs: WORKER_PRESETS['1099'], payer: EMPTY_PROFILE, aiFreeMode: false, planTheme: DEFAULT_PLAN_THEME, contacts: [], conferences: [], reminders: {}, claimStubs: [], claimEmployers: {}, claimChecked: [], claimLeftOut: [], taxPayments: [], crewAnswers: {} };

function loadPrefs(uid?: string | null): UserPrefs {
  try {
    const raw = localStorage.getItem(prefsKeyFor(uid));
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw);
    const workerType: WorkerType = parsed.workerType ?? DEFAULT_PREFS.workerType;
    return {
      workerType,
      // A section added since these were saved takes what the mode would
      // give it — boss mode gets Crew without anyone having to find it.
      tabs: { ...(workerType === 'custom' ? DEFAULT_PREFS.tabs : WORKER_PRESETS[workerType]), ...parsed.tabs },
      // Saved before the payer profile existed: start empty rather than
      // undefined, so every reader can assume the shape is there.
      payer: { ...EMPTY_PROFILE, ...(parsed.payer ?? {}) },
      invoiceFrom: parsed.invoiceFrom,
      calendarPay: parsed.calendarPay,
      aiFreeMode: parsed.aiFreeMode ?? false,
      conferences: cleanConferences(parsed.conferences),
      reminders: cleanReminders(parsed.reminders),
      certify: cleanCertify(parsed.certify),
      claimStubs: cleanStubs(parsed.claimStubs),
      claimEmployers: cleanClaimEmployers(parsed.claimEmployers),
      claimChecked: cleanChecked(parsed.claimChecked),
      claimLeftOut: cleanLeftOut(parsed.claimLeftOut),
      claimShiftSkipped: cleanLeftOut(parsed.claimShiftSkipped),
      claimRange: cleanClaimRange(parsed.claimRange),
      claimUseStubPay: parsed.claimUseStubPay === true,
      hwCoverageStart: cleanCoverageStart(parsed.hwCoverageStart),
      taxPayments: cleanTaxPayments(parsed.taxPayments),
      crewAnswers: cleanCrewAnswers(parsed.crewAnswers),
      planTheme: cleanPlanTheme(parsed.planTheme),
      contacts: Array.isArray(parsed.contacts) ? parsed.contacts.filter((c: unknown) => !!c && typeof (c as NetworkContact).id === 'string' && typeof (c as NetworkContact).name === 'string') : [],
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

// Stamped with the time so that, signed in, the newest change wins on every
// device — and announced so the sync sends it up.
function savePrefs(prefs: UserPrefs, uid?: string | null) {
  try {
    localStorage.setItem(prefsKeyFor(uid), JSON.stringify({ ...prefs, modifiedAt: stampNow() }));
  } catch {
    return;
  }
  window.dispatchEvent(new Event(PREFS_CHANGED_EVENT));
}

interface UserPrefsContextValue {
  prefs: UserPrefs;
  /**
   * The saved settings have been read. Until then prefs are the defaults, and
   * anything saved on its own (not from a tap) would write over the real ones.
   */
  prefsLoaded: boolean;
  setWorkerType: (type: WorkerType) => void;
  setTabEnabled: (tab: TabKey, enabled: boolean) => void;
  setPayer: (payer: PayerProfile) => void;
  setInvoiceFrom: (from: InvoiceFrom) => void;
  setCalendarPay: (view: 'net' | 'gross') => void;
  setPlanTheme: (theme: PlanTheme) => void;
  setAIFreeMode: (enabled: boolean) => void;
  setContacts: (contacts: NetworkContact[]) => void;
  setConferences: (conferences: Conference[]) => void;
  setReminder: (kind: ReminderKind, on: boolean) => void;
  /** The certification schedule, and (when given) its reminder on or off with it, in one save. */
  setCertify: (schedule: CertifySchedule | undefined, remind?: boolean) => void;
  setClaimStubs: (stubs: ClaimStub[]) => void;
  setClaimEmployers: (info: Record<string, ClaimEmployerInfo>) => void;
  setClaimChecked: (weeks: string[]) => void;
  /** Shifts left off the claim (kept on the calendar), by id. */
  setClaimLeftOut: (ids: string[]) => void;
  setClaimRange: (range: { from: string; through: string; weekEnd: number }) => void;
  setClaimUseStubPay: (on: boolean) => void;
  setHwCoverageStart: (month: string) => void;
  setTaxPayments: (payments: TaxPayment[]) => void;
  setCrewAnswers: (answers: Record<string, CrewAnswer>) => void;
  setClaimShiftSkipped: (keys: string[]) => void;
  /**
   * Several claim settings in one save. Two setters called together each
   * save over the other (each starts from the settings as they were), so a
   * change to more than one goes through here.
   */
  setClaimPrefs: (patch: Partial<Pick<UserPrefs, 'claimStubs' | 'claimEmployers' | 'claimLeftOut' | 'claimShiftSkipped'>>) => void;
}

const UserPrefsContext = createContext<UserPrefsContextValue | null>(null);

export function UserPrefsProvider({ children }: { children: React.ReactNode }) {
  const [userId, setUserId] = useState<string | null>(null);
  const [prefs, setPrefsState] = useState<UserPrefs>(DEFAULT_PREFS);
  const [prefsLoaded, setPrefsLoaded] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      const uid = session?.user?.id ?? null;
      setUserId(uid);
      setPrefsState(loadPrefs(uid));
      setPrefsLoaded(true);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, session) => {
      const uid = session?.user?.id ?? null;
      setUserId(uid);
      setPrefsState(loadPrefs(uid));
      setPrefsLoaded(true);
    });
    return () => subscription.unsubscribe();
  }, []);

  // Settings changed on another device, and the sync has just saved them here.
  useEffect(() => {
    const reload = () => setPrefsState(loadPrefs(userId));
    window.addEventListener(PREFS_SYNCED_EVENT, reload);
    return () => window.removeEventListener(PREFS_SYNCED_EVENT, reload);
  }, [userId]);

  // Every AI read checks this before anything is sent (see aiSwitch).
  useEffect(() => { setAIOff(!!prefs.aiFreeMode); }, [prefs.aiFreeMode]);

  const update = (next: UserPrefs) => {
    setPrefsState(next);
    savePrefs(next, userId);
  };

  const setWorkerType = (type: WorkerType) => {
    const tabs = type === 'custom' ? prefs.tabs : WORKER_PRESETS[type as 'w2' | '1099' | 'boss'];
    update({ ...prefs, workerType: type, tabs });
  };

  // Your tax rate, whether the W2 was filed exempt, and what each local
  // charges — see payerProfile for why these are not the employer's.
  const setPayer = (payer: PayerProfile) => update({ ...prefs, payer });
  const setInvoiceFrom = (invoiceFrom: InvoiceFrom) => update({ ...prefs, invoiceFrom });
  const setCalendarPay = (calendarPay: 'net' | 'gross') => update({ ...prefs, calendarPay });
  const setPlanTheme = (planTheme: PlanTheme) => update({ ...prefs, planTheme });
  const setAIFreeMode = (enabled: boolean) => update({ ...prefs, aiFreeMode: enabled });
  const setContacts = (contacts: NetworkContact[]) => update({ ...prefs, contacts });
  const setConferences = (conferences: Conference[]) => update({ ...prefs, conferences });
  const setClaimStubs = (claimStubs: ClaimStub[]) => update({ ...prefs, claimStubs });
  const setClaimEmployers = (claimEmployers: Record<string, ClaimEmployerInfo>) => update({ ...prefs, claimEmployers });
  const setClaimChecked = (claimChecked: string[]) => update({ ...prefs, claimChecked });
  const setClaimLeftOut = (claimLeftOut: string[]) => update({ ...prefs, claimLeftOut });
  const setClaimShiftSkipped = (claimShiftSkipped: string[]) => update({ ...prefs, claimShiftSkipped });
  const setClaimPrefs: UserPrefsContextValue['setClaimPrefs'] = patch => update({ ...prefs, ...patch });
  const setClaimRange = (claimRange: { from: string; through: string; weekEnd: number }) => update({ ...prefs, claimRange });
  const setClaimUseStubPay = (claimUseStubPay: boolean) => update({ ...prefs, claimUseStubPay });
  const setHwCoverageStart = (hwCoverageStart: string) => update({ ...prefs, hwCoverageStart });
  const setTaxPayments = (taxPayments: TaxPayment[]) => update({ ...prefs, taxPayments });
  const setCrewAnswers = (crewAnswers: Record<string, CrewAnswer>) => update({ ...prefs, crewAnswers });
  const setReminder = (kind: ReminderKind, on: boolean) => update({ ...prefs, reminders: { ...prefs.reminders, [kind]: on } });
  const setCertify = (certify: CertifySchedule | undefined, remind?: boolean) =>
    update({ ...prefs, certify, reminders: remind === undefined ? prefs.reminders : { ...prefs.reminders, certify: remind } });

  const setTabEnabled = (tab: TabKey, enabled: boolean) => {
    const next = { ...prefs.tabs, [tab]: enabled };
    // Reconciliation used to be its own tab and had to be kept in step with
    // income. It is a section inside Income now, so there is nothing to sync.
    update({ ...prefs, workerType: 'custom', tabs: next });
  };

  return (
    <UserPrefsContext.Provider value={{ prefs, prefsLoaded, setWorkerType, setTabEnabled, setPayer, setInvoiceFrom, setCalendarPay, setPlanTheme, setAIFreeMode, setContacts, setConferences, setReminder, setCertify, setClaimShiftSkipped, setClaimPrefs, setClaimStubs, setClaimEmployers, setClaimChecked, setClaimLeftOut, setClaimRange, setClaimUseStubPay, setHwCoverageStart, setTaxPayments, setCrewAnswers }}>
      {children}
    </UserPrefsContext.Provider>
  );
}

export function useUserPrefs() {
  const ctx = useContext(UserPrefsContext);
  if (!ctx) throw new Error('useUserPrefs must be used within UserPrefsProvider');
  return ctx;
}
