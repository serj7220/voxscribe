/** Long enough for a local file of any size; after that the check is skipped, not failed. */
const PROBE_TIMEOUT_MS = 5000;

/** The part of a media element the probe uses — small enough to fake in tests. */
export interface ProbeMediaElement {
  preload: string;
  src: string;
  readonly duration: number;
  addEventListener(type: 'loadedmetadata' | 'error', listener: () => void): void;
  removeEventListener(type: 'loadedmetadata' | 'error', listener: () => void): void;
  removeAttribute(name: string): void;
}

export interface ReadDurationOptions {
  createMedia?: () => ProbeMediaElement;
  timeoutMs?: number;
}

/**
 * The file's duration in seconds as the browser reads it from the container's metadata, or
 * `undefined` when it can't tell: a codec it doesn't play (some MKV), a WebM recorded with
 * MediaRecorder (no duration in the header, reported as `Infinity`), or no answer in time.
 *
 * Only the header is read — no ffmpeg.wasm, no decoding — so this takes milliseconds even for a
 * 500 MB video. It is a hint for the user, not a check we rely on: the server probes the audio
 * with ffprobe again before any paid call.
 */
export function readDuration(
  file: File,
  {
    createMedia = () => document.createElement('video'),
    timeoutMs = PROBE_TIMEOUT_MS,
  }: ReadDurationOptions = {},
): Promise<number | undefined> {
  return new Promise((resolve) => {
    // <video> reads audio files too, so one element type covers every format we accept.
    const media = createMedia();
    const url = URL.createObjectURL(file);

    const finish = (durationSec: number | undefined) => {
      clearTimeout(timer);
      media.removeEventListener('loadedmetadata', onMetadata);
      media.removeEventListener('error', onError);
      media.removeAttribute('src');
      URL.revokeObjectURL(url);
      resolve(durationSec);
    };
    const onMetadata = () => {
      const { duration } = media;
      finish(Number.isFinite(duration) && duration > 0 ? duration : undefined);
    };
    const onError = () => {
      finish(undefined);
    };
    const timer = setTimeout(() => {
      finish(undefined);
    }, timeoutMs);

    media.addEventListener('loadedmetadata', onMetadata);
    media.addEventListener('error', onError);
    media.preload = 'metadata';
    media.src = url;
  });
}

/** One probe per file: the form re-validates the file on every change of another field. */
const probes = new WeakMap<File, Promise<number | undefined>>();

/** `readDuration`, cached per `File` object. */
export function probeDuration(file: File): Promise<number | undefined> {
  let probe = probes.get(file);
  if (probe === undefined) {
    probe = readDuration(file);
    probes.set(file, probe);
  }
  return probe;
}
