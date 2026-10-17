import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';

import { describe, expect, it, vi } from 'vitest';

import {
  buildExtractAudioArgs,
  buildProbeDurationArgs,
  createMediaTools,
  MediaProcessingError,
  type SpawnFn,
} from './ffmpeg';

/** A stand-in for a spawned process: the test decides what it prints and how it exits. */
class FakeChild extends EventEmitter {
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  readonly kill = vi.fn(() => true);

  exit(code: number | null, signal: NodeJS.Signals | null = null) {
    this.stdout.end();
    this.stderr.end();
    // Real processes emit `close` after the streams end; one tick is enough here.
    setImmediate(() => this.emit('close', code, signal));
  }
}

function setup() {
  const children: FakeChild[] = [];
  const spawn = vi.fn<SpawnFn>(() => {
    const child = new FakeChild();
    children.push(child);
    return child as unknown as ChildProcess;
  });
  const tools = createMediaTools({ ffmpegPath: 'ffmpeg', ffprobePath: 'ffprobe', spawn });
  const lastChild = () => {
    const child = children.at(-1);
    if (!child) {
      throw new Error('nothing was spawned');
    }
    return child;
  };
  return { spawn, tools, lastChild };
}

/** Lets `runProcess` subscribe to the child before the test makes it print or exit. */
const tick = () => new Promise((resolve) => setImmediate(resolve));

describe('argument building', () => {
  it('builds the extraction arguments', () => {
    expect(buildExtractAudioArgs('/tmp/job/input', '/tmp/job/audio.mp3')).toMatchInlineSnapshot(`
      [
        "-hide_banner",
        "-nostdin",
        "-nostats",
        "-v",
        "error",
        "-protocol_whitelist",
        "file",
        "-format_whitelist",
        "mov,matroska,mp3,wav,ogg,flac",
        "-i",
        "file:/tmp/job/input",
        "-vn",
        "-sn",
        "-dn",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-c:a",
        "libmp3lame",
        "-b:a",
        "48k",
        "-f",
        "mp3",
        "-y",
        "file:/tmp/job/audio.mp3",
      ]
    `);
  });

  it('builds the probe arguments', () => {
    expect(buildProbeDurationArgs('/tmp/job/input')).toMatchInlineSnapshot(`
      [
        "-v",
        "error",
        "-protocol_whitelist",
        "file",
        "-format_whitelist",
        "mov,matroska,mp3,wav,ogg,flac",
        "-show_entries",
        "format=duration",
        "-of",
        "json",
        "-i",
        "file:/tmp/job/input",
      ]
    `);
  });

  it('uses the given bitrate', () => {
    expect(buildExtractAudioArgs('in', 'out', { bitrateKbps: 32 })).toContain('32k');
  });

  it('caps the output duration after the input', () => {
    const args = buildExtractAudioArgs('in', 'out', { maxDurationSec: 3601 });

    expect(args.slice(args.indexOf('-t'), args.indexOf('-t') + 2)).toEqual(['-t', '3601']);
    expect(args.indexOf('-t')).toBeGreaterThan(args.indexOf('-i'));
    expect(args.indexOf('-t')).toBeLessThan(args.indexOf('file:out'));
  });
});

describe('createMediaTools', () => {
  it('spawns the binary with an argument array and no shell', async () => {
    const { spawn, tools, lastChild } = setup();

    const done = tools.extractAudio('/tmp/in', '/tmp/out.mp3');
    await tick();
    lastChild().exit(0);
    await done;

    const [bin, args, options] = spawn.mock.calls[0] ?? [];
    expect(bin).toBe('ffmpeg');
    expect(args).toEqual(buildExtractAudioArgs('/tmp/in', '/tmp/out.mp3'));
    expect(options).not.toHaveProperty('shell');
  });

  it('reads the duration from ffprobe JSON', async () => {
    const { tools, lastChild } = setup();

    const duration = tools.probeDuration('/tmp/in');
    await tick();
    lastChild().stdout.write('{ "format": { "duration": "3.000000" } }');
    lastChild().exit(0);

    await expect(duration).resolves.toBe(3);
  });

  it('returns undefined when the container has no duration', async () => {
    const { tools, lastChild } = setup();

    const duration = tools.probeDuration('/tmp/in');
    await tick();
    lastChild().stdout.write('{ "format": {} }');
    lastChild().exit(0);

    await expect(duration).resolves.toBeUndefined();
  });

  it('rejects output that is not JSON', async () => {
    const { tools, lastChild } = setup();

    const duration = tools.probeDuration('/tmp/in');
    await tick();
    lastChild().stdout.write('N/A');
    lastChild().exit(0);

    await expect(duration).rejects.toThrow(MediaProcessingError);
  });

  it('fails with the tail of stderr on a non-zero exit', async () => {
    const { tools, lastChild } = setup();

    const done = tools.extractAudio('/tmp/in', '/tmp/out.mp3');
    await tick();
    lastChild().stderr.write('Invalid data found when processing input\n');
    lastChild().exit(1);

    const error = await done.catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(MediaProcessingError);
    expect(error).toMatchObject({
      message: 'ffmpeg exited with code 1',
      stderr: 'Invalid data found when processing input',
    });
  });

  it('fails when the binary cannot be started', async () => {
    const { tools, lastChild } = setup();

    const done = tools.extractAudio('/tmp/in', '/tmp/out.mp3');
    await tick();
    lastChild().emit('error', Object.assign(new Error('spawn ffmpeg ENOENT'), { code: 'ENOENT' }));

    await expect(done).rejects.toThrow('Failed to run ffmpeg');
  });

  it('kills the process on abort and rejects only after it has exited', async () => {
    const { tools, lastChild } = setup();
    const controller = new AbortController();
    let settled = false;

    const done = tools.extractAudio('/tmp/in', '/tmp/out.mp3', { signal: controller.signal });
    void done.catch(() => undefined).finally(() => (settled = true));
    await tick();
    controller.abort();

    expect(lastChild().kill).toHaveBeenCalledWith('SIGKILL');
    await tick();
    expect(settled).toBe(false);

    lastChild().exit(null, 'SIGKILL');
    await expect(done).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('does not spawn anything when the signal is already aborted', async () => {
    const { spawn, tools } = setup();

    await expect(tools.probeDuration('/tmp/in', AbortSignal.abort())).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(spawn).not.toHaveBeenCalled();
  });

  it('reports versions and undefined for a missing binary', async () => {
    const { tools, spawn } = setup();
    spawn.mockImplementation((bin) => {
      const child = new FakeChild();
      setImmediate(() => {
        if (bin === 'ffprobe') {
          child.emit('error', new Error('spawn ffprobe ENOENT'));
          return;
        }
        child.stdout.write('ffmpeg version 9.0.2\r\nbuilt with gcc\r\n');
        child.exit(0);
      });
      return child as unknown as ChildProcess;
    });

    await expect(tools.getVersions()).resolves.toEqual({
      ffmpeg: 'ffmpeg version 9.0.2',
      ffprobe: undefined,
    });
  });
});
