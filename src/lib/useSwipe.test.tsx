import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import { createPortal } from 'react-dom';
import { useSwipe } from './useSwipe';

// The shift popup changes day on a sideways swipe. The stub photo editor opens
// over it in its own layer (a portal), and its crop, paint and pan are finger
// drags: React passes those touches up to the popup, which took them for a day
// swipe, changed day and threw the stub away (owner, 2026-12-06: "keeps exiting
// out without saving").
function Popup({ onPrev, onNext }: { onPrev: () => void; onNext: () => void }) {
  const swipe = useSwipe(onPrev, onNext);
  return (
    <div data-testid="popup" onTouchStart={swipe.onTouchStart} onTouchEnd={swipe.onTouchEnd}>
      <p data-testid="inside">The shift</p>
      <div data-no-swipe data-testid="form"><input data-testid="field" /></div>
      {createPortal(<div data-testid="editor">Stub editor</div>, document.body)}
    </div>
  );
}

const drag = (el: Element, from: number, to: number) => {
  fireEvent.touchStart(el, { touches: [{ clientX: from, clientY: 100 }] });
  fireEvent.touchEnd(el, { changedTouches: [{ clientX: to, clientY: 100 }] });
};

describe('useSwipe', () => {
  it('a swipe on the popup itself changes day', () => {
    const onPrev = vi.fn(), onNext = vi.fn();
    const { getByTestId } = render(<Popup onPrev={onPrev} onNext={onNext} />);
    drag(getByTestId('inside'), 300, 100);
    expect(onNext).toHaveBeenCalledTimes(1);
    drag(getByTestId('inside'), 100, 300);
    expect(onPrev).toHaveBeenCalledTimes(1);
  });

  it('a finger drag in a layer opened over it (the stub editor) does not', () => {
    const onPrev = vi.fn(), onNext = vi.fn();
    const { getByTestId } = render(<Popup onPrev={onPrev} onNext={onNext} />);
    drag(getByTestId('editor'), 300, 100);
    drag(getByTestId('editor'), 100, 300);
    expect(onNext).not.toHaveBeenCalled();
    expect(onPrev).not.toHaveBeenCalled();
  });

  it('nor one that starts in a part marked to keep (a half-typed payment)', () => {
    const onPrev = vi.fn(), onNext = vi.fn();
    const { getByTestId } = render(<Popup onPrev={onPrev} onNext={onNext} />);
    drag(getByTestId('field'), 300, 100);
    expect(onNext).not.toHaveBeenCalled();
  });

  it('a short or vertical move is not a swipe', () => {
    const onPrev = vi.fn(), onNext = vi.fn();
    const { getByTestId } = render(<Popup onPrev={onPrev} onNext={onNext} />);
    drag(getByTestId('inside'), 300, 280);
    expect(onNext).not.toHaveBeenCalled();
  });
});
