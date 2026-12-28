# M7 — UX & demo mode

**Goal:** VoxScribe looks and feels like a finished product, and a stranger understands it in 10 seconds
**without signing in**: a landing page, a public demo with real results, a polished upload → progress → result
flow, local history, dark mode, mobile layout, accessibility, a privacy page, and a way to request access.

**Branch:** `feature/m7-ux-demo-mode` → PR into `main`.

Work in the phases below. **After each phase stop, show a short summary of what was created and why,
run the phase's check, and wait for the developer's "ok" before continuing.** Make one commit per phase.

**Rules:** tests and CI never call real providers. **No Cyrillic text anywhere in the repository** (code, docs,
fixtures, tests) — the repo goes public in M9. The only exceptions: the `nativeName` values in the shared language
list, which the language picker must show; test expectations and snapshots derived from them (the native
name inside a prompt's "Target language" line); and the language-detection test samples in
`apps/api/src/text/detect-language.test.ts`, which check Cyrillic languages. The UI is English-only in this milestone (i18n-ready, see Phase 6).

---

## Phase 1 — Design foundation

- **Design tokens** in the Tailwind theme (CSS variables): colours (light + dark), radii, spacing, font sizes;
  one accent colour; contrast at least WCAG AA for text.
- **Dark mode:** follows the system by default; a toggle in the header (System / Light / Dark) stored in
  `localStorage` (wrapped in try/catch); no flash of the wrong theme on load (inline script in `index.html` sets
  the class before React mounts — explain it).
- **Layout shell:** header (logo, nav, user menu / sign-in), main, footer (Privacy, Terms, GitHub link, version
  from `/api/health`).
- **Small UI kit** in `src/components/ui/`: `Button`, `Card`, `Alert`, `Badge`, `Spinner`, `Skeleton`,
  `Dialog` (focus trap, Escape, returns focus). No component library — explain why (bundle size, control,
  interview value), or propose Radix primitives for `Dialog` if a hand-rolled focus trap is too risky.
- **Brand assets:** SVG logo + favicon set (`favicon.svg`, `apple-touch-icon.png`), `<meta name="description">`,
  **Open Graph / Twitter card** tags and a 1200×630 OG image (the link preview on LinkedIn and in messengers).
- **Remove Cyrillic** outside the exceptions above: test data in api/web/shared tests (replaced with
  non-Cyrillic languages) and the quoted "ok" in the milestone specs (`docs/milestones/M*.md`).
- Tests: theme toggle persists and applies the class; Dialog traps focus and closes on Escape.

**Check:** `pnpm dev` — every existing page uses the shell; light/dark both readable; no theme flash on reload.

## Phase 2 — Landing page and public demo

- **Anonymous `/`** becomes a landing page: one-sentence value proposition, a 3-step "how it works"
  (upload → transcribe → translate/summarise), supported languages and limits (60 min, sizes), privacy in one line
  ("files are not stored"), two calls to action: **"See a demo"** and **"Sign in"**. Signed-in users still land on
  the transcribe page.
- **Demo mode** at `/demo` and `/demo/:id` — **no sign-in, no API calls, no AI costs**:
  - 3–4 examples stored as static JSON fixtures in `apps/web/src/demo/` (validated with
    `TranscribeResponseSchema`): e.g. an English talk → summary in German; English → full translation in Spanish;
    a Spanish or French recording → English transcript.
  - **Only public-domain or self-recorded audio** as the source (e.g. NASA audio, LibriVox public-domain
    recordings); each example shows title, duration, source link and licence. **No audio files in the repo** —
    link to the source instead.
  - Target languages without Cyrillic (repo rule above).
  - The demo result view reuses `ResultView` (same look as real results), with a clear "Demo — sign in to process
    your own files" banner.
  - `scripts/make-demo-fixture.ts` — a **manual** script (never in CI) that runs a local file through the real
    pipeline with real keys and writes a fixture; document how it was used.
- Tests: landing shows both CTAs for anonymous users; signed-in users are redirected to the app; every demo
  fixture parses with the shared schema; `/demo/:unknown` → not-found page.

**Check:** open the site in a private window — landing and all demos work without signing in.

## Phase 3 — Upload experience

- **Drag-and-drop** zone (`react-dropzone`) plus the file button; the whole zone is keyboard-accessible.
- **File preview** before starting: name, size, type and **duration** (read locally from an `<audio>`/`<video>`
  element's metadata; graceful fallback if unreadable); the limit messages from M3/M5 shown at this point.
- Clear the selected file; replace it by dropping another.
- Progress stepper polish: icons per stage, elapsed time, the cancel button always visible; on a phone the stepper
  becomes vertical.
- **Empty and error states** designed, not default text: network down, `API unavailable` during a deploy,
  quota exceeded (shows when it resets), rate-limited.
- Tests: drop a valid file → preview; drop an invalid type → message, nothing uploaded; duration shown from mocked
  metadata; keyboard can open the file dialog.

**Check:** the whole flow on desktop and in the browser's phone emulation.

## Phase 4 — Results and local history

- **Downloads:** `.txt` and `.md` for the output and the transcript (file name from the date + mode, never from the
  uploaded file name), plus the existing copy buttons.
- **Local history** of the last 20 results **in this browser only** (IndexedDB via a tiny wrapper such as
  `idb-keyval`; explain why not `localStorage`: size limits and synchronous I/O):
  - entry = date, mode, languages, duration, the texts; **no file name**
  - list page `/history`, open an entry, delete one, **"Clear history"** (confirm dialog)
  - a visible note: "Stored only in this browser. Not on our servers."
  - storage errors (private mode, quota) never break the app — history just becomes unavailable with a note.
- Tests (fake IndexedDB): keeps the newest 20; delete and clear; storage failure handled; downloads produce the
  right content and file name.

**Check:** process a file (fake providers), reload, find it in history; clear it.

## Phase 5 — Request access

- On the **NotAllowed** page: a **"Request access"** button (optional short note, max 300 chars, plain text).
- `POST /api/access-requests` (signed in, not yet allowed; Origin check; rate limit 3/day per user): stores
  `{ email, note, requestedAt }` as **pending** in `access.json` (M6 store); one pending request per email.
- **Admin page:** a "Pending requests" list with **Approve** (adds to the allowlist, records an `access` audit
  record) and **Dismiss**; a badge with the pending count.
- The requester sees "Request sent" on the NotAllowed page and gets access on the next request after approval
  (M6 per-request evaluation).
- No email notifications in this milestone (Follow-up).
- Tests: request stored once; approve → user allowed without re-login; dismiss → removed; non-admin can't approve;
  note length and plain-text validation.

**Check:** with dev-login: a non-allowed user requests access, the admin approves, the user can process.

## Phase 6 — Privacy, terms, i18n-ready

- **`/privacy`** (plain English, factual, short): what is processed and by whom (OpenAI for transcription,
  Anthropic for translation/summary, Auth0 + Google for sign-in, Resend for emails, Cloudflare for delivery);
  **uploaded files and texts are not stored on the server**; what the **audit log** keeps (no file names, no texts),
  for how long (`AUDIT_RETENTION_MONTHS`) and who can see it; **local history stays in the browser**; cookies
  (one session cookie, no tracking, no analytics); contact email; date of the last update.
- **`/terms`**: a short "personal demo project, no guarantees, fair use, don't upload what you have no right to
  process" page.
- These pages are public and linked from the footer, the landing page and the sign-in page; the Google OAuth
  branding links (`/privacy`, `/terms`) now resolve.
- **i18n-ready:** all UI strings moved to one English message catalogue (`react-i18next` or a typed
  `t()` helper — explain the choice); no locale switcher yet. Adding a language later = one new file.
- Tests: privacy and terms render without sign-in; no hard-coded UI strings left in components (a simple lint rule
  or test is enough — explain which).

**Check:** `/privacy` and `/terms` open in a private window; the footer links work.

## Phase 7 — Accessibility and responsive pass

- Automated: `vitest-axe` (or `jest-axe`) checks on every page component; fix all violations.
- Keyboard: every action reachable by Tab, visible focus ring, skip-to-content link, focus moves to the result and
  to error messages.
- Screen readers: landmarks, headings in order, `aria-live` for progress (already) and for history actions.
- `prefers-reduced-motion` respected.
- Responsive: 360 px wide phone, tablet, desktop — no horizontal scroll; tables on the admin page scroll inside
  their container.
- Tests: axe on every page; a keyboard-only test of the main flow.

**Check:** axe tests green; a manual keyboard-only run through upload → result.

## Phase 8 — Deploy, screenshots, docs

- Deploy as usual (merge → CD). Nothing changes on the server: if `deploy/compose.yml` didn't change, no copy is needed
  (say explicitly in the PR whether it changed).
- **Manual production check (developer):** landing and demos in a private window; dark mode; phone (a real phone);
  history; request-access → approve → access; privacy/terms reachable; the OG preview of `https://voxscribe.bytlab.org`
  when the link is pasted into LinkedIn's post editor (don't publish the post).
- Real **screenshots** for the README (landing, progress, result, admin) and a short **GIF** of the main flow,
  stored under `docs/images/` (small, optimised).
- `docs/adr/00NN-local-history-indexeddb.md` (or fold into a UX ADR): local-only history, IndexedDB, no file names.
- `README.md` — features updated, screenshots in place, demo link; mark M7 as done.

## Agreed changes (2026-12-12, before Phase 1)

- **Cyrillic exceptions** widened (see "Rules"); the remaining Cyrillic is removed in Phase 1.
- **Message catalogue from Phase 1:** a typed `t()` helper (no dependency) is created in Phase 1 and every new UI
  string goes there at once; Phase 6 moves the older strings and adds the hard-coded-string check.
- **`Dialog`** on the native `<dialog>` element (`showModal()`: inert background, Escape, top layer); own code only
  for returning focus; a small `showModal`/`close` stub for jsdom in tests. No Radix.
- **No theme flash** via a small blocking script `public/theme-init.js` in `<head>` instead of an inline script —
  same effect, and the M8 CSP needs only `script-src 'self'` (no hash to keep in sync).
- **GitHub link** in the footer from a build-time variable (`VITE_REPO_URL`); empty → no link. Set in CI when the
  repo goes public (M9).
- **Footer version:** `/api/health` reports `version: "0.0.0"`, so the footer shows the short commit (like the
  `ApiStatus` badge). The health call is fine on public pages ("no API calls" in the demo means no job/AI calls).
- **Demo `ResultView`:** the summary panel becomes optional (it calls `POST /api/jobs/:id/summary`); the demo
  renders without it.
- **Access requests (Phase 5):** `access.json` gets a `requests` list; the reader still accepts the current
  `v: 1` file (production has one). The 3/day limit is in memory (resets on restart) — acceptable, "one pending
  request per email" already stops spam.
- **Fonts:** system font stack (no font files, nothing for the CSP).
- **OG image and `apple-touch-icon`:** SVG sources in the repo, PNGs rendered once with headless Chrome and
  committed (no image dependency); `og:image` uses the absolute production URL.
- Dependencies named here (`react-dropzone`, `idb-keyval`, `vitest-axe`) are vetted in their phases;
  `vitest-axe` may be replaced by `axe-core` with a small matcher if it turns out unmaintained.

## Agreed changes (2026-12-12, Phase 2)

- **Routes:** the transcribe page moves to `/transcribe` (`RequireAuth`); `/` is the landing page for anonymous
  visitors and redirects signed-in users to `/transcribe`. `/demo` and `/demo/:id` are public.
- **The three demos:** an English talk → summary in German, an English text → full translation into Spanish, a
  French recording → transcript (the original language, detected automatically) — together they show all three
  modes. Excerpts of 2–4 minutes.
- **Fixtures:** the developer picks and downloads the recordings; Claude Code runs
  `apps/api/scripts/make-demo-fixture.ts` with the real keys from `.env` (about $0.10 in all) after the developer's
  go; the developer reviews the texts before they are committed.

## Phase 1 notes (as built)

- **Tokens:** semantic colour names only (`canvas`, `surface`, `subtle`, `muted`, `fg`, `fg-muted`, `fg-subtle`,
  `border`, `border-strong`, `accent*`, `focus`, `danger*`, `success*`, `warning*`) as `--vx-*` variables, light in
  `:root`, dark in `.dark`, mapped with `@theme inline`; radii `rounded-control` / `rounded-card`; spacing and font
  sizes are Tailwind's own scales. Accent = indigo. `src/theme/tokens.test.ts` computes the WCAG contrast of every
  text/background pair in use from `index.css` (both themes, AA 4.5:1; focus ring 3:1) — axe can't check colours in
  jsdom. Every existing component moved to the tokens and the UI kit.
- **Dialog test:** "traps focus and closes on Escape" can't be shown in jsdom (no top layer, no inert, no Escape
  handling). The unit tests cover our part — `showModal` on open, `onClose` for a close by the browser (what Escape
  does) and for a backdrop click but not for our own closing, focus back to the opener; the browser's part is
  checked in a real browser when the first dialog is used (Phase 4) and by the M8 e2e tests.
