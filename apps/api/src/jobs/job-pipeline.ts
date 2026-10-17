import { readFile } from 'node:fs/promises';

import { prepareAudio, type PrepareAudioDeps } from '../services/prepare-audio';
import { processMedia, type ProcessMediaDeps } from '../services/process-media';
import type { JobPipeline } from './types';

export type JobPipelineDeps = PrepareAudioDeps & ProcessMediaDeps;

/**
 * The real work of a job: duration check and (if needed) audio extraction, then the M2 pipeline
 * — transcription and the optional LLM step. Kept apart from the runner, so the runner's tests
 * can drive queueing and cancellation with a controllable fake instead.
 */
export function createJobPipeline(deps: JobPipelineDeps): JobPipeline {
  return async ({ tempDir, file, options }, { signal, onStage, onProgress }) => {
    const audio = await prepareAudio({ file, workDir: tempDir, signal, onStage }, deps);
    // At most `MAX_TRANSCRIPTION_BYTES`: the providers take a buffer.
    const buffer = await readFile(audio.path, { signal });

    const { response, stats } = await processMedia(
      {
        file: { buffer, fileName: audio.fileName, mimeType: audio.mimeType },
        options,
        signal,
        onStage,
        onProgress,
      },
      deps,
    );

    return {
      response,
      stats: { ...stats, extracted: audio.extracted, durationSec: audio.durationSec },
    };
  };
}
