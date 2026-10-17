import path from 'node:path';

import {
  isAcceptedAudioFile,
  MAX_MEDIA_DURATION_SEC,
  MAX_TRANSCRIPTION_BYTES,
  type RunningJobStage,
} from '@voxscribe/shared';

import { HttpError } from '../lib/http-error';
import { MediaProcessingError, type MediaTools } from '../media/ffmpeg';

/**
 * Slack for rounding: an mp3 comes out a few milliseconds longer than its source (encoder
 * padding), so a recording of exactly 60 minutes must not be rejected.
 */
const DURATION_TOLERANCE_SEC = 1;

/** Name of the extracted audio inside the job's temp dir. */
const EXTRACTED_FILE_NAME = 'audio.mp3';

/** An upload saved to disk (by multer in the route). */
export interface UploadedFile {
  path: string;
  /** As sent by the client. Passed to the provider (it may use the extension), never logged. */
  originalName: string;
  mimeType: string;
  sizeBytes: number;
}

/** The file that goes to transcription. */
export interface PreparedAudio {
  path: string;
  fileName: string;
  mimeType: string;
  /** True if the server extracted the audio (the fallback path). */
  extracted: boolean;
  /** `undefined` only when ffprobe isn't available and a small audio file is sent as is. */
  durationSec: number | undefined;
}

export interface PrepareAudioInput {
  file: UploadedFile;
  /** Where the extracted audio is written — the job's temp dir. */
  workDir: string;
  signal?: AbortSignal;
  /** Called with `extracting` when the server extracts the audio. */
  onStage?: (stage: RunningJobStage) => void;
}

export interface PrepareAudioDeps {
  /** `undefined` when ffmpeg/ffprobe are not installed: only small audio files can be processed. */
  mediaTools: MediaTools | undefined;
}

/**
 * Makes sure the upload can be sent to transcription and that its length is within
 * `MAX_MEDIA_DURATION_SEC` — before any paid call.
 *
 * - Audio ≤ `MAX_TRANSCRIPTION_BYTES` with a known duration goes as is.
 * - Video, larger audio, and files whose container doesn't state a duration (MediaRecorder WebM)
 *   are converted by ffmpeg, which stops writing just past the limit; the duration is then read
 *   from our own output, so it can't be misstated by the upload.
 */
export async function prepareAudio(
  { file, workDir, signal, onStage }: PrepareAudioInput,
  { mediaTools }: PrepareAudioDeps,
): Promise<PreparedAudio> {
  const canSendAsIs = isTranscribableAsIs(file);
  const asIs = (durationSec: number | undefined): PreparedAudio => ({
    path: file.path,
    fileName: file.originalName,
    mimeType: file.mimeType,
    extracted: false,
    durationSec,
  });

  if (!mediaTools) {
    if (canSendAsIs) {
      return asIs(undefined);
    }
    throw new MediaProcessingError('ffmpeg is not available on the server');
  }

  const durationSec = await mediaTools.probeDuration(file.path, signal);
  assertNotTooLong(durationSec);
  if (canSendAsIs && durationSec !== undefined) {
    return asIs(durationSec);
  }

  onStage?.('extracting');
  const outputPath = path.join(workDir, EXTRACTED_FILE_NAME);
  await mediaTools.extractAudio(file.path, outputPath, {
    // Just over the limit: an output longer than the limit means the input was too long.
    maxDurationSec: MAX_MEDIA_DURATION_SEC + 2 * DURATION_TOLERANCE_SEC,
    ...(signal && { signal }),
  });

  const extractedSec = await mediaTools.probeDuration(outputPath, signal);
  if (extractedSec === undefined) {
    // ffmpeg always writes the length into an mp3 it creates; without it something went wrong.
    throw new MediaProcessingError('The extracted audio has no duration');
  }
  assertNotTooLong(extractedSec);

  return {
    path: outputPath,
    fileName: EXTRACTED_FILE_NAME,
    mimeType: 'audio/mpeg',
    extracted: true,
    durationSec: extractedSec,
  };
}

/**
 * Audio small enough for the provider. A `video/*` MIME type wins over an audio extension:
 * `.webm` is both, and a WebM with a video track should not be uploaded upstream as is.
 */
function isTranscribableAsIs(file: UploadedFile): boolean {
  return (
    file.sizeBytes <= MAX_TRANSCRIPTION_BYTES &&
    !file.mimeType.toLowerCase().startsWith('video/') &&
    isAcceptedAudioFile({ name: file.originalName, type: file.mimeType })
  );
}

function assertNotTooLong(durationSec: number | undefined): void {
  if (durationSec !== undefined && durationSec > MAX_MEDIA_DURATION_SEC + DURATION_TOLERANCE_SEC) {
    const maxMinutes = MAX_MEDIA_DURATION_SEC / 60;
    throw new HttpError(
      413,
      'MEDIA_TOO_LONG',
      `The recording is too long. The limit is ${maxMinutes} minutes.`,
    );
  }
}
