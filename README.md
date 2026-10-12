# VoxScribe

[![CI](https://github.com/serj7220/voxscribe/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/serj7220/voxscribe/actions/workflows/ci.yml)

Upload a video or audio file — get a transcript, a translation or a summary in any language.

> **Status: 🚧 work in progress.** Audio transcription works end to end; translation, summaries,
> video and sign-in are coming in the next milestones — see the [roadmap](#roadmap).

## Features

- Upload an audio file (mp3, wav, m4a, webm, ogg, flac; up to 25 MB) and get a transcript
  via OpenAI `gpt-4o-transcribe` (the model detects the spoken language; tested with English)
- Friendly error messages for unsupported or too large files, provider failures and timeouts
- Fake transcription provider: the app runs locally without an API key and without network

## Planned features

- Upload video; audio is extracted in the browser (ffmpeg.wasm) with a server-side fallback
- Choosing the source language of the recording
- Optional translation and summary into any supported language with Claude
- Long files processed as background jobs with live progress (Server-Sent Events)
- Sign-in via SSO (OpenID Connect) and budget protection for paid AI calls
- Structured audit log of usage and an admin view

## Tech stack

| Area      | Choice                                                                                    |
| --------- | ----------------------------------------------------------------------------------------- |
| Monorepo  | pnpm workspaces, Nx (task runner and cache)                                               |
| Language  | TypeScript (strict) everywhere, ESM                                                       |
| Web       | React 19, Vite, React Router, TanStack Query, Tailwind CSS v4                             |
| API       | Node.js 24, Express 5, pino, tsdown                                                       |
| Contract  | zod schemas in `@voxscribe/shared`, validated on both sides of every call                 |
| Testing   | Vitest, React Testing Library, supertest                                                  |
| Quality   | ESLint (typescript-eslint, type-aware), Prettier, husky + lint-staged, commitlint         |
| CI        | GitHub Actions                                                                            |
| Hosting\* | Docker on a Hetzner server behind Caddy, DNS via Cloudflare                               |
| AI        | OpenAI `gpt-4o-transcribe` for speech-to-text, Claude API\* for translation and summaries |

\* Planned, not implemented yet.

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

Open http://localhost:5173, pick an audio file and press **Transcribe**. The API itself runs on
http://localhost:3000 (`GET /api/health`, `POST /api/transcribe`).

Out of the box `.env` uses the **fake** transcription provider: no API key, no network, no cost — it
returns a placeholder text that describes the uploaded file. Automated tests and CI use it as well.

### Real transcription with OpenAI

Set two variables in `.env` and restart `pnpm dev`:

```sh
TRANSCRIPTION_PROVIDER=openai
OPENAI_API_KEY=sk-...
```

The key stays on the server — the browser only talks to `/api`. If `openai` is selected without a
key, the API refuses to start and says which variable is missing. Why providers sit behind an
interface: [ADR-0002](docs/adr/0002-ai-providers-behind-interfaces.md).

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
| `ANTHROPIC_API_KEY`       | —                   | Not used yet (M2)                                                        |

\*\* `.env.example` sets `fake` for local runs. The code default is `openai`, so a production server
with a missing setting fails at startup instead of silently returning fake transcripts.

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
- [ ] **M2** Languages & modes — translation and summary
- [ ] **M3** Video, async jobs, SSE progress
- [ ] **M4** SSO & budget protection
- [ ] **M5** First deploy + CD
- [ ] **M6** Audit log & admin
- [ ] **M7** UX & demo mode
- [ ] **M8** Quality hardening
- [ ] **M9** Interview showcase