- **Header:** the "Admin" link moved from the user menu into the main navigation. **Footer:** "Privacy" and "Terms"
  lead to "Page not found" until Phase 6.
- **API badge** (now in the footer): `API ok · <short commit>`; the version only when there is no commit (dev).

## Phase 2 notes (as built)

- **Routes:** `HomePage` renamed to `TranscribePage` (`/transcribe`); `HomeRoute` at `/` waits for `me`, then shows
  the landing page or redirects any signed-in user. `getLoginPath` adds no `returnTo` for `/` and `/transcribe`
  (sign-in leads there anyway). The header's "Demo" link is shown to everyone.
- **Demo pages** are `React.lazy` chunks (`lazyPage` in `router.tsx`); the fixture texts are only in the demo chunk
  (6 kB gzip), not in the main bundle. `ResultView` got `jobId?` (no job → no "Summarize") and `focusOnShow`.
- **Landing privacy line** says what is true today: files are deleted when processing ends, results stay in the
  server's memory for a short while and are never written to disk (the spec's "files are not stored").
- **Fixtures (2026-12-12, real providers):** JFK 4:00 excerpt → summary de (14.9 s, 1155 → 568 tokens); Gettysburg,
  1914 Victor record from the LoC National Jukebox (public domain in the US since 2022 — published before 1923) →
  translation es (16.8 s, 970 → 966 tokens); La Fontaine, LibriVox → transcript, auto-detected French (3.2 s).
  Recognition mistakes are kept as they came out ("For score", "Tyrus", "lui teindit") — the demo shows the real
  app. Sources and commands: `apps/web/src/demo/README.md`.

