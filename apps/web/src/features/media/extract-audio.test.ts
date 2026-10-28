import { describe, expect, it } from 'vitest';

import { buildArgs } from './extract-audio';

describe('buildArgs', () => {
  it.each([
    [3600, '3602'],
    [60, '62'],
  ])('stops a recording just past a limit of %i s', (maxDurationSec, cap) => {
    const args = buildArgs('/input/talk.mp4', 'audio.mp3', maxDurationSec);

    expect(args[args.indexOf('-t') + 1]).toBe(cap);
  });

  it('encodes mono 16 kHz mp3 at 48 kbps, like the server', () => {
    const args = buildArgs('/input/talk.mp4', 'audio.mp3', 3600);

    expect(args).toEqual(expect.arrayContaining(['-ac', '1', '-ar', '16000', '-b:a', '48k']));
    expect(args.slice(-3)).toEqual(['-f', 'mp3', 'audio.mp3']);
  });
});
