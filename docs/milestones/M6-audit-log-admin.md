# M6 — Audit log & admin

**Goal:** every finished job leaves one structured record in a persistent, append-only **audit log** (JSONL):
who, when, how many minutes, which models, tokens, estimated cost, outcome — **never file names, transcripts
or results**. The server rebuilds today's quota usage from this log on start, so a deploy no longer resets it.
An **admin page** shows usage per user, the global daily cap and costs, and manages access (allowed emails)
without editing `.env` and restarting.

**Branch:** `feature/m6-audit-log-admin` → PR into `main`.

Work in the phases below. **After each phase stop, show a short summary of what was created and why,
run the phase's check, and wait for the developer's "ok" before continuing.** Make one commit per phase.

**Rules (unchanged):** tests and CI never call real providers; fakes everywhere; no secrets in logs.

## Privacy rules for the audit log (decided)

- Recorded: user id, verified email, mode, languages, MIME type, file size, audio duration, billed minutes,
  extraction path, models, prompt version, tokens, chunk count, estimated cost, timings, status, error code.
- **Never recorded:** file names (not even hashed), transcripts, translations, summaries, prompts, IP addresses,
  cookies, tokens of any kind.
- The audit log is personal data (emails): retention is limited (`AUDIT_RETENTION_MONTHS`, default 12) and it is
  readable only by admins. Mention it in the future `/privacy` page (M7 follow-up).

## Agreed changes (2026-11-28)

- **`extraction: 'browser'`** — the server can't tell a browser-extracted mp3 from an audio upload. The web sends a
  multipart field `extraction: 'browser' | 'none'` (shared `JobUploadFieldsSchema`, default `none`); the server
  records `server` when it extracted itself. A client's self-report, used for statistics only.
- **`billedAt`** — the `job` record carries the time the minutes were reserved (present when `billedMin > 0`);
  Phase 3 restores usage by the UTC day of `billedAt`, not of `ts` (a job across midnight is charged to the day
  of its reservation, as in the quota tracker).
- **`summary` records** — `POST /api/jobs/:id/summary` calls Claude, so each call made (not an answer from the
  job's stored summary) appends a `summary` record (tokens, model, prompt version, cost, status). Admin costs
  include them; quota minutes don't change.
- `durationSec: null` when a job ended before its duration was known (e.g. ffprobe failed); `costUsd: null` for
  a model without a price.
- `AccessList` also lists `domains` (`ALLOWED_EMAIL_DOMAINS`, read-only); `addedBy` is the admin's email.
- `allowed` is already evaluated per request since M4 (`loadUser`); Phase 4 only adds the admin-page entries.
- The audit writer is our own `FileAuditSink`, not pino (a monthly file plus strict validation before each write).
- CLAUDE.md stays local (gitignored); its M6 lines are not committed.

## Agreed changes (2026-11-30, Phase 3)

- **Only the current month's file is read** — not the previous one on the 1st: a record is filed by its `ts`,
  and `ts` is never earlier than `billedAt`, so a record charged today can't be in an earlier file.
- **An audit file that exists but can't be read stops the start-up** (a missing file = zero usage): budget
  protection over availability, like the sink's directory check in Phase 2.

## Agreed changes (2026-11-30, Phase 4)

- `POST /api/admin/access` with an email from `ALLOWED_EMAILS` or `ADMIN_EMAILS` → `409 ACCESS_MANAGED_IN_CONFIG`
  (the code now covers adding too; web text made neutral). An email already added → `200` with the first entry,
  no new audit record. `DELETE` of an email that isn't on the admin list → `204` (idempotent), no audit record.
- A broken `access.json` (not JSON, wrong format) **stops the start-up**: it is only ever replaced whole (temp
  file + rename), so a broken one was edited by hand; starting without it would lock out everyone it lists.
- `POST` answers with the `AccessEntry`; `GET` sorts by email; an email both in the config and added shows once,
  as `env`. The app log says "Access changed" without the email (the audit record has it).

## Agreed changes (2026-11-30, Phase 5)

- **Periods are the UTC day/month of a record's `ts`** (when a job ended or a summary call was made) for every
  total — jobs, minutes, cost, users. `globalCap.usedMin` stays the quota tracker's live number (running jobs'
  reservations, the day of `billedAt`), so it may differ a little from `today.minutes`; the admin page says so.