## Agreed changes (2026-12-13, Phase 3)

- **`react-dropzone` ^20.2.1** (checked 2026-12-13: 20.7M downloads a week, MIT, active, peer `react >= 18`, deps
  `attr-accept` + `file-selector`) over a hand-written zone — it handles the drag-leave flicker over child
  elements, folders and drops on the document. 20.2.2 was a day old (`minimumReleaseAge`).
- **Stepper:** a row of stages from the `sm` breakpoint, a list on a phone.

## Phase 3 notes (as built)

- **Drop zone** (`FileDropzone`): the zone takes drops anywhere and a click on its empty area; the keyboard path is
  one real "Choose a file" button (the zone is not a focusable `div` with a made-up role, and the "Remove" button
  can't sit inside another control). The hidden input is labelled "Audio or video file". No validation in the
  zone: every file — also a wrong type, or the first of several dropped — goes to the form, whose zod schema gives
  the same messages as before (and as the API).
- **Preview:** name, type (`MP4 video`, from the MIME type or the extension), size, length. The length comes from
  the same cached `probeDuration` as the form's check (`useMediaDuration`), so the metadata is read once; an
  unreadable length says "checked on the server". "Remove" resets the field (no "choose a file" error);
  dropping or choosing another file replaces it.
- **Stepper:** an icon per stage (own line icons in `components/ui/icons.tsx`, no icon library), a turning arc on
  the active one (still under `prefers-reduced-motion`), elapsed time (local clock from the click, "Finished in"
  after the result), Cancel inside the card.
- **Error states** (`error-notice.ts`): each code belongs to a kind with a title, a tone and whether "Try again"
  makes sense — offline, updating (`SERVER_RESTARTING` and the new client code `SERVICE_UNAVAILABLE` = a
  502/503/504 without our error body, i.e. Caddy or the tunnel while the API restarts), busy, quota (reset time),
  rate limit (`Retry-After` → "try again in N minutes", no retry button), file, upstream, account, generic.
  "Try again" sends the last request again; choosing another file clears it.
- `lib/format.ts`: `formatDuration` (now with hours) and `formatFileSize`, used by the preview, the demo pages and
  the admin jobs table (three copies before).

## Agreed changes (2026-12-13, Phase 4)

- **`idb-keyval` ^6.3.0** (17.8M downloads a week, Apache-2.0) for the storage, **`fake-indexeddb` ^6.2.9** (dev,
  15.8M a week, Apache-2.0) in the tests — the store's tests run through the real IndexedDB code path.
- **History per account:** entries are keyed `[userId, jobId]`; another account in the same browser doesn't see
  them, and signing out drops them from memory (they stay in IndexedDB until "Clear history").
- **Duration from the server:** `TranscribeResponse.durationSec` (optional, shared) — the length ffprobe measured,
  the one the quota was charged for; absent without ffmpeg. It reaches the browser in the `completed` event, so
  the history and the result's meta line show it.

## Phase 4 notes (as built)

- **Store** (`features/history/history-store.ts`): entries are parsed with a strict-shaped zod schema on read
  (an entry from another version or edited by hand is skipped); 20 per account, the oldest dropped on save;
  saving a job that is already there keeps its time and its summary; every failure becomes
  `HistoryUnavailableError` and IndexedDB is opened on first use, so a browser without it only loses the history.
  The entry holds the `TranscribeResponse` and an optional summary — no file name exists in either.
- **Hooks** (`useHistory.ts`): TanStack Query over the store (async storage like the API: loading/error states,
  one cache for both pages, invalidation after a change); the store comes from a React context, so tests pass
  one over a fresh fake database. A failed save is silent on the Transcribe page — the history page says the
  history is unavailable.
- **Saving:** the Transcribe page saves each completed job (time = the browser's, as the `completed` event carries
  none) and adds a summary made with "Summarize" to its entry.
- **Pages** (lazy chunks): `/history` — newest first, the "Stored only in this browser" note, delete per entry,
  "Clear history" with the first real `Dialog` (confirm), deletes announced in a live region and the focus moved
  to the heading; `/history/:id` — the result as on the Transcribe page with its saved summary, no "Summarize"
  (the job is gone from the server). Header link "History" for allowed users.
- **Downloads** (`download.ts`, `DownloadButtons`): `.txt` and `.md` for the output and for the transcript under a
  translation/summary; name `voxscribe-<local date>-<HHmm>-<mode>[-transcript].<ext>`; Markdown = heading
  (`describeResult`), a line with date and length, the text as it is. The time is the entry's (history) or the
  click's (a fresh result, the demo).
- `describeResult` moved from `demo/format.ts` to `features/transcribe/describe-result.ts` (catalogue keys
  `result.*`); `formatDateTime` moved to `lib/format.ts`.

## Agreed changes (2026-12-13, Phase 5)

- **Requests in their own file, `${DATA_DIR}/access-requests.json`** (`{ v: 1, requests }`), not a list inside
  `access.json` as agreed before Phase 1: the M6 code reads `access.json` with a strict schema and refuses to start
  on a file it doesn't know — after the first request a rollback to an M6 image would fail. A broken requests file
  fails the start-up the same way (runbook).
- **Also in this phase** (follow-ups): "Check again" on "No access yet" plus a fresh `/api/me` whenever the tab gets
  focus (M6 follow-up); the demo banner offers "Request access" to a signed-in user without access; a badge with
  the pending count on the header's "Admin" link (one extra request for admins).
- **Audit:** an approval writes the usual `allow` record; a request and a dismissal write nothing (no new audit
  action). The note and the email never go into the app log.

## Phase 5 notes (as built)

- **Shared** (`schemas/access-request.ts`): the note is plain text — `\r\n` → `\n`, trimmed, ≤ 300 characters,
  no control characters except tab and line feed, empty = none; markup is allowed (shown as text, never as HTML).
  `AccessRequestList`, `MyAccessRequest` (`{ request: { requestedAt } | null }`).
- **API:** `access/email-store.ts` — the M6 store's queue (write first, then memory; one change at a time) made
  generic, used by `access.json` and `access-requests.json`; `lib/json-file.ts` — strict read (missing → empty,
  broken → throw) and atomic write, taken out of the M6 store. `AccessManager` got `requestAccess` (a user with
  access by now → nothing stored, `request: null`), `pendingRequest`, `listRequests` (oldest first), `approve`
  (allow + close; a user with access by now only loses the request; neither → `404 NOT_FOUND`), `dismiss`
  (idempotent). Routes: `GET /api/access-requests/mine`, `POST /api/access-requests` (`requireAuth`, Origin check,
  3/day per user in memory, `201` new / `200` already pending), `GET /api/admin/access-requests`,
  `POST /api/admin/access-requests/:email/approve`, `DELETE /api/admin/access-requests/:email`.
- **Web:** "No access yet" page — the account, the request form (RHF + the shared schema, a character count) or
  "Request sent" with the date, "Check again" (says "still waiting" if nothing changed), sign out; its texts moved
  to the catalogue. Admin page — "Pending requests" first (email, date, note as text, Approve / Dismiss, a count
  badge; "already handled" when another admin was faster). Header — the count on "Admin"
  (`aria-label` "Admin, 2 pending access requests").
- **Live check** (:3100, built API, fake providers, dev login, temp `DATA_DIR`): request `201`, again `200`, 4th
  `429`, non-admin `403`, approve `204` → `/api/me` `allowed: true` without signing in again, `allow` audit
  record, `access.json` still `v: 1` with the entry, no note or email in the request log lines.

## Agreed changes (2026-12-28, Phase 6)

- **Contact:** `privacy@bytlab.org` — a forwarding alias on the project's domain (Cloudflare Email Routing,
  set up by the developer before the deploy), so no personal inbox goes into the public repository.
