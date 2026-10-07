# M0 — Foundation

**Goal:** an empty but production-grade monorepo. `pnpm dev` starts web + api, the web page shows
the API health status, CI is green. No AI, no auth, no Docker yet.

**Branch:** `m0-foundation` → PR into `main`.

Work in the phases below. **After each phase stop, show a short summary of what was created and why,
run the phase's check, and wait for the developer's "ок" before continuing.** Make one commit per phase.

---

## Phase 1 — Workspace root

- `package.json` (private, `"type": "module"`, `packageManager: pnpm@<latest>`, `engines.node: ">=24"`)
- `pnpm-workspace.yaml` (`apps/*`, `packages/*`)
- `.nvmrc` (`24`), `.editorconfig`, `.gitattributes` (`* text=auto eol=lf`), `.gitignore`
  (node_modules, dist, coverage, .nx, .env, *.log, logs/)
- `.env.example` with placeholders: `PORT=3000`, `LOG_LEVEL=info`, `OPENAI_API_KEY=`, `ANTHROPIC_API_KEY=`
  (keys unused in M0 — add a comment saying so)
- `tsconfig.base.json`: strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`,
  `verbatimModuleSyntax`, `moduleResolution: bundler`, target ES2023
- Nx: `nx.json` with targets `lint`, `typecheck`, `test`, `build` (cacheable, `build` depends on `^build`)
- Root scripts: `dev`, `build`, `lint`, `typecheck`, `test`, `format`, `format:check` (all via Nx / Prettier)

**Check:** `pnpm install` succeeds on Windows PowerShell.

## Phase 2 — Code quality tooling

- ESLint flat config at root: typescript-eslint (type-aware), react, react-hooks, jsx-a11y for `apps/web`,
  import sorting; Prettier config + `.prettierignore`
- husky + lint-staged (Prettier + ESLint on staged files)
- commitlint with `@commitlint/config-conventional` on `commit-msg` hook

**Check:** a commit with message `bad message` is rejected; `chore: tooling` passes.

## Phase 3 — `packages/shared` (`@voxscribe/shared`)

- "Internal package" pattern: `exports` points at TS source (`./src/index.ts`) — no build step;
  Vite and the api's tooling compile it. Explain this choice in ADR-0001.
- `src/schemas/health.ts` — `HealthResponseSchema` `{ status: 'ok', version: string, uptimeSec: number, timestamp: string }`
- `src/schemas/error.ts` — `ApiErrorSchema` `{ error: { code: string, message: string, requestId?: string } }`
- `src/languages.ts` — stub list of supported languages `{ code: 'en', name: 'English', nativeName: 'English' }, …`
  (en, ru, uk, es, de, fr, pl) + `LanguageCode` type. Used from M2.
- Export inferred types (`z.infer`). Unit tests for the schemas (Vitest).

**Check:** `pnpm nx run shared:test` and `shared:typecheck` pass.

## Phase 4 — `apps/api` (`@voxscribe/api`)

- Express 5 + TypeScript, ESM. Dev: `tsx watch`. Build: `tsup` (bundles `@voxscribe/shared` in).
- Structure:
  ```
  src/
    config/env.ts        # zod-validated env, process exits with a clear message if invalid
    app.ts               # createApp(): builds the Express app (no listen) — testable
    server.ts            # imports createApp, listens, graceful shutdown on SIGINT/SIGTERM
    lib/logger.ts        # pino (pretty in dev, JSON in prod)
    middleware/request-id.ts   # X-Request-Id: reuse incoming or generate (crypto.randomUUID)
    middleware/error-handler.ts # unknown errors → ApiError shape, 500; never leak stack in prod
    middleware/not-found.ts     # 404 in ApiError shape
    routes/health.ts     # GET /api/health → HealthResponseSchema (validated before sending)
  ```
- pino-http with the request id attached to every log line.
- Tests (Vitest + supertest): health returns 200 and matches schema; unknown route returns 404 ApiError;
  thrown error returns 500 ApiError with requestId.

**Check:** `pnpm --filter @voxscribe/api dev` → `curl http://localhost:3000/api/health` returns JSON; tests pass.

