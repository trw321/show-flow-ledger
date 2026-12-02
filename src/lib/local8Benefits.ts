/**
 * IATSE Local 8 (Philadelphia) benefits, as the member told us in Dec 2026.
 *
 * - The members' benefits portal is the ASP site below.
 * - What was the Vacation Fund is now the Supplemental Savings Plan. It pays
 *   out as a check of its own, separate from the work checks. So it is never
 *   pay for a shift: nothing is matched to one, and Local 8 work-check
 *   estimates don't add it (no vacation % is set for Local 8).
 *
 * How much goes into the plan, and when it pays out, haven't been given, so
 * the app doesn't estimate it.
 */
export const LOCAL8_BENEFITS = {
  local: '8',
  portal: 'https://iatseweb.asp-benefits.com',
  portalLabel: 'Local 8 members portal (ASP)',
  savingsPlan: {
    name: 'Supplemental Savings Plan',
    formerly: 'Vacation Fund',
    paidSeparately: true,
  },
} as const;

/**
 * A payment from the Supplemental Savings Plan (or the Vacation Fund, by its
 * old name): a benefit payout, not pay for a shift. Read from whatever the
 * payment says about itself: its payer, its description.
 */
export function isSavingsPlanPayout(...texts: (string | undefined)[]): boolean {
  const said = texts.filter(Boolean).join(' ');
  return /supplemental\s+savings|savings\s+plan|vacation\s+fund/i.test(said);
}
