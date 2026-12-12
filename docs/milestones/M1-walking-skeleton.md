# M1 — Walking skeleton

**Goal:** the thinnest end-to-end path through the real system. The user picks an audio file in the
browser → the API sends it to OpenAI `gpt-4o-transcribe` → the transcript appears on the page.
Synchronous request, no languages, no video, no auth yet.

**Branch:** `feature/m1-walking-skeleton` → PR into `main`.

Work in the phases below. **After each phase stop, show a short summary of what was created and why,
run the phase's check, and wait for the developer's "ok" before continuing.** Make one commit per phase.

**Cost rule:** automated tests and CI never call OpenAI. Real API calls happen only in the manual check
of Phase 5.

---

## Phase 1 — Shared contract (`@voxscribe/shared`)

- `src/constants/upload.ts`:
  - `MAX_UPLOAD_BYTES = 25 * 1024 * 1024` (OpenAI transcription file limit) — comment with the reason
  - `ACCEPTED_AUDIO_MIME_TYPES` — variants browsers actually send for formats OpenAI accepts
    (`audio/mpeg`, `audio/mp3`, `audio/wav`, `audio/x-wav`, `audio/mp4`, `audio/x-m4a`, `audio/webm`,
    `audio/ogg`, `audio/flac`, `audio/x-flac`)
  - `ACCEPTED_AUDIO_EXTENSIONS` — `.mp3 .wav .m4a .webm .ogg .flac` (fallback: on Windows the browser
    sometimes sends an empty, generic or `video/*` MIME type, e.g. `video/webm` for an audio-only webm)
  - `isAcceptedAudioFile({ name, type })` — true if MIME **or** extension matches (case-insensitive)
- `src/schemas/transcribe.ts` — `TranscribeResponseSchema`
  `{ text: string, model: string, processingMs: number }`
- `src/schemas/error.ts` — add `ApiErrorCodeSchema` (`z.enum`) + `ApiErrorCode` type and use it for
  `code` in `ApiErrorSchema`: `BAD_REQUEST`, `FILE_REQUIRED`, `FILE_TOO_LARGE`, `UNSUPPORTED_MEDIA_TYPE`,
  `UPSTREAM_ERROR`, `UPSTREAM_TIMEOUT`, `NOT_FOUND`, `INTERNAL_ERROR` (keeps the codes M0 already uses).
  A strict enum is fine: web and api are built and deployed together from one origin.
- Unit tests for `isAcceptedAudioFile` and the new schemas.

**Check:** `pnpm nx run shared:test` and `shared:typecheck` pass.

## Phase 2 — Transcription provider layer (`apps/api`)

Ports & adapters: the route depends on an interface, not on OpenAI.

```
src/providers/transcription/
  types.ts     # interface TranscriptionProvider { readonly model: string; transcribe(input): Promise<{ text: string }> }
               # input = { buffer: Buffer, fileName: string, mimeType: string, signal?: AbortSignal }
  errors.ts    # UpstreamError, UpstreamTimeoutError (carry provider name + cause, never the API key)
  openai.ts    # createOpenAiTranscriptionProvider({ apiKey, model, timeoutMs, fetch? }) — official `openai` SDK,
               # `toFile(buffer, fileName)`, response_format 'json'; maps SDK errors → Upstream*Error
  fake.ts      # createFakeTranscriptionProvider({ text?, delayMs?, fail? }) — deterministic, for tests/CI
  index.ts     # createTranscriptionProvider(env) — factory by env
```

- OpenAI client settings:
  - `timeout: timeoutMs` and `maxRetries: 0`. SDK defaults (10 min timeout, 2 retries) could stretch a
    request to several minutes and re-upload a 25 MB file each time; retries are a later, deliberate decision.
  - Error mapping: `APIConnectionTimeoutError` → `UpstreamTimeoutError`; `APIError` (4xx/5xx) and
    connection errors → `UpstreamError`; `APIUserAbortError` (our `signal` fired because the client left)
    is **not** an upstream failure — rethrow it as is (or as a dedicated abort error) so the route can
    tell it apart.
  - `fetch?` is passed to the `OpenAI` constructor — tests inject a fake `fetch`, so the real SDK error
    handling is exercised without network and without extra dependencies (no msw).
