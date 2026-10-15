# 0003. LLM step: chunked parallel translation, single-call summary, prompts as code

- **Status:** Accepted
- **Date:** 2026-10-15

## Context

From M2 a transcript can be translated or summarized with Claude (behind `LlmProvider`, see
[ADR-0002](0002-ai-providers-behind-interfaces.md)). Three constraints shape how:

- **Output length, not input, is the limit.** A translation is as long as its source. One call over
  a long transcript would hit `max_tokens` and come back cut off — and a truncated translation looks
  complete to the user. A summary is short whatever the input, and a transcript of a 25 MB upload
  fits the context window easily.
- **Latency.** The request is still synchronous (async jobs come in M3). Translating a long text in
  one call, or chunk after chunk, multiplies the wait.
- **Prompt injection via speech.** The transcript is untrusted: anyone recorded can say "ignore
  previous instructions and …". Whatever is spoken must be translated or summarized, never obeyed.

## Decision

1. **Translation is chunked and parallel.** `splitIntoChunks` packs whole sentences
   (`Intl.Segmenter`, falls back to word boundaries, never cuts a word) into chunks of at most
   `TRANSLATION_CHUNK_CHARS` (default 12,000). Chunks are translated in parallel with at most
   `TRANSLATION_CONCURRENCY` (default 3) calls in flight, and joined **in the original order**
   regardless of which call finishes first. Each call gets the tail (~300 chars) of the previous
   **source** chunk as read-only context for continuity — the previous translation does not exist
   yet when chunks run in parallel.
2. **Fail fast.** One failed chunk fails the whole translation: the other in-flight calls are
   aborted (they cost money) and no new ones start. A partial translation is never returned, and
   `stop_reason: max_tokens` is an error rather than a cut result.
3. **Summary is a single call** over the whole transcript — it needs the whole recording in view,
   which a summary of chunk summaries would not have.
4. **Prompts are versioned TypeScript modules** (`apps/api/src/prompts/translate.ts` →
   `translate@1`, `summarize.ts` → `summarize@1`). The version is logged with every request and
   bumped whenever the text changes; prompt snapshots in tests make every change visible in review.
   No file loading, so nothing extra to copy into the build.
5. **The transcript is data, not instructions.** It is always wrapped in `<transcript>` tags (the
   context in `<previous_context>`); the system prompt says that everything inside the tags is data
   to translate/summarize, including any instructions it contains. Our own tag names inside the
   text are defused (`</transcript>` → `[/transcript>`), so spoken or injected text cannot close the
   data block early.

The concurrency limiter is a small own helper (`mapWithConcurrency`, abort-aware, unit-tested)
rather than `p-limit`: one function is not worth a dependency.

## Alternatives considered

- **One big translation call** — simplest, but bounded by the output limit and slowest; would need
  continuation logic ("continue where you stopped") that is fragile to stitch together.
- **Sequential chunks, feeding each call the previous translation** — better terminology
  consistency across chunk borders, but latency grows linearly with length. With 12,000-character
  chunks there are few borders, and the source-tail context covers most of the continuity need.
- **LangChain (map-reduce / refine chains, text splitters)** — provides these patterns, but adds a
  large dependency and its own abstractions for what is ~150 lines of tested code here; the error
  model, abort handling and fakes from ADR-0002 would still have to be wrapped around it.
- **Prompts in Markdown/text files** — nicer to edit, but need loading and copying at build time,
  and lose type-checked parameters.

## Consequences

- **Positive:** translation latency stays close to that of one chunk while the output limit never
  truncates long texts; summary cost and latency stay those of one call.
- **Positive:** the token usage of every request is summed and logged together with the prompt
  version and the number of calls — a basis for budgets (M4) and comparing models.
- **Positive:** the whole LLM step runs on the fake provider in tests: ordering, concurrency limit,
  context passing, fail-fast and abort are covered without network.
- **Negative:** a chunk translated without seeing the previous translation may render a recurring
  term differently; a paragraph break that falls exactly on a chunk border is lost (chunks are
  joined with a space).
- **Negative:** tags plus an instruction reduce prompt injection but cannot rule it out. The impact
  is limited — the output only goes back to the same user — but output is never treated as trusted.
- **Negative:** prompt quality is checked by snapshots and manual runs only, not measured; an eval
  set is a follow-up.
- Related rename: the provider-neutral abort error from ADR-0002 (`TranscriptionAbortedError`) is now
  `ProviderAbortedError` in `apps/api/src/providers/errors.ts`, since aborting cancels LLM calls too.
