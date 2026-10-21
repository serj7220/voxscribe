# M3 — Video, async jobs, SSE progress

**Goal:** the user uploads a **video or audio** file of up to ~60 minutes and watches live progress by stage
until the result appears; the job can be cancelled at any moment. Audio is extracted **in the browser**
(ffmpeg.wasm) with a **server-side ffmpeg fallback**. Processing becomes **asynchronous**: the server
returns a `jobId` immediately and streams progress over **Server-Sent Events**.

**Branch:** `feature/m3-video-async-jobs` → PR into `main`.

Work in the phases below. **After each phase stop, show a short summary of what was created and why,
run the phase's check, and wait for the developer's "ок" before continuing.** Make one commit per phase.

**Cost rule (unchanged):** automated tests and CI never call OpenAI or Anthropic. Real calls only in Phase 7.

**Prerequisite (developer, once):** ffmpeg on Windows — `winget install --id Gyan.FFmpeg`, then a new terminal,
`ffmpeg -version` and `ffprobe -version` must work.

---

## Phase 1 — Shared contract (`@voxscribe/shared`)

- `src/constants/media.ts` (extend/replace `upload.ts` from M1, keep exports backward-compatible or update usages):
  - `MAX_TRANSCRIPTION_BYTES = 25 MB` (OpenAI limit — what we may send upstream)
  - `MAX_SERVER_UPLOAD_BYTES = 100 MB` (what the server accepts; matches the Cloudflare proxy body limit we hit in M5)
  - `MAX_CLIENT_VIDEO_BYTES = 500 MB` (largest file we try to process with ffmpeg.wasm; tune in Phase 7)
  - `MAX_MEDIA_DURATION_SEC = 3600`
  - `EXTRACT_AUDIO_BITRATE_KBPS = 48` — comment: 60 min × 48 kbps ≈ 21.6 MB < 25 MB, so **no audio chunking** is needed
  - accepted **video** types/extensions (`video/mp4`, `video/quicktime`, `video/webm`, `video/x-matroska`; `.mp4 .mov .webm .mkv`)
    - `isAcceptedVideoFile`, `isAcceptedMediaFile`
- `src/schemas/job.ts`:
  - `JobStageSchema`: `'queued' | 'extracting' | 'transcribing' | 'translating' | 'summarizing'` (server-side stages)
  - `JobStatusSchema`: `'pending' | 'running' | 'completed' | 'failed' | 'cancelled'`
  - `JobSnapshotSchema`: `{ id, status, stage, progress?: { done, total }, createdAt, updatedAt, result?, error? }`
    (`result` = the M2 `TranscribeResponseSchema`, `error` = `ApiError['error']`)
  - `JobEventSchema` — **discriminated union on `type`**:
    `snapshot` (full `JobSnapshot`) · `stage` (`{ stage }`) · `progress` (`{ stage, done, total }`) ·
    `completed` (`{ result }`) · `failed` (`{ error }`) · `cancelled` (`{}`)
  - `CreateJobResponseSchema`: `{ jobId }`
- `ApiErrorCode` — add `MEDIA_TOO_LONG` (413), `EXTRACTION_FAILED` (422), `JOB_NOT_FOUND` (404),
  `JOB_QUEUE_FULL` (503), `JOB_CANCELLED`.
- Unit tests: media helpers; every event variant parses; unknown `type` fails.

**Check:** `pnpm nx run shared:test` and `shared:typecheck` pass.

## Phase 2 — Server media tooling (`apps/api`)

```
src/media/temp-files.ts   # createTempDir(), withTempDir(fn) — os.tmpdir()/voxscribe/<uuid>, removed in finally
src/media/ffmpeg.ts       # probeDuration(path, signal), extractAudio(input, output, { bitrateKbps, signal })
```

- Call ffmpeg/ffprobe with `child_process.spawn(bin, argsArray)` — **never** a shell string, never `exec`
  (file names come from users). Do **not** use `fluent-ffmpeg` (archived). Explain both choices in the summary.
