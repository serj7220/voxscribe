/**
 * Largest file the API accepts: OpenAI's transcription endpoint rejects uploads above 25 MB,
 * so anything bigger would fail upstream after a slow upload. Checked on both sides —
 * in the browser before sending and by the API's upload middleware.
 *
 * Other `gpt-4o-transcribe` limits (OpenAI docs, checked 2026-10-10): no documented maximum
 * duration, but a 16,000-token context window and 2,000 max output tokens — roughly 10–15 minutes
 * of continuous speech, so a longer recording that fits into 25 MB may come back truncated.
 */
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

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

/** The subset of `File` (browser) / multer's file info that the check needs. */
export interface AudioFileInfo {
  name: string;
  type: string;
}

/**
 * True if the file looks like supported audio by its MIME type **or** its extension.
 * This is a usability check, not a security boundary: both values come from the client,
 * and the transcription provider validates the actual content.
 */
export function isAcceptedAudioFile({ name, type }: AudioFileInfo): boolean {
  // Drop parameters such as `audio/webm;codecs=opus`.
  const mimeType = type.split(';')[0]?.trim().toLowerCase() ?? '';
  if ((ACCEPTED_AUDIO_MIME_TYPES as readonly string[]).includes(mimeType)) {
    return true;
  }

  const lowerName = name.toLowerCase();
  return ACCEPTED_AUDIO_EXTENSIONS.some((extension) => lowerName.endsWith(extension));
}
