import { describe, expect, it } from 'vitest';

import { isAcceptedAudioFile } from './upload';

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
