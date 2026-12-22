import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MonthMoney, UpNext } from './HomeCards';
import type { Job } from '@/lib/store';

describe('calendar home cards', () => {
  it('shows what is paid and to come', () => {
    render(<MonthMoney month="December" basis="net" total={965} paid={400} hours={18.5} />);
    expect(screen.getByTestId('month-total').textContent).toContain('$400 paid · $565 to come');
    expect(screen.getByRole('meter').getAttribute('aria-valuenow')).toBe('41');
  });
  it('has no bar for a month with no money', () => {
    render(<MonthMoney month="May" basis="gross" total={0} paid={0} hours={0} />);
    expect(screen.queryByRole('meter')).toBeNull();
  });
  it('opens the next job, and copes with one missing its name, client and call', () => {
    const open = vi.fn();
    render(<UpNext job={{ id: 'x', date: '2026-12-26' } as Job} days={['2026-12-26']} onOpen={open} />);
    expect(screen.getByText('Your next shift')).toBeTruthy();
    fireEvent.click(screen.getByTestId('up-next'));
    expect(open).toHaveBeenCalled();
  });
});
