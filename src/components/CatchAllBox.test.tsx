import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import CatchAllBox from './CatchAllBox';

type Heard = { results: { 0: { transcript: string }; length: number; isFinal: boolean }[] };
class Mic {
  static all: Mic[] = [];
  onresult?: (e: Heard) => void; onend?: () => void; onerror?: (e: { error?: string }) => void;
  start = vi.fn(); stop = vi.fn(); abort = vi.fn();
  constructor() { Mic.all.push(this); }
  hear(text: string) { act(() => this.onresult?.({ results: [{ 0: { transcript: text }, length: 1, isFinal: false }] })); }
}
const w = window as unknown as Record<string, unknown>;
const show = () => render(<CatchAllBox onRead={() => {}} onPhoto={() => {}} onByHand={() => {}} excelOpen={false} onExcel={() => {}} />);
const mic = () => screen.getByTestId('catch-all-voice');
const box = () => screen.getByTestId('catch-all-text') as HTMLTextAreaElement;

describe('the calendar box mic', () => {
  afterEach(() => { delete w.SpeechRecognition; Mic.all = []; });

  it('stops on a second tap and keeps what was heard', () => {
    w.SpeechRecognition = Mic;
    show();
    fireEvent.click(mic());
    expect(mic()).toHaveAttribute('aria-label', 'Stop listening');
    Mic.all[0].hear('Encore Tuesday 8 am');
    fireEvent.click(mic());
    expect(Mic.all[0].stop).toHaveBeenCalledOnce();
    expect(mic()).toHaveAttribute('aria-pressed', 'false');
    expect(box().value).toBe('Encore Tuesday 8 am');
  });

  it('starts again after stopping, and the old recording ending does not turn the new one off', () => {
    w.SpeechRecognition = Mic;
    show();
    fireEvent.click(mic());
    fireEvent.click(mic());
    fireEvent.click(mic());
    expect(Mic.all).toHaveLength(2);
    act(() => Mic.all[0].onend?.());
    expect(mic()).toHaveAttribute('aria-pressed', 'true');
    act(() => Mic.all[1].onend?.());
    expect(mic()).toHaveAttribute('aria-pressed', 'false');
  });

  it('turns the mic off when you leave the page', () => {
    w.SpeechRecognition = Mic;
    const { unmount } = show();
    fireEvent.click(mic());
    unmount();
    expect(Mic.all[0].abort).toHaveBeenCalled();
  });
});