- **Audit retention from the server:** `GET /api/config` also reports `auditRetentionMonths`
  (`AUDIT_RETENTION_MONTHS`), and `/privacy` states that value — no static text to drift from the env.
- **Processors as in this spec** (OpenAI, Anthropic, Auth0 + Google, Resend, Cloudflare), each with a link to its
  own privacy policy.
- **"No hard-coded strings" check = ESLint**, not a test: `react/jsx-no-literals` (text in JSX, a short list of
  allowed punctuation) plus a `no-restricted-syntax` selector for string literals in the props a user reads or
  hears (`aria-label`, `placeholder`, `title`, `alt`, `label`, `description`). Errors, in CI with the rest of the
  lint; tests are exempt.
- **License:** AGPL-3.0-only — `LICENSE` (the official text from gnu.org), `"license"` in every `package.json`, a
  License section in the README.

## Phase 6 notes (as built)

- **Pages:** `/privacy` and `/terms` (public, in the main bundle — short text) on a shared `LegalPage` frame with
  the date of the last change (`features/legal/legal.ts` `LEGAL_UPDATED_AT`, bump it with the text). Linked from
  the footer (already), the landing page and the sign-in page (changed in Phase 8, see there).
- **Privacy facts** checked in the code: uploads deleted when the job ends; results in memory for `JOB_TTL_MS`
  (30 min, stated as "about half an hour"); session cookie up to 7 days (`SESSION_TTL_HOURS` 168) plus the
  short-lived sign-in cookie; server logs hold the client IP and the internal user id (pino-http `clientIp`) and
  rotate by size (compose `max-size`); rate limits in memory; the theme in `localStorage`; history in IndexedDB.
