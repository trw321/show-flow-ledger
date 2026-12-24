import { employerId } from '@/lib/employerColours';

/**
 * Plans as little emoji, in themes to flip through (owner, 2026-12-22: "cute
 * themes the user can cycle thru, true to category"). What a plan is comes
 * from its name; the theme decides which emoji that is: a dentist visit is a
 * crocodile in Critters and a vampire in October.
 */

/** In the order each theme's emoji are listed. */
export const PLAN_KINDS = ['dentist', 'health', 'fitness', 'food', 'travel', 'birthday', 'show', 'music', 'love', 'family', 'pets', 'work', 'errand', 'party', 'outdoors', 'other'] as const;
export type PlanKind = typeof PLAN_KINDS[number];

// After the bar, spares for when two plans in view are the same kind. No emoji
// is in two themes, or is one of the calendar's own marks (owner, 2026-12-22:
// "you can't reuse symbols"); the tests hold it to that. Nor may two in a theme
// look alike at 18px: one paper thing, few round yellow faces (2026-12-24).
const THEMES = {
  critters: ['Critters', '🐊 🐨 🦍 🐷 🦋 🦄 🦉 🐳 🐧 🦆 🐶 🐝 🦘 🐸 🐐 🦊 | 🐙 🦔 🐢 🦩 🦜 🦞 🦒 🐼'],
  // Drawn for this app: see crewEmoji.ts. Seventeen so far, so one spare.
  crew: ['Stagehand', 'crew:multitool crew:coffee crew:motor crew:hotdog crew:truck crew:case crew:light crew:headset crew:cable crew:truss crew:tape crew:hat crew:forklift crew:moon crew:boot crew:marker | crew:wrench'],
  real: ['What it is', '🦷 🩺 🏋️ 🍝 ✈️ 🎂 🎬 🎵 💘 🏡 🐾 💼 🛒 🎉 🏕️ 📌 | 🔑 🎲 🧩 🎯 🧭 💡 ☂️ 🔋'],
  snacks: ['Snacks', '🍭 🍎 🍌 🍜 🥥 🧁 🍿 🍕 🍫 🥞 🌭 ☕ 🥡 🍹 🍔 🫐 | 🍋 🥨 🌶️ 🌮 🍩 🥑 🍇 🍤'],
  garden: ['Garden', '🌵 🌿 🦗 🍆 🌴 🌸 🌙 🐦 🌹 🌳 🐞 🐜 🧺 🌻 🍄 🍀 | 🪣 🐛 💧 🐌 🪨 🐿️ 🐇 🦝'],
  moods: ['Moods', '😱 🤢 💪 👅 😎 👑 👀 🕺 😍 🫂 🙈 🤖 ✅ 🤡 👣 👾 | 😡 💩 🧠 💤 🌀 💥 🦸 🧘'],
  winter: ['Snow day', '🧊 🍵 ⛷️ 🫕 🚠 🕯️ 🌌 🎻 ❤️‍🔥 🧤 🐕 📓 🧦 🍾 ⛄ ❄️ | 🥌 🏔️ 🥶 🐻‍❄️ 🦭 🔦 🏒 🥃'],
  hearts: ['Hearts', '💋 ❤️‍🩹 🏹 🍓 💌 🍰 🎟️ 💃 💖 🫶 🐩 ✍️ 💐 🥂 🦢 💜 | 💍 👠 💄 🪞 👗 🪩 💙 💛'],
  bloom: ['In bloom', '🐰 🤧 🚴 🥕 🕊️ 🌷 🌈 🎺 💒 🐣 🐑 ✏️ 🧽 🪅 🪁 ☔ | 🥚 🌦️ 🧢 👟 🫧 🧃 🦎 🐄'],
  summer: ['Summer', '🦈 🧴 🏄 🍉 🚐 🍦 🎡 📻 🌅 🏖️ 🦀 🕶️ 👒 🎇 ⛺ ☀️ | 🐚 🦑 🍍 🩴 🥽 🏐 🐠 ⛵'],
  harvest: ['Harvest', '🌰 🫖 🪓 🦃 🐎 🥧 🌽 🪕 🍁 🧡 🐓 🎒 🚜 🍷 🥾 🌾 | 🧅 🐖 🍐 🐂 🪶 🧶 🛢️ 🥯'],
  spooky: ['Spooky', '🧛 🧟 🦴 🍬 🧹 🎃 👻 🐺 🖤 🧙 🐈‍⬛ 🪄 🧪 🦇 🌕 🕷️ | 💀 👽 🔮 ⚰️ 🗝️ 🩸 🧿 🐍'],
  festive: ['Festive', '🍯 🧣 ⛸️ 🍪 🛷 🎁 🩰 🔔 ❤️ 👨‍👩‍👧 🦌 🧝 🛍️ 🎅 🎄 ⭐ | 🧨 🥛 🪆 🧸 🪵 🚂 🎀 🕎'],
} as const;
type EmojiTheme = keyof typeof THEMES;
/** An emoji theme; 'season' changes with the month; 'lines' is the coloured dashes. */
export type PlanTheme = EmojiTheme | 'season' | 'lines';

