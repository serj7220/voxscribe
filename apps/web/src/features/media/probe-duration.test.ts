import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { probeDuration, readDuration } from './probe-duration';

/** A real jsdom <video>; jsdom never loads media, so the test plays the browser's part. */
function fakeMedia() {
  const media = document.createElement('video');
  const answer = (type: 'loadedmetadata' | 'error', duration?: number) => {
    if (duration !== undefined) {
      Object.defineProperty(media, 'duration', { value: duration, configurable: true });
    }
    media.dispatchEvent(new Event(type));
  };
  return { media, answer };
}

const file = () => new File(['fake'], 'talk.mp4', { type: 'video/mp4' });

// jsdom's URL has no object URLs, so they are defined for the test and removed again.
const createObjectURL = vi.fn(() => 'blob:fake');
const revokeObjectURL = vi.fn();
const originals = {
  createObjectURL: Object.getOwnPropertyDescriptor(URL, 'createObjectURL'),
  revokeObjectURL: Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL'),
};

function restore(name: keyof typeof originals) {
  const original = originals[name];
  if (original) {
    Object.defineProperty(URL, name, original);
  } else {
    Reflect.deleteProperty(URL, name);
  }
}

beforeEach(() => {
  createObjectURL.mockClear();
  revokeObjectURL.mockClear();
  Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true });
  Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectURL, configurable: true });
});

afterEach(() => {
  restore('createObjectURL');
  restore('revokeObjectURL');
  vi.useRealTimers();
});

describe('readDuration', () => {
  it('reads the duration from the metadata and lets go of the file', async () => {
    const { media, answer } = fakeMedia();

    const probe = readDuration(file(), { createMedia: () => media });
    expect(media.preload).toBe('metadata');
    expect(media.getAttribute('src')).toBe('blob:fake');
    answer('loadedmetadata', 3725.4);

    await expect(probe).resolves.toBe(3725.4);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:fake');
    expect(media.hasAttribute('src')).toBe(false);
  });

  it.each([
    ['an unknown duration (MediaRecorder WebM)', Infinity],
    ['no duration', Number.NaN],
    ['a zero duration', 0],
  ])('gives no answer for %s', async (_, duration) => {
    const { media, answer } = fakeMedia();

    const probe = readDuration(file(), { createMedia: () => media });
    answer('loadedmetadata', duration);

    await expect(probe).resolves.toBeUndefined();
  });

  it('gives no answer when the browser cannot read the file', async () => {
    const { media, answer } = fakeMedia();

    const probe = readDuration(file(), { createMedia: () => media });
    answer('error');

    await expect(probe).resolves.toBeUndefined();
    expect(revokeObjectURL).toHaveBeenCalledOnce();
  });

  it('gives up after the timeout', async () => {
    vi.useFakeTimers();
    const { media } = fakeMedia();

    const probe = readDuration(file(), { createMedia: () => media, timeoutMs: 100 });
    vi.advanceTimersByTime(100);

    await expect(probe).resolves.toBeUndefined();
    expect(revokeObjectURL).toHaveBeenCalledOnce();
  });

  it('ignores events after it has answered', async () => {
    const { media, answer } = fakeMedia();

    const probe = readDuration(file(), { createMedia: () => media });
    answer('loadedmetadata', 60);
    answer('error');

    await expect(probe).resolves.toBe(60);
    expect(revokeObjectURL).toHaveBeenCalledOnce();
  });
});

describe('probeDuration', () => {
  it('probes each file once', () => {
    vi.useFakeTimers();
    const first = file();

    const probe = probeDuration(first);

    expect(probeDuration(first)).toBe(probe);
    expect(probeDuration(file())).not.toBe(probe);
    expect(createObjectURL).toHaveBeenCalledTimes(2);
  });
});
