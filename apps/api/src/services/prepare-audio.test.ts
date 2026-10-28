import path from 'node:path';

import { MAX_MEDIA_DURATION_SEC, MAX_TRANSCRIPTION_BYTES } from '@voxscribe/shared';
import { describe, expect, it, vi } from 'vitest';

import { HttpError } from '../lib/http-error';
import { MediaProcessingError, type MediaTools } from '../media/ffmpeg';
import { planSegmentSec, prepareAudio, type UploadedFile } from './prepare-audio';

const workDir = path.join('/tmp', 'voxscribe', 'job');
const extractedPath = path.join(workDir, 'audio.mp3');
const segmentsDir = path.join(workDir, 'segments');
const maxSegmentSec = 600;

const smallAudio: UploadedFile = {
  path: path.join(workDir, 'upload'),
  originalName: 'talk.mp3',
  mimeType: 'audio/mpeg',
  sizeBytes: 1000,
};
const video: UploadedFile = { ...smallAudio, originalName: 'talk.mp4', mimeType: 'video/mp4' };
const m4a: UploadedFile = { ...smallAudio, originalName: 'talk.m4a', mimeType: 'audio/mp4' };

/** Fake ffmpeg: the durations of the upload and of the extracted mp3 are set per test. */
function createTools(durations: { input: number | undefined; output?: number | undefined }) {
  const { input } = durations;
  // Not a destructuring default: an explicit `output: undefined` means "no duration".
  const output = 'output' in durations ? durations.output : 120;
  const probeDuration = vi.fn<MediaTools['probeDuration']>((file) =>
    Promise.resolve(file === extractedPath ? output : input),
  );
  const extractAudio = vi.fn<MediaTools['extractAudio']>(() => Promise.resolve());
  const splitAudio = vi.fn<MediaTools['splitAudio']>((_input, outputDir) =>
    Promise.resolve([0, 1, 2].map((index) => path.join(outputDir, `segment-00${index}.mp3`))),
  );
  const getVersions = vi.fn<MediaTools['getVersions']>();
  return {
    mediaTools: { probeDuration, extractAudio, splitAudio, getVersions },
    probeDuration,
    extractAudio,
    splitAudio,
  };
}

const segmentParts = [0, 1, 2].map((index) => ({
  path: path.join(segmentsDir, `segment-00${index}.mp3`),
  fileName: `segment-00${index}.mp3`,
  mimeType: 'audio/mpeg',
}));

