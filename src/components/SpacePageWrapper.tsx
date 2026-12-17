import VortexCanvas from '@/components/VortexCanvas';
import PreampLamp from '@/components/PreampLamp';
import { cn } from '@/lib/utils';

interface Props {
  // Omit when the page renders its own header (e.g. Settings' bespoke <h1>,
  // Income's PageHeader) — the wrapper then contributes only the background.
  title?: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  starCount?: number;
  /** On a phone, run to the screen's edges: no blue strip down either side. */
  bleed?: boolean;
}

export default function SpacePageWrapper({ title, description, action, children, starCount, bleed }: Props) {
  return (
    // No box: every page runs edge to edge under the header, as the
    // Calendar always did, so the page and the header read as one surface.
    <div className="relative -mx-4 min-h-screen overflow-hidden bg-[hsl(var(--sc-page))] md:-mx-8">
      <div className="absolute inset-0">
        <VortexCanvas phase="idle" className="w-full h-full" starCount={starCount} />
      </div>
      <div className="absolute inset-0 haze-fog" />
      <div className={cn('relative z-10 px-4 pb-6 pt-[calc(4.25rem+env(safe-area-inset-top))] md:px-8 md:pt-5', bleed && 'px-3')}>
        {/* Header row always renders so the lamp has reserved space even on
            pages that supply their own <h1> (Income, Settings). */}
        <div className={cn('flex items-start justify-between gap-3', title ? 'mb-4 md:mb-6' : 'mb-2')}>
          <div className="min-w-0 flex-1">
            {typeof title === 'string'
              ? <h1 className="neon-title text-lg font-display tracking-wide leading-none">{title}</h1>
              : title}
            {description && <p className="text-[11px] text-muted-foreground font-body mt-0.5">{description}</p>}
            {action && <div className="mt-2 flex flex-wrap gap-2">{action}</div>}
          </div>
          {/* On a phone the lamp is in the top header instead. */}
          <div className="hidden md:block"><PreampLamp on="wide" /></div>
        </div>
        {children}
      </div>
    </div>
  );
}
