import { coloursInTurn, employerId } from '@/lib/employerColours';

/**
 * A plan's colour: six shades the colour scheme sets in index.css (--plan-1 to
 * --plan-6), all purple in Violet round so a plan never reads as money or work.
 */
export const PLAN_COLOURS = [1, 2, 3, 4, 5, 6].map(n => `var(--plan-${n})`);

/**
 * The colour of each plan shown, by name (capitals and spacing ignored), so a
 * weekly one keeps its shade. Shades go out in the order plans were first
 * added; two shown together share one only when there are more than six.
 */
export function planColours(
  events: { title: string; createdAt?: string }[],
  shown: Iterable<string>,
): (title: string) => string {
  const order = [...events].sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? '')).map(e => e.title ?? '');
  const colours = coloursInTurn(PLAN_COLOURS, order, [...shown].map(t => t ?? ''));
  return title => `hsl(${colours.get(employerId(title ?? '')) ?? PLAN_COLOURS[0]})`;
}
