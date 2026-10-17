# 0004. Async jobs in memory, progress over Server-Sent Events

- **Status:** Accepted
- **Date:** 2026-10-17

## Context

Up to M2 one HTTP request did everything: upload, transcription, translation or summary, response.
From M3 a recording may be up to 60 minutes long and may be a video, so the work also includes audio
extraction and many LLM calls. That breaks the synchronous model:

- **Request time.** Processing takes minutes. Proxies cut long requests (Cloudflare in front of the
  server, M5, after ~100 s without data), and one dropped connection loses all the work.
- **Feedback.** A spinner for several minutes gives no idea whether anything is happening.
- **Cancel.** The user must be able to stop a job at any stage, and a stop must really stop the paid
  upstream calls and ffmpeg — not only hide the spinner.
- **Load.** ffmpeg and parallel LLM calls are heavy; a few users at once must not overload one small
  server.

The deployment target is a single Hetzner server (M5). There is no database in the project.

## Decision

1. **Processing is a job.** `POST /api/jobs` validates the upload, saves it into a per-job temp dir
   and answers `202 { jobId }` at once. The job runs in the background.
2. **Jobs live in memory**: `JobStore` (a `Map`, one `EventEmitter` per job, finished jobs removed
   after `JOB_TTL_MS`) and `JobRunner` (a queue, at most `MAX_CONCURRENT_JOBS` running, at most
   `MAX_QUEUED_JOBS` waiting — beyond that `503 JOB_QUEUE_FULL`, checked before the upload is read).
   Uploads and texts are deleted when the job ends; only the result stays in memory until the TTL.
3. **Progress goes over SSE.** `GET /api/jobs/:id/events` streams `JobEvent`s — one JSON per `data:`
   line, validated with the shared `JobEventSchema` on both sides:
   - the **first event is a full `snapshot`**, the rest are small deltas (`stage`, `progress`) and one
     terminal event (`completed` | `failed` | `cancelled`), after which the stream ends. A client
     that reconnects simply replaces its state with the new snapshot; nothing has to be replayed;
   - a **heartbeat comment every 15 s** keeps idle proxies from closing the connection;
   - `Cache-Control: no-cache, no-transform` and `X-Accel-Buffering: no` stop proxies from caching
     or buffering the stream;
   - the listener is removed when the response closes, so abandoned streams leak nothing.
4. **Cancel is `DELETE /api/jobs/:id`**: one `AbortController` per job reaches ffmpeg (killed),
   the provider SDK calls (aborted) and the queue. The temp dir is removed _before_ the final event,
   so a client that sees `cancelled` knows nothing is left. `DELETE` on a finished job is a no-op
   `204`.
5. **The browser keeps one source of truth:** SSE events are written into the TanStack Query cache
   (`setQueryData`), and components read the job from there.

## Alternatives considered

- **Keep the synchronous request** — no new concepts, but fails on long files (proxy timeouts, a
  dropped connection loses the work) and can't report stages.
- **Polling `GET /api/jobs/:id`** — the simplest async option and works everywhere, but either laggy
  (long interval) or wasteful (short interval), and translation progress of many chunks would be
  choppy. `GET /api/jobs/:id` still exists, so polling remains a fallback.
- **WebSockets** — two-way, but nothing here goes from the browser to the server mid-job (cancel is
  one plain `DELETE`). WebSockets need their own upgrade handling, proxy configuration and
  reconnection logic; SSE is plain HTTP, goes through Caddy and Cloudflare as is, and the browser's
  `EventSource` reconnects by itself.
- **A real queue (Redis + BullMQ) and a database for jobs** — survives restarts and scales to many
  workers, but adds two services to run and secure for a single-server portfolio app whose jobs live
  minutes and need no history.

## Consequences

- **Positive:** long files work behind proxies; the user sees each stage, upload and extraction
  percentages and translated chunks (`2/5`); cancel stops every kind of work and cleans up.
- **Positive:** the concurrency limit and the queue protect the server; a full server says so
  (`503`) before receiving a 100 MB upload.
- **Positive:** the whole flow runs on fake providers in tests, including SSE over a real HTTP server
  with `eventsource-parser`.
- **Negative:** **single instance only.** Jobs and their events live in one process. A restart or
  deploy loses running jobs (shutdown cancels them, so at least their temp files are removed), and
  a second instance behind a load balancer would not know the first one's jobs.
- **Negative:** leaving or reloading the page doesn't stop the server job; the browser loses its id
  (follow-up in M7: `sendBeacon` `DELETE`, or resume from `sessionStorage`).
- **On AWS / serverless (later):** functions can't hold minute-long work or open streams, and
  instances are many and short-lived. The job state would move to a store (DynamoDB or Redis), the
  work to a queue with workers (SQS + Fargate/Lambda), and progress to a pub/sub the SSE endpoint
  reads from (Redis pub/sub, or API Gateway WebSockets). The contract — `JobSnapshot`, `JobEvent`,
  snapshot-first streams — stays the same; only `JobStore` and `JobRunner` change.
