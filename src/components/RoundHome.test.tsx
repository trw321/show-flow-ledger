import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import RoundHome from './RoundHome';
import type { Job } from '@/lib/store';

const job = (over: Partial<Job>): Job => ({ id: 'j', name: 'LOAD IN', client: 'EXAMPLE HALL', date: '2026-12-23', status: 'upcoming', ...over } as Job);

function setup(over: Partial<React.ComponentProps<typeof RoundHome>> = {}) {
  const onDay = vi.fn();
  const onJob = vi.fn();
  const a = job({ id: 'a', date: '2026-12-23', startTime: '06:00 PM' });
  // A bad stored date and a nameless shift sit in the ledger too.
  const jobsByDate: Record<string, Job[]> = { '2026-12-23': [a], 'Nov 5': [job({ id: 'bad', date: 'Nov 5' })], '2026-12-26': [job({ id: 'b', name: '', client: '' })] };
  render(<RoundHome today={new Date(2026, 11, 21)} jobsByDate={jobsByDate} colourOf={() => 'rgb(1, 2, 3)'} toneOf={() => 'upcoming'}
    monthPaid={400} monthTotal={965} upNext={{ job: a, days: ['2026-12-23'], pay: 0 }} onDay={onDay} onJob={onJob}
    shownMonth={new Date(2026, 11, 21)} onMonth={() => {}} {...over} />);
  return { onDay, onJob };
}

describe('RoundHome', () => {
  it('shows today big, the week as seven days and the month as a dot a day', () => {
    setup();
    expect(screen.getByTestId('round-today').textContent).toBe('21');
    expect(screen.getAllByTestId('round-week-day')).toHaveLength(7);
    expect(screen.getByTestId('round-dots').children).toHaveLength(31);
    expect(screen.getByText('2 calls this week 🦵')).toBeTruthy();
  });

  it('folds the week open to the month, and a tapped day opens it', () => {
    const { onDay } = setup();
    fireEvent.click(screen.getByTestId('round-fold'));
    const days = screen.getAllByTestId('round-month-day');
    expect(days).toHaveLength(31);
    fireEvent.click(days[22]);
    expect(onDay).toHaveBeenCalledWith('2026-12-23');
  });

  it('the ticket shows the call time when there is no pay yet, and opens the shift', () => {
    const { onJob } = setup();
    expect(screen.getByText('📞 06:00 PM')).toBeTruthy();
    fireEvent.click(screen.getByTestId('round-ticket').querySelector('button')!);
    fireEvent.click(screen.getByText('Open this shift'));
    expect(onJob).toHaveBeenCalled();
  });

  it('shows the money in the ring', () => {
    setup();
    expect(screen.getByTestId('round-ring').getAttribute('aria-label')).toBe('December: $400 in, $565 to come');
  });
});
