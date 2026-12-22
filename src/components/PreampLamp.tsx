import { useSyncExternalStore } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import BreathingLamp from '@/components/BreathingLamp';
import { requestPreampOpen, usePreampCount } from '@/lib/preamp';

/**
 * The filament lamp, and the way to the to-dos. It breathes as usual while
 * there's nothing to do; with to-dos waiting it runs red hot and flickers,
 * and tapping it opens Preamp on the calendar.
 */
export default function PreampLamp({ size, on }: {
  size?: number;
  /**
   * Which screens this one is for: the phone header's, or the sidebar's on a
   * wider screen. Every page had both, one hidden by CSS, and the hidden
   * one kept breathing 20 times a second for no one to see (Dec 2026).
   */
  on: 'phone' | 'wide';
}) {
  const count = usePreampCount();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const wide = useWide();
  if ((on === 'wide') !== wide) return null;
  if (count === 0) return <span role="img" aria-label="Show Flow" className="flex h-11 w-11 items-center justify-center"><BreathingLamp size={size} /></span>;
  const open = () => (pathname === '/' ? requestPreampOpen() : navigate('/', { state: { preamp: true } }));
  return (
    <button type="button" onClick={open} data-testid="preamp-lamp"
      aria-label={`Preamp: ${count} thing${count === 1 ? '' : 's'} need${count === 1 ? 's' : ''} you`}
      className="relative flex h-11 w-11 items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-destructive">
      <BreathingLamp size={size} hot />
    </button>
  );
}

/** Tailwind's md: and up, the width the sidebar's lamp shows at. Known on the first render. */
const WIDE = '(min-width: 768px)';
function useWide(): boolean {
  return useSyncExternalStore(
    change => { const mql = window.matchMedia(WIDE); mql.addEventListener('change', change); return () => mql.removeEventListener('change', change); },
    () => window.matchMedia(WIDE).matches,
    () => false,
  );
}