- Extraction: mono, 16 kHz, mp3 at `EXTRACT_AUDIO_BITRATE_KBPS`; `-vn`; `AbortSignal` kills the process;
  non-zero exit → `MediaProcessingError` with ffmpeg's last stderr lines (logged, not returned to the client).
- `config/env.ts` — add `FFMPEG_PATH` / `FFPROBE_PATH` (default `ffmpeg` / `ffprobe`), `TEMP_DIR` (optional),
  `MAX_CONCURRENT_JOBS` (default `2`), `MAX_QUEUED_JOBS` (default `10`), `JOB_TTL_MS` (default `1800000`).
- Startup check: if ffmpeg/ffprobe are missing, log a **warning** (server fallback disabled) — don't crash.
- Tests:
  - unit: argument building (snapshot of the args array), abort kills the child (mocked `spawn`)
  - integration (real ffmpeg): generate a 3-second fixture in the test with ffmpeg's `lavfi` sine source
    (**no binary fixtures committed**), probe → ~3 s, extract → valid mp3; **skip** with a clear message if ffmpeg is absent
- CI: install ffmpeg in the workflow (`apt-get install -y ffmpeg`) so the integration test runs there.

**Check:** `pnpm nx run api:test` passes locally (Windows) and the integration test is not skipped.

## Phase 3 — Job system (`apps/api`)

```
src/jobs/job-store.ts    # in-memory Map<jobId, Job>; per-job EventEmitter; TTL cleanup of finished jobs
src/jobs/job-runner.ts   # queue + concurrency limit (MAX_CONCURRENT_JOBS); AbortController per job
src/jobs/types.ts
```

- Job lifecycle: `pending/queued` → `running` (stages) → `completed | failed | cancelled`. Queue full → `JOB_QUEUE_FULL`.
- `processMedia` (from M2) gets an `onProgress` callback and a `signal`; stages it reports:
  `extracting` (server fallback only) → `transcribing` → `translating` with `{ done, total }` chunks | `summarizing`.
- Every state change emits a `JobEvent` (validated with the shared schema in dev/test).
- Cancel: abort the controller → ffmpeg killed, upstream HTTP calls aborted, temp files removed, status `cancelled`.
- Temp files are deleted in `finally` on **every** path (success, failure, cancel). Uploaded media and texts
  are never kept after the job; only the result in memory until TTL.
- Duration check with `probeDuration` before any upstream call → `MEDIA_TOO_LONG`.
- Leave a typed `ownerId?: string` on the job (filled in M4) — note it in Follow-ups, don't implement auth.
- Tests (fakes + `vi` fake timers): lifecycle events in order; concurrency never exceeds the limit; queue full;
  cancel while queued and while running (fake provider sees the abort); temp dir removed on all paths;
  TTL removes finished jobs; translation progress reports `done/total`.

**Check:** `pnpm nx run api:test` passes.

## Phase 4 — API endpoints

| Method & path              | Does                                                                                                                                                        | Success             |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| `POST /api/jobs`           | multipart `file` + M2 options; multer **disk** storage into the job temp dir, limit `MAX_SERVER_UPLOAD_BYTES`; accepts audio **and** video; creates the job | `202 { jobId }`     |
| `GET /api/jobs/:id`        | current snapshot                                                                                                                                            | `200 JobSnapshot`   |
| `GET /api/jobs/:id/events` | SSE stream                                                                                                                                                  | `text/event-stream` |
| `DELETE /api/jobs/:id`     | cancel                                                                                                                                                      | `204`               |

- Remove `POST /api/transcribe` (one code path; the web app moves to jobs in this milestone).
- Server decides per upload: audio ≤ 25 MB → transcribe as is; video or audio > 25 MB → `extractAudio` first.
- **SSE details** (explain each in the summary): headers `Content-Type: text/event-stream`,
  `Cache-Control: no-cache`, `X-Accel-Buffering: no`; first event = `snapshot` (makes reconnects idempotent);
  heartbeat comment every 15 s (proxies close idle connections — Cloudflare after ~100 s);
  stream ends after a terminal event; listener removed on `req.on('close')` (no leaks).