- **Catalogue:** every UI string is in `i18n/messages.ts` (one file, sections by page). `tRich()` (`i18n/rich.tsx`)
  puts elements into a sentence (`{privacy}` → a link), so a translation can move the link. Tables of labels
  (per mode, per step, per copy state) hold keys typed `PlainMessageKey` and are looked up at render. API error
  messages are `apiError.<CODE>` entries read with a template key: a new code without a message still fails to
  compile.
- **What the rule doesn't see**, moved by hand: strings in ternaries and template literals inside JSX, default prop
  values, and plain `.ts` modules (error messages, step labels, units, the quota line). Error messages of `Error`
  subclasses and the `JOB_CANCELLED` snapshot text stay in code — developer-facing, never shown. Status and mode
  values in the admin jobs table are data (like error codes), not translated.
- `CopyButton` / `DownloadButtons` take the mode (`what: OutputMode`) instead of an English noun.

## Agreed changes (2026-12-28, Phase 7)

- **axe-core with an own helper** (`src/test/axe.ts` `expectNoAxeViolations`) instead of `vitest-axe` (stable 0.1.0
  from 2022, 1.0 stuck at a pre-release) or `jest-axe` (built for Jest). `axe-core` ^4.14.1 is a dev dependency
  (MPL-2.0, never in the bundle). `color-contrast` is off in jsdom (no layout) — `theme/tokens.test.ts` covers it.
