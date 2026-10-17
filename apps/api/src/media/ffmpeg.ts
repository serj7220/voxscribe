import { type ChildProcess, spawn as nodeSpawn, type SpawnOptions } from 'node:child_process';

import {
  EXTRACT_AUDIO_BITRATE_KBPS,
  EXTRACT_AUDIO_CHANNELS,
  EXTRACT_AUDIO_SAMPLE_RATE_HZ,
} from '@voxscribe/shared';
import { z } from 'zod';

/**
 * Demuxers ffmpeg may use for an upload — the containers of `ACCEPTED_AUDIO_*` / `ACCEPTED_VIDEO_*`
 * (`mov` covers mp4/m4a/mov, `matroska` covers mkv/webm). Anything else is refused, most
 * importantly playlists like HLS: they make ffmpeg open the files or URLs listed inside, a known
 * way to read server files or make requests from the server with a crafted "video".
 */
const ALLOWED_DEMUXERS = 'mov,matroska,mp3,wav,ogg,flac';

/**
 * Input options shared by ffmpeg and ffprobe. Paths get the `file:` prefix, so a name is always a
 * local file and never parsed as a protocol (`http:…`, `concat:…`), and only the `file` protocol
 * is allowed at all.
 */
const SAFE_INPUT_ARGS = ['-protocol_whitelist', 'file', '-format_whitelist', ALLOWED_DEMUXERS];

/** How much of stderr is kept for the error; with `-v error` it's only the error lines anyway. */
const STDERR_TAIL_CHARS = 4000;

export type SpawnFn = (
  command: string,
  args: readonly string[],
  options: SpawnOptions,
) => ChildProcess;

/**
 * ffmpeg/ffprobe failed: bad input, unsupported content, a missing binary. `stderr` (the last
 * lines of ffmpeg's output) is for the log only — it may contain paths and is never sent to the
 * client.
 */
export class MediaProcessingError extends Error {
  override readonly name = 'MediaProcessingError';