- Validation errors (options, type, size) happen **before** a job is created → normal 4xx `ApiError`.
- Tests: create → 202; unknown id → 404 `JOB_NOT_FOUND`; delete → 204 and the stream emits `cancelled`;
  SSE: start the app on port 0, read the stream with `fetch` + `eventsource-parser` (dev dep), assert
  `snapshot → stage… → completed`; each event parses with `JobEventSchema`; client disconnect removes the listener.

**Check:** with fake providers, `curl -N http://localhost:3000/api/jobs/<id>/events` shows events arriving live.

## Phase 5 — Web: browser-side audio extraction (`apps/web`)

- `@ffmpeg/ffmpeg` + `@ffmpeg/util`, **single-threaded core**, core files **self-hosted** (served by Vite from the
  package via `?url` imports or copied to `public/` — no CDN; it matters for CSP in M8).
  Explain why single-threaded: the multi-threaded core needs `SharedArrayBuffer` → COOP/COEP headers on the whole site.
- **Lazy loading:** ffmpeg.wasm is imported dynamically only when a video (or audio > 25 MB) is chosen —
  it must not be in the main bundle (check the build output and mention the chunk size).
- `features/media/extract-audio.ts` — `extractAudio(file, { onProgress, signal })`: same output settings as the
  server (mono, 16 kHz, 48 kbps mp3), returns a `File`; `signal` terminates ffmpeg.
- Decision rule (`features/media/plan-upload.ts`, pure function + unit tests):
  1. audio ≤ 25 MB → upload as is
  2. video or audio > 25 MB and ≤ `MAX_CLIENT_VIDEO_BYTES` → extract in the browser, upload the mp3
  3. browser extraction fails/unsupported and file ≤ `MAX_SERVER_UPLOAD_BYTES` → upload original (server fallback)
  4. otherwise → friendly "file too large" error, nothing uploaded
- **Upload with progress:** `fetch` has no upload progress — use `XMLHttpRequest` (`upload.onprogress`) wrapped in
  a promise with `AbortSignal` support; explain this in the summary.
- Tests: `plan-upload` table tests for every branch; upload helper with a mocked XHR (progress events, abort).
  (ffmpeg.wasm itself is not unit-tested — covered by the manual run and Playwright later.)

**Check:** `pnpm build` — ffmpeg is in a separate lazy chunk; in the browser, a short mp4 is converted locally
(Network tab shows the small mp3 being uploaded, not the video).

## Phase 6 — Web: job tracking, progress UI, cancel

- `api/jobs.ts`:
  - `useCreateJobMutation()` — the XHR upload from Phase 5, returns `jobId`
  - `useJobEvents(jobId)` — `EventSource` on `/api/jobs/:id/events`; every message parsed with `JobEventSchema`;
    events **written into the TanStack Query cache** (`setQueryData(['job', id], …)`) so components read one
    source of truth via `useQuery`; `EventSource` closed on terminal event and in the `useEffect` cleanup
    (must behave under React StrictMode double-mount — explain how)
  - `useCancelJobMutation()` — `DELETE`
- `features/transcribe/ProgressStepper.tsx` — client + server stages in one list:
  Preparing → Extracting audio (%) → Uploading (%) → Transcribing → Translating (n/m) | Summarizing → Done.
  Skipped stages are not shown (e.g. no extraction for small audio). `aria-live="polite"` announces stage changes.
- Cancel button available in every stage: aborts browser extraction, the upload, or the server job — whichever is active.
- The form is disabled while a job runs; after completion `ResultView` from M2 shows the result.
- `errorMessages.ts` — new codes (`MEDIA_TOO_LONG`, `EXTRACTION_FAILED`, `JOB_QUEUE_FULL`, …).
- Tests (RTL; mocked `EventSource` class and XHR): stepper reflects a scripted event sequence; translation
  shows `2/5`; cancel during upload aborts and calls nothing else; cancel while running calls `DELETE`;
  unmount closes the `EventSource`; `failed` event shows the friendly message.

