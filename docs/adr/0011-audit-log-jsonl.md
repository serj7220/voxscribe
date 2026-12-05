# 0011. Usage audit log as append-only JSONL files on a persistent volume

- **Status:** Accepted
- **Date:** 2026-12-05

## Context

Until M6 nothing about usage outlived the process: today's quota lived in memory (a deploy handed
everyone a fresh budget, ADR-0008), the cost of the AI calls was visible only in the providers'
dashboards, and the allowlist could be changed only by editing `.env` and restarting. M6 needs:

- **One record per finished job** (and per summary call): who, when, minutes, models, tokens,
  estimated cost, outcome — enough to rebuild today's quota on start and to run an admin page.
- **Privacy by design:** the records hold emails, so they are personal data. Never file names (not
  even hashed — a short name is guessable), transcripts, results, prompts, IPs, cookies or tokens.
- **Constraints:** one API instance on a small shared server (2 vCPU, 3.7 GiB RAM), a few dozen
  jobs a day at most, no database so far, every container disposable (ADR-0010).

## Decision

**An append-only JSONL audit log, written by our own small writer, in `DATA_DIR` on a named Docker
volume.**

1. **Format:** one JSON object per line, one file per UTC month by the record's `ts`
   (`${AUDIT_DIR}/audit-YYYY-MM.jsonl`). Three record types — `job`, `summary` (a Claude call of
   `POST /api/jobs/:id/summary`), `access` (an admin change of the allowlist) — each a strict zod
   schema in `@voxscribe/shared` with a version field (`v: 1`). Unknown fields are rejected, so a
   field that shouldn't be there (a file name) can't slip in.
2. **Writer:** `FileAuditSink` validates every record before it is written, appends through one
   promise queue (lines never interleave), creates the directory `700` and the files `600`. A failed
   write is logged without the email and counted (shown on the admin page); it never fails the job
   — losing a record is better than losing a paid result.
3. **Readers:** the start-up restore of today's quota (ADR-0008 addendum) and the admin API stream
   a month's file line by line and cache it until its size or mtime changes. A malformed line is
   skipped and counted, never logged.
4. **Cost** is an estimate from a hand-kept price table (`apps/api/src/pricing`, dated); an unknown
   model gets `costUsd: null` instead of a guess.
5. **Retention:** files of months older than `AUDIT_RETENTION_MONTHS` (default 12) are deleted on
   start and daily. Readable only by admins (the admin API) and on the server.
6. **Storage:** `DATA_DIR` is the API's only persistent state — the audit log and `access.json`
   (the admin-added emails, replaced whole: temp file + rename). In production it is the volume
   `voxscribe_data` at `/data`, declared **external** in `compose.yml`: created once by hand, never
   created or removed by compose, so not even `docker compose down -v` deletes it. Backups take the
   volume's host path (runbook "Data").

## Alternatives considered

- **SQLite** — real queries and indexes, still one file. Not chosen yet: a native module in the
  image, migrations, and nothing to query that a streamed month file (a few hundred lines) can't
  answer in milliseconds. The natural next step (see below).
- **Postgres** (another container) — the right tool for several instances, but one more service with
  its own memory and backups on a server shared with a VPN and n8n, for a handful of rows a day.
- **pino lines in the app log** — already structured, but container logs rotate (5 × 10 MB) and die
  with the container, mix with request lines, and can't be validated or read back reliably.
- **A hosted analytics / logging service** — sends emails and usage to a third party, adds an
  account and a key; the admin page would depend on its API.

## Consequences

- **Positive:** today's usage survives deploys; the admin page and the quota restore read the same
  source; an audit trail of access changes; plain text — `grep` on the server, any backup tool,
  readable in ten years; no new dependency or service.
- **Negative:** one writer process only (no shared file across instances); every admin query reads
  whole months (cached); a record lost on a crash isn't restored (known gap in ADR-0008); the price
  table goes stale unless updated by hand (its date is shown next to the costs).
- **When to move to SQLite/Postgres:** more than one API instance, admin queries over many months
  getting slow, or records that must be edited (per-user quotas, corrections) rather than appended.
- **Follow-ups:** the `/privacy` page describes the log, its retention and who sees it (M7); the
  server backup plan includes the volume path (separate project).
