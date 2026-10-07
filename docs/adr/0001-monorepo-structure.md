# 0001. Monorepo with pnpm workspaces, Nx and an internal shared package

- **Status:** Accepted
- **Date:** 2026-10-07

## Context

VoxScribe consists of a React SPA (`apps/web`) and a Node.js BFF (`apps/api`) that talk over a
JSON API. Both sides must agree on that API: a field renamed on the server should break the web
build, not production. The project is developed by one person, is shown publicly as a portfolio
piece, and runs on native Windows as well as Linux CI — so the setup must stay simple,
cross-platform and easy to explain.

We need: one repository and one lockfile, a single source of truth for the API contract,
`lint`/`typecheck`/`test`/`build` runnable across all projects with caching, and no heavy
framework conventions to learn or fight.

## Decision

1. **pnpm workspaces** manage packages: `apps/*` and `packages/*`, one `pnpm-lock.yaml`.
   pnpm's strict `node_modules` layout catches undeclared dependencies, and the pnpm version is
   pinned through `packageManager` and Corepack.
2. **Nx in the "package-based" setup** is used only as a task runner: it infers targets from each
   package's `package.json` scripts, orders them by the dependency graph and caches results.
   Shared defaults (inputs, outputs, `build` depends on `^build`) live in `nx.json`. No Nx
   generators, plugins or project.json files.
3. **`@voxscribe/shared` is an internal package**: zod schemas and the TypeScript types inferred
   from them. Its `exports` point straight at `./src/index.ts` — there is no build step. Each
   consumer compiles it with its own tooling: Vite in the web app, tsx in API development, and
   tsdown, which bundles it into the API build.

## Alternatives considered

- **Turborepo** — a comparable task runner that also runs `package.json` scripts with caching.
  Nx was chosen for its richer project-graph tooling (`nx graph`, `nx affected`) and a clear
  upgrade path to Nx plugins if the project ever needs them; for a project of this size either
  would work.
- **Nx "integrated" monorepo** — Nx plugins own build/test configuration via `project.json` and
  generators. More automation, but more Nx-specific knowledge; standard `package.json` scripts and
  plain Vite/Vitest configs are easier to read and to migrate away from.
- **Separate repositories** for web and api with a published contract package — real versioning
  overhead (publish, bump, update) for a single developer, and contract changes could not be made
  atomically in one commit.
- **A built shared package** (`tsc`/tsdown output in `dist`, `exports` pointing at JS) — works with
  any consumer and could be published, but adds a build step that must run before every
  typecheck/test/dev of the apps, plus source maps and watch mode to keep in sync. Not needed
  while the package is private.

## Consequences

- **Positive:** a schema change in `packages/shared` is visible immediately in both apps and is
  checked by `pnpm typecheck` in one run; the API contract is validated with the same zod schemas
  on both sides. One `pnpm install`, one CI job, cached tasks.
- **Positive:** tooling stays close to plain npm scripts, so every project can be understood (and
  run with `pnpm --filter`) without knowing Nx.
- **Negative:** `@voxscribe/shared` can only be consumed by tools that compile TypeScript; it
  cannot be published as is. The API therefore needs a bundler for production instead of plain
  `tsc` output — we use **tsdown** (`deps.alwaysBundle: ['@voxscribe/shared']`). tsup was the
  original choice in the M0 spec, but it is no longer maintained and recommends tsdown, its
  successor built on Rolldown (the engine that Vite 8 uses as well).
- **Negative:** two tools (pnpm and Nx) to keep up to date instead of one.
