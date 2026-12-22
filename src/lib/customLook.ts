/**
 * The look the owner makes for themself: colours, fonts, corners and glow,
 * picked in Settings. Kept on this device, like the other colour schemes.
 */

export const LOOK_KEY = 'showflow-custom-look';

export const LOOK_COLOURS = {
  page: 'Background', card: 'Cards', text: 'Writing', head: 'Headings', accent: 'Accent',
  hours: 'Needs hours', upcoming: 'Upcoming', pending: 'Waiting on pay', overdue: 'Overdue', paid: 'Paid',
} as const;
export type LookColour = keyof typeof LOOK_COLOURS;

export const HEAD_FONTS = ['Space Grotesk', 'Sora', 'Quicksand', 'Fredoka', 'DM Serif Display', 'Figtree'];
export const BODY_FONTS = ['Quicksand', 'Figtree', 'Inter', 'DM Sans', 'Nunito Sans', 'Atkinson Hyperlegible'];
export const CELLS = { lines: 'Faint lines', soft: 'Soft boxes', none: 'No boxes' } as const;
export type LookCell = keyof typeof CELLS;

export interface CustomLook {
  colors: Record<LookColour, string>;
  /** Plans' colours, for the ones drawn as lines. */
  plan: string[];
  /** The calendar's corners and the glow, in pixels. */
  r: number;
  glow: number;
  cell: LookCell;
  /** Headings and numbers, then everything else. */
  fh: string;
  fp: string;
}

/** The owner's first picks, from the look picker page (2026-12-22). */
export const DEFAULT_LOOK: CustomLook = {
  colors: {
    page: '#091423', card: '#122338', text: '#236f95', head: '#8ddaf6', accent: '#ffdd33',
    hours: '#f9a810', upcoming: '#42e6fa', pending: '#3926c9', overdue: '#a31505', paid: '#15cb2e',
  },
  plan: ['#ff6fae', '#ffc93c', '#3ddc97', '#4db8ff', '#ff8a3d', '#c792ff'],
  r: 0, glow: 17, cell: 'lines', fh: 'Space Grotesk', fp: 'Quicksand',
};

const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const within = (v: unknown, max: number, or: number) => (typeof v === 'number' && v >= 0 && v <= max ? v : or);

/** Whatever was stored, as a whole look: anything missing or odd takes the default. */
export function cleanLook(raw: unknown): CustomLook {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Partial<CustomLook>;
  const d = DEFAULT_LOOK;
  const colors = { ...d.colors };
  for (const k of Object.keys(colors) as LookColour[]) if (isHex(o.colors?.[k])) colors[k] = o.colors[k];
  return {
    colors,
    plan: d.plan.map((c, i) => (isHex(o.plan?.[i]) ? o.plan[i] : c)),
    r: within(o.r, 26, d.r),
    glow: within(o.glow, 20, d.glow),
    cell: o.cell && Object.keys(CELLS).includes(o.cell) ? o.cell : d.cell,
    fh: HEAD_FONTS.includes(o.fh ?? '') ? o.fh! : d.fh,
    fp: BODY_FONTS.includes(o.fp ?? '') ? o.fp! : d.fp,
  };
}

export function loadLook(): CustomLook {
  try { return cleanLook(JSON.parse(localStorage.getItem(LOOK_KEY) ?? 'null')); } catch { return cleanLook(null); }
}

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const toHex = (c: number[]) => '#' + c.map(v => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');
const mix = (a: string, b: string, share: number) => toHex(rgb(a).map((v, i) => v + (rgb(b)[i] - v) * share));

const light = (hex: string) => rgb(hex).map(v => v / 255)
  .map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);

/** Hue in degrees, saturation and lightness 0 to 1. */
function parts(hex: string): [number, number, number] {
  const [r, g, b] = rgb(hex).map(v => v / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
  const h = d === 0 ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1)), l];
}
const fromParts = (h: number, s: number, l: number): string => {
  const a = s * Math.min(l, 1 - l);
  return toHex([0, 8, 4].map(n => {
    const k = (n + h / 30) % 12;
    return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  }));
};

