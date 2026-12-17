/**
 * Each employer's colour on the month grid: six slots, each an HSL triplet
 * the colour scheme sets in index.css (--emp-1 to --emp-6, with the writing
 * on it as --emp-N-ink). By default they're today's neons, aqua, pink, lime,
 * white, orange and periwinkle, kept off the money's status hues so a bar
 * never reads as paid, late or waiting.
 */
export const EMPLOYER_COLOURS = [
  'var(--emp-1)',
  'var(--emp-2)',
  'var(--emp-3)',
  'var(--emp-4)',
  'var(--emp-5)',
  'var(--emp-6)',
] as const;

/** The writing on an employer's bar: its slot's ink. */
export const employerInk = (colour: string) => colour.replace(/var\(--emp-(\d)\)/, 'var(--emp-$1-ink)');

/** A bar's glow, in its own colour: unless the scheme gives every glow one. */
export const barGlow = (colour: string) => `0 0 var(--bar-glow, 6px) var(--bar-glow-colour, ${colour})`;

/** The same colour, see-through. */
export const faded = (colour: string, alpha: number) => colour.replace(/\)$/, ` / ${alpha})`);

/** How an employer is told apart: its name, ignoring case and spacing. */
export const employerId = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * The colour of each employer shown. Colours go out in the order you first
 * worked for each one, so the employers you've had longest keep theirs from
 * month to month. Two shown together never share one while a colour is free:
 * the later of the two moves to the next free colour.
 *
 * `order`: every employer, first worked for first. `shown`: the ones on screen.
 */
export function employerColours(order: string[], shown: Iterable<string>): Map<string, string> {
  return coloursInTurn(EMPLOYER_COLOURS, order, shown);
}

/** The same turn-taking with any set of colours: plans use it too. */
export function coloursInTurn(palette: readonly string[], order: string[], shown: Iterable<string>): Map<string, string> {
  const rank = new Map<string, number>();
  for (const name of order) {
    const id = employerId(name);
    if (!rank.has(id)) rank.set(id, rank.size);
  }
  const ids = [...new Set([...shown].map(employerId))]
    .sort((a, b) => (rank.get(a) ?? Infinity) - (rank.get(b) ?? Infinity) || a.localeCompare(b));
  const n = palette.length;
  const taken = new Set<number>();
  const colours = new Map<string, string>();
  ids.forEach((id, unranked) => {
    let i = (rank.get(id) ?? rank.size + unranked) % n;
    for (let step = 0; step < n && taken.has(i); step++) i = (i + 1) % n;
    taken.add(i);
    colours.set(id, palette[i]);
  });
  return colours;
}
