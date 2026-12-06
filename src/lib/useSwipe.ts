import { useRef } from 'react';

// Generic horizontal swipe detector — swiping left (finger moves right-to-left)
// fires onNext, swiping right fires onPrev. 40px threshold avoids firing on
// an ordinary scroll/tap.
//
// Only a swipe on the thing itself counts. React passes touches up from a
// layer opened over it (a portal: the stub photo editor, whose crop, paint and
// pan are finger drags), and from parts marked data-no-swipe (a half-typed
// payment); taken as a swipe, they changed day and lost the work (owner,
// 2026-12-06: the stub "keeps exiting out without saving").
export function useSwipe(onPrev: () => void, onNext: () => void) {
  const touchStartX = useRef<number | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    const from = e.target as Element | null;
    const own = !!from && e.currentTarget.contains(from) && !from.closest?.('[data-no-swipe]');
    touchStartX.current = own ? e.touches[0].clientX : null;
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null) return;
    const diff = touchStartX.current - e.changedTouches[0].clientX;
    if (Math.abs(diff) > 40) { if (diff > 0) onNext(); else onPrev(); }
    touchStartX.current = null;
  };
  return { onTouchStart, onTouchEnd };
}
