import { cn } from '@/lib/utils';
import {
  BODY_FONTS, CELLS, DEFAULT_LOOK, HEAD_FONTS, LOOK_COLOURS, contrast,
  type CustomLook, type LookCell, type LookColour,
} from '@/lib/customLook';

const pill = (on: boolean) => cn('min-h-[44px] rounded-full px-4 text-[13px] font-bold', on ? 'bg-[hsl(var(--sc-head))] text-[hsl(var(--sc-on-head))]' : 'bg-secondary text-muted-foreground');
const HEAD = 'mb-1.5 mt-4 text-xs font-bold';

/** The colour drawn by us, with the phone's own picker laid over it unseen: browsers draw theirs differently, or as text. */
function Swatch({ value, onPick, testid, label }: { value: string; onPick: (hex: string) => void; testid: string; label?: string }) {
  return (
    <span className="relative h-10 w-12 shrink-0 rounded-[14px] border-2 border-foreground/30 focus-within:ring-2 focus-within:ring-ring" style={{ background: value }}>
      <input type="color" value={value} aria-label={label} data-testid={testid} onChange={e => onPick(e.target.value)}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
    </span>
  );
}

/** The colours, fonts, corners and glow of "My look", changing the app as you pick (owner, 2026-12-22). */
export default function LookEditor({ look, onChange }: { look: CustomLook; onChange: (look: CustomLook) => void }) {
  const dim = (['text', 'hours', 'upcoming', 'pending', 'overdue', 'paid'] as LookColour[]).some(k => contrast(look.colors[k], look.colors.card) < 4.5);
  return (
    <div className="mt-3 rounded-3xl bg-card p-4" data-testid="look-editor">
      <p className="mb-1.5 text-xs font-bold">Colors</p>
      <div className="grid grid-cols-2 gap-x-3">
        {(Object.keys(LOOK_COLOURS) as LookColour[]).map(k => (
          <label key={k} className="flex min-h-[48px] items-center gap-2.5 text-[13px]">
            <Swatch value={look.colors[k]} testid={`look-${k}`} onPick={c => onChange({ ...look, colors: { ...look.colors, [k]: c } })} />
            {LOOK_COLOURS[k]}
          </label>
        ))}
      </div>
      {dim && <p className="mt-1 text-[12px] text-muted-foreground" data-testid="look-dim">Writing in a color too close to the cards is lightened a little so you can read it.</p>}

      <p className={HEAD}>Plan lines</p>
      <div className="flex flex-wrap gap-2">
        {look.plan.map((c, i) => (
          <Swatch key={i} value={c} label={`Plan color ${i + 1}`} testid={`look-plan-${i}`} onPick={v => onChange({ ...look, plan: look.plan.map((p, j) => (j === i ? v : p)) })} />
        ))}
      </div>

      <p className={HEAD}>Calendar</p>
      <div className="flex flex-wrap gap-1.5">
        {(Object.keys(CELLS) as LookCell[]).map(c => (
          <button key={c} type="button" aria-pressed={look.cell === c} onClick={() => onChange({ ...look, cell: c })} className={pill(look.cell === c)} data-testid={`look-cell-${c}`}>{CELLS[c]}</button>
        ))}
      </div>
      <label className="mt-2 flex min-h-[44px] items-center gap-3 text-[13px]"><span className="w-20 shrink-0">Corners</span>
        <input type="range" min={0} max={26} value={look.r} onChange={e => onChange({ ...look, r: Number(e.target.value) })} className="h-11 min-w-0 flex-1 accent-[hsl(var(--primary))]" data-testid="look-r" /></label>
      <label className="flex min-h-[44px] items-center gap-3 text-[13px]"><span className="w-20 shrink-0">Glow</span>
        <input type="range" min={0} max={20} value={look.glow} onChange={e => onChange({ ...look, glow: Number(e.target.value) })} className="h-11 min-w-0 flex-1 accent-[hsl(var(--primary))]" data-testid="look-glow" /></label>

      {([['fh', 'Headings and numbers', HEAD_FONTS], ['fp', 'Everything else', BODY_FONTS]] as const).map(([key, label, fonts]) => (
        <label key={key} className="mt-2 block text-xs font-bold">{label}
          <select value={look[key]} onChange={e => onChange({ ...look, [key]: e.target.value })} data-testid={`look-${key}`}
            className="mt-1 block h-11 w-full rounded-2xl bg-secondary px-3 text-base font-normal text-foreground">
            {fonts.map(f => <option key={f} value={f}>{f}</option>)}
          </select>
        </label>
      ))}
      <button type="button" onClick={() => onChange(DEFAULT_LOOK)} className="mt-3 min-h-[44px] text-[13px] text-muted-foreground underline-offset-2 hover:underline" data-testid="look-reset">Back to my first picks</button>
    </div>
  );
}
