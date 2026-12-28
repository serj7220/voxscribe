# 0012. Result history kept only in the browser, in IndexedDB

- **Status:** Accepted
- **Date:** 2026-12-28

## Context

A finished result lived only on the Transcribe page and in the server's memory for 30 minutes
(ADR-0004): a reload or a closed tab lost it, and there was no way back to an earlier result. At the
same time VoxScribe promises that **files and texts are never stored on the server** — the privacy
notice, the audit log design (ADR-0011) and the small server (no database) all rest on that.

Requirements: the last 20 results, list / open / delete / clear; per account (two people may share a
browser); no file names, not even in the browser; storage problems (private mode, full disk) must
never break the app.

## Decision

**A history of the last 20 results per account, stored only in this browser's IndexedDB, through the
tiny `idb-keyval` wrapper.**

1. **Where:** one IndexedDB store, keys `[userId, jobId]`, so each account sees only its own entries;
   nothing about the history is sent to the server.
2. **What:** the result as the API returned it (`TranscribeResponse`, validated with the shared schema
   when read back), the save time, a summary made later on the Transcribe page — and **no file name**:
   the entry is named by its date, mode and languages, and downloads are named the same way.
3. **Limits:** the newest 20 are kept; saving the same job again replaces its entry, it doesn't add
   one.
4. **Fail soft:** every read and write is wrapped — if IndexedDB is missing, blocked or full, the
   history page says it is unavailable and the rest of the app works as before. On sign-out the cached
   history queries are dropped.

## Alternatives considered

- **Server-side history** — survives a device change, but it means storing transcripts (personal
  data, retention, deletion requests, a database or files on the volume) and breaks the "nothing is
  stored" promise. Not for a personal demo project.
- **`localStorage`** — simpler API, but synchronous (blocks the main thread on every write of a long
  transcript) and limited to about 5 MB per origin, which 20 long translations can exceed.
- **Raw IndexedDB API** — no dependency, but verbose and callback-based; `idb-keyval` is a few hundred
  bytes, promise-based, and enough for a key-value store.
- **No history** — download buttons alone; rejected: a result would still be lost on a reload unless
  it was downloaded right away.

## Consequences

- **Positive:** results survive reloads without any server state; nothing new to secure, back up or
  delete on the server; the privacy notice stays simple ("stored only in this browser").
- **Negative:** the history doesn't follow the user to another browser or device, and it is lost when
  the browser's site data is cleared; the history page says it is stored only in this browser.
- **Follow-ups:** a summary of a saved entry while its job still lives on the server (30 min) is not
  offered yet (M7 follow-ups).
