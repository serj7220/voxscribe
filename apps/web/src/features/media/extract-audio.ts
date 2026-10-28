import {
  DURATION_TOLERANCE_SEC,
  EXTRACT_AUDIO_BITRATE_KBPS,
  EXTRACT_AUDIO_CHANNELS,
  EXTRACT_AUDIO_SAMPLE_RATE_HZ,
  MAX_MEDIA_DURATION_SEC,
} from '@voxscribe/shared';

/** Name of the extracted file — neutral, so the original name doesn't travel further. */
const OUTPUT_NAME = 'audio.mp3';
const INPUT_DIR = '/input';

/** ffmpeg.wasm could not be loaded or could not convert this file. */
export class AudioExtractionError extends Error {
  override readonly name = 'AudioExtractionError';
}

export interface ExtractAudioOptions {
  /** 0…1, as ffmpeg reports it (rough for files whose duration is unknown). */
  onProgress?: (ratio: number) => void;
  signal?: AbortSignal;
  /** The server's duration limit (`GET /api/config`); the shared hard limit by default. */
  maxDurationSec?: number;
}

/**
 * Extracts the audio track as mono 16 kHz mp3 at 48 kbps — the server's settings — and returns
 * it as a small `File` ready to upload.
 *
 * ffmpeg.wasm and its ~30 MB core are imported here, on first use, so they never land in the
 * main bundle. The core is the **single-threaded** one: the multi-threaded core needs
 * `SharedArrayBuffer`, which browsers only enable on cross-origin-isolated pages (COOP/COEP
 * headers on the whole site, which would break embedding third-party content later). Both files
 * are served from our own origin (`?url` imports), not a CDN.
 *
 * Each call starts its own ffmpeg worker and terminates it at the end: `terminate()` is the only
 * way to stop a running conversion (that's how `signal` works), and it frees the WebAssembly
 * memory a large video needed.
 */
export async function extractAudio(
  file: File,
  { onProgress, signal, maxDurationSec = MAX_MEDIA_DURATION_SEC }: ExtractAudioOptions = {},
): Promise<File> {
  signal?.throwIfAborted();

  const [{ FFmpeg, FFFSType }, { default: coreURL }, { default: wasmURL }] = await Promise.all([
    import('@ffmpeg/ffmpeg'),
    import('@ffmpeg/core?url'),
    import('@ffmpeg/core/wasm?url'),
  ]);
  signal?.throwIfAborted();

  const ffmpeg = new FFmpeg();
  const onAbort = () => {
    ffmpeg.terminate();
  };
  signal?.addEventListener('abort', onAbort, { once: true });
  const reportProgress = ({ progress }: { progress: number }) => {
    // Without a known duration ffmpeg may report values outside 0…1.
    onProgress?.(Math.min(Math.max(progress, 0), 1));
  };
  ffmpeg.on('progress', reportProgress);

  try {
    await ffmpeg.load({ coreURL, wasmURL });
    // WORKERFS reads the File lazily instead of copying a possibly huge video into the
    // WebAssembly memory first.
    await ffmpeg.createDir(INPUT_DIR);
    await ffmpeg.mount(FFFSType.WORKERFS, { files: [file] }, INPUT_DIR);

    const exitCode = await ffmpeg.exec(
      buildArgs(`${INPUT_DIR}/${file.name}`, OUTPUT_NAME, maxDurationSec),
    );
    if (exitCode !== 0) {
      throw new AudioExtractionError(`ffmpeg exited with code ${exitCode}`);
    }

    const data = await ffmpeg.readFile(OUTPUT_NAME);
    if (typeof data === 'string' || data.byteLength === 0) {
      throw new AudioExtractionError('ffmpeg produced no audio');
    }
    // A copy backed by a plain ArrayBuffer, as `File` wants (the worker's buffer may differ).
    return new File([new Uint8Array(data)], OUTPUT_NAME, { type: 'audio/mpeg' });
  } catch (error) {
    if (signal?.aborted) {
      // `terminate()` rejected the pending call; report the abort itself, like fetch does.
      throw signal.reason;
    }
    throw error instanceof AudioExtractionError
      ? error
      : new AudioExtractionError('Audio extraction failed', { cause: error });
  } finally {
    signal?.removeEventListener('abort', onAbort);
    ffmpeg.off('progress', reportProgress);
    ffmpeg.terminate();
  }
}

/**
 * The server's extraction arguments (`apps/api/src/media/ffmpeg.ts`) minus its input hardening.
 * Stops just past the limit, like the server does: a longer recording isn't encoded for minutes
 * only to be rejected, and the server still sees that it was too long (`MEDIA_TOO_LONG`).
 */
export function buildArgs(inputPath: string, outputPath: string, maxDurationSec: number): string[] {
  return [
    '-nostdin',
    '-i',
    inputPath,
    '-vn',
    '-sn',
    '-dn',
    '-ac',
    String(EXTRACT_AUDIO_CHANNELS),
    '-ar',
    String(EXTRACT_AUDIO_SAMPLE_RATE_HZ),
    '-c:a',
    'libmp3lame',
    '-b:a',
    `${EXTRACT_AUDIO_BITRATE_KBPS}k`,
    '-t',
    String(maxDurationSec + 2 * DURATION_TOLERANCE_SEC),
    '-f',
    'mp3',
    outputPath,
  ];
}
