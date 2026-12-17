/**
 * Your network: the people you know in the business, on a map where they're
 * based and listed by market. Kept with your synced settings.
 */

export interface NetworkContact {
  id: string;
  name: string;
  /** What stands for them on the map: an emoji or a short symbol. */
  emoji?: string;
  company?: string;
  role?: string;
  phone?: string;
  email?: string;
  notes?: string;
  /** Their market: where they're based. */
  city?: string;
  region?: string;
  country?: string;
  /** Where that place is on the map, looked up once from city, region and country. */
  lat?: number;
  lng?: number;
  createdAt: string;
}

/** What a place is looked up by. */
export const placeQuery = (c: Pick<NetworkContact, 'city' | 'region' | 'country'>) =>
  [c.city, c.region, c.country].map(v => v?.trim()).filter(Boolean).join(', ');

export const NO_MARKET = 'No market yet';

/** Their market as a label: "San Francisco, CA", or the state or country alone. */
export function marketOf(c: Pick<NetworkContact, 'city' | 'region' | 'country'>): string {
  const city = c.city?.trim();
  const region = c.region?.trim();
  const country = c.country?.trim();
  if (city) return region ? `${city}, ${region}` : country ? `${city}, ${country}` : city;
  return region || country || NO_MARKET;
}

/** Everyone by market, the biggest markets first, and "No market yet" last. */
export function byMarket(contacts: NetworkContact[]): { market: string; people: NetworkContact[] }[] {
  const groups = groupBy(contacts, marketOf);
  return [...groups.entries()]
    .map(([market, people]) => ({ market, people: people.sort((a, b) => a.name.localeCompare(b.name)) }))
    .sort((a, b) => (a.market === NO_MARKET ? 1 : b.market === NO_MARKET ? -1 : b.people.length - a.people.length || a.market.localeCompare(b.market)));
}

/** Emojis to pick from for a person. */
export const CONTACT_EMOJIS = ['🙂', '😎', '🤠', '🧢', '👷', '🎧', '🎤', '🎛️', '💡', '🔌', '🎥', '📹', '🎬', '🔧', '🪜', '🧰', '📋', '💼', '⭐', '🔥', '🦄', '🐻', '🌵', '🎸'];

/** What two spellings of one name share: "seattle" and "Seattle " are one market. */
const sameName = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/** The spelling to show for a group: one with capitals if anyone typed it so, else each word capitalised. */
function bestSpelling(spellings: string[]): string {
  const typed = spellings.map(x => x.replace(/\s+/g, ' ').trim());
  return typed.find(x => x !== x.toLowerCase()) ?? typed[0].replace(/\b\w/g, ch => ch.toUpperCase());
}

/** Contacts grouped by a name, ignoring capitals and spacing, each group shown by its best spelling. */
function groupBy(contacts: NetworkContact[], nameOf: (c: NetworkContact) => string): Map<string, NetworkContact[]> {
  const byKey = new Map<string, { spellings: string[]; people: NetworkContact[] }>();
  for (const c of contacts) {
    const name = nameOf(c);
    const key = sameName(name);
    const g = byKey.get(key) ?? { spellings: [], people: [] };
    g.spellings.push(name);
    g.people.push(c);
    byKey.set(key, g);
  }
  return new Map([...byKey.values()].map(g => [bestSpelling(g.spellings), g.people]));
}

/**
 * Does a person fit a search? Every word has to turn up somewhere on their
 * card (name, company, what they do, place, email, notes), in any order,
 * ignoring capitals and accents. A number also finds them by phone, however
 * it's punctuated.
 */
export function matchesContact(c: NetworkContact, query: string): boolean {
  const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const card = plain([c.name, c.emoji, c.company, c.role, c.city, c.region, c.country, c.email, c.phone, c.notes].filter(Boolean).join(' '));
  const typed = query.replace(/\D/g, '');
  if (typed.length >= 3 && /^[\d\s()+.-]+$/.test(query.trim()) && (c.phone ?? '').replace(/\D/g, '').includes(typed)) return true;
  return words.every(w => card.includes(w));
}

/** A phone number as something to dial. */
export const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;
