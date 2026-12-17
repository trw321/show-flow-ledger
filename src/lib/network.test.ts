import { describe, it, expect } from 'vitest';
import { byMarket, marketOf, matchesContact, NO_MARKET, placeQuery, telHref, type NetworkContact } from './network';

describe('reaching someone', () => {
  it('dials a number as typed', () => {
    expect(telHref('(415) 555-0101')).toBe('tel:4155550101');
    expect(telHref('+1 415 555 0101')).toBe('tel:+14155550101');
  });
});

describe('searching', () => {
  const sam: NetworkContact = { id: '1', name: 'Sam Rivéra', company: 'Odeum', role: 'Production manager', city: 'San Francisco', region: 'CA', phone: '(415) 555-0101', notes: 'Met at the gala, hires LED techs', createdAt: 'x' };
  const finds = (q: string) => matchesContact(sam, q);
  it('looks over the whole card, in any order, ignoring capitals and accents', () => {
    for (const q of ['sam', 'RIVERA', 'odeum', 'led', 'francisco production', 'gala odeum', '  ', '']) expect(finds(q)).toBe(true);
    for (const q of ['freeman', 'sam freeman', 'seattle']) expect(finds(q)).toBe(false);
  });
  it('finds a phone number however it is punctuated', () => {
    for (const q of ['4155550101', '415-555', '555 0101']) expect(finds(q)).toBe(true);
    expect(finds('212-555')).toBe(false);
  });
  it('copes with a card that is only a name', () => {
    expect(matchesContact({ id: '2', name: 'Jo', createdAt: 'x' }, '415')).toBe(false);
  });
});

describe('markets', () => {
  it('names a market by city and state, or what there is', () => {
    expect(marketOf({ city: 'San Francisco', region: 'CA', country: 'USA' })).toBe('San Francisco, CA');
    expect(marketOf({ city: 'London', country: 'UK' })).toBe('London, UK');
    expect(marketOf({ region: 'PA' })).toBe('PA');
    expect(marketOf({})).toBe(NO_MARKET);
    expect(placeQuery({ city: ' Philadelphia ', region: 'PA', country: '' })).toBe('Philadelphia, PA');
  });

  it('groups everyone by market, biggest first, unknown last', () => {
    const c = (id: string, city?: string, region?: string): NetworkContact => ({ id, name: id, city, region, createdAt: 'x' });
    const groups = byMarket([c('a'), c('b', 'Philadelphia', 'PA'), c('c', 'San Francisco', 'CA'), c('d', 'San Francisco', 'CA')]);
    expect(groups.map(g => [g.market, g.people.length])).toEqual([['San Francisco, CA', 2], ['Philadelphia, PA', 1], [NO_MARKET, 1]]);
  });
});

describe('one place however it is typed', () => {
  const c = (id: string, over: Partial<NetworkContact>): NetworkContact => ({ id, name: id, createdAt: 'x', ...over });

  it('puts "Seattle" and "seattle" in one market, shown with capitals', () => {
    const groups = byMarket([c('Taylor', { city: 'Seattle' }), c('Kimmy', { city: 'seattle' }), c('Jason', { city: 'Las Vegas' })]);
    expect(groups.map(g => [g.market, g.people.length])).toEqual([['Seattle', 2], ['Las Vegas', 1]]);
  });

  it('capitalises a market nobody typed with capitals', () => {
    expect(byMarket([c('a', { city: 'new york' })])[0].market).toBe('New York');
  });
});
