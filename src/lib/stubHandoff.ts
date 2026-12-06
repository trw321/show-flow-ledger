/**
 * Pay stub files handed from the Calendar's box to the claim's stub reader.
 * A File can't ride in a link, so it waits here under a number the link
 * carries; the claim page asks for that number once. Only the latest hand-off
 * is kept.
 */
let waiting: { id: number; files: File[] } | null = null;
let waitingText: { id: number; text: string } | null = null;

/** A pay stub pasted as text in the Calendar's box, for the claim's stub reader. */
export function handStubText(text: string): number {
  const id = Date.now();
  waitingText = { id, text };
  return id;
}

/** The text handed off under this number, or ''. */
export function stubTextFor(id: unknown): string {
  return waitingText && typeof id === 'number' && waitingText.id === id ? waitingText.text : '';
}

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
