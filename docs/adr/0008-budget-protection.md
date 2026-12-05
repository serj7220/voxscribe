# 0008. Budget protection: allowlist, audio-minute quotas, a global cap and rate limits

- **Status:** Accepted; amended by M6 — today's usage is rebuilt from the audit log on start
  ([ADR-0011](0011-audit-log-jsonl.md)), and admins add allowed emails at runtime (see the two
  addenda below). The quotas, the global cap and the rate limits stand.
- **Date:** 2026-11-06

## Context

Every job costs real money: OpenAI per minute of audio, Claude per token. A public URL with
sign-in through big providers means anyone with a Google account can reach the sign-in page. The
app must not be able to run up a bill, whoever uses it and however — including a mistake by an
allowed user or by the owner. Constraints: no database, a single server, jobs in memory
([ADR-0004](0004-async-jobs-and-sse.md)), and the duration of an upload is known only after
`ffprobe` runs inside the job (a MediaRecorder WebM has none until it is extracted).

## Decision

Layers, each one before any upstream call:

1. **Allowlist.** `ALLOWED_EMAILS`, `ALLOWED_EMAIL_DOMAINS` (exact domains), `ADMIN_EMAILS`;
   empty = nobody. A signed-in user who isn't on it gets `403 NOT_ALLOWED` on every `/api/jobs*`
   route. Jobs belong to their owner: someone else's job is `404 JOB_NOT_FOUND`, not `403`, so ids
   can't be probed.
2. **A per-user daily quota in minutes of audio** (`DAILY_MINUTES_PER_USER`, default 30), reset at
   00:00 UTC. Minutes, not jobs or bytes: they track the transcription cost directly, and the
   user can understand them ("8 of 30 min left"). Admins have no personal limit.
3. **A global daily cap** (`GLOBAL_DAILY_MINUTES`, default 180) across all users — **admins
   included**. It is the hard ceiling of the daily spend however wide the allowlist gets.
4. **A two-stage check**, because `POST /api/jobs` answers `202` before the duration is known:
   1. **Pre-check** on `POST /api/jobs`, before the upload is read: no minutes left (user or
      global) → `429 QUOTA_EXCEEDED`, nothing stored.
   2. **Reservation** in the job, right after the probe: not enough minutes for _this_ recording →
      the job ends `failed` with `QUOTA_EXCEEDED`, before any transcription call. Without ffmpeg
      (small audio sent as is) the length is estimated from the size at our extraction bitrate
      (48 kbps), capped at the duration limit.

   The browser runs the same check earlier, against `/api/me`'s quota and the length it reads
   from the file's metadata — a hint for the user (no extraction and upload that would be refused
   anyway), never the check that counts.

5. **Reserve, then charge or refund.** The minutes are reserved when the reservation succeeds. If
   the job fails or is cancelled **before the first transcription call starts**, they are
   refunded; once the first call has started they stay charged — including for long recordings
   transcribed in segments ([ADR-0006](0006-transcription-segments.md)): cancelling at segment 1
   of 5 refunds nothing. A refund goes only into the day the minutes were taken from.
6. **Rate limits** (`express-rate-limit`, `ApiError` shape, `RATE_LIMITED`): sign-in starts and dev
   logins 20 per 15 min per IP (M4b: was all of `/api/auth/*`, which locked the login page itself
   after a few sign-in round trips); job creation 10 per hour per user; the whole API 300 per 5 min per IP.
   `TRUST_PROXY` must be set behind Caddy/Cloudflare (M5), otherwise every request has the proxy's
   IP and one limit covers everyone.
7. **In memory.** Usage lives in the API process, like the jobs.

## Alternatives considered

- **Allowlist only** — simple, but one allowed user (or a stolen session) can spend without limit.
- **Count jobs or bytes** — easy to measure up front, but a job is anywhere from 10 seconds to
  60 minutes of audio, and bytes depend on the codec; neither maps to the bill.
