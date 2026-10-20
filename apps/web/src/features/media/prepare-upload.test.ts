import { MAX_CLIENT_VIDEO_BYTES, MAX_SERVER_UPLOAD_BYTES } from '@voxscribe/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type * as extractModule from './extract-audio';
import { AudioExtractionError, extractAudio } from './extract-audio';
import { FileTooLargeError, prepareUpload } from './prepare-upload';

// ffmpeg.wasm doesn't run in jsdom: the extraction itself is replaced, the decisions are real.
vi.mock('./extract-audio', async (importOriginal) => {
  const original = await importOriginal<typeof extractModule>();
  return { ...original, extractAudio: vi.fn() };
});

const extractMock = vi.mocked(extractAudio);
const extracted = new File(['mp3'], 'audio.mp3', { type: 'audio/mpeg' });

function fakeFile(name: string, type: string, size = 1000): File {
  const file = new File([], name, { type });
  Object.defineProperty(file, 'size', { value: size });
  return file;
}

const mp3 = fakeFile('talk.mp3', 'audio/mpeg');
const mp4 = fakeFile('talk.mp4', 'video/mp4');

beforeEach(() => {
  extractMock.mockReset();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('prepareUpload', () => {
  it('uploads small audio as is', async () => {
    await expect(prepareUpload(mp3, { canExtractInBrowser: true })).resolves.toEqual({
      file: mp3,
      extractedInBrowser: false,
    });
    expect(extractMock).not.toHaveBeenCalled();
  });

  it('extracts a video in the browser and reports progress', async () => {
    extractMock.mockImplementation((_file, options) => {
      options?.onProgress?.(0.5);
      return Promise.resolve(extracted);
    });
    const onExtractProgress = vi.fn();

    const prepared = await prepareUpload(mp4, { canExtractInBrowser: true, onExtractProgress });

    expect(prepared).toEqual({ file: extracted, extractedInBrowser: true });
    expect(onExtractProgress.mock.calls).toEqual([[0], [0.5]]);
  });

  it('falls back to uploading the original when extraction fails', async () => {
    extractMock.mockRejectedValue(new AudioExtractionError('unsupported codec'));

    await expect(prepareUpload(mp4, { canExtractInBrowser: true })).resolves.toEqual({
      file: mp4,
      extractedInBrowser: false,
    });
  });

  it('gives up when extraction fails and the server cannot take the original', async () => {
    extractMock.mockRejectedValue(new AudioExtractionError('out of memory'));
    const big = fakeFile('talk.mp4', 'video/mp4', MAX_SERVER_UPLOAD_BYTES + 1);

    const error = await prepareUpload(big, { canExtractInBrowser: true }).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(FileTooLargeError);
    // Only the server is left, so its limit is the one to show.
    expect(error).toMatchObject({ maxBytes: MAX_SERVER_UPLOAD_BYTES });
  });

  it('rethrows an abort instead of falling back', async () => {
    const controller = new AbortController();
    extractMock.mockImplementation(() => {
      controller.abort();
      return Promise.reject(controller.signal.reason as Error);
    });

    await expect(
      prepareUpload(mp4, { canExtractInBrowser: true, signal: controller.signal }),
    ).rejects.toBe(controller.signal.reason);
  });

  it('uploads the original when the browser cannot extract', async () => {
    await expect(prepareUpload(mp4, { canExtractInBrowser: false })).resolves.toEqual({
      file: mp4,
      extractedInBrowser: false,
    });
    expect(extractMock).not.toHaveBeenCalled();
  });

  it.each([
    ['without browser extraction', false, MAX_SERVER_UPLOAD_BYTES],
    ['with browser extraction', true, MAX_CLIENT_VIDEO_BYTES],
  ])('refuses a file nobody can take %s and names that limit', async (_, canExtract, limit) => {
    const huge = fakeFile('talk.mp4', 'video/mp4', limit + 1);

    const error = await prepareUpload(huge, { canExtractInBrowser: canExtract }).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(FileTooLargeError);
    expect(error).toMatchObject({ maxBytes: limit });
    expect(extractMock).not.toHaveBeenCalled();
  });
});
