import { describe, it, expect } from 'vitest';
import { AUTO_MATCH_THRESHOLD, nameSimilarity } from './employerMatch';

describe('nameSimilarity', () => {
  it('reads Theatre and Theater Company, Inc. as one name', () => {
    expect(nameSimilarity('Bristol Riverside Theatre', 'BRISTOL RIVERSIDE THEATER COMPANY, INC.')).toBe(1);
    expect(nameSimilarity('Civic Centre', 'Civic Center')).toBe(1);
  });
  it('keeps different places apart', () => {
    expect(nameSimilarity('Bristol Riverside Theatre', 'Golden Gate Theatre')).toBeLessThan(AUTO_MATCH_THRESHOLD);
  });
});