- **`/api/admin/users` lists anyone with a job or a summary call in the month**; `lastJobAt` is `null` for a user
  with only summary calls (on a job of an earlier month). Contract change from Phase 1: `lastJobAt` nullable.
- **`audit.malformedLines`** = invalid lines in this month's file as the reader sees it now (not a counter since
  start): it doesn't grow with repeated reads and survives restarts.
- New shared `AdminUsersQuerySchema` and `AdminJobsQuerySchema` (`from`/`to` = UTC dates of `ts`, inclusive;
  `limit` default 50, max 100). The cursor is opaque: month + line of the last job — the file only grows, so new
  jobs don't shift the pages.
- `audit/audit-reader.ts` streams a month and caches it until the file's size or mtime changes; the start-up
  restore (Phase 3) reads through it too. Unknown `/api/admin/*` paths are behind `requireAdmin` (403 for a user).

## Agreed changes (2026-11-30, Phase 6)

- **The admin page is its own chunk**, loaded with `React.lazy` inside the `RequireAdmin` guard (agreed: lazy loading;
  `React.lazy` instead of a route-level `lazy`, which would load the chunk while matching the URL — for anyone —
  and needs a `HydrateFallback` on a direct visit). Non-admins get the ordinary "Page not found".
- **`AdminSummary.pricesAsOf`** (the oldest date in the price table) is shown under the costs — the Phase 2 follow-up.
- Jobs filters: status applies at once, email on "Filter"; removal is confirmed inline (no `window.confirm`); the
  confirmation says when the email stays allowed through a domain (the Phase 4 follow-up).
- Web tests: RTL `asyncUtilTimeout` 3 s in `src/test/setup.ts` (a file's first render took > 1 s under a full Nx
  run: `LoginPage`, `router`), replacing the per-helper timeout of `26fbe1f`.

## Agreed changes (2026-12-05, Phase 7)

- **The volume is `external: true`** (named `voxscribe_data`), created once by hand with `docker volume create`
  before the merge: compose never creates or removes it, so even `docker compose down -v` keeps the app's only state,
  and a forgotten volume fails `up` with "external volume … not found" instead of starting empty. The one-time step
  is in the runbook ("When compose.yml or deploy.sh changed") and in server-setup (new step 4).
- `DATA_DIR=/data` is set in `compose.yml` (`environment:`), not in `.env` — it belongs to the mount.
- The runbook reads and restores data through the API container (`vx exec` as `node`, no `sudo`, owner and mode
  kept); a broken `access.json` is moved aside with `vx run --rm --no-deps --entrypoint mv …`.
- Checked locally (Docker Desktop, the real compose file + a test-only port override, fake providers): `up` without
  the volume fails; a volume first mounted by an image without `/data` (like the M5 image) still gets `node` / `700`
  from the new image; files `600`, directories `700`; usage and access survive a restart; every runbook command;
  `down -v` leaves the volume.

---

## Phase 1 — Shared contract (`@voxscribe/shared`)

- `src/schemas/audit.ts` — `AuditRecordSchema`, a **discriminated union on `type`**, every record has
  `v: 1` (format version) and `ts` (ISO UTC):
  - `job` — `{ requestId, jobId, userId, email, mode, sourceLang, targetLang?, mimeType, sizeBytes,
durationSec, billedMin, extraction: 'browser' | 'server' | 'none', models: { transcription, llm? },
promptVersion?, tokens?: { in, out }, chunks?, costUsd, processingMs, status: 'completed' | 'failed' | 'cancelled',
errorCode?, refunded: boolean }`
  - `access` — `{ action: 'allow' | 'revoke', email, byUserId }` (admin actions are audited too)
- `src/schemas/admin.ts`:
  - `AdminSummarySchema` — today and current month: jobs, minutes, `costUsd`; global cap `{ limitMin, usedMin }`
  - `AdminUserUsageSchema` — `{ email, userIds[], jobsToday, minToday, jobsMonth, minMonth, costMonthUsd, lastJobAt }`
  - `AdminJobsPageSchema` — job records (the `job` variant) + `nextCursor`
  - `AccessListSchema` — `{ entries: { email, source: 'env' | 'admin', addedAt?, addedBy? }[], admins: string[] }`
