import { isPdf } from './pdfImage';

/**
 * Files picked or dropped in a batch (several at once, or a whole folder):
 * the PDFs and pictures in it, in name order so a folder of stubs reads in
 * its own order ("stub 2" before "stub 10"), and how many others were left out.
 */
export function readableFiles(files: File[]): { files: File[]; skipped: number } {
  const keep = files.filter(f => isPdf(f) || f.type.startsWith('image/') || /\.(jpe?g|png|heic|heif|webp)$/i.test(f.name));
  const path = (f: File) => (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
  keep.sort((a, b) => path(a).localeCompare(path(b), undefined, { numeric: true, sensitivity: 'base' }));
  return { files: keep, skipped: files.length - keep.length };
}

/** A folder can't be picked on an iPhone; on a computer it can. */
export function canPickFolder(): boolean {
  try {
    return typeof window !== 'undefined'
      && 'webkitdirectory' in HTMLInputElement.prototype
      && window.matchMedia?.('(pointer: fine)').matches === true;
  } catch {
    return false;
  }
}

type Entry = {
  isFile: boolean;
  isDirectory: boolean;
  file?: (ok: (f: File) => void, fail: (e: unknown) => void) => void;
  createReader?: () => { readEntries: (ok: (entries: Entry[]) => void, fail: (e: unknown) => void) => void };
};

/**
 * Everything dropped onto the page: files, and the files inside any folder
 * dropped (and its folders), however deep.
 */
export async function filesFromDrop(transfer: DataTransfer): Promise<File[]> {
  const items = [...(transfer.items ?? [])];
  const entries = items
    .map(i => (i.webkitGetAsEntry?.() ?? null) as unknown as Entry | null)
    .filter((e): e is Entry => !!e);
  if (entries.length === 0) return [...(transfer.files ?? [])];
  const out: File[] = [];
  const walk = async (entry: Entry): Promise<void> => {
    if (entry.isFile && entry.file) {
      const f = await new Promise<File | null>(ok => entry.file!(ok, () => ok(null)));
      if (f) out.push(f);
      return;
    }
    if (entry.isDirectory && entry.createReader) {
      const reader = entry.createReader();
      // A folder hands its contents over in pieces until it hands over none.
      for (;;) {
        const batch = await new Promise<Entry[]>(ok => reader.readEntries(ok, () => ok([])));
        if (batch.length === 0) break;
        for (const child of batch) await walk(child);
      }
    }
  };
  for (const e of entries) await walk(e);
  return out;
}