- **Charge after the job, by actual usage** — exact, but the check would come after the money is
  spent; a user with 1 minute left could start a 60-minute job.
- **Exact refund per segment** — fairer for a cancel in the middle of a long recording, but more
  state to track for a small difference; "once it started, it counts" is easy to explain.
- **Provider-side limits only** (OpenAI/Anthropic monthly budgets) — still set as a last line of
  defence, but they are per account, monthly, and stop the whole app instead of one user.

## Consequences

- **Positive:** the worst daily spend is bounded by `GLOBAL_DAILY_MINUTES` of transcription plus
  the LLM calls of those jobs, whatever happens with the allowlist or a session.
- **Positive:** the user sees their minutes in the header and gets a clear message (with the reset
  time in their own time zone) instead of a failed upload.
- **Negative (until M6):** a restart forgot today's usage — a deploy handed everyone their full
  quota again. Since M6 it is rebuilt from the audit log (see the addendum).
- **Negative:** `POST /api/jobs/:id/summary` (one Claude call on a finished job) has auth and
  ownership checks but no quota of its own. Fine for a single user; to decide later.
- **Negative:** the global cap applies to admins — the owner can lock themselves out for the rest
  of the day. Intentional: it is the budget's ceiling.
- **Follow-ups:** `TRUST_PROXY` for Caddy + Cloudflare (M5); rebuild usage from the audit log and
  an admin view of it (M6).

## Addendum (2026-11-30): usage survives restarts (M6)

M6 writes one `job` record per finished job to an append-only JSONL audit log on a persistent
volume (spec `docs/milestones/M6-audit-log-admin.md`). On start, before the server listens, the
API reads this month's file line by line and seeds the quota tracker with today's minutes per email.

- **Counted by the UTC day of `billedAt`** (when the minutes were reserved), not of `ts` (when the
  job ended): a job reserved before midnight belongs to yesterday, exactly as the tracker charged
  it. Refunded jobs carry no minutes; summary and access records don't touch the quota.
- **Only this month's file** is read: a record is filed by its `ts`, which is never earlier than
  its `billedAt`.
- **A malformed line is skipped and counted**, never logged (it may hold an email); the count goes
  to the admin summary. **A file that exists but can't be read stops the start-up**: a server that
  silently hands everyone their full quota again is worse than a failed deploy, which the smoke
  check catches and a rollback undoes.
- **Known gap:** a job without a record isn't restored — a failed audit write, or a process killed
  before the job ended (OOM, the forced exit after the drain). A deploy drains the jobs and
  flushes their records first, so the normal path loses nothing.
- **The minutes are restored from `billedMin`**, rounded to 0.001 min — at most a fraction of a
  second per job away from what the tracker held in memory.

## Addendum (2026-12-05): the allowlist is editable at runtime (M6)

Layer 1 used to be the env lists only, so letting someone in meant editing `.env` and restarting.
Since M6 the allowlist is **the env lists ∪ the emails admins add on the admin page**:

- **Admins come only from `ADMIN_EMAILS`.** The app can't create an admin: a stolen admin
  session can let more people in (each change audited), but can't add another admin.
- **Admin-added emails** live in `${DATA_DIR}/access.json` (replaced whole: temp file + rename)
  and are managed with `GET/POST/DELETE /api/admin/access`. Emails from the env lists are
  read-only there (`409 ACCESS_MANAGED_IN_CONFIG`) — the config stays the source of truth for them.
- **Evaluated on every request**, as role and access already were (ADR-0007): adding an email lets
  that account in on its next request, revoking locks it out the same way — no restart, no new
  sign-in. A revoked email still covered by `ALLOWED_EMAIL_DOMAINS` stays allowed; the admin page
  says so.
- **Every change is audited** (an `access` record: who changed what, when). A broken `access.json`
  stops the start-up instead of silently locking out everyone it lists.