- Unit tests: every variant parses; unknown `type` fails; a record containing a `fileName` key is **rejected**
  (strict object) — the schema itself enforces the privacy rule.

**Check:** `pnpm nx run shared:test` and `shared:typecheck` pass.

## Phase 2 — Audit sink, cost estimate, quieter health checks (`apps/api`)

```
src/audit/audit-sink.ts      # interface AuditSink { append(record): Promise<void> } + FileAuditSink + MemoryAuditSink (tests)
src/audit/record-job.ts      # builds the `job` record from a finished job (single place)
src/pricing/pricing.ts       # prices per model, with `asOf` date and source URL; estimateCostUsd(...)
```

- **FileAuditSink:** appends one JSON line per record to `${AUDIT_DIR}/audit-YYYY-MM.jsonl` (UTC month);
  writes are **serialized** through one in-process queue (one instance, no interleaved lines); the record is
  validated with the shared schema before writing; the directory is created on start.
- **Exactly one `job` record per job**, written when it reaches a terminal state (completed / failed / cancelled),
  including jobs that failed before transcription (`billedMin: 0`, `refunded: true`).
- **Audit write failure** must not break the user's result: log it at `error` level (without the record's email)
  and count it; expose the count in the admin summary later. Explain the trade-off in the summary.
- **Retention:** on start and once a day delete `audit-*.jsonl` older than `AUDIT_RETENTION_MONTHS`.
- **Pricing:** a small typed table — transcription price per audio minute per model, LLM price per million input
  / output tokens per model. **Look the current prices up in the OpenAI and Anthropic pricing pages; do not
  guess.** Store `asOf` and the source URL next to each price. Unknown model → `costUsd: null` + a warning.
  The value is an **estimate**; the provider's Usage page is the source of truth.
- **Health checks:** successful `GET /api/health` requests are logged at `debug` (not `info`); failed ones stay
  at their normal level. The app log keeps every other request as before.
- `config/env.ts` — `DATA_DIR` (default `./data` in dev), `AUDIT_DIR` (default `${DATA_DIR}/audit`),
  `AUDIT_RETENTION_MONTHS` (default `12`).
- Tests (MemoryAuditSink, temp dirs, fake timers): one record per terminal state; order preserved under
  concurrent jobs; month rollover writes to the next file; retention deletes only old files; cost estimate
  for known/unknown models; failed write doesn't fail the job; health request logged at debug.

**Check:** `pnpm nx run api:test` passes; a local fake job produces one line in `data/audit/audit-<month>.jsonl`.

## Phase 3 — Restore today's quota usage on start

- On start, read the current month's file (and the previous month's on the 1st, for safety) as a **stream**,
  line by line; for `job` records of **today (UTC)** sum `billedMin` where `refunded` is false — per user
  (keyed by verified email, as in M4b) and globally — and seed the quota store before the server accepts requests.
- Malformed lines are skipped and counted (logged once with the count, never the line content).
- Supersedes the "usage is lost on restart" note: amend the quota ADR (status: amended by M6).
- Tests: seeded usage equals the sum of today's records; yesterday's and refunded records ignored; a corrupt line
  is skipped; empty/missing directory → zero usage; the 429 `QUOTA_EXCEEDED` still triggers after a restart.

**Check:** `pnpm nx run api:test` passes; locally: use some quota, restart the API, `/api/me` shows the same usage.

## Phase 4 — Access management without restarts

```
src/access/access-store.ts   # JSON file ${DATA_DIR}/access.json; atomic write (temp file + rename); schema-validated
src/access/routes.ts          # admin-only API
```

- **Effective allowlist** = `ALLOWED_EMAILS` / `ALLOWED_EMAIL_DOMAINS` from env (bootstrap, read-only in the UI)
  ∪ emails added in the admin page. **Admins come from `ADMIN_EMAILS` only** — the UI can't create admins
  (no privilege escalation through the web).
- **"Allowed" is evaluated per request**, not frozen in the session at login: adding an email works on the next
  request, revoking takes effect immediately (403 `NOT_ALLOWED`); a job already running finishes. Explain the change
  from M4 (where `allowed` was computed at login) in the summary.
