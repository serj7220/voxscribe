# 0005. Audio extraction in the browser first, server ffmpeg as the fallback

- **Status:** Accepted
- **Date:** 2026-10-17

## Context

From M3 users upload videos and long recordings. The speech model needs only the audio, and OpenAI's
transcription endpoint takes at most 25 MB per request. A 20-minute 1080p video is several hundred
megabytes, of which the speech track is a tiny part. Forces:

- **Upload size and time.** Uploading a whole video is slow on home connections, and the request body
  is capped in front of the server (Cloudflare, 100 MB).
- **Server load.** Decoding video is CPU-heavy; on one small server a few parallel conversions
  would slow everything down.
- **Untrusted input.** Media files are a classic attack surface for decoders; ffmpeg can also follow
  references inside a file (playlists) to other files or URLs.
- **Cost and length limits.** Recordings are capped at 60 minutes (`MAX_MEDIA_DURATION_SEC`), and the
  check must happen before any paid call.

## Decision

1. **Browser first.** Video, and audio over 25 MB, are converted in the browser with **ffmpeg.wasm**
   to mono, 16 kHz, 48 kbps mp3; only that small file is uploaded. The decision is a pure function
   (`planUpload`), and the "small audio goes as is" rule (`canTranscribeAsIs`) lives in
   `@voxscribe/shared`, so the browser and the server decide the same way.
2. **Server fallback.** If the browser can't extract (no WebAssembly, an unsupported codec, out of
   memory) and the file is ≤ 95 MB, the original goes up and the server runs the same conversion
   with its own ffmpeg. Files the browser can't handle and the server can't take get a clear "too
   large" message before anything is uploaded.
3. **48 kbps mono → no audio chunking.** 60 min × 48 kbps ≈ 21.6 MB < 25 MB, so every recording within
   the limit is one transcription request. Speech needs neither stereo nor more than 16 kHz.
   _Amended by [ADR-0006](0006-transcription-segments.md): the upload still fits, but the model accepts
   at most 1400 s per request, so the server splits longer audio into segments._
4. **Single-threaded ffmpeg.wasm core, self-hosted, lazy-loaded.** The multi-threaded core needs
   `SharedArrayBuffer`, which browsers allow only on cross-origin-isolated pages (COOP/COEP headers on
   the whole site — they block embedding third-party content and complicate auth redirects later).
   The core (~32 MB wasm, ~10 MB gzipped) is served from our own origin (no CDN, ready for a strict
   CSP in M8) and imported only when a file actually needs extraction — the main bundle doesn't grow.
   Each extraction starts its own ffmpeg worker and terminates it at the end; `terminate()` is also
   how cancel works, and it frees the memory a large video needed. The input is mounted with WORKERFS,
   so the browser reads the `File` lazily instead of copying it into WebAssembly memory.
5. **Hardened server ffmpeg.** `spawn(bin, argsArray)`, never a shell string; inputs get the `file:`
   prefix, `-protocol_whitelist file` and a demuxer whitelist (`mov,matroska,mp3,wav,ogg,flac`) —
   this refuses HLS playlists that would make ffmpeg read other files from the server.
6. **A duration we can trust.** The server probes the upload with ffprobe and rejects anything over
   60 minutes (`MEDIA_TOO_LONG`) before any upstream call. Whenever it extracts — also for files whose
   container states no duration, like MediaRecorder WebM — ffmpeg stops writing just past the limit
   (`-t`) and the duration is read from **our own output**. The browser applies the same `-t` cap.
   As soon as a file is chosen, the browser also reads its duration from the container metadata
   (a `<video preload="metadata">` element, milliseconds, no ffmpeg.wasm) and refuses a recording
   over the limit before extracting or uploading anything. That is a hint for the user only; when
   the browser can't tell, nothing changes, and the server check is the one we rely on.

Limits: `MAX_CLIENT_VIDEO_BYTES` = 500 MB (largest file we try in the browser, to be tuned on real
runs), `MAX_SERVER_UPLOAD_BYTES` = 95 MB (M5: under Cloudflare's 100 MB body limit with room for
the multipart overhead; it was 100 MB before), `MAX_TRANSCRIPTION_BYTES` = 25 MB.

## Alternatives considered

- **Server-only extraction** — one code path, but every video is uploaded whole (slow, capped at
  100 MB by the proxy) and all decoding load lands on the server.
- **Browser-only extraction** — no server ffmpeg to secure, but users with an older browser, an odd
  codec or too little memory would have no way to process their file.
- **WebCodecs / Web Audio decoding instead of ffmpeg.wasm** — no 32 MB download, but container
  support (demuxing mp4/mkv/mov) is not built in, codec coverage differs per browser, and we'd still
  need an mp3 encoder.
- **Multi-threaded ffmpeg.wasm** — faster, but requires cross-origin isolation for the whole site
  (see above).
- **Chunking the audio into ≤ 25 MB parts** — needed only above ~70 minutes at 48 kbps; not worth the
  stitching logic while the product limit is 60 minutes.
- **`fluent-ffmpeg` on the server** — archived; the few commands we need read better as plain
  argument arrays.

## Consequences

- **Positive:** typically only a few MB go over the network for a long video; the server mostly
  receives ready mp3 files and does little decoding.
- **Positive:** one length check before any paid call, which a crafted container can't bypass on the
  extraction path.
- **Positive:** the browser path costs nothing until it's needed — ffmpeg.wasm is in lazy chunks only.
- **Negative:** the first extraction downloads ~10 MB (gzipped) of ffmpeg core; browser extraction of a
  long video takes time and memory on the user's device.
- **Negative:** small audio sent as is is checked with ffprobe against the duration in its container
  metadata, which the client controls; a crafted file could understate its length (budget protection
  is an M4 topic).
- **Negative:** two ffmpeg builds (wasm in the browser, native on the server) can disagree on what
  they can decode — the fallback exists precisely for that.
- **Follow-ups:** tune `MAX_CLIENT_VIDEO_BYTES` with real measurements; a per-job deadline and
  resource limits for server ffmpeg (M5/M8).
