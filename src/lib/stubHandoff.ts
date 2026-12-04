/**
 * Pay stub files handed from the Calendar's box to the claim's stub reader.
 * A File can't ride in a link, so it waits here under a number the link
 * carries; the claim page asks for that number once. Only the latest hand-off
 * is kept.
 */
let waiting: { id: number; files: File[] } | null = null;

/** Keep the files for the claim page; returns the number to send it. */
export function handStubFiles(files: File[]): number {
  const id = Date.now();
  waiting = { id, files };
  return id;
}

/** The files handed off under this number, or none. */
export function stubFilesFor(id: unknown): File[] {
  return waiting && typeof id === 'number' && waiting.id === id ? waiting.files : [];
}
