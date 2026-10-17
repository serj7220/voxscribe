import path from 'node:path';

import { MAX_MEDIA_DURATION_SEC, MAX_TRANSCRIPTION_BYTES } from '@voxscribe/shared';
import { describe, expect, it, vi } from 'vitest';

import { HttpError } from '../lib/http-error';
import { MediaProcessingError, type MediaTools } from '../media/ffmpeg';
import { prepareAudio, type UploadedFile } from './prepare-audio';

const workDir = path.join('/tmp', 'voxscribe', 'job');
const extractedPath = path.join(workDir, 'audio.mp3');

const smallAudio: UploadedFile = {
  path: path.join(workDir, 'upload'),
  originalName: 'talk.mp3',
  mimeType: 'audio/mpeg',
  sizeBytes: 1000,
};
const video: UploadedFile = { ...smallAudio, originalName: 'talk.mp4', mimeType: 'video/mp4' };

/** Fake ffmpeg: the durations of the upload and of the extracted mp3 are set per test. */
function createTools(durations: { input: number | undefined; output?: number | undefined }) {
  const { input } = durations;
  // Not a destructuring default: an explicit `output: undefined` means "no duration".
  const output = 'output' in durations ? durations.output : 120;
  const probeDuration = vi.fn<MediaTools['probeDuration']>((file) =>
    Promise.resolve(file === extractedPath ? output : input),
  );
  const extractAudio = vi.fn<MediaTools['extractAudio']>(() => Promise.resolve());
  const getVersions = vi.fn<MediaTools['getVersions']>();
  return { mediaTools: { probeDuration, extractAudio, getVersions }, probeDuration, extractAudio };
}

describe('prepareAudio', () => {
  it('sends small audio with a known duration as is', async () => {
    const { mediaTools, extractAudio } = createTools({ input: 60 });
    const onStage = vi.fn();

    const prepared = await prepareAudio({ file: smallAudio, workDir, onStage }, { mediaTools });

    expect(prepared).toEqual({
      path: smallAudio.path,
      fileName: 'talk.mp3',
      mimeType: 'audio/mpeg',
      extracted: false,
      durationSec: 60,
    });
    expect(extractAudio).not.toHaveBeenCalled();
    expect(onStage).not.toHaveBeenCalled();
  });

  it.each([
    ['a video', video],
    [
      'audio over the transcription limit',
      { ...smallAudio, sizeBytes: MAX_TRANSCRIPTION_BYTES + 1 },
    ],
    [
      'a WebM reported as video',
      { ...smallAudio, originalName: 'clip.webm', mimeType: 'video/webm' },
    ],
  ])('extracts the audio from %s', async (_, file) => {
    const { mediaTools, extractAudio } = createTools({ input: 300, output: 300 });
    const onStage = vi.fn();

    const prepared = await prepareAudio({ file, workDir, onStage }, { mediaTools });

    expect(onStage).toHaveBeenCalledExactlyOnceWith('extracting');
    expect(extractAudio).toHaveBeenCalledWith(file.path, extractedPath, {
      maxDurationSec: MAX_MEDIA_DURATION_SEC + 2,
    });
    expect(prepared).toEqual({
      path: extractedPath,
      fileName: 'audio.mp3',
      mimeType: 'audio/mpeg',
      extracted: true,
      durationSec: 300,
    });
  });

  it('extracts small audio whose container has no duration and takes it from the output', async () => {
    const { mediaTools, extractAudio } = createTools({ input: undefined, output: 42 });

    const prepared = await prepareAudio({ file: smallAudio, workDir }, { mediaTools });

    expect(extractAudio).toHaveBeenCalledOnce();
    expect(prepared).toMatchObject({ extracted: true, durationSec: 42 });
  });

  it('rejects a recording over the limit before extracting anything', async () => {
    const { mediaTools, extractAudio } = createTools({ input: MAX_MEDIA_DURATION_SEC + 60 });

    const error = await prepareAudio({ file: video, workDir }, { mediaTools }).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(HttpError);
    expect(error).toMatchObject({ status: 413, code: 'MEDIA_TOO_LONG' });
    expect(extractAudio).not.toHaveBeenCalled();
  });

  it('accepts a recording of exactly the limit despite mp3 padding', async () => {
    const { mediaTools } = createTools({
      input: MAX_MEDIA_DURATION_SEC,
      output: MAX_MEDIA_DURATION_SEC + 0.05,
    });

    await expect(prepareAudio({ file: video, workDir }, { mediaTools })).resolves.toMatchObject({
      extracted: true,
    });
  });

  it('rejects a file that turns out too long after extraction (no or a wrong duration)', async () => {
    // The capped output is just past the limit: the input was longer than it claimed.
    const { mediaTools } = createTools({ input: undefined, output: MAX_MEDIA_DURATION_SEC + 2 });

    await expect(prepareAudio({ file: smallAudio, workDir }, { mediaTools })).rejects.toMatchObject(
      { code: 'MEDIA_TOO_LONG' },
    );
  });

  it('fails when the extracted audio has no duration', async () => {
    const { mediaTools } = createTools({ input: 60, output: undefined });

    await expect(prepareAudio({ file: video, workDir }, { mediaTools })).rejects.toThrow(
      MediaProcessingError,
    );
  });

  it('passes the abort signal to ffprobe and ffmpeg', async () => {
    const { mediaTools, probeDuration, extractAudio } = createTools({ input: 60 });
    const { signal } = new AbortController();

    await prepareAudio({ file: video, workDir, signal }, { mediaTools });

    expect(probeDuration.mock.calls.map(([, callSignal]) => callSignal)).toEqual([signal, signal]);
    expect(extractAudio.mock.calls[0]?.[2]?.signal).toBe(signal);
  });

  describe('without ffmpeg on the server', () => {
    it('sends small audio as is without a duration', async () => {
      await expect(
        prepareAudio({ file: smallAudio, workDir }, { mediaTools: undefined }),
      ).resolves.toMatchObject({ extracted: false, durationSec: undefined });
    });

    it('fails on a video', async () => {
      await expect(
        prepareAudio({ file: video, workDir }, { mediaTools: undefined }),
      ).rejects.toThrow(MediaProcessingError);
    });
  });
});