## Phase 5 — `apps/web` (`@voxscribe/web`)

- Vite + React 19 + TypeScript, Tailwind CSS v4, React Router (data router), TanStack Query + Devtools (dev only).
- Vite dev proxy: `/api` → `http://localhost:3000`.
- Structure:
  ```
  src/
    main.tsx, app/router.tsx, app/providers.tsx (QueryClientProvider)
    api/client.ts        # fetch wrapper: parses response with a zod schema, throws typed ApiError
    api/health.ts        # useHealthQuery()
    pages/HomePage.tsx   # "VoxScribe" title, tagline, API status badge (loading / ok + version / error)
    pages/NotFoundPage.tsx
    components/ui/StatusBadge.tsx
  ```
- Simple, clean layout (header with name, centered content). No design polish yet — that is M7.
- Tests (Vitest + RTL + jsdom): StatusBadge renders each state; HomePage shows "ok" with a mocked fetch.

**Check:** `pnpm dev` from root → open http://localhost:5173, badge shows API status and version.

## Phase 6 — CI

- `.github/workflows/ci.yml`: on `pull_request` and `push` to `main`; ubuntu-latest; Node from `.nvmrc`;
  pnpm via `pnpm/action-setup`; pnpm store cache; `pnpm install --frozen-lockfile`;
  `pnpm format:check`, then `nx run-many -t lint typecheck test build`.
- Concurrency group to cancel outdated runs.

**Check:** workflow file passes `actionlint` if available; otherwise review together.

## Phase 7 — Docs

- `README.md`: name, tagline, status "🚧 work in progress", planned features, tech stack, monorepo layout,
  prerequisites (Node 24, pnpm via corepack), getting started (install, copy `.env.example` → `.env`, `pnpm dev`),
  scripts table, roadmap (M0–M9 with M0 checked), CI badge placeholder.
- `docs/adr/0000-template.md` and `docs/adr/0001-monorepo-structure.md`
  (context, decision: pnpm workspaces + Nx package-based + internal shared package; alternatives considered:
  Turborepo, Nx integrated, separate repos; consequences).

---

## Definition of Done

- [ ] `pnpm install && pnpm dev` works on Windows PowerShell from a fresh clone
- [ ] Web page shows API health (status + version) through the Vite proxy
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm format:check` — all green
- [ ] Commit hooks work (lint-staged, commitlint)
- [ ] CI green on the PR
- [ ] README + ADR-0001 in place
- [ ] No secrets committed; `.env` ignored

## Out of scope for M0

OpenAI / Claude calls, file upload, auth, Docker, deployment, UI design.

## Follow-ups

_(Claude Code: add ideas here instead of implementing them.)_

- Upgrade to TypeScript 7 (native compiler) once `typescript-eslint` supports it (currently peer `<6.1.0`).
- Upgrade to ESLint 10 once `eslint-plugin-react` and `eslint-plugin-jsx-a11y` support it
  (or switch to `@eslint-react/eslint-plugin`).
- Phase 4 uses **tsdown** instead of tsup (tsup is no longer maintained; tsdown is its official
  successor on Rolldown). Record the choice in ADR-0001 or a separate ADR.
- Error handler: map client errors (`http-errors` with `status < 500`, e.g. invalid JSON body) to
  4xx ApiError responses once routes accept request bodies (M2/M3).
- pino-http: `customLogLevel` (4xx → warn, 5xx → error) and `redact` for `cookie` /
  `authorization` headers before auth lands (M4).
- web: favicon (currently `/favicon.ico` → 404 in the console) and a route `ErrorBoundary`
  instead of React Router's default error screen (M7).
- CI: pin third-party actions to commit SHAs and let Dependabot (or Renovate) bump them together
  with npm dependencies; consider persisting the Nx cache (`.nx/cache`) between runs (M8).
