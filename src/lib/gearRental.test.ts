import { describe, it, expect } from 'vitest';
import type { Equipment, GearRental, Invoice } from './store';
import { freeCount, itemPrice, rentalDates, rentalDays, rentalPrice, rentalState, shortOn } from './gearRental';
import { alreadyInvoiced, lineForRental, liveInvoice, paymentsForInvoice } from './invoices';

const T = '2026-12-22';
const mic = { id: 'mic', name: 'Wireless mic', category: 'Audio', quantity: 4, dayRate: 40, status: 'available', notes: '', createdAt: 'x' } as Equipment;
const rent = (id: string, startDate: string, endDate: string, quantity: number, over: Partial<GearRental> = {}): GearRental =>
  ({ id, client: 'Odeum', startDate, endDate, items: [{ equipmentId: 'mic', name: 'Wireless mic', quantity, dayRate: 40 }], createdAt: 'x', ...over });

describe('price', () => {
  it('counts both the first and last day', () => {
    expect(rentalDays({ startDate: '2026-12-23', endDate: '2026-12-25' })).toBe(3);
    expect(rentalPrice(rent('a', '2026-12-23', '2026-12-25', 2))).toBe(240);
  });
  it('uses the week rate when it is less, and never more than the days would cost', () => {
    const i = { quantity: 1, dayRate: 40, weekRate: 120 };
    expect([2, 5, 7, 8, 12, 14].map(d => itemPrice(i, d))).toEqual([80, 120, 120, 160, 240, 240]);
    expect(itemPrice({ quantity: 1, dayRate: 10, weekRate: 100 }, 7)).toBe(70);
    expect(itemPrice({ quantity: 2, weekRate: 100 }, 8)).toBe(400);
  });
  it('takes the price you agreed, even nothing', () => {
    expect(rentalPrice(rent('a', '2026-12-23', '2026-12-25', 2, { price: 0 }))).toBe(0);
  });
});

describe('how many are free', () => {
  it('counts the most out on any one day, not every rental added up', () => {
    const list = [rent('a', '2026-12-23', '2026-12-24', 3), rent('b', '2026-12-26', '2026-12-27', 2)];
    expect(freeCount(mic, list, '2026-12-23', '2026-12-27', T)).toBe(1);
    expect(freeCount(mic, list, '2026-12-25', '2026-12-25', T)).toBe(4);
    expect(freeCount(mic, [...list, rent('c', '2026-12-24', '2026-12-26', 2)], '2026-12-22', '2026-12-28', T)).toBe(-1);
  });
  it('frees gear back early, and holds gear that is late', () => {
    expect(freeCount(mic, [rent('a', '2026-12-20', '2026-12-30', 4, { outOn: '2026-12-20', backOn: '2026-12-21' })], T, T, T)).toBe(4);
    expect(freeCount(mic, [rent('a', '2026-12-10', '2026-12-12', 4, { outOn: '2026-12-10' })], T, T, T)).toBe(0);
  });
  it('has none in repair, and one when no count was given', () => {
    expect(freeCount({ ...mic, status: 'maintenance' }, [], T, T, T)).toBe(0);
    expect(freeCount({ ...mic, quantity: undefined }, [], T, T, T)).toBe(1);
  });
  it('says what is short, leaving out the rental being changed', () => {
    const list = [rent('a', '2026-12-23', '2026-12-24', 3)];
    expect(shortOn(rent('b', '2026-12-24', '2026-12-24', 2), [mic], list, T)).toEqual([{ name: 'Wireless mic', short: 1 }]);
    expect(shortOn(list[0], [mic], list, T)).toEqual([]);
  });
});

describe('where it is', () => {
  it('follows out, late and back', () => {
    const r = rent('a', '2026-12-20', '2026-12-21', 1);
    expect(rentalState(rent('a', '2026-12-23', '2026-12-24', 1), T)).toBe('booked');
    expect(rentalState(r, T)).toBe('pickup');
    expect(rentalState({ ...r, outOn: '2026-12-20' }, T)).toBe('late');
    expect(rentalState({ ...r, outOn: '2026-12-20', backOn: T }, T)).toBe('back');
  });
});

it('copes with dates that are not dates, and no items', () => {
  const bad = { ...rent('a', 'Nov 5', undefined as unknown as string, 1), items: undefined as unknown as GearRental['items'] };
  expect(rentalPrice(bad)).toBe(0);
  expect(rentalDates(bad)).toBe('Nov 5');
  expect(rentalState(bad, T)).toBe('booked');
  expect(freeCount(mic, [bad], T, T, T)).toBe(4);
});

describe('on an invoice', () => {
  const r = rent('r1', '2026-12-23', '2026-12-25', 2);
  const v = (over: Partial<Invoice> = {}): Invoice => ({ id: 'v', number: 'INV-0001', client: 'Odeum', issueDate: T, status: 'draft', createdAt: 'x', lines: [lineForRental(r)], ...over });
  it('is one line, billed once', () => {
    expect(lineForRental(r)).toEqual({ description: 'Dec 23 – 25 · Gear rental: 2 × Wireless mic', amount: 240, rentalId: 'r1' });
    expect(alreadyInvoiced([v()]).rentals.get('r1')).toBe('INV-0001');
    expect(paymentsForInvoice(v(), [])).toEqual([{ jobId: undefined, amount: 240 }]);
  });
  it('follows the rental in a draft, not once sent or typed over', () => {
    const gearRentals = [{ ...r, endDate: '2026-12-26' }];
    expect(liveInvoice(v(), { jobs: [], gearRentals }).lines[0].amount).toBe(320);
    expect(liveInvoice(v({ status: 'sent' }), { jobs: [], gearRentals }).lines[0].amount).toBe(240);
    expect(liveInvoice(v({ lines: [{ ...lineForRental(r), byHand: true }] }), { jobs: [], gearRentals }).lines[0].amount).toBe(240);
  });
});
