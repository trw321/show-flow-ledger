import { useRef, useState } from 'react';
import { Camera, Receipt, Sparkles } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * The Calendar's one way in: paste or type anything (an offer, hours worked,
 * a plan), or give it a photo or PDF, and the reader sorts out which it is.
 * The old catch-all, back in place of the Load-in / Timecode / Cue buttons.
 * Entering by hand stays a small line under it.
 */
export default function CatchAllBox({ aiOff, onRead, onPhoto, onStub, onByHand }: {
  /** AI is off in Settings: nothing can read a paste, so only by hand. */
  aiOff?: boolean;
  onRead: (text: string) => void;
  onPhoto: (file: File) => void;
  /**
   * Pay stubs, straight to the stub reader the box sends pay to anyway
   * (owner, 2026-12-04: "add a pay stub function to the catch all text box"),
   * without the reader first guessing what the photo is.
   */
  onStub?: (files: File[]) => void;
  onByHand: (what: 'shift' | 'hours' | 'plan') => void;
}) {
  const [text, setText] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const stubRef = useRef<HTMLInputElement>(null);
  const read = () => {
    const t = text.trim();
    if (!t) return;
    onRead(t);
    setText('');
  };

  return (
    <div className="w-full" data-testid="catch-all">
      {!aiOff && (
        <div
          className={cn(
            'rounded-2xl border-2 border-dashed border-[hsl(var(--sc-head)/0.45)] bg-[hsl(var(--sc-head)/0.05)] p-2 transition-colors',
            'focus-within:border-[hsl(var(--sc-head)/0.8)] focus-within:bg-[hsl(var(--sc-head)/0.08)]',
          )}
        >
          <textarea
            value={text}
            onChange={e => setText(e.target.value)}
            onPaste={e => {
              // A screenshot pasted straight in is read like a photo.
              const file = [...e.clipboardData.files].find(f => f.type.startsWith('image/'));
              if (file) { e.preventDefault(); onPhoto(file); }
            }}
            rows={text.includes('\n') ? 4 : 2}
            placeholder="Paste anything: an offer, your hours, a plan… or upload a screenshot or a pay stub"
            aria-label="Paste an offer, hours or a plan"
            className="block w-full resize-none bg-transparent px-2 py-1.5 text-base leading-relaxed md:text-[13px] text-foreground placeholder:text-muted-foreground/70 focus:outline-none"
            data-testid="catch-all-text"
          />
          <div className="flex items-center justify-end gap-2 px-1 pt-1">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold text-muted-foreground hover:text-foreground"
              aria-label="Read a photo or PDF"
              data-testid="catch-all-photo"
            >
              <Camera size={14} aria-hidden /> Photo
            </button>
            {onStub && (
              <button
                type="button"
                onClick={() => stubRef.current?.click()}
                className="flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold text-muted-foreground hover:text-foreground"
                aria-label="Add a pay stub"
                data-testid="catch-all-stub"
              >
                <Receipt size={14} aria-hidden /> Pay stub
              </button>
            )}
            <button
              type="button"
              onClick={read}
              disabled={!text.trim()}
              className="flex items-center gap-1 rounded-full bg-[hsl(var(--sc-head))] px-3 py-1 text-[11px] font-bold text-[hsl(var(--sc-on-head))] disabled:opacity-30"
              data-testid="catch-all-read"
            >
              <Sparkles size={13} aria-hidden /> Read it
            </button>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*,application/pdf"
            className="hidden"
            onChange={e => {
              const file = e.target.files?.[0];
              if (file) onPhoto(file);
              e.target.value = '';
            }}
          />
          <input
            ref={stubRef}
            type="file"
            accept="image/*,application/pdf"
            multiple
            className="hidden"
            data-testid="catch-all-stub-input"
            onChange={e => {
              const files = [...(e.target.files ?? [])];
              if (files.length > 0) onStub?.(files);
              e.target.value = '';
            }}
          />
        </div>
      )}
      <p className="mt-1.5 px-1 text-[11px] text-muted-foreground" data-testid="catch-all-by-hand">
        {aiOff ? 'Add by hand: ' : 'or by hand: '}
        <button type="button" className="underline-offset-2 hover:underline" onClick={() => onByHand('shift')}>shift</button>
        {' · '}
        <button type="button" className="underline-offset-2 hover:underline" onClick={() => onByHand('hours')}>hours</button>
        {' · '}
        <button type="button" className="underline-offset-2 hover:underline" onClick={() => onByHand('plan')}>plan</button>
      </p>
    </div>
  );
}