- **`@testing-library/user-event`** ^14.6.15 for the keyboard tests: `user.tab()` follows the real tab order,
  `fireEvent` can't move the focus.
- **`--vx-border-input`** (slate-500, both themes, ≥ 3:1 against canvas and surface — checked in `tokens.test`)
  for inputs, selects, the mode cards and the drop zone; secondary buttons keep `border-strong` (their label
  identifies them).
- **Header on a phone: three tidy rows** — [logo … theme (+ "Sign in" for visitors)], [sections], [account with
  sign-out at the end] — by CSS `order` only; one row from `sm`. Two rows don't fit an admin at 360 px (logo,
  theme, avatar and "Sign out" need ~360 px of 328), and the alternatives moved things out of the header.

## Phase 7 notes (as built)

- **axe on every page and the states that matter**, in each page's own test file: landing, demo list and a demo
  result, "Page not found", the admin's full shell, privacy, terms, sign-in (IdP + dev login), "No access yet"
  (form and sent), history (list, empty, the open dialog, an entry with its summary), admin (every section filled),
  Transcribe (empty, file chosen, running job, translation result, error notice). No violations were found; the
  helper's own test proves it does fail (`button-name`, `label`, `region`).
- **Focus:** a failed job used to leave the focus on `body` (the form is disabled while the job runs) — the error
  notice now takes it (`tabIndex={-1}`), "Try again" is the next stop. A skip link ("Skip to content") is the first
  stop of Tab; `main` takes the focus for it.
