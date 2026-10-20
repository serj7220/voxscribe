# 0006. Long recordings are transcribed in segments

- **Status:** Accepted
- **Date:** 2026-10-20
- **Amends:** [ADR-0005](0005-audio-extraction-in-browser.md), point 3 ("no audio chunking")

## Context

ADR-0005 assumed one transcription request per recording: at 48 kbps mono, 60 minutes fit into
OpenAI's 25 MB upload limit. The first real run of M3 disproved it. A 25 min 48 s video became a
9.3 MB mp3 — well under 25 MB — and `gpt-4o-transcribe` refused it:

```
400 audio duration 1548.78 seconds is longer than 1400 seconds which is the maximum for this model
```

So the model accepts at most **1400 s (23 min 20 s)** per request, while the product allows 60 minutes.
A second limit was already known: the model writes at most **2,000 output tokens**, roughly 10–15 minutes
of continuous speech, so even a 20-minute file within the duration limit could come back truncated.
The 400 also reached the user as `UPSTREAM_ERROR` — "please try again later" — which can't succeed.

## Decision

1. **Split on the server, after the duration check.** When the audio is longer than
   `TRANSCRIBE_SEGMENT_SEC` (default **600 s**, capped at 1380 s by the env schema), ffmpeg's segment
   muxer cuts the mp3 into `segment-000.mp3`, `segment-001.mp3`, … in the job's temp dir. The browser
   is unchanged: it still uploads one mp3, and the server-only step works the same for the fallback path.
2. **Equal segments.** As few segments as the maximum allows, all of about the same length, rounded up
   to a whole second: 25 min 49 s → 3 × 517 s, not 600 + 600 + 349 — and never a sliver of a few
   milliseconds at the end that the model might reject.
3. **Stream copy, mp3 only.** The split uses `-c copy` (no re-encoding: fast, no quality loss, every mp3
   frame can start a segment) and allows only the `mp3` demuxer. Long audio that isn't mp3 (e.g. a
   20 MB m4a) is converted to mp3 first by the existing extraction step. A file only _labelled_ mp3 fails
   the split with `EXTRACTION_FAILED`.
4. **Sequential requests with context.** Segments are transcribed one after another; each request gets
   the last ~500 characters of the previous transcript as OpenAI's `prompt` parameter, which helps the
   model continue names, terms and a word cut in half. The texts are joined with a space. The `prompt`
   is a hint to a speech model, not an instruction to an LLM, so the tag-wrapping rule for LLM prompts
   doesn't apply to it.
5. **Progress.** `transcribing` reports `{ done, total }` segments through the existing `progress`
   event — no contract change; the web stepper shows `Transcribing 1/3`. A single file reports none.
6. **A refused input is not a temporary failure.** OpenAI 400/413/415/422 map to a new
   `UpstreamRejectedError` → `422 MEDIA_REJECTED` ("could not process this recording"); 401/403,
   429 and 5xx stay `502 UPSTREAM_ERROR`.

## Alternatives considered

- **Lower `MAX_MEDIA_DURATION_SEC` to ~23 minutes** — no new code, but long talks and meetings, the
  main use case for a summary, would be refused; the output-token limit would still truncate 15+ minutes.
- **Segments of ~23 minutes (just under the model limit)** — fewer requests, but each one risks
  hitting the 2,000-token output limit on dense speech.
- **Parallel requests** — faster for an hour-long file (6 requests at once instead of in a row), but
  no segment would get the previous text as context. Can be revisited if the wait matters (see M3 follow-ups).
- **Cutting at silences (`silencedetect`)** — cleaner cuts, but a second ffmpeg pass and a heuristic to
  tune; the `prompt` context covers most of what a cut mid-word loses.
- **Overlapping segments and de-duplicating the overlap** — the text alignment is fragile and costs
  extra audio minutes.
- **Splitting in the browser** — the browser would upload several files and the server would have to
  trust their lengths; the server split keeps one upload and one place that decides.

## Consequences

- **Positive:** recordings up to 60 minutes work end to end; output truncation is unlikely with
  10-minute segments; `TRANSCRIBE_TIMEOUT_MS` (120 s) now applies to at most 10 minutes of audio.
- **Positive:** a refused file gets an honest message instead of "try again later".
- **Negative:** a long job waits for its segments one by one — 60 minutes means 6 requests in a row.
- **Negative:** a cut can still land inside a word; the model usually recovers with the `prompt`, but
  a word at a boundary may be garbled or doubled.
- **Negative:** the `prompt` costs a few input tokens per request.
- **Neutral:** costs don't change — OpenAI bills transcription per audio minute, however it is split.
