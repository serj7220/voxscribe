import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { TranscribeOptions } from '@voxscribe/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { JobBudget } from '../budget/quota';
import { createFakeLlmProvider } from '../providers/llm/fake';
import type { TranscriptionProvider } from '../providers/transcription';
import { createFakeTranscriptionProvider } from '../providers/transcription/fake';
import { createTranscribeSpy } from '../test/create-test-jobs';
import { createJobPipeline, estimateDurationSec } from './job-pipeline';
import type { JobContext } from './types';

const OPTIONS: TranscribeOptions = { mode: 'transcript', sourceLang: 'auto' };
// 60 000 bytes at 48 kbps: 10 seconds.
const SIZE = 60_000;

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'voxscribe-pipeline-test-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function createBudget() {
  const release = vi.fn();
  const budget = { reserve: vi.fn(() => ({ release })) } satisfies JobBudget;
  return { budget, release };
}

function createPipeline(
  transcriptionProvider: TranscriptionProvider = createFakeTranscriptionProvider(),
) {
  return createJobPipeline({
    mediaTools: undefined,
    maxSegmentSec: 600,
    transcriptionProvider,
    llmProvider: createFakeLlmProvider(),
    llm: { maxOutputTokens: 1000, chunkChars: 12_000, concurrency: 3 },
  });
}

async function upload(name = 'talk.mp3') {
  const filePath = path.join(dir, 'upload');
  await writeFile(filePath, Buffer.alloc(SIZE));
  return { path: filePath, originalName: name, mimeType: 'audio/mpeg', sizeBytes: SIZE };
}

function context(signal = new AbortController().signal): JobContext {
  return { signal, onStage: vi.fn(), onProgress: vi.fn(), onPrepared: vi.fn() };
}

describe('job pipeline budget', () => {
  it('reserves the recording before transcribing and keeps it after success', async () => {
    const { budget, release } = createBudget();
    const transcribe = createTranscribeSpy();
    const pipeline = createPipeline({ model: 'fake', transcribe });

    await pipeline({ tempDir: dir, file: await upload(), options: OPTIONS, budget }, context());

    // Without ffmpeg the length is estimated at our extraction bitrate.
    expect(budget.reserve).toHaveBeenCalledWith(10);
    expect(budget.reserve.mock.invocationCallOrder[0]).toBeLessThan(
      transcribe.mock.invocationCallOrder[0] ?? 0,
    );
    expect(release).not.toHaveBeenCalled();
  });

  it('makes no upstream call when the recording is longer than the minutes left', async () => {
    const transcribe = createTranscribeSpy();
    const budget: JobBudget = {
      reserve: () => {
        throw Object.assign(new Error('Quota exceeded'), { code: 'QUOTA_EXCEEDED' });
      },
    };

    await expect(
      createPipeline({ model: 'fake', transcribe })(
        { tempDir: dir, file: await upload(), options: OPTIONS, budget },
        context(),
      ),
    ).rejects.toMatchObject({ code: 'QUOTA_EXCEEDED' });
    expect(transcribe).not.toHaveBeenCalled();
  });

  it('gives the minutes back when the job is cancelled before transcription', async () => {
    const { budget, release } = createBudget();
    const controller = new AbortController();
    controller.abort();

    await expect(
      createPipeline()(
        { tempDir: dir, file: await upload(), options: OPTIONS, budget },
        context(controller.signal),
      ),
    ).rejects.toThrow();
    expect(budget.reserve).toHaveBeenCalled();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('gives the minutes back when the upload cannot be read', async () => {
    const { budget, release } = createBudget();
    const file = { ...(await upload()), path: path.join(dir, 'missing') };

    await expect(
      createPipeline()({ tempDir: dir, file, options: OPTIONS, budget }, context()),
    ).rejects.toThrow();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('keeps the minutes charged when cancelled during transcription', async () => {
    const { budget, release } = createBudget();
    const controller = new AbortController();
    const transcribe = vi.fn(async (...args: Parameters<TranscriptionProvider['transcribe']>) => {
      controller.abort();
      return createFakeTranscriptionProvider().transcribe(...args);
    });

    await expect(
      createPipeline({ model: 'fake', transcribe })(
        { tempDir: dir, file: await upload(), options: OPTIONS, budget },
        context(controller.signal),
      ),
    ).rejects.toThrow();
    expect(transcribe).toHaveBeenCalled();
    expect(release).not.toHaveBeenCalled();
  });

  it('charges nothing for a recording refused before the reservation', async () => {
    const { budget } = createBudget();

    await expect(
      createPipeline()(
        {
          tempDir: dir,
          file: { ...(await upload('talk.mp4')), mimeType: 'video/mp4' },
          options: OPTIONS,
          budget,
        },
        context(),
      ),
    ).rejects.toThrow();
    expect(budget.reserve).not.toHaveBeenCalled();
  });
});

describe('estimateDurationSec', () => {
  it('assumes our extraction bitrate, capped at the longest accepted recording', () => {
    expect(estimateDurationSec(6000)).toBe(1);
    expect(estimateDurationSec(100 * 1024 * 1024)).toBe(3600);
  });
});