- **Keyboard-only tests** (`TranscribePage — keyboard only`): Tab to "Choose a file", the file (user.upload stands in
  for the OS dialog), the mode by arrow key, the language, submit with Enter, the focus on the result, "Copy" next;
  and the failure path to "Try again".
- **Checked in a real browser at 360 px** (Playwright, dev server with fake providers): no horizontal scroll on
  Transcribe, History, Admin, demos, privacy, terms, "Page not found"; admin tables scroll inside their container.
  Reduced motion was already covered (`motion-reduce:` on every animation and transition).
- `Alert` takes `ComponentProps<'div'>` (so a `ref`).

## Agreed changes (2026-12-28, Phase 8)

- **Screenshots locally with sample data**, not from production: an isolated API (:3100, fake providers, dev login,
  temporary `DATA_DIR`, `admin@example.com`) and Vite on :5174 — no real emails, no AI cost. The admin page shows a
  sample audit log (example.com users, real model names and prices, every line checked with `AuditRecordSchema`).
- **GIF and progress/result shots by a script**: `playwright-core` with the installed Chrome (no browser download,
  not a repo dependency), the job replayed in the browser from the Gettysburg demo fixture (the fake providers'
  text isn't fit to show), frames to GIF with ffmpeg. How: `docs/images/README.md`.
- **PR flow as in M6:** one M7 PR → CI → rebase merge on the developer's word (= deploy) → production check →
  a small PR with the last DoD ticks → tag `m7-ux-demo-mode`.

## Phase 8 notes (as built)

- **Deploy:** `deploy/compose.yml`, `deploy/deploy.sh`, both Dockerfiles and the workflows are unchanged since M6 —
  nothing to copy to the server. The new `access-requests.json` appears in the existing `voxscribe_data` volume
  on the first request.
- **Images** in `docs/images/` (~575 kB together): `landing.png`, `progress.png`, `result.png`, `admin.png`,
  `flow.gif` (18.5 s, 752 px wide, 226 kB).
- **ADR-0012** (local history in IndexedDB). **README:** live line (the demo needs no account), the GIF, new
  feature bullets, a Screenshots section, Testing row, Hosting row (no longer "planned"), `docs/images` in the
  layout, roadmap M7 `[x]`.

- **Pre-merge items (developer, 2026-12-28):** `privacy@bytlab.org` forwards via Cloudflare Email Routing; the
  Google branding has the Privacy and Terms URLs; the Auth0 support email is `privacy@bytlab.org`. Auth0's New
  Universal Login has no field for Privacy / Terms links (only Page Templates with a custom domain), so VoxScribe's
  sign-in page says it instead: "By signing in you agree to the Terms and Privacy Policy" under the sign-in
  buttons (only when an IdP is configured), linking `/terms` and `/privacy`.

### Production check (developer, after the merge)

1. Private window: the landing page and all three demos, without signing in.
2. Dark mode: the toggle, and a reload without a flash.
3. A real phone: the header rows, upload → progress → result, no sideways scroll.
4. History: a real job lands there; open it, download `.txt`, delete it.
5. Request access: a second account without access asks → the admin approves → that account can process.
6. `/privacy` and `/terms` open in a private window; the retention says 12 months; the privacy mail alias works.
7. The Privacy / Terms links in the Google branding resolve; the sign-in page shows the agreement line under the
   button.
8. The OG preview of `https://voxscribe.bytlab.org` in LinkedIn's post editor (don't publish).

