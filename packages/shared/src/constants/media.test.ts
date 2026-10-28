import { describe, expect, it } from 'vitest';

import {
  canTranscribeAsIs,
  describeDurationLimit,
  DURATION_TOLERANCE_SEC,
  EXTRACT_AUDIO_BITRATE_KBPS,
  isAcceptedAudioFile,
  isAcceptedMediaFile,
  isAcceptedVideoFile,
  isTooLong,
  MAX_MEDIA_DURATION_SEC,
  MAX_TRANSCRIPTION_BYTES,
} from './media';

describe('isAcceptedAudioFile', () => {
  it.each([
    ['a known MIME type', { name: 'talk.mp3', type: 'audio/mpeg' }],
    ['a known MIME type with parameters', { name: 'rec', type: 'audio/webm;codecs=opus' }],
    ['a MIME type in upper case', { name: 'rec', type: 'AUDIO/WAV' }],
    ['a known MIME type with an unknown extension', { name: 'voice.bin', type: 'audio/ogg' }],
    ['an empty MIME type with a known extension', { name: 'talk.m4a', type: '' }],
    [
      'a generic MIME type with a known extension',
      { name: 'talk.flac', type: 'application/octet-stream' },
    ],
    ['video/webm with a .webm extension', { name: 'recording.webm', type: 'video/webm' }],
    ['an extension in upper case', { name: 'TALK.MP3', type: '' }],
  ])('accepts %s', (_case, file) => {
    expect(isAcceptedAudioFile(file)).toBe(true);
  });

  it.each([
    ['a text file', { name: 'notes.txt', type: 'text/plain' }],
    ['a video file', { name: 'movie.mp4', type: 'video/mp4' }],
    ['no MIME type and no extension', { name: 'audio', type: '' }],
    ['a known extension that is not at the end', { name: 'talk.mp3.exe', type: '' }],
  ])('rejects %s', (_case, file) => {
    expect(isAcceptedAudioFile(file)).toBe(false);
  });
});

describe('isAcceptedVideoFile', () => {
  it.each([
    ['an mp4', { name: 'talk.mp4', type: 'video/mp4' }],
    ['a QuickTime movie', { name: 'IMG_0001.MOV', type: 'video/quicktime' }],
    ['a Matroska file with an empty MIME type', { name: 'lecture.mkv', type: '' }],
    ['a webm', { name: 'screen.webm', type: 'video/webm' }],
    ['a known MIME type with an unknown extension', { name: 'clip.bin', type: 'video/mp4' }],
    [
      'a generic MIME type with a known extension',
      { name: 'clip.mov', type: 'application/octet-stream' },
    ],
  ])('accepts %s', (_case, file) => {
    expect(isAcceptedVideoFile(file)).toBe(true);
  });

  it.each([
    ['an audio file', { name: 'talk.mp3', type: 'audio/mpeg' }],
    ['an unsupported video format', { name: 'old.avi', type: 'video/x-msvideo' }],
    ['a known extension that is not at the end', { name: 'clip.mp4.exe', type: '' }],
  ])('rejects %s', (_case, file) => {
    expect(isAcceptedVideoFile(file)).toBe(false);
  });
});

describe('isAcceptedMediaFile', () => {
  it.each([
    ['audio', { name: 'talk.mp3', type: 'audio/mpeg' }],
    ['video', { name: 'talk.mp4', type: 'video/mp4' }],
  ])('accepts %s', (_case, file) => {
    expect(isAcceptedMediaFile(file)).toBe(true);
  });

  it('rejects anything else', () => {
    expect(isAcceptedMediaFile({ name: 'notes.txt', type: 'text/plain' })).toBe(false);
  });
});

describe('canTranscribeAsIs', () => {
  const mp3 = { name: 'talk.mp3', type: 'audio/mpeg', size: 1000 };

  it('accepts small audio', () => {
    expect(canTranscribeAsIs(mp3)).toBe(true);
  });

  it.each([
    ['audio over the transcription limit', { ...mp3, size: MAX_TRANSCRIPTION_BYTES + 1 }],
    ['a video', { name: 'talk.mp4', type: 'video/mp4', size: 1000 }],
    ['a WebM reported as video', { name: 'clip.webm', type: 'video/webm', size: 1000 }],
  ])('rejects %s', (_, file) => {
    expect(canTranscribeAsIs(file)).toBe(false);
  });
});

describe('isTooLong', () => {
  it.each([
    ['exactly the limit', MAX_MEDIA_DURATION_SEC, false],
    ['the limit plus encoder padding', MAX_MEDIA_DURATION_SEC + DURATION_TOLERANCE_SEC, false],
    ['just over the tolerance', MAX_MEDIA_DURATION_SEC + DURATION_TOLERANCE_SEC + 0.01, true],
  ])('%s → %s', (_, durationSec, expected) => {
    expect(isTooLong(durationSec)).toBe(expected);
  });

  it.each([
    [60, 61, false],
    [60, 61.01, true],
    [600, 1200, true],
  ])('with a server limit of %i s: %i s too long → %s', (maxSec, durationSec, expected) => {
    expect(isTooLong(durationSec, maxSec)).toBe(expected);
  });
});

describe('describeDurationLimit', () => {
  it.each([
    [3600, '60 minutes'],
    [60, '1 minute'],
    [1800, '30 minutes'],
    [90, '90 seconds'],
    [1, '1 second'],
  ])('%i s → %s', (maxSec, expected) => {
    expect(describeDurationLimit(maxSec)).toBe(expected);
  });
});

describe('extracted audio settings', () => {
  it('fit the longest allowed recording into one transcription request', () => {
    const bytes = (MAX_MEDIA_DURATION_SEC * EXTRACT_AUDIO_BITRATE_KBPS * 1000) / 8;

    expect(bytes).toBeLessThan(MAX_TRANSCRIPTION_BYTES);
  });
});