**Check:** with fake providers (set `delayMs` so stages are visible), `pnpm dev` → the whole flow with live progress and cancel.

## Phase 7 — Real run + docs

- **Manual check with real keys** (developer): 20-min English video → Russian summary; 10-min video → Russian
  translation (chunk progress visible); the same video with browser extraction disabled (dev toggle or a
  query flag) → server fallback works; cancel mid-transcription; a file over 60 min → `MEDIA_TOO_LONG` before
  any upstream call. Put timings (browser extraction vs server extraction, total) and the ffmpeg.wasm chunk size in the PR.
- If 500 MB is too much for the browser in practice, lower `MAX_CLIENT_VIDEO_BYTES` and note it.
- `README.md` — video support, ffmpeg prerequisite (Windows/Linux), job API table, progress screenshot/GIF placeholder.
- `docs/adr/0004-async-jobs-and-sse.md` — polling vs SSE vs WebSockets; in-memory jobs and the single-instance
  constraint (what changes on AWS/serverless); consequences.
- `docs/adr/0005-audio-extraction-in-browser.md` — browser-first with server fallback; single-threaded core;
  48 kbps mono → no audio chunking under 60 min; size limits and why.
- Mark M3 as done in the README roadmap.

## Phase 8 — Transcription in segments (added after the first real run)

Found in the Phase 7 real run: a 25 min 48 s video (9.3 MB mp3) was refused by OpenAI —
`audio duration 1548.78 seconds is longer than 1400 seconds which is the maximum for this model` —
and the user saw "try again later" (`UPSTREAM_ERROR`). Agreed with the developer: split on the
server into ~10-minute segments, ADR-0006.

- `TRANSCRIBE_SEGMENT_SEC` (default 600, max 1380). `prepareAudio` returns `parts`: one file, or
  equal segments (`planSegmentSec`) written by `mediaTools.splitAudio` (ffmpeg segment muxer,
  `-c copy`, mp3 demuxer only). Long non-mp3 audio is extracted to mp3 first.
- `services/transcribe.ts` — `transcribeSegments`: sequential, the previous transcript's tail as
  OpenAI's `prompt`, `{ done, total }` progress on the `transcribing` stage; the web stepper shows `n/m`.
- OpenAI 400/413/415/422 → `UpstreamRejectedError` → `422 MEDIA_REJECTED` (new shared error code).
- Job log line: `transcriptionCalls`.
- Tests: split args + real-ffmpeg split, segment planning, prepare paths, sequential transcription
  with prompt/progress, runner end-to-end with fake segments, 4xx mapping, env cap, stepper `n/m`.

**Check:** `pnpm nx run-many -t lint typecheck test`; then rerun real scenario 1 (25-min video).

## Phase 9 — Duration check in the browser (added after real-run scenario 5)

Found in real-run scenario 5: a 1:25:45 recording was extracted in the browser (cut at 60:02),
uploaded (21.6 MB) and only then refused by the server with `MEDIA_TOO_LONG`. Agreed with the
developer: tell the user as soon as the file is chosen.

