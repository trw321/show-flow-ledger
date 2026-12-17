import { useRef, useState } from 'react';
import { Camera, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

/**
 * The Calendar's one way in: paste or type anything (an offer, hours worked,
 * a plan), or give it a photo or PDF, and the reader sorts out which it is.
 * The old catch-all, back in place of the Load-in / Timecode / Cue buttons.
 * Entering by hand is on the calendar's days; only with AI off, when there is
 * no box, do its links show here (owner, 2026-12-16).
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
  const textRef = useRef<HTMLTextAreaElement>(null);
  // Talking instead of typing (owner, 2026-12-08): the browser's own speech
  // to text where it has one, else the keyboard's mic.
  const [listening, setListening] = useState(false);
  const talk = () => {
    type Rec = { lang: string; interimResults: boolean; continuous: boolean; start: () => void; stop: () => void;
      onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null; onend: (() => void) | null; onerror: (() => void) | null };
    const w = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec };
    const Speech = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Speech) {
      textRef.current?.focus();
      toast.info('Tap the 🎙️ on your keyboard to talk');
      return;
    }
    if (listening) return;
    const rec = new Speech();
    rec.lang = navigator.language || 'en-US';
    rec.interimResults = false;
    rec.continuous = false;
    const before = text;
    rec.onresult = e => {
      const said = Array.from(e.results).filter(r => r.isFinal).map(r => r[0].transcript).join(' ').trim();
      if (said) setText(before ? `${before} ${said}` : said);
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => { setListening(false); toast.error("Couldn't hear that. Try again, or use the keyboard's mic."); };
    setListening(true);
    try { rec.start(); } catch { setListening(false); textRef.current?.focus(); }
  };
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
            ref={textRef}
            value={text}
            onChange={e => setText(e.target.value)}
            onPaste={e => {
              // A screenshot pasted straight in is read like a photo.
              const file = [...e.clipboardData.files].find(f => f.type.startsWith('image/'));
              if (file) { e.preventDefault(); onPhoto(file); }
            }}
            rows={text.includes('\n') ? 4 : 2}
            placeholder="Feed me job offers, hours, and pay here"
            aria-label="Feed me job offers, hours, and pay here"
            className="block w-full resize-none bg-transparent px-2 py-1.5 text-base leading-relaxed md:text-[13px] text-foreground placeholder:text-muted-foreground/70 focus:outline-none"
            data-testid="catch-all-text"
          />
          <div className="flex items-center justify-end gap-2 px-1 pt-1">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex items-center gap-1 min-h-[44px] rounded-full px-3 text-sm font-semibold text-muted-foreground hover:text-foreground"
              aria-label="Upload a screenshot, photo, PDF or pay stub"
              data-testid="catch-all-photo"
            >
              <Camera size={14} aria-hidden /> Upload
            </button>
            <button
              type="button"
              onClick={talk}
              aria-pressed={listening}
              aria-label={listening ? 'Listening' : 'Talk instead of typing'}
              className={cn('rounded-full px-2 py-0.5 text-lg leading-none transition-transform active:scale-90', listening && 'animate-pulse')}
              data-testid="catch-all-voice"
            >
              🎙️
            </button>
            <button
              type="button"
              onClick={read}
              disabled={!text.trim()}
              className="flex items-center gap-1 rounded-full bg-[hsl(var(--sc-head))] min-h-[44px] px-4 text-sm font-bold text-[hsl(var(--sc-on-head))] disabled:opacity-30"
              data-testid="catch-all-read"
            >
              <Sparkles size={13} aria-hidden /> Read it
            </button>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*,application/pdf"
            multiple
            className="hidden"
            data-testid="catch-all-file"
            onChange={e => {
              // One: the reader works out what it is (a pay stub goes to the
              // stub reader, to check and tie to its shift). Several at once
              // are pay stubs.
              const files = [...(e.target.files ?? [])];
              if (files.length === 1) onPhoto(files[0]);
              else if (files.length > 1) { if (onStub) onStub(files); else onPhoto(files[0]); }
              e.target.value = '';
            }}
          />
        </div>
      )}
      {aiOff && <p className="mt-1.5 px-1 text-[11px] text-muted-foreground" data-testid="catch-all-by-hand">
        {'Add by hand: '}
        <button type="button" className="underline-offset-2 hover:underline" onClick={() => onByHand('shift')}>shift</button>
        {' · '}
        <button type="button" className="underline-offset-2 hover:underline" onClick={() => onByHand('hours')}>hours</button>
        {' · '}
        <button type="button" className="underline-offset-2 hover:underline" onClick={() => onByHand('plan')}>plan</button>
      </p>}
    </div>
  );
}
