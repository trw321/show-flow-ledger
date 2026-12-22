import { differenceInCalendarDays, format, isValid, parseISO } from 'date-fns';
import type { Equipment, GearRental, RentalItem } from './store';

/** Renting out your gear: what it costs, how many are free, and what's late (owner, 2026-12-22). */

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const cents = (n: number) => Math.round(n * 100) / 100;
export const realDay = (d: unknown): d is string => typeof d === 'string' && ISO.test(d) && isValid(parseISO(d));
const num = (n: unknown) => (Number(n) > 0 ? Number(n) : 0);

/** Days rented, the first and last both counted. 0 when the dates can't be read. */
export function rentalDays(r: Pick<GearRental, 'startDate' | 'endDate'>): number {
  if (!realDay(r.startDate) || !realDay(r.endDate)) return 0;
  return Math.max(0, differenceInCalendarDays(parseISO(r.endDate), parseISO(r.startDate)) + 1);
}

/**
 * One kind of gear for so many days, at whichever costs the client less: a
 * week at the week rate, and days left over by the day, up to another week.
 */
export function itemPrice(item: Pick<RentalItem, 'quantity' | 'dayRate' | 'weekRate'>, days: number): number {
  const day = num(item.dayRate), week = num(item.weekRate);
  let each = days * day;
  if (week > 0) {
    const extra = days % 7;
    each = Math.floor(days / 7) * week + (extra === 0 ? 0 : day > 0 ? Math.min(extra * day, week) : week);
    if (day > 0) each = Math.min(each, days * day);
  }
  return cents(each * num(item.quantity));
}

/** What a rental comes to: the price you agreed, or its items at their rates. */
export function rentalPrice(r: Pick<GearRental, 'startDate' | 'endDate' | 'items' | 'price'>): number {
  if (r.price !== undefined && Number.isFinite(r.price)) return cents(r.price);
  const days = rentalDays(r);
  return cents((r.items ?? []).reduce((sum, i) => sum + itemPrice(i, days), 0));
}

export type RentalState = 'booked' | 'pickup' | 'out' | 'late' | 'back';

/** Where the gear is: `pickup` is a rental whose first day has come and isn't marked out. */
export function rentalState(r: GearRental, today: string): RentalState {
  if (r.backOn) return 'back';
  if (r.outOn) return realDay(r.endDate) && r.endDate < today ? 'late' : 'out';
  return realDay(r.startDate) && r.startDate <= today ? 'pickup' : 'booked';
}

/** The last day a rental holds its gear: the day it came back, or today if it's late. */
function heldThrough(r: GearRental, today: string): string {
  if (r.backOn) return r.backOn;
  return r.outOn && r.endDate < today ? today : r.endDate;
}

export const ownedOf = (gear: Pick<Equipment, 'quantity'>) => (gear.quantity === undefined || !Number.isFinite(gear.quantity) ? 1 : Math.max(0, gear.quantity));

/** How many of a piece of gear are free on every day from `from` through `to`. Below 0 is overbooked. */
export function freeCount(gear: Equipment, rentals: GearRental[], from: string, to: string, today: string, except?: string): number {
  if (gear.status === 'maintenance' || gear.status === 'retired') return 0;
  const owned = ownedOf(gear);
  if (!realDay(from) || !realDay(to)) return owned;
  const holding = rentals
    .filter(r => r.id !== except && realDay(r.startDate) && realDay(r.endDate))
    .map(r => ({
      from: r.startDate, to: heldThrough(r, today),
      n: (r.items ?? []).filter(i => i.equipmentId === gear.id).reduce((sum, i) => sum + num(i.quantity), 0),
    }))
    .filter(h => h.n > 0 && h.from <= to && h.to >= from);
  // The most out at once is reached on a day some rental starts, or the first day asked about.
  const days = [from, ...holding.map(h => h.from).filter(d => d > from)];
  const most = Math.max(0, ...days.map(d => holding.filter(h => h.from <= d && h.to >= d).reduce((sum, h) => sum + h.n, 0)));
  return owned - most;
}

/** What a rental asks for that isn't free then: each name, and how many short. */
export function shortOn(r: Pick<GearRental, 'startDate' | 'endDate' | 'items'> & { id?: string }, gear: Equipment[], rentals: GearRental[], today: string): { name: string; short: number }[] {
  return gear.flatMap(g => {
    const wanted = (r.items ?? []).filter(i => i.equipmentId === g.id).reduce((sum, i) => sum + num(i.quantity), 0);
    const short = wanted - Math.max(0, freeCount(g, rentals, r.startDate, r.endDate, today, r.id));
    return wanted > 0 && short > 0 ? [{ name: g.name, short }] : [];
  });
}

export const itemsText = (items: RentalItem[] | undefined) => (items ?? []).map(i => `${i.quantity} × ${i.name}`).join(', ');

/** "Dec 23 – 27", or as written when a date can't be read. */
export function rentalDates(r: Pick<GearRental, 'startDate' | 'endDate'>): string {
  if (!realDay(r.startDate) || !realDay(r.endDate)) return [r.startDate, r.endDate].filter(Boolean).join(' – ');
  const a = parseISO(r.startDate), b = parseISO(r.endDate);
  if (r.startDate === r.endDate) return format(a, 'MMM d');
  return `${format(a, 'MMM d')} – ${format(b, r.startDate.slice(0, 7) === r.endDate.slice(0, 7) ? 'd' : 'MMM d')}`;
}