export const DEFAULT_PLAN_THEME: PlanTheme = 'critters';
/** What tapping the button on the calendar goes through. Any one season can be kept on in Settings. */
export const CYCLE: PlanTheme[] = ['critters', 'crew', 'real', 'snacks', 'garden', 'moods', 'season', 'lines'];
export const SEASONS: PlanTheme[] = ['winter', 'hearts', 'bloom', 'summer', 'harvest', 'spooky', 'festive'];

const BY_MONTH: EmojiTheme[] = ['winter', 'hearts', 'bloom', 'bloom', 'bloom', 'summer', 'summer', 'summer', 'harvest', 'spooky', 'harvest', 'festive'];

export const planThemeName = (theme: PlanTheme): string =>
  theme === 'season' ? 'Seasonal' : theme === 'lines' ? 'Color lines' : THEMES[theme][0];

export const cleanPlanTheme = (raw: unknown): PlanTheme =>
  (typeof raw === 'string' && [...CYCLE, ...SEASONS].includes(raw as PlanTheme) ? raw as PlanTheme : DEFAULT_PLAN_THEME);

export const nextPlanTheme = (theme: PlanTheme): PlanTheme => CYCLE[(CYCLE.indexOf(theme) + 1) % CYCLE.length];

// First match wins, so the particular ones come before the broad ones.
const WORDS: [PlanKind, RegExp][] = [
  ['dentist', /\b(dentists?|dental|teeth|tooth|orthodont\w*|braces|root canal)\b/],
  ['birthday', /\b(birthdays?|b-?day)\b/],
  ['pets', /\b(vet|dogs?|puppy|cats?|kittens?|pets?|groomer|grooming)\b/],
  ['fitness', /\b(gym|work ?out|yoga|pilates|run|running|marathon|swim\w*|lift|lifting|bike|cycling|climbing|crossfit|training|dance class|surf\w*|ski\w*|soccer|basketball|tennis|golf)\b/],
  ['health', /\b(doctors?|dr|physical|check-?up|therap\w*|hospital|clinic|surgery|eye exam|optometrist|dermatolog\w*|chiro\w*|massage|flu shot|vaccine|appointment|appt)\b/],
  ['music', /\b(concerts?|band|dj|music|karaoke|choir|festival|jam|rave)\b/],
  ['show', /\b(movies?|film|cinema|theat(?:er|re)|musical|play|show|opera|ballet|museum|comedy|premiere)\b/],
  ['love', /\b(date|date night|anniversary|wedding|valentine\w*|engagement)\b/],
  ['party', /\b(party|parties|drinks|bar|club|happy hour|celebrat\w*|reunion|new year\w*)\b/],
  ['food', /\b(dinner|lunch|brunch|breakfast|restaurant|bbq|barbecue|potluck|coffee|eat|tacos?|pizza|sushi|thanksgiving)\b/],
  ['travel', /\b(trip|flights?|fly|flying|travel\w*|vacation|airport|hotel|road ?trip|cruise|tahoe|vegas|hawaii|away)\b/],
  ['outdoors', /\b(hik\w*|camp\w*|beach|park|picnic|fishing|garden\w*|lake|kayak\w*)\b/],
  ['family', /\b(mom|dad|mother|father|kids?|sons?|daughters?|sister|brother|grand\w+|family|baby|babysit\w*|parents?|school|recital|christmas|easter)\b/],
  ['work', /\b(meetings?|class|course|interview|union|webinar|exam|test|study|zoom|call|orientation|workshop|conference|dmv|court|taxes)\b/],
  ['errand', /\b(shop\w*|grocer\w*|errands?|store|pick ?up|drop ?off|laundry|clean\w*|car|oil change|mechanic|smog|haircut|hair|nails|move|moving|bank|repair|plumber|bills?)\b/],
];