describe('prepareAudio', () => {
  it('sends small audio with a known duration as is', async () => {
    const { mediaTools, extractAudio, splitAudio } = createTools({ input: 60 });
    const onStage = vi.fn();

    const prepared = await prepareAudio(
      { file: smallAudio, workDir, onStage },
      { mediaTools, maxSegmentSec },
    );

    expect(prepared).toEqual({
      parts: [{ path: smallAudio.path, fileName: 'talk.mp3', mimeType: 'audio/mpeg' }],
      extracted: false,
      durationSec: 60,
    });
    expect(extractAudio).not.toHaveBeenCalled();
    expect(splitAudio).not.toHaveBeenCalled();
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

    const prepared = await prepareAudio({ file, workDir, onStage }, { mediaTools, maxSegmentSec });

    expect(onStage).toHaveBeenCalledExactlyOnceWith('extracting');
    expect(extractAudio).toHaveBeenCalledWith(file.path, extractedPath, {
      maxDurationSec: MAX_MEDIA_DURATION_SEC + 2,
    });
    expect(prepared).toEqual({
      parts: [{ path: extractedPath, fileName: 'audio.mp3', mimeType: 'audio/mpeg' }],
      extracted: true,
      durationSec: 300,
    });
  });

  it('extracts small audio whose container has no duration and takes it from the output', async () => {
    const { mediaTools, extractAudio } = createTools({ input: undefined, output: 42 });

    const prepared = await prepareAudio(
      { file: smallAudio, workDir },
      { mediaTools, maxSegmentSec },
    );

    expect(extractAudio).toHaveBeenCalledOnce();
    expect(prepared).toMatchObject({ extracted: true, durationSec: 42 });
  });

  describe('a recording longer than one segment', () => {
    it('splits a long mp3 as is, without extracting', async () => {
      const { mediaTools, extractAudio, splitAudio } = createTools({ input: 1500 });
      const { signal } = new AbortController();

      const prepared = await prepareAudio(
        { file: smallAudio, workDir, signal },
        { mediaTools, maxSegmentSec },
      );

      expect(extractAudio).not.toHaveBeenCalled();
      expect(splitAudio).toHaveBeenCalledExactlyOnceWith(smallAudio.path, segmentsDir, {
        segmentSec: 500,
        signal,
      });
      expect(prepared).toEqual({ parts: segmentParts, extracted: false, durationSec: 1500 });
    });

    it('extracts a long non-mp3 audio first, then splits the extracted mp3', async () => {
      const { mediaTools, extractAudio, splitAudio } = createTools({ input: 1500, output: 1500 });
      const onStage = vi.fn();

      const prepared = await prepareAudio(
        { file: m4a, workDir, onStage },
        { mediaTools, maxSegmentSec },
      );

      expect(onStage).toHaveBeenCalledExactlyOnceWith('extracting');
      expect(extractAudio).toHaveBeenCalledOnce();
      expect(splitAudio).toHaveBeenCalledWith(extractedPath, segmentsDir, { segmentSec: 500 });
      expect(prepared).toEqual({ parts: segmentParts, extracted: true, durationSec: 1500 });
    });

    it('keeps a short non-mp3 audio as is', async () => {
      const { mediaTools, extractAudio } = createTools({ input: maxSegmentSec });

      const prepared = await prepareAudio({ file: m4a, workDir }, { mediaTools, maxSegmentSec });

      expect(extractAudio).not.toHaveBeenCalled();
      expect(prepared.parts).toEqual([
        { path: m4a.path, fileName: 'talk.m4a', mimeType: 'audio/mp4' },
      ]);
    });

    it('splits the audio extracted from a long video', async () => {
      const { mediaTools, splitAudio } = createTools({ input: 1548.8, output: 1548.8 });

      const prepared = await prepareAudio({ file: video, workDir }, { mediaTools, maxSegmentSec });

      expect(splitAudio).toHaveBeenCalledWith(extractedPath, segmentsDir, { segmentSec: 517 });
      expect(prepared.parts).toHaveLength(3);
    });
  });

  it('rejects a recording over the limit before extracting anything', async () => {
    const { mediaTools, extractAudio } = createTools({ input: MAX_MEDIA_DURATION_SEC + 60 });

    const error = await prepareAudio({ file: video, workDir }, { mediaTools, maxSegmentSec }).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(HttpError);
    expect(error).toMatchObject({ status: 413, code: 'MEDIA_TOO_LONG' });
    expect(extractAudio).not.toHaveBeenCalled();
  });

  it('applies a lower server limit and names it in the message', async () => {
    const { mediaTools, extractAudio } = createTools({ input: 120 });

    const error = await prepareAudio(
      { file: smallAudio, workDir },
      { mediaTools, maxSegmentSec, maxDurationSec: 60 },
    ).catch((caught: unknown) => caught);

    expect(error).toMatchObject({
      status: 413,
      code: 'MEDIA_TOO_LONG',
      message: 'The recording is too long. The limit is 1 minute.',
    });
    expect(extractAudio).not.toHaveBeenCalled();
  });

  it('caps the server extraction just past a lower limit', async () => {
    const { mediaTools, extractAudio } = createTools({ input: 50, output: 50 });

    await prepareAudio({ file: video, workDir }, { mediaTools, maxSegmentSec, maxDurationSec: 60 });

    expect(extractAudio).toHaveBeenCalledWith(video.path, extractedPath, { maxDurationSec: 62 });
  });

  it('accepts a recording of exactly the limit despite mp3 padding', async () => {
    const { mediaTools } = createTools({
      input: MAX_MEDIA_DURATION_SEC,
      output: MAX_MEDIA_DURATION_SEC + 0.05,
    });

    await expect(
      prepareAudio({ file: video, workDir }, { mediaTools, maxSegmentSec }),
    ).resolves.toMatchObject({ extracted: true });
  });

  it('rejects a file that turns out too long after extraction (no or a wrong duration)', async () => {
    // The capped output is just past the limit: the input was longer than it claimed.
    const { mediaTools } = createTools({ input: undefined, output: MAX_MEDIA_DURATION_SEC + 2 });

    await expect(
      prepareAudio({ file: smallAudio, workDir }, { mediaTools, maxSegmentSec }),
    ).rejects.toMatchObject({ code: 'MEDIA_TOO_LONG' });
  });

  it('fails when the extracted audio has no duration', async () => {
    const { mediaTools } = createTools({ input: 60, output: undefined });

    await expect(
      prepareAudio({ file: video, workDir }, { mediaTools, maxSegmentSec }),
    ).rejects.toThrow(MediaProcessingError);
  });

  it('passes the abort signal to ffprobe and ffmpeg', async () => {
    const { mediaTools, probeDuration, extractAudio } = createTools({ input: 60 });
    const { signal } = new AbortController();

    await prepareAudio({ file: video, workDir, signal }, { mediaTools, maxSegmentSec });

    expect(probeDuration.mock.calls.map(([, callSignal]) => callSignal)).toEqual([signal, signal]);
    expect(extractAudio.mock.calls[0]?.[2]?.signal).toBe(signal);
  });

  describe('without ffmpeg on the server', () => {
    it('sends small audio as is without a duration', async () => {
      await expect(
        prepareAudio({ file: smallAudio, workDir }, { mediaTools: undefined, maxSegmentSec }),
      ).resolves.toMatchObject({ extracted: false, durationSec: undefined });
    });

    it('fails on a video', async () => {
      await expect(
        prepareAudio({ file: video, workDir }, { mediaTools: undefined, maxSegmentSec }),
      ).rejects.toThrow(MediaProcessingError);
    });
  });
});

describe('planSegmentSec', () => {
  it.each([
    [600, undefined],
    [601, 301],
    [1500, 500],
    [1548.78, 517],
    [3600, 600],
    [3601, 515],
  ])('%s s → %s s per segment', (durationSec, expected) => {
    expect(planSegmentSec(durationSec, 600)).toBe(expected);
  });

  it('never exceeds the maximum and covers the whole recording', () => {
    for (const durationSec of [601, 1199.5, 1400, 2999, 3602]) {
      const segmentSec = planSegmentSec(durationSec, 600) ?? durationSec;
      const count = Math.ceil(durationSec / segmentSec);

      expect(segmentSec).toBeLessThanOrEqual(600);
      expect(count).toBe(Math.ceil(durationSec / 600));
    }
  });
});
