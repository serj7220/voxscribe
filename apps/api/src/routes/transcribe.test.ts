import { ApiErrorSchema, TranscribeResponseSchema } from '@voxscribe/shared';
import { pino } from 'pino';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { type AppOptions, createApp } from '../app';
import { ProviderAbortedError } from '../providers/errors';
import type { TranscriptionInput, TranscriptionProvider } from '../providers/transcription';
import { createFakeTranscriptionProvider } from '../providers/transcription/fake';

const AUDIO = Buffer.from('fake mp3 bytes');
const MP3 = { filename: 'talk.mp3', contentType: 'audio/mpeg' };

function createTestApp(options: Partial<AppOptions> = {}) {
  return createApp({
    logger: pino({ level: 'silent' }),
    version: 'test',
    transcriptionProvider: createFakeTranscriptionProvider(),
    ...options,
  });
}

describe('POST /api/transcribe', () => {
  it('returns the transcript in the shared response shape', async () => {
    // A delay makes the request outlive the upload: if the abort signal were tied to `req`
    // 'close' (fires once the body is read), the fake would be aborted and no response sent.
    const app = createTestApp({
      transcriptionProvider: createFakeTranscriptionProvider({ text: 'Hello.', delayMs: 20 }),
    });

    const response = await request(app)
      .post('/api/transcribe')
      .attach('file', AUDIO, MP3)
      .expect(200);

    const body = TranscribeResponseSchema.parse(response.body);
    expect(body).toMatchObject({
      mode: 'transcript',
      transcript: 'Hello.',
      models: { transcription: 'fake' },
    });
    expect(body.processingMs).toBeGreaterThanOrEqual(0);
  });

  it('passes the file and an abort signal to the provider', async () => {
    const transcribe = vi
      .fn<TranscriptionProvider['transcribe']>()
      .mockResolvedValue({ text: 'ok' });
    const app = createTestApp({ transcriptionProvider: { model: 'spy', transcribe } });

    await request(app).post('/api/transcribe').attach('file', AUDIO, MP3).expect(200);

    expect(transcribe).toHaveBeenCalledOnce();
    const input = transcribe.mock.calls[0]?.[0];
    expect(input).toMatchObject({ fileName: 'talk.mp3', mimeType: 'audio/mpeg' });
    expect(input?.buffer.equals(AUDIO)).toBe(true);
    expect(input?.signal).toBeInstanceOf(AbortSignal);
  });

  it('accepts a known extension with a generic MIME type', async () => {
    await request(createTestApp())
      .post('/api/transcribe')
      .attach('file', AUDIO, { filename: 'talk.m4a', contentType: 'application/octet-stream' })
      .expect(200);
  });

  describe('errors', () => {
    it.each([
      {
        name: 'no file',
        expected: [400, 'FILE_REQUIRED'],
        send: (app: ReturnType<typeof createTestApp>) =>
          request(app).post('/api/transcribe').field('note', 'no file here'),
      },
      {
        name: 'a request without a body',
        expected: [400, 'FILE_REQUIRED'],
        send: (app: ReturnType<typeof createTestApp>) => request(app).post('/api/transcribe'),
      },
      {
        name: 'a file in an unexpected field',
        expected: [400, 'BAD_REQUEST'],
        send: (app: ReturnType<typeof createTestApp>) =>
          request(app).post('/api/transcribe').attach('audio', AUDIO, MP3),
      },
      {
        name: 'malformed multipart',
        expected: [400, 'BAD_REQUEST'],
        send: (app: ReturnType<typeof createTestApp>) =>
          request(app)
            .post('/api/transcribe')
            .set('Content-Type', 'multipart/form-data; boundary=xyz')
            .send('this is not multipart'),
      },
      {
        name: 'a text file',
        expected: [415, 'UNSUPPORTED_MEDIA_TYPE'],
        send: (app: ReturnType<typeof createTestApp>) =>
          request(app).post('/api/transcribe').attach('file', Buffer.from('hello'), {
            filename: 'notes.txt',
            contentType: 'text/plain',
          }),
      },
    ])('returns $expected.0 $expected.1 for $name', async ({ expected: [status, code], send }) => {
      const response = await send(createTestApp()).expect(status as number);

      const body = ApiErrorSchema.parse(response.body);
      expect(body.error.code).toBe(code);
      expect(body.error.requestId).toBe(response.get('X-Request-Id'));
    });

    it('returns 413 FILE_TOO_LARGE for a file over the limit', async () => {
      const app = createTestApp({ maxUploadBytes: 10 });

      const response = await request(app)
        .post('/api/transcribe')
        .attach('file', Buffer.alloc(11), MP3)
        .expect(413);

      const body = ApiErrorSchema.parse(response.body);
      expect(body.error.code).toBe('FILE_TOO_LARGE');
      expect(body.error.requestId).toBe(response.get('X-Request-Id'));
    });

    it.each([
      ['upstream', 502, 'UPSTREAM_ERROR'],
      ['timeout', 504, 'UPSTREAM_TIMEOUT'],
    ] as const)('maps a provider %s failure to %i %s', async (fail, status, code) => {
      const app = createTestApp({
        transcriptionProvider: createFakeTranscriptionProvider({ fail }),
      });

      const response = await request(app)
        .post('/api/transcribe')
        .attach('file', AUDIO, MP3)
        .expect(status);

      const body = ApiErrorSchema.parse(response.body);
      expect(body.error.code).toBe(code);
      expect(body.error.requestId).toBe(response.get('X-Request-Id'));
      expect(body.error.message).not.toMatch(/simulated/i);
    });
  });

  it('aborts the provider call when the client disconnects', async () => {
    const onAbort = vi.fn();
    const transcriptionProvider: TranscriptionProvider = {
      model: 'hanging',
      // Never answers on its own — only the abort signal ends the call.
      transcribe: ({ signal }: TranscriptionInput) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener('abort', () => {
            onAbort();
            reject(new ProviderAbortedError('aborted'));
          });
        }),
    };

    // The client gives up after 100 ms and closes the connection.
    await request(createTestApp({ transcriptionProvider }))
      .post('/api/transcribe')
      .attach('file', AUDIO, MP3)
      .timeout(100)
      .catch(() => undefined);

    // The server notices the closed connection asynchronously, so poll briefly.
    await vi.waitFor(() => {
      expect(onAbort).toHaveBeenCalledOnce();
    });
  });

  it('logs the outcome without the transcript or the file name', async () => {
    const lines: string[] = [];
    const logger = pino({ level: 'info' }, { write: (line: string) => lines.push(line) });
    const app = createTestApp({
      logger,
      transcriptionProvider: createFakeTranscriptionProvider({ text: 'secret transcript' }),
    });

    await request(app)
      .post('/api/transcribe')
      .attach('file', AUDIO, { filename: 'private-name.mp3', contentType: 'audio/mpeg' })
      .expect(200);

    const output = lines.join('\n');
    expect(output).not.toContain('secret transcript');
    expect(output).not.toContain('private-name');

    const entry = lines
      .map((line) => JSON.parse(line) as { msg?: string })
      .find((record) => record.msg === 'Transcription completed');
    expect(entry).toMatchObject({
      req: { id: expect.any(String) as unknown },
      transcription: {
        sizeBytes: AUDIO.length,
        mimeType: 'audio/mpeg',
        model: 'fake',
        status: 'completed',
      },
    });
  });
});
