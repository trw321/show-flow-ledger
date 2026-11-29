import { describe, it, expect } from 'vitest';
import { readableFiles } from './pickedFiles';

const file = (name: string, type = '', path?: string) => {
  const f = new File(['x'], name, { type });
  if (path) Object.defineProperty(f, 'webkitRelativePath', { value: path });
  return f;
};

describe('a batch of files', () => {
  it('keeps the PDFs and pictures, in name order', () => {
    const { files, skipped } = readableFiles([
      file('stub 10.pdf', 'application/pdf'),
      file('notes.txt', 'text/plain'),
      file('stub 2.PDF'),
      file('photo.jpg', 'image/jpeg'),
      file('.DS_Store'),
      file('IMG_0001.HEIC'),
    ]);
    expect(files.map(f => f.name)).toEqual(['IMG_0001.HEIC', 'photo.jpg', 'stub 2.PDF', 'stub 10.pdf']);
    expect(skipped).toBe(2);
  });

  it('orders a folder by its path', () => {
    const { files } = readableFiles([
      file('a.pdf', 'application/pdf', 'stubs/october/a.pdf'),
      file('b.pdf', 'application/pdf', 'stubs/august/b.pdf'),
    ]);
    expect(files.map(f => f.name)).toEqual(['b.pdf', 'a.pdf']);
  });

  it('has nothing to read in an empty pick', () => {
    expect(readableFiles([])).toEqual({ files: [], skipped: 0 });
  });
});