---

## Definition of Done

- [x] Anonymous visitors see a landing page and 3–4 working demos without signing in or any API cost
- [x] Drag-and-drop upload with preview (incl. duration), designed error/empty states, mobile-friendly progress
- [x] Downloads and local history (browser only, no file names, clearable)
- [x] Request-access flow with approval on the admin page
- [ ] `/privacy` and `/terms` published and linked; Google OAuth links resolve
- [x] Dark mode, axe-clean pages, keyboard-only flow, 360 px layout
- [x] No Cyrillic in the repository except the exceptions in "Rules"; UI strings in one catalogue
- [ ] Screenshots and GIF in the README; CI green; production check done

## Out of scope for M7

Locale switcher and translations (only i18n-ready), email notifications for access requests, CSP and security
headers (M8), Playwright e2e (M8), Lighthouse tuning (M8), analytics of any kind.

## Follow-ups

_(Claude Code: add ideas here instead of implementing them.)_

- Email to the admin on a new access request (Resend) and to the user on approval.
- Locales (e.g. Ukrainian) via the message catalogue.
- M9: pass `VITE_REPO_URL` to the web image build (`ARG` in `apps/web/Dockerfile` + `build-args` in
  `deploy.yml`) when the repository goes public — without it the footer has no GitHub link.
- ~~Phase 7: input and select borders below 3:1; the header at 360 px~~ — done in Phase 7.
- The row stepper has up to six stages in a 672 px column — "Extracting audio on the server" wraps to three lines;
  not seen yet in a browser (needs a running job with `?extraction=server` at `sm`–`md`), shorten if crowded.
- a11y: a failed job's notice is announced by the live region and read again when it takes the focus — fine, but
  drop one of the two if a screen reader user finds it noisy.
- History: "Summarize" on a saved entry while its job still lives on the server (30 min) — not offered now; a
  summary made on the Transcribe page is kept with the entry.
- History: Markdown downloads put the text in as it is — a transcript line starting with `#` or `-` renders as
  Markdown; escape it if that ever matters.
- Paste a file into the drop zone (`react-dropzone` supports it while focus is inside) — works, not advertised;
  decide whether to mention it.
- ~~Phase 5: the demo banner offers "Sign in" to a signed-in user without access~~ — done in Phase 5.
- i18n: `describeDurationLimit` (shared, "60 minutes") and number/date formats (`en-GB`, `en-US`) are English-only
  — a second locale needs them per language.
- Privacy: the result lifetime ("about half an hour") is static text; report `JOB_TTL_MS` in `GET /api/config`
  like the audit retention if it ever changes.
- Before the deploy (developer): create the `privacy@bytlab.org` alias in Cloudflare Email Routing; set the
  Privacy / Terms URLs in the Auth0 and Google OAuth branding if not done yet.
- Access requests: no cap on how many requests are pending in total (one per email, 3 a day per account) — fine
  while sign-up needs a verified email; revisit if the list ever fills with spam.
