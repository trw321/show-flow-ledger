import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

/** The big square buttons under the box: twice the old icons (owner, 2026-12-22). */
const BIG = 'flex h-20 min-w-0 items-center justify-center rounded-3xl bg-[hsl(var(--sc-head)/0.10)] text-[38px] leading-none transition-transform active:scale-95 aria-pressed:bg-[hsl(var(--sc-head)/0.28)]';

/** There is no typewriter emoji, so this one is drawn, in emoji colours. */
function Typewriter() {
  return (
    <svg viewBox="0 0 40 40" className="h-11 w-11" aria-hidden="true">
      <path d="M11 3h18v15H11z" fill="#fffdf5" />
      <path d="M14 7.5h12M14 11.5h8" stroke="#9aa3b5" strokeWidth="1.6" strokeLinecap="round" />
      <rect x="4" y="14" width="32" height="5" rx="2.5" fill="#3b4054" />
      <circle cx="4.5" cy="16.5" r="2.5" fill="#ff7a59" /><circle cx="35.5" cy="16.5" r="2.5" fill="#ff7a59" />
      <path d="M8 18h24l4 15a3 3 0 0 1-3 4H7a3 3 0 0 1-3-4z" fill="#2fb7a3" />
      <path d="M10 21h20l2.2 10H7.8z" fill="#1d7f77" />
      {[12, 17.3, 22.7, 28].map(x => <circle key={x} cx={x} cy="24" r="1.6" fill="#fffdf5" />)}
      {[11, 17, 23, 29].map(x => <circle key={x} cx={x} cy="28.2" r="1.6" fill="#fffdf5" />)}
      <rect x="13" y="32.4" width="14" height="2.4" rx="1.2" fill="#fffdf5" />
    </svg>
  );
}

/**
 * The Calendar's one way in: paste or type anything (an offer, hours worked,
 * a plan), or give it a photo or PDF, and the reader sorts out which it is.
 * The old catch-all, back in place of the Load-in / Timecode / Cue buttons.
 * Entering by hand is on the calendar's days; only with AI off, when there is
 * no box, do its links show here (owner, 2026-12-16).
 */
export default function CatchAllBox({ aiOff, onRead, onPhoto, onStub, onByHand, excelOpen, onExcel }: {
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
  /** The Excel download shares the button row; its picks open underneath. */
  excelOpen: boolean;
  onExcel: () => void;
}) {
  const [text, setText] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  // Talking instead of typing (owner, 2026-12-08): the browser's own speech
  // to text where it has one, else the keyboard's mic.
  const [listening, setListening] = useState(false);
  type Rec = { lang: string; interimResults: boolean; continuous: boolean; start: () => void; stop: () => void; abort: () => void;
      onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null; onend: (() => void) | null; onerror: ((e: { error?: string }) => void) | null };
  const recRef = useRef<Rec | null>(null);
  // Leaving the page turns the mic off too.
  useEffect(() => () => recRef.current?.abort(), []);
  const talk = () => {
    // A second tap stops it, keeping what was heard (owner, 2026-12-22).
    if (recRef.current) {
      const rec = recRef.current;
      recRef.current = null;
      setListening(false);
      rec.stop();
      return;
    }
    const w = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec };
    const Speech = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Speech) {
      textRef.current?.focus();
      toast.info('Tap the 🎙️ on your keyboard to talk');
      return;
    }
    const rec = new Speech();
    rec.lang = navigator.language || 'en-US';
    // The words show as they're said, so stopping early loses none of them.
    rec.interimResults = true;
    rec.continuous = false;
    const before = text;
    rec.onresult = e => {
      const said = Array.from(e.results).map(r => r[0].transcript.trim()).join(' ').trim();
      if (said) setText(before ? `${before} ${said}` : said);
    };
    // Only while it's still the one running: a new recording may have started since.
    const done = () => { if (recRef.current === rec) { recRef.current = null; setListening(false); } };
    rec.onend = done;
    rec.onerror = e => {
      const mine = recRef.current === rec;
      done();
      if (mine && e?.error !== 'aborted') toast.error("Couldn't hear that. Try again, or use the keyboard's mic.");
    };
    recRef.current = rec;
    setListening(true);
    try { rec.start(); } catch { done(); textRef.current?.focus(); }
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
        // The writing, and ✨ to read once there is something to read.
        <div
          className="flex items-end gap-1 rounded-[26px] bg-[hsl(var(--sc-head)/0.10)] p-1 pl-3 transition-colors focus-within:bg-[hsl(var(--sc-head)/0.16)]"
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
            rows={text.includes('\n') || text.length > 60 ? 4 : 1}
            placeholder="Feed me job offers, hours, pay and plans"
            aria-label="Feed me job offers, hours, pay and plans"
            className="block min-w-0 flex-1 resize-none bg-transparent py-2.5 text-base leading-snug text-foreground placeholder:text-muted-foreground/80 placeholder:text-[13px] scrollbar-none focus:outline-none md:text-[13px]"
            data-testid="catch-all-text"
          />
          {text.trim() && (
            <button
              type="button"
              onClick={read}
              aria-label="Read it"
              className="flex h-11 shrink-0 items-center gap-1 rounded-full bg-[hsl(var(--sc-head))] px-4 text-sm font-bold text-[hsl(var(--sc-on-head))] transition-transform active:scale-95"
              data-testid="catch-all-read"
            >
              ✨ Read
            </button>
          )}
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
      {/* 🎙️ 📎 typewriter and Excel on one line. The typewriter opens the keyboard. */}
      <div className={cn('grid gap-2', aiOff ? 'grid-cols-2' : 'mt-2 grid-cols-[repeat(3,minmax(0,1fr))_minmax(92px,1.2fr)]')} data-testid="catch-all-buttons">
        {!aiOff && <>
          <button type="button" onClick={talk} aria-pressed={listening} aria-label={listening ? 'Stop listening' : 'Talk instead of typing'}
            className={cn(BIG, listening && 'animate-pulse ring-2 ring-destructive')} data-testid="catch-all-voice">{listening ? '⏹️' : '🎙️'}</button>
          <button type="button" onClick={() => fileRef.current?.click()} aria-label="Upload a screenshot, photo, PDF or pay stub"
            className={BIG} data-testid="catch-all-photo">📎</button>
          <button type="button" onClick={() => textRef.current?.focus()} aria-label="Type it in"
            className={BIG} data-testid="catch-all-type"><Typewriter /></button>
        </>}
        <button type="button" onClick={onExcel} aria-expanded={excelOpen} aria-label="Export to Excel" data-testid="ledger-export-open"
          className="hot-pink flex h-20 min-w-0 flex-col items-center justify-center gap-1 rounded-3xl text-sm font-bold transition-transform active:scale-95">
          <span aria-hidden className="text-[30px] leading-none">📊</span> Excel
        </button>
      </div>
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
