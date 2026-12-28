# README images

Screenshots and the main-flow GIF in the project README. Taken on 2026-12-28 from the real app, run
locally, in Chrome at 1280 × 800 (light theme).

| File           | What it shows                                                                           |
| -------------- | --------------------------------------------------------------------------------------- |
| `landing.png`  | The landing page, as a visitor sees it                                                  |
| `progress.png` | A translation in progress: file preview, mode, languages and the stepper                |
| `result.png`   | The finished translation                                                                |
| `admin.png`    | The admin page with sample data (example.com users)                                     |
| `flow.gif`     | Choose a file → Translation → Spanish → stages → result (~18 s, cropped to the content) |

## How they were made

- **The app:** the built API on port 3100 (`AUTH_MODE=dev`, fake providers, a temporary `DATA_DIR`,
  `ADMIN_EMAILS=admin@example.com`) and the Vite dev server on port 5174 proxying to it. No real
  accounts, emails or AI calls.
- **Admin data:** a sample `audit-2026-12.jsonl` (ten jobs of three example.com users, real model
  names and prices; every line checked with `AuditRecordSchema`), two emails allowed and one access
  request made through the API itself.
- **Progress, result and GIF:** the job is replayed in the browser from the Gettysburg demo fixture
  (`apps/web/src/demo/examples/02-gettysburg-translation.json` — real output of the real pipeline),
  because the fake providers' text isn't fit to show. Everything else is the live UI: `POST /api/jobs`
  is answered with a job id and the job's `EventSource` emits the fixture's stages and result.
- **Capture:** a `playwright-core` script with the installed Chrome took the screenshots and, for the
  GIF, a screenshot loop with the time of each frame. The GIF was built with ffmpeg:

  ```sh
  ffmpeg -f concat -safe 0 -i frames.txt \
    -vf "fps=12,crop=752:800:264:0,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle" \
    -loop 0 flow.gif
  ```

The React Query devtools button (development only) is hidden on all of them. Retake them when the UI
changes visibly; M8's Playwright setup is the place to turn this into a script in the repository.
