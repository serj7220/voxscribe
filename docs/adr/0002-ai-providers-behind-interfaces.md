# 0002. AI providers behind interfaces, with a fake implementation

- **Status:** Accepted
- **Date:** 2026-10-12

## Context

VoxScribe depends on paid third-party AI services: OpenAI `gpt-4o-transcribe` for speech-to-text
now, the Claude API for translation and summaries from M2 on. That creates three problems:

- **Vendor lock-in.** Models, prices and SDKs change quickly; swapping the speech-to-text vendor
  (or adding a second one) should not touch routes, error handling or the web app.
- **Testability.** Route tests need deterministic results, simulated failures and timeouts, and
  cancellation — without mocking an SDK's internals.
- **Cost and reliability of real calls.** Automated tests and CI must never call a paid API, and
  the app must run locally and in demos without an API key or network.

## Decision

1. Each kind of AI work has a small **provider interface** owned by the API, e.g.
   `TranscriptionProvider { model; transcribe({ buffer, fileName, mimeType, signal }) }`
   (`apps/api/src/providers/transcription/types.ts`); `LlmProvider` follows the same pattern in M2.
2. Providers report failures with **vendor-neutral errors** — `UpstreamError`,
   `UpstreamTimeoutError`, `TranscriptionAbortedError` — and the route maps them to `ApiError`
   codes (502 `UPSTREAM_ERROR`, 504 `UPSTREAM_TIMEOUT`). SDK error types never leave the provider.
3. A **factory** (`createTranscriptionProvider(env)`) picks the implementation from
   `TRANSCRIPTION_PROVIDER` (`openai` | `fake`), validated with zod at startup. The provider is
   passed into `createApp(...)` as a dependency, so tests inject whatever they need.
4. A **fake implementation** is a first-class provider, not a test helper: deterministic text,
   configurable delay, simulated `upstream`/`timeout` failures, honours the abort signal. It is the
   default in `.env.example`; CI uses it. The schema default is `openai`, so a misconfigured
   production server fails at startup instead of silently returning fake transcripts.

## Alternatives considered

- **Calling the OpenAI SDK directly in route handlers** — the least code today, but vendor errors,
  timeouts and retries leak into HTTP code, tests must mock the SDK module, and adding Claude in M2
  would duplicate the pattern. Rejected: a thin interface costs only a few files.
- **Vercel AI SDK** — a unified API over many LLM vendors with streaming helpers. Strong for chat
  and text generation, but it adds a large dependency and its own abstractions, while our
  transcription needs one call; we would still wrap it to keep our error model and the fake.
  Worth revisiting if the project ever needs many LLM vendors or structured streaming.
- **LangChain** — chains, agents and retrieval are far beyond two single-shot calls; heavy
  dependency tree, frequent breaking changes and an extra layer to debug. Rejected.

## Consequences

- **Positive:** routes and the web app depend only on our interfaces and error codes; switching or
  adding a vendor is a new file plus one factory branch.
- **Positive:** the full test suite and CI run offline and free; failure paths (502, 504, client
  abort) are tested through the same fake the app uses.
- **Positive:** a fresh clone works without any API key (`TRANSCRIPTION_PROVIDER=fake`).
- **Negative:** the fake can drift from real vendor behaviour (formats, limits, truncation of long
  recordings). Real calls are covered only by the manual check at the end of each milestone.
- **Negative:** we maintain the error mapping and options (timeouts, retries) ourselves instead of
  getting them from a framework.
