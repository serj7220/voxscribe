import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { COPY_FEEDBACK_MS, CopyButton } from './CopyButton';

/** jsdom has no Clipboard API, so the test installs one. */
function mockClipboard(writeText: (text: string) => Promise<void>) {
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
}

/**
 * Clicks and lets the clipboard promise settle. `findBy*` can't be used here: RTL's `waitFor`
 * polls with timers, and these tests fake them.
 */
async function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
  await act(() => Promise.resolve());
}

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

function buttonLabel(): string | null {
  return screen.getByRole('button').textContent;
}

describe('CopyButton', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockClipboard(() => Promise.resolve());
  });

  afterEach(() => {
    vi.useRealTimers();
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  it('reads "Copy" again a moment after copying', async () => {
    render(<CopyButton text="Hello" what="transcript" />);

    await click('Copy transcript');
    expect(buttonLabel()).toBe('Copied');

    advance(COPY_FEEDBACK_MS - 1);
    expect(buttonLabel()).toBe('Copied');

    advance(1);
    expect(screen.getByRole('button', { name: 'Copy transcript' }).textContent).toBe('Copy');
  });

  it('copies again on every click and restarts the countdown', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    mockClipboard(writeText);
    render(<CopyButton text="Hello" what="transcript" />);

    await click('Copy transcript');
    advance(COPY_FEEDBACK_MS - 500);
    await click('Copied transcript');
    advance(COPY_FEEDBACK_MS - 500);
    expect(buttonLabel()).toBe('Copied');

    advance(500);
    expect(buttonLabel()).toBe('Copy');
    expect(writeText).toHaveBeenCalledTimes(2);
  });

  it('reads "Copy" again after a failed copy too', async () => {
    mockClipboard(() => Promise.reject(new Error('Permission denied')));
    render(<CopyButton text="Hello" what="transcript" />);

    await click('Copy transcript');
    expect(buttonLabel()).toBe('Copy failed');

    advance(COPY_FEEDBACK_MS);
    expect(buttonLabel()).toBe('Copy');
  });

  it('drops the feedback as soon as it gets another text', async () => {
    const { rerender } = render(<CopyButton text="Hello" what="transcript" />);

    await click('Copy transcript');
    rerender(<CopyButton text="Another result" what="transcript" />);

    expect(buttonLabel()).toBe('Copy');
  });

  it('leaves no timer behind when it is removed', async () => {
    const { unmount } = render(<CopyButton text="Hello" what="transcript" />);

    await click('Copy transcript');
    expect(vi.getTimerCount()).toBe(1);

    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
