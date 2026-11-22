const MB = 1024 * 1024;

/**
 * Largest file we may send to transcription: OpenAI's endpoint rejects uploads above 25 MB.
 * Anything bigger has to go through audio extraction first (in the browser or on the server).
 *
 * Other `gpt-4o-transcribe` limits: 2,000 max output tokens (roughly 10–15 minutes of continuous
 * speech) and, found in the M3 real run, at most 1,400 seconds of audio per request. Longer
 * recordings are split on the server into segments (`TRANSCRIBE_SEGMENT_SEC`, ADR-0006).
 */
export const MAX_TRANSCRIPTION_BYTES = 25 * MB;

/**
 * Largest upload the API accepts. Below the 100 MB request body limit of Cloudflare in front of
 * the server (the tunnel included), which counts the whole multipart body, not just the file:
 * 95 MiB (≈ 99.6 million bytes) leaves room for the form fields and boundaries, whether
 * Cloudflare's "MB" is decimal or binary. A bigger body would be cut off before it reaches us.
 */
export const MAX_SERVER_UPLOAD_BYTES = 95 * MB;

/**
 * Largest file the browser tries to process with ffmpeg.wasm. The whole file is held in the
 * WebAssembly memory, so this is bounded by the tab's memory, not by the network.
 */
export const MAX_CLIENT_VIDEO_BYTES = 500 * MB;

/**
 * Longest recording we can process: the hard upper bound (`MAX_TRANSCRIPTION_BYTES` is sized so
 * that this much of our mp3 fits into one upload). A server may set a lower limit
 * (`MAX_MEDIA_DURATION_SEC` env); the browser learns it from `GET /api/config`. Checked with
 * ffprobe on the server before any upstream call, and in the browser (from the file's metadata)
 * as soon as the file is chosen.
 */
export const MAX_MEDIA_DURATION_SEC = 60 * 60;

/**
 * Slack for rounding: an mp3 comes out a few milliseconds longer than its source (encoder
 * padding), and containers round their duration differently, so a recording of exactly 60 minutes
 * must not be rejected.
 */
export const DURATION_TOLERANCE_SEC = 1;

/** The one duration rule for the browser and the server; `maxSec` is the server's limit. */
export function isTooLong(durationSec: number, maxSec = MAX_MEDIA_DURATION_SEC): boolean {
  return durationSec > maxSec + DURATION_TOLERANCE_SEC;
}

/**
 * The limit in words, for the "too long" messages on both sides: `60 minutes`, `1 minute`, or
 * `90 seconds` for a limit that isn't whole minutes.
 */
export function describeDurationLimit(maxSec: number): string {
  const plural = (count: number, unit: string) =>
    `${String(count)} ${unit}${count === 1 ? '' : 's'}`;
  return maxSec % 60 === 0 ? plural(maxSec / 60, 'minute') : plural(maxSec, 'second');
}

/**
 * Settings of the extracted audio — the same in the browser (ffmpeg.wasm) and on the server
 * (ffmpeg), so both paths send the transcription provider identical input.
 *
 * Speech needs neither stereo nor more than 16 kHz. At 48 kbps, 60 min × 48 kbps ≈ 21.6 MB, which
 * is under `MAX_TRANSCRIPTION_BYTES` — so any recording within `MAX_MEDIA_DURATION_SEC` fits into
 * one upload. (The model's duration limit still needs server-side segments, see ADR-0006.)
 */
export const EXTRACT_AUDIO_BITRATE_KBPS = 48;
export const EXTRACT_AUDIO_SAMPLE_RATE_HZ = 16_000;
export const EXTRACT_AUDIO_CHANNELS = 1;

/**
 * MIME types browsers actually report for the audio formats OpenAI accepts.
 * Several formats have more than one spelling (`audio/wav` vs `audio/x-wav`).
 */
export const ACCEPTED_AUDIO_MIME_TYPES = [
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/mp4',
  'audio/x-m4a',
  'audio/webm',
  'audio/ogg',
  'audio/flac',
  'audio/x-flac',
] as const;

/**
 * Fallback when the MIME type is unhelpful: on Windows the browser takes it from the registry,
 * so it is sometimes empty, `application/octet-stream`, or `video/webm` for an audio-only webm.
 */
export const ACCEPTED_AUDIO_EXTENSIONS = [
  '.mp3',
  '.wav',
  '.m4a',
  '.webm',
  '.ogg',
  '.flac',
] as const;

/** Video containers we extract audio from. */
export const ACCEPTED_VIDEO_MIME_TYPES = [
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'video/x-matroska',
] as const;

/** `.webm` is in both lists on purpose: the container holds either audio only or video. */
export const ACCEPTED_VIDEO_EXTENSIONS = ['.mp4', '.mov', '.webm', '.mkv'] as const;

/** The subset of `File` (browser) / multer's file info that the checks need. */
export interface MediaFileInfo {
  name: string;
  type: string;
}

/**
 * True if the MIME type **or** the extension is in the lists. This is a usability check,
 * not a security boundary: both values come from the client, and ffmpeg / the transcription
 * provider validate the actual content.
 */
function matchesMediaType(
  { name, type }: MediaFileInfo,
  mimeTypes: readonly string[],
  extensions: readonly string[],
): boolean {
  // Drop parameters such as `audio/webm;codecs=opus`.
  const mimeType = type.split(';')[0]?.trim().toLowerCase() ?? '';
  if (mimeTypes.includes(mimeType)) {
    return true;
  }

  const lowerName = name.toLowerCase();
  return extensions.some((extension) => lowerName.endsWith(extension));
}

export function isAcceptedAudioFile(file: MediaFileInfo): boolean {
  return matchesMediaType(file, ACCEPTED_AUDIO_MIME_TYPES, ACCEPTED_AUDIO_EXTENSIONS);
}

export function isAcceptedVideoFile(file: MediaFileInfo): boolean {
  return matchesMediaType(file, ACCEPTED_VIDEO_MIME_TYPES, ACCEPTED_VIDEO_EXTENSIONS);
}

/** Anything we can process: audio as is, video after audio extraction. */
export function isAcceptedMediaFile(file: MediaFileInfo): boolean {
  return isAcceptedAudioFile(file) || isAcceptedVideoFile(file);
}

/**
 * Audio the transcription provider can take without extraction: small enough, and not a video.
 * A `video/*` MIME type wins over an audio extension — `.webm` is both, and a WebM with a video
 * track should not be sent upstream as is. The browser and the server decide with this one rule.
 */
export function canTranscribeAsIs(file: MediaFileInfo & { size: number }): boolean {
  return (
    file.size <= MAX_TRANSCRIPTION_BYTES &&
    !file.type.toLowerCase().startsWith('video/') &&
    isAcceptedAudioFile(file)
  );
}