  constructor(
    message: string,
    readonly stderr = '',
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

export interface ExtractArgsOptions {
  bitrateKbps?: number;
  /**
   * Stop writing after this many seconds (`-t`). Caps the work on a file whose container
   * misstates its length or doesn't state it at all, and makes the output's duration
   * something we decided rather than something the upload claims.
   */
  maxDurationSec?: number;
}

export interface ExtractAudioOptions extends ExtractArgsOptions {
  signal?: AbortSignal;
}

export interface MediaTools {
  /**
   * Duration of the media in seconds, or `undefined` if the container doesn't store it
   * (e.g. WebM written by the browser's MediaRecorder).
   */
  probeDuration(inputPath: string, signal?: AbortSignal): Promise<number | undefined>;
  /** Writes the audio track as mono 16 kHz mp3 (the settings shared with the browser). */
  extractAudio(inputPath: string, outputPath: string, options?: ExtractAudioOptions): Promise<void>;
  /** First line of `-version` for both binaries; `undefined` for a binary that can't be run. */
  getVersions(): Promise<{ ffmpeg: string | undefined; ffprobe: string | undefined }>;
}

export interface MediaToolsOptions {
  ffmpegPath: string;
  ffprobePath: string;
  /** Injected in unit tests; the real `child_process.spawn` by default. */
  spawn?: SpawnFn;
}

export function buildProbeDurationArgs(inputPath: string): string[] {
  return [
    '-v',
    'error',
    ...SAFE_INPUT_ARGS,
    '-show_entries',
    'format=duration',
    '-of',
    'json',
    '-i',
    `file:${inputPath}`,
  ];
}

export function buildExtractAudioArgs(
  inputPath: string,
  outputPath: string,
  { bitrateKbps = EXTRACT_AUDIO_BITRATE_KBPS, maxDurationSec }: ExtractArgsOptions = {},
): string[] {
  return [
    '-hide_banner',
    '-nostdin',
    '-nostats',
    '-v',
    'error',
    ...SAFE_INPUT_ARGS,
    '-i',
    `file:${inputPath}`,
    // Audio only: drop video, subtitle and data streams.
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
    `${bitrateKbps}k`,
    // An output option (after `-i`): limits what is written, whatever the input claims.
    ...(maxDurationSec === undefined ? [] : ['-t', String(maxDurationSec)]),
    '-f',
    'mp3',
    '-y',
    `file:${outputPath}`,
  ];
}

const ProbeOutputSchema = z.object({
  format: z.object({ duration: z.coerce.number().nonnegative().optional() }).optional(),
});

/**
 * ffmpeg/ffprobe wrapper. Binaries are started with `spawn(bin, argsArray)`: arguments go to the
 * process as they are, no shell parses them, so a file name can't inject a command (`exec` with
 * a string would). `fluent-ffmpeg` is not used — it is archived, and the two commands we need
 * are easier to read as plain argument arrays.
 */
export function createMediaTools({
  ffmpegPath,
  ffprobePath,
  spawn = nodeSpawn,
}: MediaToolsOptions): MediaTools {
  const run = (bin: string, args: readonly string[], signal?: AbortSignal) =>
    runProcess(spawn, bin, args, signal);

  return {
    async probeDuration(inputPath, signal) {
      const stdout = await run(ffprobePath, buildProbeDurationArgs(inputPath), signal);
      let json: unknown;
      try {
        json = JSON.parse(stdout);
      } catch (error) {
        throw new MediaProcessingError('ffprobe returned invalid JSON', '', { cause: error });
      }
      const parsed = ProbeOutputSchema.safeParse(json);
      if (!parsed.success) {
        throw new MediaProcessingError('ffprobe returned an unexpected duration', '', {
          cause: parsed.error,
        });
      }
      return parsed.data.format?.duration;
    },

    async extractAudio(inputPath, outputPath, { signal, ...argsOptions } = {}) {
      await run(ffmpegPath, buildExtractAudioArgs(inputPath, outputPath, argsOptions), signal);
    },

    async getVersions() {
      const firstLine = (bin: string) =>
        run(bin, ['-version']).then(
          (stdout) => stdout.split(/\r?\n/, 1)[0],
          () => undefined,
        );
      const [ffmpeg, ffprobe] = await Promise.all([firstLine(ffmpegPath), firstLine(ffprobePath)]);
      return { ffmpeg, ffprobe };
    },
  };
}

/**
 * Runs a binary to completion and resolves with its stdout. Rejects with `MediaProcessingError`
 * on a start failure or a non-zero exit. Aborting `signal` kills the process; the promise
 * rejects with `signal.reason` only after the process has exited, so the caller can delete
 * the files it was using (Windows won't remove a file that is still open).
 */
function runProcess(
  spawn: SpawnFn,
  bin: string,
  args: readonly string[],
  signal?: AbortSignal,
): Promise<string> {
  signal?.throwIfAborted();

  return new Promise((resolve, reject) => {
    // `windowsHide`: no console window flashing up on Windows. No `shell` option — see above.
    const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let stdout = '';
    let stderr = '';

    child.stdout?.setEncoding('utf8').on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr?.setEncoding('utf8').on('data', (chunk: string) => {
      stderr = (stderr + chunk).slice(-STDERR_TAIL_CHARS);
    });

    const onAbort = () => {
      child.kill('SIGKILL');
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    // `error` fires when the process can't start (e.g. ENOENT); `close` may or may not follow.
    let settled = false;
    const settle = (finish: () => void) => {
      if (settled) {
        return;
      }
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      finish();
    };

    child.once('error', (error) => {
      settle(() => {
        reject(new MediaProcessingError(`Failed to run ${bin}`, stderr.trim(), { cause: error }));
      });
    });

    child.once('close', (code, exitSignal) => {
      settle(() => {
        if (signal?.aborted) {
          // Rethrow the abort reason (an `AbortError` DOMException by default), like fetch does.
          const reason: unknown = signal.reason;
          reject(reason instanceof Error ? reason : new Error('Aborted', { cause: reason }));
        } else if (code === 0) {
          resolve(stdout);
        } else {
          const reason = code === null ? `was killed (${exitSignal})` : `exited with code ${code}`;
          reject(new MediaProcessingError(`${bin} ${reason}`, stderr.trim()));
        }
      });
    });
  });
}
