import { describe, it, expect } from 'vitest';
import { dayTrack } from './dayTrack';

describe('where a call sits across its day', () => {
  it('a day call', () => {
    expect(dayTrack({ startTime: '6:00 AM', endTime: '6:00 PM' })).toEqual({ left: 25, width: 50, overnight: false });
  });
  it('an overnight call stops at midnight and says it carries on', () => {
    expect(dayTrack({ startTime: '6:00 PM', endTime: '2:00 AM' })).toEqual({ left: 75, width: 25, overnight: true });
  });
  it('one ending at midnight is not overnight', () => {
    expect(dayTrack({ startTime: '6:00 PM', endTime: '12:00 AM' })).toEqual({ left: 75, width: 25, overnight: false });
  });
  it('no end time: the hours worked, if there are any', () => {
    expect(dayTrack({ startTime: '6:00 AM', hoursWorked: 6 })).toEqual({ left: 25, width: 25, overnight: false });
    expect(dayTrack({ startTime: '6:00 AM' })).toBeNull();
  });
  it('blank or odd times draw nothing', () => {
    expect(dayTrack({})).toBeNull();
    expect(dayTrack({ startTime: 'TBD', endTime: '5:00 PM' })).toBeNull();
    expect(dayTrack({ startTime: '8:00 AM', endTime: 'late' })).toBeNull();
  });
});