export function planKind(title: string | undefined): PlanKind {
  const t = (title ?? '').toLowerCase();
  return WORDS.find(([, words]) => words.test(t))?.[0] ?? 'other';
}

/** An emoji typed into the plan's own name: that one always wins. */
export const ownEmoji = (title: string | undefined): string | undefined =>
  (title ?? '').match(/(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F)(?:\p{Emoji_Modifier}|\uFE0F|\u200D\p{Extended_Pictographic})*/u)?.[0];

/** A theme's emoji in the order of PLAN_KINDS. */
export const themeEmoji = (theme: EmojiTheme): string[] => THEMES[theme][1].split(' | ')[0].split(' ');
/** Its spares, for a second plan of the same kind. */
export const spareEmoji = (theme: EmojiTheme): string[] => THEMES[theme][1].split(' | ')[1].split(' ');

/** Which theme a day is drawn in: the season's own, by the day's month. */
const themeOn = (theme: Exclude<PlanTheme, 'lines'>, date: string): EmojiTheme =>
  (theme === 'season' ? BY_MONTH[Number(/^\d{4}-(\d\d)/.exec(date ?? '')?.[1]) - 1] ?? 'critters' : theme);

/**
 * The emoji each plan in view is marked with, by its name; nothing when plans
 * are coloured lines. No two different plans get the same one: the first added
 * keeps its kind's emoji, the next of that kind takes a spare. A plan by the
 * same name (a weekly gym) is one plan. Seasonal goes by the month in view.
 */
export function planEmojis(
  plans: { title?: string; createdAt?: string }[],
  theme: PlanTheme,
  inView: string,
): (title: string | undefined) => string | undefined {
  if (theme === 'lines') return () => undefined;
  const id = (title: string | undefined) => employerId(title ?? '');
  const set = themeEmoji(themeOn(theme, inView));
  const kindOf = (title: string | undefined) => set[PLAN_KINDS.indexOf(planKind(title))];
  const titles = [...plans].sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? '')).map(p => p.title);
  const given = new Map<string, string>();
  // Typed in the name comes first: that one can't be moved.
  const taken = new Set<string>();
  for (const t of titles) { const own = ownEmoji(t); if (own) { given.set(id(t), own); taken.add(own); } }
  const waiting: string[] = [];
  const give = (key: string, emoji: string) => { given.set(key, emoji); taken.add(emoji); };
  for (const t of titles) {
    const key = id(t);
    if (given.has(key) || waiting.includes(key)) continue;
    if (taken.has(kindOf(t))) waiting.push(key); else give(key, kindOf(t));
  }
  // Spares first, then this theme's emoji for kinds nobody here is using.
  const free = [...spareEmoji(themeOn(theme, inView)), ...set].filter(e => !taken.has(e));
  // Past two dozen different plans at once there are none left to give.
  waiting.forEach((key, i) => give(key, free[i] ?? set[set.length - 1]));
  return title => given.get(id(title)) ?? ownEmoji(title) ?? kindOf(title);
}

/** Three to show what a theme looks like. */
export const themeSample = (theme: PlanTheme, today: string): string[] =>
  (theme === 'lines' ? [] : [0, 4, 6].map(i => themeEmoji(themeOn(theme, today))[i]));