- Routes (`requireAdmin`, Origin check as for every state-changing call):
  `GET /api/admin/access` → `AccessList`; `POST /api/admin/access { email }` → 201; `DELETE /api/admin/access/:email` → 204.
  Env-sourced entries can't be deleted from the UI (409 with a clear code). Emails normalised to lowercase, validated.
- Every change appends an `access` audit record.
- Tests: add → user allowed on the next request without re-login; revoke → 403 immediately; env entry not deletable;
  non-admin → 403; file survives restart; concurrent writes don't corrupt the file; invalid email → 400 `VALIDATION_ERROR`.

**Check:** `pnpm nx run api:test` passes.

## Phase 5 — Admin read API

- `GET /api/admin/summary` → `AdminSummary` (+ audit write-failure count and malformed-line count since start).
- `GET /api/admin/users?month=YYYY-MM` → `AdminUserUsage[]`, sorted by minutes this month.
- `GET /api/admin/jobs?from=&to=&email=&status=&cursor=&limit=` → `AdminJobsPage`, newest first, `limit` ≤ 100.
- Reads stream the JSONL files; a small in-memory cache keyed by file size + mtime is fine (explain if added).
- All routes `requireAdmin`; responses validated with the shared schemas.
- Tests (fixtures written by the MemoryAuditSink format into temp files): totals, month boundaries, filters,
  pagination stability, non-admin → 403.

**Check:** `pnpm nx run api:test` passes.

## Phase 6 — Web: admin page (`apps/web`)

