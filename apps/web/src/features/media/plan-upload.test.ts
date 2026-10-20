import {
  MAX_CLIENT_VIDEO_BYTES,
  MAX_SERVER_UPLOAD_BYTES,
  MAX_TRANSCRIPTION_BYTES,
} from '@voxscribe/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  maxProcessableBytes,
  planUpload,
  supportsBrowserExtraction,
  type UploadPlan,
} from './plan-upload';

/** A File that reports `size` without allocating it. */
function fakeFile(name: string, type: string, size: number): File {
  const file = new File([], name, { type });
  Object.defineProperty(file, 'size', { value: size });
  return file;
}

const MB = 1024 * 1024;
const audio = (size: number) => fakeFile('talk.mp3', 'audio/mpeg', size);
const video = (size: number) => fakeFile('talk.mp4', 'video/mp4', size);

describe('planUpload', () => {
  it.each<[string, File, boolean, UploadPlan]>([
    ['small audio', audio(MAX_TRANSCRIPTION_BYTES), true, { kind: 'upload-as-is' }],
    ['small audio, no browser extraction', audio(MB), false, { kind: 'upload-as-is' }],
    [
      'large audio',
      audio(MAX_TRANSCRIPTION_BYTES + 1),
      true,
      { kind: 'extract', fallback: 'upload-original' },
    ],
    ['a small video', video(MB), true, { kind: 'extract', fallback: 'upload-original' }],
    [
      'a video the server can still take',
      video(MAX_SERVER_UPLOAD_BYTES),
      true,
      { kind: 'extract', fallback: 'upload-original' },
    ],
    [
      'a video only the browser can take',
      video(MAX_SERVER_UPLOAD_BYTES + 1),
      true,
      { kind: 'extract', fallback: 'too-large' },
    ],
    [
      'a video over the browser limit',
      video(MAX_CLIENT_VIDEO_BYTES + 1),
      true,
      { kind: 'too-large' },
    ],
    ['a video, no browser extraction', video(MB), false, { kind: 'upload-original' }],
    [
      'a large video, no browser extraction',
      video(MAX_SERVER_UPLOAD_BYTES + 1),
      false,
      { kind: 'too-large' },
    ],
    [
      'a WebM reported as video',
      fakeFile('clip.webm', 'video/webm', MB),
      true,
      { kind: 'extract', fallback: 'upload-original' },
    ],
  ])('%s', (_, file, canExtractInBrowser, plan) => {
    expect(planUpload(file, { canExtractInBrowser })).toEqual(plan);
  });
});

describe('maxProcessableBytes', () => {
  it('is the browser limit with extraction and the server limit without', () => {
    expect(maxProcessableBytes(true)).toBe(MAX_CLIENT_VIDEO_BYTES);
    expect(maxProcessableBytes(false)).toBe(MAX_SERVER_UPLOAD_BYTES);
  });
});

describe('supportsBrowserExtraction', () => {
  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('is true with WebAssembly and Workers', () => {
    vi.stubGlobal('Worker', vi.fn());

    expect(supportsBrowserExtraction()).toBe(true);
  });

  it('is switched off by ?extraction=server in development', () => {
    vi.stubGlobal('Worker', vi.fn());
    window.history.replaceState(null, '', '/?extraction=server');

    expect(supportsBrowserExtraction()).toBe(false);
  });
});
