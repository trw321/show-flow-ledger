import type { Job } from './store';
import { parseTimeToMins } from './hoursMatching';

const DAY = 24 * 60;

/**
 * Where a call sits across its day, as percentages of midnight to midnight.
 * An overnight call runs off the end of the day it started on (`overnight`).
 * Null when the times don't say: real shifts have blank and odd ones.
 */
export function dayTrack(job: Pick<Job, 'startTime' | 'endTime' | 'hoursWorked'>): { left: number; width: number; overnight: boolean } | null {
  const start = job.startTime ? parseTimeToMins(job.startTime) : NaN;
  if (!(start >= 0 && start < DAY)) return null;
  let end = job.endTime ? parseTimeToMins(job.endTime) : NaN;
  if (end >= 0 && end <= DAY) { if (end <= start) end += DAY; }
  else if (job.hoursWorked && job.hoursWorked > 0) end = start + job.hoursWorked * 60;
  else return null;
  const overnight = end > DAY;
  const width = ((Math.min(end, DAY) - start) / DAY) * 100;
  return { left: (start / DAY) * 100, width, overnight };
}
