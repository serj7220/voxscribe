import { readFile } from 'node:fs/promises';

import { prepareAudio, type PrepareAudioDeps } from '../services/prepare-audio';
import { processMedia, type ProcessMediaDeps } from '../services/process-media';
import type { JobPipeline } from './types';

export type JobPipelineDeps = PrepareAudioDeps & ProcessMediaDeps;

/**
 * The real work of a job: duration check, (if needed) audio extraction and splitting, then the
 * M2 pipeline — transcription and the optional LLM step. Kept apart from the runner, so the
 * runner's tests can drive queueing and cancellation with a controllable fake instead.
 */
export function createJobPipeline(deps: JobPipelineDeps): JobPipeline {
  return async ({ tempDir, file, options }, { signal, onStage, onProgress }) => {
    const prepared = await prepareAudio({ file, workDir: tempDir, signal, onStage }, deps);
    // At most `MAX_TRANSCRIPTION_BYTES` in total: the providers take a buffer.
    const audio = await Promise.all(
      prepared.parts.map(async ({ path, fileName, mimeType }) => ({
        buffer: await readFile(path, { signal }),
        fileName,
        mimeType,
      })),
    );

    const { response, stats } = await processMedia(
      { audio, options, signal, onStage, onProgress },
      deps,
    );

    return {
      response,
      stats: { ...stats, extracted: prepared.extracted, durationSec: prepared.durationSec },
    };
  };
}