- `features/media/probe-duration.ts` — `readDuration(file)`: a `<video preload="metadata">` on an
  object URL reads the container's duration (milliseconds, no ffmpeg.wasm). `undefined` for
  `Infinity`/`NaN`/0 (MediaRecorder WebM), a load error (a codec the browser doesn't play) or after
  a 5 s timeout. `probeDuration` caches the promise per `File` (`WeakMap`): the form re-validates the
  file on every field change.
- Form schema: an async `.refine` on `file` → `MEDIA_TOO_LONG` message under the field, the submit
  button disabled; "Checking the file…" while it runs. The size refine now aborts, so a too-large file
  is not probed.
- `DURATION_TOLERANCE_SEC` and `isTooLong()` moved to `@voxscribe/shared` — one rule for the browser
  and the server.
- The browser value is a hint, not a check: when it is unknown nothing changes, and the server's
  ffprobe check stays the one we rely on.
- Also: the real-ffmpeg integration test got a 30 s timeout — on Windows the split test takes ~3.3 s
  alone and went over the default 5 s with the other test files running in parallel.

**Check:** `pnpm nx run-many -t lint typecheck test`; in the browser: the 1:25:45 file is refused right
after choosing it, a file under 60 min passes, a MediaRecorder WebM still goes through.

---

## Definition of Done

- [x] Video and audio up to 60 min work end to end with live progress by stage
- [x] Browser extraction is the default; server fallback works; ffmpeg.wasm is lazy-loaded
- [x] Cancel works at every stage and leaves no temp files and no running upstream calls
- [x] SSE survives reconnects (snapshot first) and is not cut by idle proxies (heartbeat)
- [x] All events are validated with shared zod schemas on both sides
- [x] Fake providers: whole flow without keys/network; CI green, including the ffmpeg integration test
- [x] No media, transcript or output text kept after a job or written to logs
- [x] README updated, ADR-0004, ADR-0005 and ADR-0006 in place

## Out of scope for M3

Auth and job ownership (M4), deployment (M5), audit log (M6), drag-and-drop and design polish (M7), Playwright (M8),
subtitles/timestamps, resumable uploads, persistence of jobs across restarts.

## Follow-ups

_(Claude Code: add ideas here instead of implementing them.)_

- M4: set `ownerId` on jobs; only the owner may read events or cancel.
- Jobs are lost on restart and tied to one instance — acceptable on one Hetzner server, see ADR-0004.
- Server ffmpeg has no time limit of its own: a stuck process stops only on cancel. Consider a per-job
  deadline and ffmpeg resource limits (`-threads`, container CPU/memory caps) in M5/M8.
- The "ffmpeg integration test skipped" warning is visible only with `--reporter=verbose` (Vitest hides
  console output of skipped files); in CI the test fails instead of skipping, so nothing is lost there.
- Phase 4 deviations (agreed): `POST /api/transcribe` stays until **Phase 6** and is removed together with
  the web switch to jobs, so every commit is a working app. The SSE listener is removed on `res` 'close',
  not `req` 'close' (since Node 16 `req` 'close' fires once the request is read — found in M2). Added
  `FAKE_DELAY_MS` (fake providers' latency, for visible stages in local runs) and a `runner.cancelAll()`
  on shutdown (temp dirs removed, SSE streams end, so `server.close()` isn't held open).
- M4 (budget): on the direct path (audio ≤ 25 MB) the duration comes from the container's metadata, which
  the client controls — a crafted file can understate its length. Only our own ffmpeg output (`-t` cap)
  is trustworthy. Options: always re-mux/re-encode on the server, or rely on per-user budgets.
- The direct path still sends the original file name to OpenAI (as in M1); a neutral `audio.<ext>` would
  leak less.
- Phase 5 notes: `@ffmpeg/core` (the self-hosted single-threaded core) added next to `@ffmpeg/ffmpeg`;
  `@ffmpeg/util` is not needed (same-origin `?url` imports instead of `toBlobURL`, WORKERFS mount instead
  of `fetchFile`). Until Phase 6 the form still posts to the old `/api/transcribe`: a video whose browser
  extraction fails falls back to uploading the original, which that route answers with 415. The rule
  "audio ≤ 25 MB goes as is" is now `canTranscribeAsIs` in `@voxscribe/shared` (browser and server).
- Phase 6 notes: `POST /api/transcribe` is removed (API route + tests, web client); `createApp` now takes
  only `jobs` (+ upload limit, temp dir, heartbeat). The job query doesn't fetch on its own — the SSE
  snapshot fills it; a GET runs only when the stream is refused (e.g. an expired job → `JOB_NOT_FOUND`).
- M7 (UX): leaving or reloading the page while a job runs stops the browser part, but the server job
  keeps running (and costs money) until it finishes; the job id is lost on reload. Options: `DELETE` via
  `navigator.sendBeacon` on `pagehide`, or keep the id in `sessionStorage` and resume the stream (the
  snapshot-first stream already supports that).
- Translation progress can jump (1/4 → 3/4): chunks run in parallel (`TRANSLATION_CONCURRENCY`) and
  finish together. Expected; mention in the README if it confuses anyone.
- ~~`FILE_TOO_LARGE` says "500 MB"; without WebAssembly the real limit is 100 MB.~~ Fixed after the
  real run (it showed up with `?extraction=server`): the message names the limit that applies.
- Real run, scenario 3: server extraction took ~2 s against ~29 s in the browser, but the upload
  ran over localhost. Compare again over a real network after the M5 deploy.
- The main web bundle is ~493 kB (153 kB gzip) — check what's in it (React Query devtools in production?)
  in M7/M8.
- **Separate ticket right after M3 (before M4): "Summarize" button on a finished result.** One extra LLM
  call, no new transcription or translation. `POST /api/jobs/:id/summary` summarizes the transcript stored
  in the job's result (never text sent by the client — that would be a free Claude proxy). Transcript
  mode → summary in the source language; translation mode → summarize the _original transcript_ into the
  target language (same cost, translation errors don't compound). `sourceLang: 'auto'` needs a
  "summarize in the language of the text" prompt variant (`summarize@2` + snapshot). After the TTL or a
  restart → `JOB_NOT_FOUND`; the UI must handle it. M4 adds the `ownerId` check.
- Phase 8 (segments): cuts are by time, not at pauses — a word at a boundary may be garbled or
  doubled. Options: cut at the nearest silence (`silencedetect`), or overlap + de-duplicate.
  Segments run sequentially (for the `prompt` context): an hour means 6 requests in a row; if the
  wait matters, run them in parallel without context, or with a small concurrency.
- Phase 8 real run: one transcript of a 25-min meeting had two passages repeated almost verbatim;
  a rerun of the same file had none — non-deterministic model output, not the seams. If it shows
  up again: log per-segment text lengths (never the text) to locate the seams, try `temperature: 0`,
  and compare with the `prompt` context off.
- M4: make the 60-minute limit configurable (`MAX_MEDIA_DURATION_SEC` in `.env`, next to the budget
  limits). A server-only setting isn't enough — the browser caps its extraction and names the limit —
  so the server should publish it (`GET /api/config`, shared schema) and the web read it. Also let the
  server split an mp3 with a known duration directly even above 25 MB (over ~69 min at 48 kbps it is
  re-extracted first today).
- Real run: names and domain terms are sometimes misheard by the speech model, and the translation
  carries the error over (a wrong word stays wrong in Russian). Idea for M7: an optional
  "names and terms" field — passed to OpenAI as part of `prompt` (it is meant for vocabulary) and
  to the LLM as a glossary inside tags.
- Phase 8: the direct path trusts the container's duration for the split decision; a file that
  understates it is refused by OpenAI and now fails with `MEDIA_REJECTED` (no retry, no hang).
- The same 4xx → `MEDIA_REJECTED` mapping doesn't exist for Anthropic yet (a 400 there means our
  prompt is wrong — a bug, so `UPSTREAM_ERROR` is right for now).
- `/api/health` polling is logged with all request headers at `info` — noisy in the dev log (see the
  pino-http `customLogLevel`/`redact` follow-up for the template).
- Real run, scenario 4: the `Job cancelled|failed` log line says neither the stage the job stopped
  at nor how many paid calls it made (a cancel at 3/5 had paid for three segments and aborted a
  fourth). Log `stage` and `transcriptionCalls`/`llmCalls` for every outcome, not only `completed` —
  needed for budget protection (M4) and the audit log (M6).
- No favicon: every page load logs a 404 in the console. Add one in M7 (also a **[template]** item).
- README has no screenshot or GIF of the progress stepper yet (the `TODO(M3)` comment was removed).
  Record one for the M7 UX pass or the M9 showcase, with fake providers and `FAKE_DELAY_MS`.
- Per-job `EventEmitter` keeps Node's default of 10 listeners — more than 10 SSE clients on one job log a
  leak warning. Fine with owner-only access (M4).
