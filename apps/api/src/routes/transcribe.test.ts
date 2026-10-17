import { ApiErrorSchema, TranscribeResponseSchema } from '@voxscribe/shared';
import { pino } from 'pino';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { type AppOptions, createApp } from '../app';
import { ProviderAbortedError } from '../providers/errors';
import type { LlmProvider } from '../providers/llm';
import { createFakeLlmProvider } from '../providers/llm/fake';
import type { TranscriptionInput, TranscriptionProvider } from '../providers/transcription';
import { createFakeTranscriptionProvider } from '../providers/transcription/fake';
import { createTestJobs } from '../test/create-test-jobs';

const AUDIO = Buffer.from('fake mp3 bytes');
const MP3 = { filename: 'talk.mp3', contentType: 'audio/mpeg' };

function createTestApp(options: Partial<AppOptions> = {}) {
  return createApp({
    logger: pino({ level: 'silent' }),
    version: 'test',
    transcriptionProvider: createFakeTranscriptionProvider(),
    llmProvider: createFakeLlmProvider(),
    llm: { maxOutputTokens: 1000, chunkChars: 12_000, concurrency: 3 },
    jobs: createTestJobs(),
    ...options,
  });
}

/** Sends an upload with the given text fields. */
function upload(app: ReturnType<typeof createTestApp>, fields: Record<string, string> = {}) {
  const req = request(app).post('/api/transcribe');
  for (const [name, value] of Object.entries(fields)) {
    void req.field(name, value);
  }
  return req.attach('file', AUDIO, MP3);
}

/** A provider that never answers on its own — only the abort signal ends the call. */
function hangUntilAborted(signal: AbortSignal | undefined, onAbort: () => void): Promise<never> {
  return new Promise((_resolve, reject) => {
    signal?.addEventListener('abort', () => {
      onAbort();
      reject(new ProviderAbortedError('aborted'));
    });
  });
}

describe('POST /api/transcribe modes', () => {
  it('transcript mode returns no output and makes no LLM call', async () => {
    const complete = vi.fn<LlmProvider['complete']>();
    const app = createTestApp({ llmProvider: { model: 'spy', complete } });

    // A target language in transcript mode is accepted and dropped.
    const response = await upload(app, { mode: 'transcript', targetLang: 'ru' }).expect(200);

    const body = TranscribeResponseSchema.parse(response.body);
    expect(body).toMatchObject({ mode: 'transcript', sourceLang: 'auto' });
    expect(response.body).not.toHaveProperty('output');
    expect(response.body).not.toHaveProperty('targetLang');
    expect(complete).not.toHaveBeenCalled();
  });

  it.each(['translation', 'summary'] as const)(
    '%s mode returns the output, both models and usage',
    async (mode) => {
      const app = createTestApp({
        transcriptionProvider: createFakeTranscriptionProvider({ text: 'Hello.' }),
        llmProvider: createFakeLlmProvider({ transform: () => 'Привет.' }),
      });

      const response = await upload(app, { mode, sourceLang: 'en', targetLang: 'ru' }).expect(200);

      expect(TranscribeResponseSchema.parse(response.body)).toMatchObject({
        mode,
        sourceLang: 'en',
        targetLang: 'ru',
        transcript: 'Hello.',
        output: 'Привет.',
        models: { transcription: 'fake', llm: 'fake' },
        usage: { llmOutputTokens: 2 },
      });
    },
  );

  it('forwards an explicit source language to transcription', async () => {
    const response = await upload(createTestApp(), { sourceLang: 'de' }).expect(200);

    expect(TranscribeResponseSchema.parse(response.body).transcript).toContain('language: de');
  });

  describe('validation', () => {
    it.each([
      [
        'translation without a target language',
        { mode: 'translation' },
        [{ field: 'targetLang', message: 'Choose a target language.' }],
      ],
      [
        'translation into the source language',
        { mode: 'translation', sourceLang: 'ru', targetLang: 'ru' },
        [
          {
            field: 'targetLang',
            message: expect.stringMatching(/nothing to translate/) as unknown,
          },
        ],
      ],
      [
        'an unknown mode',
        { mode: 'karaoke' },
        [{ field: 'mode', message: expect.any(String) as unknown }],
      ],
    ])(
      'rejects %s with 400 and details before any provider call',
      async (_case, fields, details) => {
        const transcribe = vi.fn<TranscriptionProvider['transcribe']>();
        const app = createTestApp({ transcriptionProvider: { model: 'spy', transcribe } });

        const response = await upload(app, fields).expect(400);

        const body = ApiErrorSchema.parse(response.body);
        expect(body.error).toMatchObject({ code: 'VALIDATION_ERROR', details });
        expect(body.error.requestId).toBe(response.get('X-Request-Id'));
        expect(transcribe).not.toHaveBeenCalled();
      },
    );
  });

  it.each([
    ['upstream', 502, 'UPSTREAM_ERROR'],
    ['timeout', 504, 'UPSTREAM_TIMEOUT'],
  ] as const)('maps an LLM %s failure to %i %s', async (fail, status, code) => {
    const app = createTestApp({ llmProvider: createFakeLlmProvider({ fail }) });

    const response = await upload(app, { mode: 'summary', targetLang: 'en' }).expect(status);

    expect(ApiErrorSchema.parse(response.body).error.code).toBe(code);
  });

  it('aborts the in-flight LLM call when the client disconnects', async () => {
    const onAbort = vi.fn();
    const llmProvider: LlmProvider = {
      model: 'hanging',
      complete: ({ signal }) => hangUntilAborted(signal, onAbort),
    };

    // The client gives up after 100 ms and closes the connection.
    await upload(createTestApp({ llmProvider }), { mode: 'translation', targetLang: 'ru' })
      .timeout(100)
      .catch(() => undefined);

    await vi.waitFor(() => {
      expect(onAbort).toHaveBeenCalledOnce();
    });
  });
});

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
      transcribe: ({ signal }: TranscriptionInput) => hangUntilAborted(signal, onAbort),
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

  it('logs one line with the outcome but no transcript, output or file name', async () => {
    const lines: string[] = [];
    const logger = pino({ level: 'info' }, { write: (line: string) => lines.push(line) });
    const app = createTestApp({
      logger,
      transcriptionProvider: createFakeTranscriptionProvider({ text: 'secret transcript' }),
      llmProvider: createFakeLlmProvider({ transform: () => 'secret summary' }),
    });

    await request(app)
      .post('/api/transcribe')
      .field('mode', 'summary')
      .field('targetLang', 'de')
      .attach('file', AUDIO, { filename: 'private-name.mp3', contentType: 'audio/mpeg' })
      .expect(200);

    const output = lines.join('\n');
    expect(output).not.toContain('secret transcript');
    expect(output).not.toContain('secret summary');
    expect(output).not.toContain('private-name');

    const entries = lines
      .map((line) => JSON.parse(line) as { msg?: string })
      .filter((record) => record.msg === 'Transcribe request completed');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      req: { id: expect.any(String) as unknown },
      processing: {
        status: 'completed',
        mode: 'summary',
        sourceLang: 'auto',
        targetLang: 'de',
        sizeBytes: AUDIO.length,
        mimeType: 'audio/mpeg',
        models: { transcription: 'fake', llm: 'fake' },
        promptVersion: 'summarize@1',
        llmCalls: 1,
        usage: { llmInputTokens: expect.any(Number) as unknown },
        processingMs: expect.any(Number) as unknown,
      },
    });
  });
});