/** '#091423' as the "214 59% 9%" that index.css's colours are written in. */
export function hsl(hex: string): string {
  const [h, s, l] = parts(hex);
  return `${h.toFixed(1)} ${(s * 100).toFixed(1)}% ${(l * 100).toFixed(1)}%`;
}

/** How far apart two colours are to read: 1 is the same, 4.5 is comfortable for small writing. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** The colour itself where it reads on that background, else the same one lightened (or darkened) until it does. */
export function readable(hex: string, on: string, min = 4.5): string {
  if (contrast(hex, on) >= min) return hex;
  // Along its own lightness, not towards white, so a dark red becomes a bright red and not a pink-grey.
  const [h, s, l] = parts(hex);
  const step = light(on) < 0.18 ? 0.01 : -0.01;
  for (let at = l + step; at > 0 && at < 1; at += step) {
    const c = fromParts(h, s, at);
    if (contrast(c, on) >= min) return c;
  }
  return step > 0 ? '#ffffff' : '#000000';
}

/** Everything index.css needs for this look. Fills keep the picked colour; writing is made to read. */
export function lookVars(look: CustomLook): Record<string, string> {
  const { page, card, text, head, accent, hours, upcoming, pending, overdue, paid } = look.colors;
  const field = mix(card, head, 0.1);
  const ink = (c: string, min = 4.5) => hsl(readable(c, field, min));
  const on = (c: string) => hsl(contrast(c, '#ffffff') >= contrast(c, '#0b1020') ? '#ffffff' : '#0b1020');
  const writing = ink(text, 6.5), quiet = ink(text);
  return {
    '--background': hsl(page), '--sc-page': hsl(page), '--foreground': writing,
    '--card': hsl(card), '--popover': hsl(card), '--border': hsl(card), '--sc-well': hsl(card),
    '--card-foreground': writing, '--popover-foreground': writing, '--secondary-foreground': writing, '--accent-foreground': writing,
    '--secondary': hsl(field), '--muted': hsl(field), '--input': hsl(field), '--accent': hsl(mix(card, head, 0.22)),
    '--muted-foreground': quiet, '--sc-label': quiet,
    '--primary': hsl(accent), '--ring': hsl(accent), '--primary-foreground': on(accent),
    '--sc-head': ink(head), '--sc-on-head': on(readable(head, field)),
    '--dot-paid': ink(paid), '--dot-upcoming': ink(upcoming), '--dot-overdue': ink(hours),
    '--dot-pending': hsl(pending), '--dot-pending-ink': ink(pending), '--dot-late': hsl(overdue), '--dot-late-ink': ink(overdue),
    ...Object.fromEntries(look.plan.map((c, i) => [`--plan-${i + 1}`, hsl(c)])),
    '--glow-spread': `${look.glow}px`, '--glow-one': `hsl(${hsl(head)} / ${look.glow ? 0.5 : 0})`,
    '--cal-r': `${look.r}px`,
    '--font-display': `'${look.fh}', sans-serif`, '--font-body': `'${look.fp}', sans-serif`,
  };
}

/** The sky behind the pages: the background, a touch lighter in the middle. */
export const lookSky = (look: CustomLook): [string, string] =>
  [mix(look.colors.page, look.colors.head, 0.07), look.colors.page].map(c => `rgba(${rgb(c).join(', ')}, 0.96)`) as [string, string];

/** Fonts index.css doesn't already bring in, as a Google Fonts address. Nothing to fetch is undefined. */
export function lookFontsUrl(look: CustomLook): string | undefined {
  const here = ['Space Grotesk', 'Sora', 'Quicksand', 'Fredoka', 'DM Serif Display', 'DM Sans'];
  const need = [...new Set([look.fh, look.fp])].filter(f => !here.includes(f));
  return need.length ? `https://fonts.googleapis.com/css2?${need.map(f => `family=${f.replace(/ /g, '+')}:wght@400;700`).join('&')}&display=swap` : undefined;
}