- Verify the current `gpt-4o-transcribe` limits in the OpenAI docs (file size and maximum audio
  duration) and record them in a comment next to `MAX_UPLOAD_BYTES`.
- `config/env.ts` (zod) — add:
  - `TRANSCRIPTION_PROVIDER`: `'openai' | 'fake'`, default `'openai'` (production never silently falls
    back to fake text)
  - `OPENAI_API_KEY`: **required only when** provider is `openai` (discriminated union or `superRefine`),
    with a clear startup error message if missing
  - `OPENAI_TRANSCRIBE_MODEL`: default `'gpt-4o-transcribe'`
  - `TRANSCRIBE_TIMEOUT_MS`: default `120000`
- Update `.env.example`: `TRANSCRIPTION_PROVIDER=fake`, so a fresh clone (`cp .env.example .env && pnpm dev`)
  starts without a key (keeps the M0 DoD); remove the "unused in M0" comment for the OpenAI key;
  the Anthropic key stays unused until M2.
- Tests: fake provider behaviour; OpenAI provider with an injected fake `fetch` — success maps to
  `{ text }`, timeout → `UpstreamTimeoutError`, 4xx/5xx → `UpstreamError`, aborted signal → abort error
  (not `UpstreamError`); env validation (openai without key fails, fake without key passes).

**Check:** `pnpm nx run api:test` passes with no network access.

## Phase 3 — `POST /api/transcribe`

- `createApp({ logger, version, transcriptionProvider, maxUploadBytes? })` — explicit dependencies
  instead of the whole `env`, so tests pass the fake provider and a small upload limit.
  `maxUploadBytes` defaults to `MAX_UPLOAD_BYTES`. `server.ts` builds the real provider via the factory.
- `routes/transcribe.ts`:
  - multer (latest 2.x), **memory storage**, single field `file`, `limits: { fileSize: maxUploadBytes, files: 1 }`
    (memory is fine for M1; M3 moves to disk/streaming — note it in Follow-ups)
  - no file → 400 `FILE_REQUIRED`; `isAcceptedAudioFile` false → 415 `UNSUPPORTED_MEDIA_TYPE`
  - calls the provider with an `AbortSignal` that fires when the client goes away:
    `res.on('close', () => { if (!res.writableEnded) controller.abort() })`.
    **Not** `req.on('close')` — since Node 16 it fires as soon as the request body has been consumed
    (i.e. right after multer finishes), which would abort every upstream call.
  - client abort is not an error: no response is sent, log at `info`, no 5xx in the logs
  - success → 200, body validated with `TranscribeResponseSchema` before sending
- `middleware/error-handler.ts` — map: multer `LIMIT_FILE_SIZE` → 413 `FILE_TOO_LARGE`; any other
  `MulterError` (unexpected field, too many files) and malformed multipart → 400 `BAD_REQUEST`;
  `UpstreamTimeoutError` → 504 `UPSTREAM_TIMEOUT`; `UpstreamError` → 502 `UPSTREAM_ERROR`
  (generic user-facing message; details only in the log).
- Logging: one info line per transcription — `requestId`, file size, MIME type, model, `processingMs`, status.
  **Never log the transcript text, the file name (may contain personal data) or the API key.**
  (Full audit log is M6.)
- Tests (supertest + fake provider): 200 happy path matches schema; 400 `FILE_REQUIRED` without file;
  400 `BAD_REQUEST` for a wrong field name; 415 for `.txt`; 413 for an oversized buffer (small
  `maxUploadBytes`); 502 when the fake fails; 504 on fake timeout; every error body matches
  `ApiErrorSchema` and carries `requestId`. Test files are in-memory buffers — no binary fixtures in the repo.

**Check:** with `TRANSCRIPTION_PROVIDER=fake` in `.env`, run the API and
`curl.exe -F "file=@sample.mp3" http://localhost:3000/api/transcribe` returns the fake text
(`curl.exe`, not `curl` — in PowerShell 5.1 `curl` is an alias for `Invoke-WebRequest`;
`sample.mp3` is any local audio file, not committed).

## Phase 4 — Web: upload and result (`apps/web`)