- Route `/admin`, guarded: anonymous → login; signed in but not admin → 404-style "Not found" page
  (don't advertise the admin area). A link "Admin" in the user menu only for admins.
- Sections:
  1. **Today** — cards: jobs, minutes, estimated cost; global cap as a progress bar (`used / limit` min).
  2. **This month** — jobs, minutes, estimated cost ("estimate — check the providers' Usage pages").
  3. **Users** — table: email, minutes today / month, jobs, cost this month, last job.
  4. **Recent jobs** — table with filters (status, email): time, email, mode, languages, duration, billed minutes,
     models, tokens, cost, status / error code; "Load more" (cursor).
  5. **Access** — list of allowed emails with source badge (`config` / `admin`); add form (react-hook-form + zod from
     shared); remove button with a confirm step for admin-added entries.
- TanStack Query for all reads; mutations invalidate the access list and summary.
- Accessible tables (caption, scope), works on a phone width.
- Tests (RTL, mocked fetch): guard behaviour for anonymous / user / admin; tables render fixtures; add/remove
  access flows; validation message for a bad email.

**Check:** with `AUTH_MODE=dev` and fake providers: run a few jobs, open `/admin`, see them; add and remove an email.

## Phase 7 — Deploy: persistent volume, config, runbook

- `apps/api/Dockerfile`: create `/data` owned by `node` so a new named volume inherits the ownership.
- `deploy/compose.yml`: named volume `voxscribe_data` mounted at `/data` in `voxscribe-api`; env `DATA_DIR=/data`.
  The volume must survive `docker compose up -d` and deploys (named volume, never `down -v` in scripts or runbook).
- `deploy/.env.production.example`: `AUDIT_RETENTION_MONTHS=12` (and anything new).
- `docs/deploy/runbook.md`:
  - **Before merging this PR:** copy the new `compose.yml` to the server (it isn't updated by deploys) and run the
    `config --quiet` check — exact commands.
  - Where the data lives on the host (`docker volume inspect voxscribe_data` → mountpoint) — **this path goes into
    the server backup plan (restic)**; what files are there (`audit-*.jsonl`, `access.json`).
  - How to read the audit log on the server without exposing it elsewhere (e.g. today's jobs count with `grep`),
    how to restore `access.json` from a backup.
  - The volume is VoxScribe's only state: never `docker volume prune`.
- **Manual production check (developer):** after deploy, run a short job → its record appears in the admin page;
  `vx restart voxscribe-api` → today's usage is still there; add an email in the admin page → that account can
  process without any restart; revoke → refused; the app log no longer fills with health checks; neighbours fine.

**Check:** `docker compose -f deploy/compose.yml config` validates with a dummy env; the manual check above.

## Phase 8 — Docs

- `docs/adr/00NN-audit-log-jsonl.md` — why an append-only JSONL file on a volume instead of a database (one instance,
  tiny volume, append-only fits audit, easy to back up and grep); privacy rules (no file names — decided); retention;
  when to move to SQLite/Postgres (several instances, heavy admin queries).
- Amend the quota ADR (usage restored from the audit log) and the auth ADR (allowlist editable at runtime,
  evaluated per request, admins only from env).
- `README.md` — audit log and admin page in the features list; screenshot placeholder for the admin page.
- Mark M6 as done in the README roadmap.

## Production check (2026-12-05)

PR #11 merged (rebase) → `main` `d1d317e`; deploy run green (deploy step 26 s, smoke test passed), `/api/health`
reports the new commit. The server was prepared before the merge (volume created, `compose.yml` + `deploy.sh`
copied, `config --quiet` OK). Checked by the developer on the server and the live site: all three containers up
(api and web healthy); `/data/audit` owned by `node`, mode `700`; a short job shows up on the admin page;
`vx restart voxscribe-api` keeps today's usage; an email added on the admin page works without a restart and is
refused after removal; no health-check lines in the API log at `info`; the VPN and the n8n stack unchanged. Tag
`m6-audit-log-admin` → `d1d317e`.

---

## Definition of Done

- [x] One audit record per finished job, no file names or texts; access changes audited
- [x] Quota usage survives restarts and deploys (rebuilt from the audit log)
- [x] Admin page: today/month totals, global cap, per-user usage, recent jobs with filters, estimated costs
- [x] Access managed from the admin page without restarts; admins only from env
- [x] Persistent named volume in production; its host path documented for the backup plan
- [x] Successful health checks no longer flood the app log
- [x] Fakes in tests; CI green; production check done; ADRs updated

## Out of scope for M6

Running the backups (separate server backup project — it will include the volume path), charts and exports
(CSV) on the admin page, per-user custom quotas, email notifications to users, multi-instance storage.

## Follow-ups

_(Claude Code: add ideas here instead of implementing them.)_

- M7: `/privacy` page must describe the audit log (what is stored, retention, who can see it).
- Backup project: add the `voxscribe_data` volume path to restic — on the server it is
  `/var/lib/docker/volumes/voxscribe_data/_data` (checked 2026-12-05), plus `/opt/voxscribe/.env`.
- Phase 2: a translation that fails after some chunks has paid for them, but only a completed job
  knows its tokens — the record has no `tokens` then, and the cost estimate misses those chunks.
  Could be fixed by reporting partial usage from the translation step (not urgent).
- Phase 2: the price table (`apps/api/src/pricing/pricing.ts`) is updated by hand; the admin page
  could show its `asOf` date next to the costs (Phase 6) so a stale table is visible.
- Phase 2: `billedMin` is rounded to 0.001 min (0.06 s); the quota rebuilt from it in Phase 3 may
  differ from the in-memory one by a fraction of a second per job — harmless.
- Phase 3: a job whose record was never written (a failed audit write, a process killed before the job
  ended) isn't restored after a restart. A deploy drains and flushes first; an OOM kill would lose the
  minutes of the jobs in flight — acceptable, noted in ADR-0008.
- Phase 4: revoking an admin-added email that is also covered by `ALLOWED_EMAIL_DOMAINS` leaves the user
  allowed — the admin page (Phase 6) should say so next to the domain list.
- Phase 4: an email added on the admin page and later put into `ALLOWED_EMAILS` stays in `access.json`
  (hidden behind the config entry); if the config drops it again, the admin entry shows up again.
  Harmless; a cleanup could drop such entries on start.
- Phase 5: `/api/admin/jobs` without `from` reads every month still on disk (≤ `AUDIT_RETENTION_MONTHS` files,
  each cached after the first read) — fine for a line per job; an index would only matter with far more traffic.
- M7: the "No access yet" page needs a manual reload once an admin grants access (found in the Phase 6 browser
  check) — a "Check again" button or refetching `/api/me` on window focus.
- Phase 6: the Users table shows the current month only; a month picker (`?month=`, already in the API) and a
  date range for Recent jobs (`from`/`to`) could come later.
