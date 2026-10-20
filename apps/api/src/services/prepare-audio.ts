import path from 'node:path';

import { canTranscribeAsIs, MAX_MEDIA_DURATION_SEC, type RunningJobStage } from '@voxscribe/shared';

import { HttpError } from '../lib/http-error';
import { MediaProcessingError, type MediaTools } from '../media/ffmpeg';

/**
 * Slack for rounding: an mp3 comes out a few milliseconds longer than its source (encoder
 * padding), so a recording of exactly 60 minutes must not be rejected.
 */
const DURATION_TOLERANCE_SEC = 1;

/** Name of the extracted audio inside the job's temp dir. */
const EXTRACTED_FILE_NAME = 'audio.mp3';

/** Subdir of the job's temp dir for the segments of a long recording. */
const SEGMENTS_DIR_NAME = 'segments';

const MP3_MIME_TYPES = new Set(['audio/mpeg', 'audio/mp3']);

/** An upload saved to disk (by multer in the route). */
export interface UploadedFile {
  path: string;
  /** As sent by the client. Passed to the provider (it may use the extension), never logged. */
  originalName: string;
  mimeType: string;
  sizeBytes: number;
}

/** One file that goes to transcription. */
export interface AudioPart {
  path: string;
  fileName: string;
  mimeType: string;
}

/** What goes to transcription: one file, or the segments of a long recording, in order. */
export interface PreparedAudio {
  parts: AudioPart[];
  /** True if the server extracted the audio (the fallback path). */
  extracted: boolean;
  /** `undefined` only when ffprobe isn't available and a small audio file is sent as is. */
  durationSec: number | undefined;
}

export interface PrepareAudioInput {
  file: UploadedFile;
  /** Where the extracted audio and the segments are written — the job's temp dir. */
  workDir: string;
  signal?: AbortSignal;
  /** Called with `extracting` when the server extracts the audio. */
  onStage?: (stage: RunningJobStage) => void;
}

export interface PrepareAudioDeps {
  /** `undefined` when ffmpeg/ffprobe are not installed: only small audio files can be processed. */
  mediaTools: MediaTools | undefined;
  /**
   * Longest audio sent in one transcription request (`TRANSCRIBE_SEGMENT_SEC`); a longer recording
   * is split into equal segments (ADR-0006).
   */
  maxSegmentSec: number;
}

/**
 * Makes sure the upload can be sent to transcription and that its length is within
 * `MAX_MEDIA_DURATION_SEC` — before any paid call.
 *
 * - Audio ≤ `MAX_TRANSCRIPTION_BYTES` with a known duration goes as is — if it is short enough
 *   for one request, or an mp3 that can be split without re-encoding.
 * - Video, larger audio, other long audio, and files whose container doesn't state a duration
 *   (MediaRecorder WebM) are converted by ffmpeg, which stops writing just past the limit; the
 *   duration is then read from our own output, so it can't be misstated by the upload.
 * - Audio longer than `maxSegmentSec` is then split into segments.
 */
export async function prepareAudio(
  { file, workDir, signal, onStage }: PrepareAudioInput,
  { mediaTools, maxSegmentSec }: PrepareAudioDeps,
): Promise<PreparedAudio> {
  // The same rule as the browser's upload plan.
  const canSendAsIs = canTranscribeAsIs({
    name: file.originalName,
    type: file.mimeType,
    size: file.sizeBytes,
  });
  const upload: AudioPart = {
    path: file.path,
    fileName: file.originalName,
    mimeType: file.mimeType,
  };

  if (!mediaTools) {
    if (canSendAsIs) {
      return { parts: [upload], extracted: false, durationSec: undefined };
    }
    throw new MediaProcessingError('ffmpeg is not available on the server');
  }

  const splitIfLong = async (audio: AudioPart, audioSec: number): Promise<AudioPart[]> => {
    const segmentSec = planSegmentSec(audioSec, maxSegmentSec);
    if (segmentSec === undefined) {
      return [audio];
    }
    const segmentsDir = path.join(workDir, SEGMENTS_DIR_NAME);
    const paths = await mediaTools.splitAudio(audio.path, segmentsDir, {
      segmentSec,
      ...(signal && { signal }),
    });
    // Neutral names: the provider never sees the user's file name for a segment.
    return paths.map((segmentPath) => ({
      path: segmentPath,
      fileName: path.basename(segmentPath),
      mimeType: 'audio/mpeg',
    }));
  };

  const durationSec = await mediaTools.probeDuration(file.path, signal);
  assertNotTooLong(durationSec);
  if (canSendAsIs && durationSec !== undefined && (durationSec <= maxSegmentSec || isMp3(file))) {
    return { parts: await splitIfLong(upload, durationSec), extracted: false, durationSec };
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

  const extracted: AudioPart = {
    path: outputPath,
    fileName: EXTRACTED_FILE_NAME,
    mimeType: 'audio/mpeg',
  };
  return {
    parts: await splitIfLong(extracted, extractedSec),
    extracted: true,
    durationSec: extractedSec,
  };
}

/**
 * How long each segment is: the recording split into as few segments as `maxSegmentSec` allows,
 * all of about the same length — 25 min with a 10-min maximum gives 3 × 8:20, not 10 + 10 + 5.
 * Rounded up to a whole second, so the cuts never leave a sliver of a few milliseconds at the end.
 */
export function planSegmentSec(durationSec: number, maxSegmentSec: number): number | undefined {
  if (durationSec <= maxSegmentSec) {
    return undefined;
  }
  const count = Math.ceil(durationSec / maxSegmentSec);
  return Math.ceil(durationSec / count);
}

/**
 * By the client's MIME type or extension. Not a security check: the split refuses anything ffmpeg
 * doesn't recognise as mp3, so a mislabelled file fails with `EXTRACTION_FAILED`.
 */
function isMp3({ originalName, mimeType }: UploadedFile): boolean {
  return MP3_MIME_TYPES.has(mimeType.toLowerCase()) || originalName.toLowerCase().endsWith('.mp3');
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