- `api/client.ts` — `FormData` bodies already work (`init` is passed to `fetch` as is; do **not** set
  `Content-Type` manually — the browser adds the boundary). Changes:
  - type `ApiRequestError.code` as `ApiErrorCode | 'HTTP_ERROR' | 'INVALID_RESPONSE' | 'NETWORK_ERROR'`
  - a rejected `fetch` (network failure, `TypeError`) → `ApiRequestError` with `NETWORK_ERROR`
- `api/transcribe.ts` — `useTranscribeMutation()` (TanStack Query `useMutation`), response parsed with `TranscribeResponseSchema`.
- `features/transcribe/`:
  ```
  TranscribeForm.tsx     # <input type="file" accept=…> built from shared constants, client-side validation
                         # (type + size) with an inline message, "Transcribe" button disabled while pending
  TranscriptResult.tsx   # transcript in a readable block, "Copy" button (navigator.clipboard), model + time
  errorMessages.ts       # ApiRequestError code → human message (in English for now; i18n is M7)
  ```
- `HomePage.tsx` — tagline, the form, result/error area.
- Move the API status badge from `HomePage` to the header in `RootLayout` — it is app status, not page content.
- States: idle → pending (spinner + "Transcribing… this can take up to a minute") → success | error.
- Accessibility: label on the file input; `aria-live="polite"` on the pending/error status; on success
  focus moves to the result heading (`tabIndex={-1}`) instead of a live region, to avoid a double announcement.
- Tests (Vitest + RTL): wrong file type shows the validation message and makes no request; success
  renders text (mocked `fetch`); `FILE_TOO_LARGE` from the API shows the friendly message;
  network failure shows the friendly message; button disabled while pending.

**Check:** with `TRANSCRIPTION_PROVIDER=fake`, `pnpm dev` → pick an mp3 → fake text appears.

## Phase 5 — Real run + docs

- **Manual check with the real key** (developer runs it, not CI): set `TRANSCRIPTION_PROVIDER=openai` and
  `OPENAI_API_KEY` in `.env`, transcribe a short (≤1 min) English mp3 and a ~10 min one. Record approximate
  time in the PR description.
- `README.md` — features list (transcription works), env variables table, how to run with the fake provider
  (the default in `.env.example`) and how to switch to OpenAI.
- `docs/adr/0002-ai-providers-behind-interfaces.md` — context (vendor lock-in, testability, cost of real calls in CI),
  decision (provider interfaces + factory + fake), alternatives (calling the SDK directly in routes;
  Vercel AI SDK; LangChain abstraction), consequences.
- Mark M1 as done in the README roadmap.

---

## Definition of Done

- [x] Real mp3 → real English transcript in the browser via `gpt-4o-transcribe`
- [x] With `TRANSCRIPTION_PROVIDER=fake` the whole app works without a key and without network;
      a fresh clone with the copied `.env.example` starts as before
- [x] All error cases return the `ApiError` shape with a proper HTTP status and a friendly UI message
- [ ] `pnpm lint`, `typecheck`, `test`, `build`, `format:check` — green; CI green on the PR (CI uses the fake provider)
- [x] No transcript text, file names or secrets in logs
- [x] README updated, ADR-0002 in place

## Out of scope for M1

Language selection, translation/summary, Claude API, video files, ffmpeg, async jobs/SSE, auth,
drag-and-drop, cancel button, retries to the provider, design polish.

## Follow-ups

_(Claude Code: add ideas here instead of implementing them.)_

- Map an upstream 4xx caused by the file itself (OpenAI rejects corrupt/unsupported audio) to a
  client error (e.g. 422) instead of 502 `UPSTREAM_ERROR`.
- Long recordings: `gpt-4o-transcribe` has 2,000 max output tokens (~10–15 min of speech), so a
  file within 25 MB can come back truncated. M3 (server ffmpeg): split audio into chunks and join
  the transcripts, or at least detect and report truncation. Manual check in Phase 5: a 6 min 25 s
  English mp3 came back complete in ~12 s; the limit is still untested on 10+ min recordings.
- Graceful shutdown waits only `SHUTDOWN_TIMEOUT_MS` (10 s), while a synchronous transcription can
  take up to `TRANSCRIBE_TIMEOUT_MS` (120 s) — a deploy kills in-flight requests. Revisit with async
  jobs (M3) and the deploy setup (M5).
