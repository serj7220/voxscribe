import { execFile } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createMediaTools, MediaProcessingError } from './ffmpeg';
import { createTempDir, removeTempDir } from './temp-files';

/**
 * Runs the real ffmpeg/ffprobe. Fixtures are generated here from ffmpeg's synthetic `lavfi`
 * sources, so no binary media is committed. Skipped locally when ffmpeg is missing; in CI
 * (`CI=true`) it must run, so a broken ffmpeg install can't turn it into a silent skip.
 */
const ffmpegPath = process.env['FFMPEG_PATH'] ?? 'ffmpeg';
const ffprobePath = process.env['FFPROBE_PATH'] ?? 'ffprobe';
const tools = createMediaTools({ ffmpegPath, ffprobePath });
const versions = await tools.getVersions();
const available = versions.ffmpeg !== undefined && versions.ffprobe !== undefined;
const required = process.env['CI'] === 'true';

if (!available && !required) {
  console.warn(
    'Skipping the ffmpeg integration test: ffmpeg/ffprobe not found. ' +
      'Install ffmpeg (`winget install --id Gyan.FFmpeg`) or set FFMPEG_PATH / FFPROBE_PATH.',
  );
}

const run = promisify(execFile);

/** Generates a fixture with ffmpeg itself — not through the code under test. */
async function generate(args: string[]) {
  await run(ffmpegPath, ['-hide_banner', '-v', 'error', ...args, '-y']);
}

async function generateTone(dir: string, name: string, durationSec: number): Promise<string> {
  const file = path.join(dir, name);
  await generate(['-f', 'lavfi', '-i', `sine=frequency=440:duration=${durationSec}`, file]);
  return file;
}

// Each test starts ffmpeg several times (~0.5 s per process on Windows); with the other test
// files running in parallel the default 5 s is not enough.
describe.skipIf(!available && !required)('ffmpeg (real binaries)', { timeout: 30_000 }, () => {
  let dir: string;
  let video: string;

  beforeAll(async () => {
    dir = await createTempDir();
    video = path.join(dir, 'video.mp4');
    // 3 s of a test pattern + a 440 Hz tone, encoded with codecs built into every ffmpeg.
    await generate([
      ...['-f', 'lavfi', '-i', 'testsrc=duration=3:size=160x120:rate=10'],
      ...['-f', 'lavfi', '-i', 'sine=frequency=440:duration=3'],
      ...['-c:v', 'mpeg4', '-c:a', 'aac', '-shortest', video],
    ]);
  });

  afterAll(async () => {
    await removeTempDir(dir);
  });

  it('is installed', () => {
    expect(versions.ffmpeg).toMatch(/^ffmpeg version/);
    expect(versions.ffprobe).toMatch(/^ffprobe version/);
  });

  it('probes the duration of a video', async () => {
    expect(await tools.probeDuration(video)).toBeCloseTo(3, 0);
  });

  it('extracts the audio as mono 16 kHz mp3', async () => {
    const audio = path.join(dir, 'audio.mp3');

    await tools.extractAudio(video, audio);

    expect(await tools.probeDuration(audio)).toBeCloseTo(3, 0);
    const { stdout } = await run(ffprobePath, [
      ...['-v', 'error', '-select_streams', 'a:0'],
      ...['-show_entries', 'stream=codec_name,channels,sample_rate', '-of', 'json', audio],
    ]);
    expect(JSON.parse(stdout)).toMatchObject({
      streams: [{ codec_name: 'mp3', channels: 1, sample_rate: '16000' }],
    });
  });

  it('stops the extracted audio at maxDurationSec', async () => {
    const audio = path.join(dir, 'capped.mp3');

    await tools.extractAudio(video, audio, { maxDurationSec: 1 });

    expect(await tools.probeDuration(audio)).toBeCloseTo(1, 0);
  });

  it('splits an mp3 into segments without re-encoding', async () => {
    const long = path.join(dir, 'long.mp3');
    await tools.extractAudio(await generateTone(dir, 'long.wav', 7), long);

    const segments = await tools.splitAudio(long, path.join(dir, 'segments'), { segmentSec: 3 });

    expect(segments.map((segment) => path.basename(segment))).toEqual([
      'segment-000.mp3',
      'segment-001.mp3',
      'segment-002.mp3',
    ]);
    const durations = await Promise.all(segments.map((segment) => tools.probeDuration(segment)));
    expect(durations[0]).toBeCloseTo(3, 0);
    expect(durations[1]).toBeCloseTo(3, 0);
    expect(durations[2]).toBeCloseTo(1, 0);
  });

  it('refuses to split a file that is not an mp3', async () => {
    await expect(
      tools.splitAudio(video, path.join(dir, 'video-segments'), { segmentSec: 1 }),
    ).rejects.toThrow(MediaProcessingError);
  });

  it('fails on a file that is not media', async () => {
    const text = path.join(dir, 'notes.mp4');
    await writeFile(text, 'not a video');

    await expect(tools.probeDuration(text)).rejects.toThrow(MediaProcessingError);
  });

  it('fails on a video without an audio track', async () => {
    const silent = path.join(dir, 'silent.mp4');
    await generate(['-f', 'lavfi', '-i', 'testsrc=duration=1:size=160x120:rate=10', silent]);

    await expect(tools.extractAudio(silent, path.join(dir, 'silent.mp3'))).rejects.toThrow(
      MediaProcessingError,
    );
  });

  it('refuses a playlist that points at other files', async () => {
    // Without the demuxer whitelist ffmpeg would open this as HLS and read `video.mp4` from it.
    const playlist = path.join(dir, 'evil.m3u8');
    await writeFile(
      playlist,
      '#EXTM3U\n#EXT-X-TARGETDURATION:3\n#EXTINF:3,\nvideo.mp4\n#EXT-X-ENDLIST\n',
    );

    const error = await tools.probeDuration(playlist).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(MediaProcessingError);
    expect((error as MediaProcessingError).stderr).toMatch(/not on whitelist/);
  });
});
