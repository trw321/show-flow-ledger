import { describe, it, expect } from 'vitest';
import { AUTO_MATCH_THRESHOLD, nameSimilarity } from './employerMatch';

describe('nameSimilarity', () => {
  it('reads Theatre and Theater Company, Inc. as one name', () => {
    expect(nameSimilarity('Bristol Riverside Theatre', 'BRISTOL RIVERSIDE THEATER COMPANY, INC.')).toBe(1);
    expect(nameSimilarity('Civic Centre', 'Civic Center')).toBe(1);
  });
  it('reads a stub\'s "Palace of the Fine Arts League Inc" as the calendar\'s PALACE OF FINE ARTS', () => {
    expect(nameSimilarity('Palace of the Fine Arts League Inc', 'PALACE OF FINE ARTS')).toBeGreaterThanOrEqual(AUTO_MATCH_THRESHOLD);
    expect(nameSimilarity('The Fillmore', 'Fillmore')).toBe(1);
    // Only "the" on its own goes: THEATRICAL RESOURCES keeps its name.
    expect(nameSimilarity('THEATRICAL RESOURCES', 'Theatrical Resources')).toBe(1);
    expect(nameSimilarity('THEATRICAL RESOURCES', 'atrical Resources')).toBeLessThan(1);
  });
  it('keeps different places apart', () => {
    expect(nameSimilarity('Palace of the Fine Arts League Inc', 'Palace Hotel')).toBeLessThan(AUTO_MATCH_THRESHOLD);
    expect(nameSimilarity('Bristol Riverside Theatre', 'Golden Gate Theatre')).toBeLessThan(AUTO_MATCH_THRESHOLD);
  });
});
