/**
 * Makes one demo fixture: runs a local recording through the real pipeline — the same
 * `prepareAudio` + `processMedia` and providers a job uses — and writes the result, with where the
 * recording comes from, to `apps/web/src/demo/examples/<order>-<id>.json`.
 *
 * Manual only, never in CI: with the real providers it costs money (`.env` keys). The recording
 * itself must be public domain or self-recorded; it is linked from the demo, never committed.
 * See `apps/web/src/demo/README.md` for the recordings used and the exact commands.
 *
 *   pnpm --filter @voxscribe/api demo:fixture --file <path> --order 01 --id <id> \
 *     --mode summary --source en --target de --title "…" --description "…" \
 *     --recording-name "…" --recording-url https://… --licence "Public domain"
 *
 * `--allow-fake` lets it run on the fake providers (a dry run of the script, not a fixture).
 */
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { TranscribeOptionsSchema, TranscribeResponseSchema } from '@voxscribe/shared';

import { loadEnv } from '../src/config/env';
import { createMediaTools } from '../src/media/ffmpeg';
import { withTempDir } from '../src/media/temp-files';
import { createLlmProvider } from '../src/providers/llm';
import { createTranscriptionProvider } from '../src/providers/transcription';
import { prepareAudio } from '../src/services/prepare-audio';
import { processMedia } from '../src/services/process-media';

const EXAMPLES_DIR = path.resolve(import.meta.dirname, '../../web/src/demo/examples');

/** Enough for the formats a demo recording comes in; the pipeline checks the rest. */
const MIME_BY_EXTENSION: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
};

const REQUIRED = [
  'file',
  'order',
  'id',
  'mode',
  'source',
  'title',
  'description',
  'recording-name',
  'recording-url',
  'licence',
] as const;

const { values: args } = parseArgs({
  options: {
    file: { type: 'string' },
    order: { type: 'string' },
    id: { type: 'string' },
    mode: { type: 'string' },
    source: { type: 'string' },
    target: { type: 'string' },
    title: { type: 'string' },
    description: { type: 'string' },
    'recording-name': { type: 'string' },
    'recording-url': { type: 'string' },
    licence: { type: 'string' },
    'allow-fake': { type: 'boolean', default: false },
  },
  strict: true,
});

function fail(message: string): never {
  console.error(`make-demo-fixture: ${message}`);
  process.exit(1);
}

const missing = REQUIRED.filter((name) => args[name] === undefined);
if (missing.length > 0) {
  fail(`missing --${missing.join(', --')}`);
}
// Checked above; the compiler doesn't follow the loop.
const arg = (name: (typeof REQUIRED)[number]) => args[name] ?? '';

if (!/^\d{2}$/.test(arg('order'))) {
  fail('--order must be two digits, e.g. 01 (it sorts the demos)');
}
const options = TranscribeOptionsSchema.safeParse({
  sourceLang: arg('source'),
  mode: arg('mode'),
  targetLang: args.target,
});
if (!options.success) {
  fail(`invalid options: ${options.error.issues.map((issue) => issue.message).join('; ')}`);
}

const env = loadEnv();
if (!args['allow-fake'] && (env.TRANSCRIPTION_PROVIDER === 'fake' || env.LLM_PROVIDER === 'fake')) {
  fail('the providers in .env are fake — a demo shows real results (or pass --allow-fake)');
}

const mediaTools = createMediaTools({
  ffmpegPath: env.FFMPEG_PATH,
  ffprobePath: env.FFPROBE_PATH,
});
const versions = await mediaTools.getVersions();
if (!versions.ffmpeg || !versions.ffprobe) {
  fail('ffmpeg and ffprobe are needed (to read the length and convert the recording)');
}

const filePath = path.resolve(arg('file'));
const mimeType = MIME_BY_EXTENSION[path.extname(filePath).toLowerCase()];
if (!mimeType) {
  fail(`unknown file type; use one of ${Object.keys(MIME_BY_EXTENSION).join(' ')}`);
}

const { response, durationSec } = await withTempDir(
  async (workDir) => {
    const prepared = await prepareAudio(
      {
        file: {
          path: filePath,
          originalName: path.basename(filePath),
          mimeType,
          sizeBytes: (await stat(filePath)).size,
        },
        workDir,
        onStage: (stage) => {
          console.log(`… ${stage}`);
        },
      },
      {
        mediaTools,
        maxSegmentSec: env.TRANSCRIBE_SEGMENT_SEC,
        maxDurationSec: env.MAX_MEDIA_DURATION_SEC,
      },
    );
    const audio = await Promise.all(
      prepared.parts.map(async (part) => ({
        buffer: await readFile(part.path),
        fileName: part.fileName,
        mimeType: part.mimeType,
      })),
    );
    const result = await processMedia(
      {
        audio,
        options: options.data,
        onStage: (stage) => {
          console.log(`… ${stage}`);
        },
      },
      {
        transcriptionProvider: createTranscriptionProvider(env),
        llmProvider: createLlmProvider(env),
        llm: {
          maxOutputTokens: env.LLM_MAX_OUTPUT_TOKENS,
          chunkChars: env.TRANSLATION_CHUNK_CHARS,
          concurrency: env.TRANSLATION_CONCURRENCY,
        },
      },
    );
    return { response: result.response, durationSec: prepared.durationSec };
  },
  { ...(env.TEMP_DIR !== undefined && { baseDir: env.TEMP_DIR }) },
);

if (durationSec === undefined) {
  fail('could not read the length of the recording');
}

// The web app validates the whole fixture (`DemoExampleSchema`); this catches a bad result early.
const fixture = {
  id: arg('id'),
  title: arg('title'),
  description: arg('description'),
  durationSec: Math.round(durationSec * 10) / 10,
  recording: { name: arg('recording-name'), url: arg('recording-url'), licence: arg('licence') },
  result: TranscribeResponseSchema.parse(response),
};

await mkdir(EXAMPLES_DIR, { recursive: true });
const outFile = path.join(EXAMPLES_DIR, `${arg('order')}-${arg('id')}.json`);
await writeFile(outFile, `${JSON.stringify(fixture, null, 2)}\n`);

const { models, processingMs } = response;
console.log(
  `Wrote ${path.relative(process.cwd(), outFile)} — ${String(fixture.durationSec)} s, ` +
    `${Object.values(models).join(' + ')}, ${String(processingMs)} ms` +
    (response.mode === 'transcript'
      ? ''
      : `, ${String(response.usage.llmInputTokens)} → ${String(response.usage.llmOutputTokens)} tokens`),
);
