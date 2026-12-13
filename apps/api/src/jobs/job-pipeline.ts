import { readFile } from 'node:fs/promises';

import { EXTRACT_AUDIO_BITRATE_KBPS, MAX_MEDIA_DURATION_SEC } from '@voxscribe/shared';

import { prepareAudio, type PrepareAudioDeps } from '../services/prepare-audio';
import { processMedia, type ProcessMediaDeps } from '../services/process-media';
import type { JobPipeline } from './types';

export type JobPipelineDeps = PrepareAudioDeps & ProcessMediaDeps;

/**
 * The real work of a job: duration check, (if needed) audio extraction and splitting, the
 * budget reservation, then the M2 pipeline — transcription and the optional LLM step. Kept
 * apart from the runner, so the runner's tests can drive queueing and cancellation with a
 * controllable fake instead.
 */
export function createJobPipeline(deps: JobPipelineDeps): JobPipeline {
  return async (
    { tempDir, file, options, budget },
    { signal, onStage, onProgress, onPrepared },
  ) => {
    const prepared = await prepareAudio({ file, workDir: tempDir, signal, onStage }, deps);
    onPrepared({ durationSec: prepared.durationSec, extracted: prepared.extracted });

    // Nothing paid so far. The length is known now (or estimated, without ffmpeg) and is held
    // before the first upstream call; a recording longer than the minutes left fails here.
    const reservation = budget?.reserve(
      prepared.durationSec ?? estimateDurationSec(file.sizeBytes, deps.maxDurationSec),
    );
    let audio;
    try {
      // At most `MAX_TRANSCRIPTION_BYTES` in total: the providers take a buffer.
      audio = await Promise.all(
        prepared.parts.map(async ({ path, fileName, mimeType }) => ({
          buffer: await readFile(path, { signal }),
          fileName,
          mimeType,
        })),
      );
    } catch (error) {
      // Cancelled or failed before any paid call: the minutes go back.
      reservation?.release();
      throw error;
    }

    // From the first transcription call on, the minutes stay charged whatever happens —
    // a cancel after segment 1 of 5 included: it has been paid for upstream (ADR-0008).
    const { response, stats } = await processMedia(
      { audio, options, signal, onStage, onProgress },
      deps,
    );

    return {
      // The length goes into the result too: the browser keeps it in the local history.
      response:
        prepared.durationSec !== undefined && prepared.durationSec > 0
          ? { ...response, durationSec: prepared.durationSec }
          : response,
      stats: { ...stats, extracted: prepared.extracted, durationSec: prepared.durationSec },
    };
  };
}

/**
 * Without ffmpeg the server can't read the length, so it assumes the bitrate of our own browser
 * extraction — exact for that path (the usual one), a guess for other uploads — capped at the
 * longest recording this server accepts.
 */
export function estimateDurationSec(
  sizeBytes: number,
  maxDurationSec = MAX_MEDIA_DURATION_SEC,
): number {
  return Math.min((sizeBytes * 8) / (EXTRACT_AUDIO_BITRATE_KBPS * 1000), maxDurationSec);
}
