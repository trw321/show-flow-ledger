import { addDays, format, isValid, parseISO } from 'date-fns';

/**
 * The day someone said, taken out of what they said: "yesterday", "last
 * Friday", "3 days ago", "Dec 20th", "12/20". With no year it is the closest
 * one: in January, "Dec 20th" is last month (owner, 2026-12-22).
 */

const MONTHS = ['jan(?:uary)?', 'feb(?:ruary)?', 'mar(?:ch)?', 'apr(?:il)?', 'may', 'june?', 'july?', 'aug(?:ust)?', 'sept?(?:ember)?', 'oct(?:ober)?', 'nov(?:ember)?', 'dec(?:ember)?'];
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTH = `(${MONTHS.join('|')})\\.?`;
const YEAR = '(?:,?\\s+(20\\d\\d))?';
// "December 20 dollars" is money, not a day.
const NOT_MONEY = '(?!\\d|[.,]\\d|\\s*(?:dollars?|bucks?|miles?)\\b)';
const iso = (d: Date) => format(d, 'yyyy-MM-dd');
const monthIndex = (word: string) => MONTHS.findIndex(m => new RegExp(`^${m}$`, 'i').test(word));

/** That day of the year in the year said, or whichever year puts it closest to today. Nothing if there is no such day. */
function dayOf(month: number, day: number, year: string | undefined, today: string): string | undefined {
  const now = parseISO(today);
  const years = year ? [Number(year)] : [now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1];
  return years
    .map(y => new Date(y, month, day))
    .filter(d => isValid(d) && d.getMonth() === month && d.getDate() === day)
    .sort((a, b) => Math.abs(a.getTime() - now.getTime()) - Math.abs(b.getTime() - now.getTime()))
    .map(iso)[0];
}

export function takeSpokenDate(text: string, today: string): { date?: string; rest: string } {
  const now = parseISO(today);
  const readers: [string, (m: RegExpMatchArray) => string | undefined][] = [
    ['(?:the\\s+)?day before yesterday', () => iso(addDays(now, -2))],
    ['yesterday|last night', () => iso(addDays(now, -1))],
    ['today|tonight|this (?:morning|afternoon|evening)', () => today],
    ['tomorrow', () => iso(addDays(now, 1))],
    ['(\\d{1,3}|a|one|two|three|four|five|six|seven) (day|week)s? ago', m => {
      const n = Number(m[1]) || ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven'].indexOf(m[1].toLowerCase());
      return iso(addDays(now, -Math.max(1, n) * (m[2].toLowerCase() === 'week' ? 7 : 1)));
    }],
    [`${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?${NOT_MONEY}${YEAR}`, m => dayOf(monthIndex(m[1]), Number(m[2]), m[3], today)],
    [`(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}(?![a-z])${YEAR}`, m => dayOf(monthIndex(m[2]), Number(m[1]), m[3], today)],
    ['(\\d{1,2})/(\\d{1,2})(?:/(20\\d\\d|\\d\\d))?(?![\\d/])(?!\\s*(?:inch|in\\b|"))', m => dayOf(Number(m[1]) - 1, Number(m[2]), m[3] && m[3].padStart(4, '20'), today)],
    [`(?:(last|next|this)\\s+)?(${WEEKDAYS.join('|')})`, m => {
      const which = m[1]?.toLowerCase();
      const back = (now.getDay() - WEEKDAYS.indexOf(m[2].toLowerCase()) + 7) % 7;
      if (which === 'next') return iso(addDays(now, 7 - back));
      return iso(addDays(now, -(back === 0 && which === 'last' ? 7 : back)));
    }],
  ];
  for (const [pattern, read] of readers) {
    const m = text.match(new RegExp(`(?:\\bon\\s+|\\bfrom\\s+)?(?<![\\w/$.])(?:${pattern})(?![a-z])`, 'i'));
    if (!m) continue;
    const date = read(m);
    if (date) return { date, rest: (text.slice(0, m.index) + ' ' + text.slice(m.index! + m[0].length)).replace(/\s+/g, ' ').replace(/^[\s,.]+|[\s,.]+$/g, '') };
  }
  return { rest: text };
}
