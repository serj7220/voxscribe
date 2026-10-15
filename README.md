# VoxScribe

[![CI](https://github.com/serj7220/voxscribe/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/serj7220/voxscribe/actions/workflows/ci.yml)

Upload a video or audio file — get a transcript, a translation or a summary in any language.

> **Status: 🚧 work in progress.** Audio transcription, translation and summaries work end to end;
> video, background jobs and sign-in are coming in the next milestones — see the [roadmap](#roadmap).

## Features

- Upload an audio file (mp3, wav, m4a, webm, ogg, flac; up to 25 MB) and choose what you need:

  | Mode            | Result                                                        | AI calls                     |
  | --------------- | ------------------------------------------------------------- | ---------------------------- |
  | **Transcript**  | The text in the spoken language                               | OpenAI `gpt-4o-transcribe`   |
  | **Translation** | The full text in the target language                          | + Claude, one call per chunk |
  | **Summary**     | A 1–2 sentence gist and 3–7 key points in the target language | + Claude, one call           |

- Languages: English, Russian, Ukrainian, Spanish, German, French, Polish. The spoken language can be
  picked explicitly (passed to the speech model for better accuracy) or detected automatically.
- Long transcripts are translated in chunks, in parallel, and joined back in order
  ([ADR-0003](docs/adr/0003-llm-step-chunking-and-prompts.md))
- One zod schema from `@voxscribe/shared` validates the options in the browser form and in the API
- Friendly error messages for unsupported or too large files, invalid options, provider failures
  and timeouts
- Fake providers: the app runs locally without API keys and without network

## Planned features

- Upload video; audio is extracted in the browser (ffmpeg.wasm) with a server-side fallback
- Long files processed as background jobs with live progress (Server-Sent Events)
- Sign-in via SSO (OpenID Connect) and budget protection for paid AI calls
- Structured audit log of usage and an admin view

## Tech stack

| Area      | Choice                                                                                  |
| --------- | --------------------------------------------------------------------------------------- |
| Monorepo  | pnpm workspaces, Nx (task runner and cache)                                             |
| Language  | TypeScript (strict) everywhere, ESM                                                     |
| Web       | React 19, Vite, React Router, TanStack Query, react-hook-form, Tailwind CSS v4          |
| API       | Node.js 24, Express 5, pino, tsdown                                                     |
| Contract  | zod schemas in `@voxscribe/shared`, validated on both sides of every call               |
| Testing   | Vitest, React Testing Library, supertest                                                |
| Quality   | ESLint (typescript-eslint, type-aware), Prettier, husky + lint-staged, commitlint       |
| CI        | GitHub Actions                                                                          |
| Hosting\* | Docker on a Hetzner server behind Caddy, DNS via Cloudflare                             |
| AI        | OpenAI `gpt-4o-transcribe` for speech-to-text, Claude API for translation and summaries |

\* Planned, not implemented yet.

Prompts for translation and summaries are versioned TypeScript modules in
[`apps/api/src/prompts`](apps/api/src/prompts); the transcript is always wrapped in tags and treated
as data, never as instructions.

## Monorepo layout

```
apps/
  web/        @voxscribe/web    — React SPA (Vite)
  api/        @voxscribe/api    — Express BFF: health, jobs, auth, AI providers
packages/
  shared/     @voxscribe/shared — zod schemas + inferred types: the API contract
docs/
  adr/        Architecture Decision Records
  milestones/ Milestone specs
```

The web app and the API are served from one origin: the SPA calls `/api/*`. In development, Vite
proxies `/api` to the API on port 3000. Architecture decisions are recorded in [`docs/adr`](docs/adr).

## Getting started

### Prerequisites

- **Node.js 24** (see [`.nvmrc`](.nvmrc))
- **pnpm** via Corepack — the version is pinned in `package.json` (`packageManager`):

  ```sh
  corepack enable
  ```

Works on Windows (PowerShell), macOS and Linux — all scripts are cross-platform.

### Install and run

```sh
pnpm install

# Copy the environment template (PowerShell: Copy-Item .env.example .env)
cp .env.example .env

pnpm dev
```

Open http://localhost:5173, pick an audio file, a mode and the languages, and submit. The API
itself runs on http://localhost:3000 (`GET /api/health`, `POST /api/transcribe`).

Out of the box `.env` uses **fake** providers for both steps: no API keys, no network, no cost.
The fake transcript describes the uploaded file and the language it was asked for; the fake
translation or summary is `[fake] ` followed by the prompt that would have been sent to Claude.
Automated tests and CI use the same fakes.

### Real AI providers

Each step is switched separately in `.env` (restart `pnpm dev` afterwards):

```sh
# Speech-to-text with OpenAI
TRANSCRIPTION_PROVIDER=openai
OPENAI_API_KEY=sk-...

# Translation and summary with Claude
LLM_PROVIDER=anthropic
ANTHROPIC_API_KEY=sk-ant-...
```

Transcript mode never calls the LLM, so `TRANSCRIPTION_PROVIDER=openai` with `LLM_PROVIDER=fake` is
a cheap way to try real transcription. Keys stay on the server — the browser only talks to `/api`.
If a real provider is selected without its key, the API refuses to start and names the missing
variable. Why providers sit behind an interface:
[ADR-0002](docs/adr/0002-ai-providers-behind-interfaces.md).

### API example

`POST /api/transcribe` takes multipart form data: `file`, plus the optional text fields `sourceLang`
(a language code or `auto`, default `auto`), `mode` (`transcript` | `translation` | `summary`,
default `transcript`) and `targetLang` (required for `translation` and `summary`).

```sh
curl -F "file=@talk.mp3" -F "mode=summary" -F "targetLang=ru" http://localhost:5173/api/transcribe
```

Invalid options return `400 VALIDATION_ERROR` with a `details` list of `{ field, message }`.

### Environment variables

Read by the API from the root `.env` and validated at startup (the process exits on invalid values).

| Variable                  | Default             | Description                                                              |
| ------------------------- | ------------------- | ------------------------------------------------------------------------ |
| `PORT`                    | `3000`              | API port                                                                 |
| `LOG_LEVEL`               | `info`              | pino level: `fatal`, `error`, `warn`, `info`, `debug`, `trace`, `silent` |
| `NODE_ENV`                | `development`       | `production` switches logs from pretty output to JSON                    |
| `TRANSCRIPTION_PROVIDER`  | `openai`\*\*        | `openai` or `fake`                                                       |
| `OPENAI_API_KEY`          | —                   | Required when `TRANSCRIPTION_PROVIDER=openai`                            |
| `OPENAI_TRANSCRIBE_MODEL` | `gpt-4o-transcribe` | OpenAI speech-to-text model                                              |
| `TRANSCRIBE_TIMEOUT_MS`   | `120000`            | Timeout of one transcription call; the client gets 504 after it          |
| `LLM_PROVIDER`            | `anthropic`\*\*     | `anthropic` or `fake`                                                    |
| `ANTHROPIC_API_KEY`       | —                   | Required when `LLM_PROVIDER=anthropic`                                   |
| `ANTHROPIC_MODEL`         | `claude-sonnet-5`   | Claude model for translation and summaries                               |
| `LLM_TIMEOUT_MS`          | `120000`            | Timeout of one LLM call                                                  |
| `LLM_MAX_OUTPUT_TOKENS`   | `8000`              | Output cap per LLM call; hitting it is an error, not a truncated result  |
| `TRANSLATION_CHUNK_CHARS` | `12000`             | Max characters of transcript per translation call                        |
| `TRANSLATION_CONCURRENCY` | `3`                 | Translation calls running in parallel (1–10)                             |

\*\* `.env.example` sets `fake` for local runs. The code defaults are the real providers, so a
production server with a missing setting fails at startup instead of silently returning fake output.

## Scripts

Run from the repository root. Nx runs each task in every project that defines it and caches the results.

| Script              | What it does                                  |
| ------------------- | --------------------------------------------- |
| `pnpm dev`          | Start the web app and the API in watch mode   |
| `pnpm build`        | Build all projects                            |
| `pnpm lint`         | Lint all projects with ESLint                 |
| `pnpm typecheck`    | Type-check all projects with `tsc`            |
| `pnpm test`         | Run all unit tests with Vitest                |
| `pnpm format`       | Format the repository with Prettier           |
| `pnpm format:check` | Check formatting without writing (used in CI) |

Run a task for a single project: `pnpm nx run api:test` (projects: `web`, `api`, `shared`).

## Roadmap

- [x] **M0** Foundation — monorepo, tooling, API health, web shell, CI
- [x] **M1** Walking skeleton — audio upload → OpenAI transcript in the browser
- [x] **M2** Languages & modes — translation and summary
- [ ] **M3** Video, async jobs, SSE progress
- [ ] **M4** SSO & budget protection
- [ ] **M5** First deploy + CD
- [ ] **M6** Audit log & admin
- [ ] **M7** UX & demo mode
- [ ] **M8** Quality hardening
- [ ] **M9** Interview showcase
