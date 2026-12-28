import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {
  ConfigResponse,
  JobEvent,
  JobSnapshot,
  MeResponse,
  Quota,
  TranscribeResponse,
} from '@voxscribe/shared';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { meQueryKey } from '../api/auth';
import { configQueryKey } from '../api/config';
import { formatResetTime } from '../features/auth/quota';
import { createHistoryStore, type HistoryStore } from '../features/history/history-store';
import { HistoryStoreContext } from '../features/history/useHistory';
import { probeDuration } from '../features/media/probe-duration';
import { expectNoAxeViolations } from '../test/axe';
import { FakeEventSource, FakeXhr, installNetworkFakes } from '../test/fakes';
import { TranscribePage } from './TranscribePage';

// jsdom never loads media metadata; the probe itself has its own tests.
vi.mock('../features/media/probe-duration', () => ({ probeDuration: vi.fn() }));
const probeMock = vi.mocked(probeDuration);

const JOB_ID = '6f1c1f5e-3b1a-4c55-9a3e-0d6c2f9b7a11';

const RESETS_AT = '2026-10-18T00:00:00.000Z';

const plentyOfMinutes: Quota = {
  dailyLimitMin: 30,
  usedTodayMin: 0,
  remainingTodayMin: 30,
  resetsAt: RESETS_AT,
};

/**
 * `config`: the server's `GET /api/config` answer, put into the cache up front (it is never
 * stale); `'fetch'` leaves it to the request, for the tests about loading it. `quota`: today's
 * minutes of the signed-in user (`/api/me`) — the page sits behind the route guard, so there
 * always is one.
 */
function renderTranscribePage({
  config = { maxMediaDurationSec: 3600, auditRetentionMonths: 12 },
  quota = plentyOfMinutes,
  history = createHistoryStore(),
}: { config?: ConfigResponse | 'fetch'; quota?: Quota; history?: HistoryStore } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (config !== 'fetch') {
    queryClient.setQueryData(configQueryKey, config);
  }
  queryClient.setQueryData<MeResponse>(meQueryKey, {
    user: {
      id: 'dev:ada@example.com',
      provider: 'dev',
      email: 'ada@example.com',
      name: 'Ada',
      role: 'user',
      allowed: true,
    },
    quota,
  });
  // jsdom can't run ffmpeg.wasm; the browser-extraction decisions have their own tests.
  return render(
    <QueryClientProvider client={queryClient}>
      <HistoryStoreContext value={history}>
        <TranscribePage canExtractInBrowser={false} />
      </HistoryStoreContext>
    </QueryClientProvider>,
  );
}

/** Picks a file in the input — `fireEvent` is enough here; the keyboard tests use user-event. */
function chooseFile(file: File) {
  fireEvent.change(screen.getByLabelText(/audio or video file/i), { target: { files: [file] } });
}

function chooseMode(name: 'Transcript' | 'Translation' | 'Summary') {
  fireEvent.click(screen.getByRole('radio', { name: new RegExp(`^${name}`) }));
}

function selectLanguage(label: string, code: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value: code } });
}

const mp3 = () => new File(['fake audio'], 'talk.mp3', { type: 'audio/mpeg' });
const submitButton = () =>
  screen.getByRole<HTMLButtonElement>('button', { name: /^(Transcribe|Translate|Summarize)$/ });
const cancelButton = () => screen.getByRole('button', { name: 'Cancel' });

/** RHF validates asynchronously; wait until the button reflects the chosen file. */
async function waitForSubmitEnabled() {
  await vi.waitFor(() => {
    expect(submitButton().disabled).toBe(false);
  });
}

/** Chooses a file, submits and waits for the upload request. */
async function submit(file = mp3()) {
  chooseFile(file);
  await waitForSubmitEnabled();
  fireEvent.click(submitButton());
  await vi.waitFor(() => {
    expect(FakeXhr.instances).toHaveLength(1);
  });
  return FakeXhr.last();
}

/** Answers the upload with 202 and returns the job's event stream. */
async function acceptUpload(xhr: FakeXhr) {
  act(() => {
    xhr.respond(202, { jobId: JOB_ID });
  });
  await vi.waitFor(() => {
    expect(FakeEventSource.instances).toHaveLength(1);
  });
  return FakeEventSource.last();
}

function emit(source: FakeEventSource, ...events: JobEvent[]) {
  act(() => {
    for (const event of events) {
      source.emit(event);
    }
  });
}

/** The steps as a screen reader gets them (decorative icons left out), one line per step. */
function stepperLines(): string[] {
  return screen.getAllByRole('listitem').map((item) => {
    const copy = item.cloneNode(true) as HTMLElement;
    for (const hidden of copy.querySelectorAll('[aria-hidden="true"]')) {
      hidden.remove();
    }
    return [...copy.children].map((child) => child.textContent).join(' ');
  });
}

const pending: JobSnapshot = {
  id: JOB_ID,
  status: 'pending',
  stage: 'queued',
  createdAt: '2026-10-17T10:00:00.000Z',
  updatedAt: '2026-10-17T10:00:00.000Z',
};

const transcriptResult: TranscribeResponse = {
  mode: 'transcript',
  sourceLang: 'auto',
  transcript: 'Hello, world.',
  models: { transcription: 'gpt-4o-transcribe' },
  processingMs: 1500,
};

beforeEach(() => {
  installNetworkFakes();
  // A fresh, empty local history per test.
  vi.stubGlobal('indexedDB', new IDBFactory());
  probeMock.mockReset();
  probeMock.mockResolvedValue(125);
});

describe('TranscribePage — form checks', () => {
  it('rejects an unsupported file before uploading', async () => {
    renderTranscribePage();

    chooseFile(new File(['hello'], 'notes.txt', { type: 'text/plain' }));

    expect((await screen.findByRole('alert')).textContent).toMatch(/file type is not supported/i);
    expect(submitButton().disabled).toBe(true);
    fireEvent.click(submitButton());
    expect(FakeXhr.instances).toHaveLength(0);
  });

  it('rejects a file over the size limit before uploading and names the limit', async () => {
    renderTranscribePage();
    const big = mp3();
    Object.defineProperty(big, 'size', { value: 101 * 1024 * 1024 });

    chooseFile(big);

    // jsdom has no Worker: no browser extraction, so the server's 95 MB applies.
    expect((await screen.findByRole('alert')).textContent).toBe(
      'The file is too large. The limit is 95 MB.',
    );
    expect(submitButton().disabled).toBe(true);
  });

  it('rejects a recording over the duration limit as soon as it is chosen', async () => {
    probeMock.mockResolvedValue(61 * 60);
    renderTranscribePage();

    chooseFile(mp3());

    expect((await screen.findByRole('alert')).textContent).toBe(
      'The recording is too long. The limit is 60 minutes.',
    );
    expect(submitButton().disabled).toBe(true);
    fireEvent.click(submitButton());
    expect(FakeXhr.instances).toHaveLength(0);
  });

  it('applies the server’s lower duration limit and names it', async () => {
    probeMock.mockResolvedValue(125);
    renderTranscribePage({ config: { maxMediaDurationSec: 60, auditRetentionMonths: 12 } });

    chooseFile(mp3());

    expect((await screen.findByRole('alert')).textContent).toBe(
      'The recording is too long. The limit is 1 minute.',
    );
    expect(submitButton().disabled).toBe(true);
  });

  it('waits for the server’s limits, then checks the chosen file against them', async () => {
    let answer: (response: Response) => void = () => undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            answer = resolve;
          }),
      ),
    );
    probeMock.mockResolvedValue(125);
    renderTranscribePage({ config: 'fetch' });

    chooseFile(mp3());
    await vi.waitFor(() => {
      expect(probeMock).toHaveBeenCalled();
    });
    // The file passes the default 60 minutes, but nothing can be sent before the limit is known.
    expect(submitButton().disabled).toBe(true);

    act(() => {
      answer(Response.json({ maxMediaDurationSec: 60, auditRetentionMonths: 12 }));
    });

    expect((await screen.findByRole('alert')).textContent).toBe(
      'The recording is too long. The limit is 1 minute.',
    );
  });

  it('falls back to the default limit when the server’s limits cannot be loaded', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    );
    renderTranscribePage({ config: 'fetch' });

    await submit();

    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('accepts a recording whose duration the browser cannot read', async () => {
    probeMock.mockResolvedValue(undefined);
    renderTranscribePage();

    await submit();

    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps the button disabled while the file is checked', async () => {
    let answer: (durationSec: number) => void = () => undefined;
    probeMock.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    renderTranscribePage();

    chooseFile(mp3());

    expect(await screen.findByText('Checking the file…')).toBeDefined();
    expect(submitButton().disabled).toBe(true);
    act(() => {
      answer(125);
    });
    await waitForSubmitEnabled();
    expect(screen.queryByText('Checking the file…')).toBeNull();
  });

  it('keeps the button disabled until a file is chosen', () => {
    renderTranscribePage();

    expect(submitButton().disabled).toBe(true);
  });
});

describe('TranscribePage — choosing a file', () => {
  const fileInput = () => screen.getByLabelText<HTMLInputElement>('Audio or video file');
  /** The drop zone wraps the hidden input. */
  const dropZone = () => {
    const zone = fileInput().parentElement;
    if (!zone) {
      throw new Error('no drop zone');
    }
    return zone;
  };
  /** jsdom has no DataTransfer: just the parts react-dropzone reads. */
  const drop = (file: File) => {
    const item = { kind: 'file', type: file.type, getAsFile: () => file };
    fireEvent.drop(dropZone(), {
      dataTransfer: { files: [file], items: [item], types: ['Files'] },
    });
  };

  it('shows a preview with name, type, size and length when a file is dropped', async () => {
    probeMock.mockResolvedValue(125);
    renderTranscribePage();

    const file = new File([new Uint8Array(2 * 1024 * 1024)], 'interview.mp3', {
      type: 'audio/mpeg',
    });
    drop(file);

    expect(await screen.findByText('interview.mp3')).toBeDefined();
    expect(screen.getByText('MP3 audio')).toBeDefined();
    expect(screen.getByText('2.0 MB')).toBeDefined();
    expect(await screen.findByText('2:05')).toBeDefined();
    expect(probeMock).toHaveBeenCalledWith(file);
    await waitForSubmitEnabled();
  });

  it('says the length is checked on the server when the browser cannot read it', async () => {
    probeMock.mockResolvedValue(undefined);
    renderTranscribePage();

    drop(new File(['video'], 'screen.mkv', { type: 'video/x-matroska' }));

    expect(await screen.findByText('MKV video')).toBeDefined();
    expect(await screen.findByText('Unknown — checked on the server')).toBeDefined();
  });

  it('explains a dropped file of the wrong type and uploads nothing', async () => {
    renderTranscribePage();

    drop(new File(['hello'], 'notes.txt', { type: 'text/plain' }));

    expect((await screen.findByRole('alert')).textContent).toMatch(/file type is not supported/i);
    expect(fileInput().getAttribute('aria-invalid')).toBe('true');
    expect(submitButton().disabled).toBe(true);
    fireEvent.click(submitButton());
    expect(FakeXhr.instances).toHaveLength(0);
  });

  it('replaces the file when another one is dropped', async () => {
    renderTranscribePage();

    drop(new File(['a'], 'first.mp3', { type: 'audio/mpeg' }));
    expect(await screen.findByText('first.mp3')).toBeDefined();
    drop(new File(['b'], 'second.wav', { type: 'audio/wav' }));

    expect(await screen.findByText('second.wav')).toBeDefined();
    expect(screen.queryByText('first.mp3')).toBeNull();
  });

  it('removes the file and goes back to the empty zone without an error', async () => {
    renderTranscribePage();
    drop(new File(['a'], 'talk.mp3', { type: 'audio/mpeg' }));
    expect(await screen.findByText('talk.mp3')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Remove talk.mp3' }));

    expect(await screen.findByText('Drop an audio or video file here')).toBeDefined();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(submitButton().disabled).toBe(true);
  });

  it('opens the file dialog from a real button, reachable with the keyboard', () => {
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    renderTranscribePage();

    const choose = screen.getByRole('button', { name: 'Choose a file' });
    choose.focus();
    expect(document.activeElement).toBe(choose);
    // Enter or Space on a focused button fires its click.
    fireEvent.click(choose);

    expect(click).toHaveBeenCalledOnce();
    expect(click.mock.contexts[0]).toBe(fileInput());
    click.mockRestore();
  });
});

describe('TranscribePage — a job from upload to result', () => {
  it('keeps the finished result in the local history, without the file name', async () => {
    const history = createHistoryStore();
    renderTranscribePage({ history });
    const source = await acceptUpload(await submit());
    emit(
      source,
      { type: 'snapshot', job: pending },
      { type: 'stage', stage: 'transcribing' },
      { type: 'completed', result: transcriptResult },
    );
    expect(await screen.findByText('Hello, world.')).toBeDefined();

    await vi.waitFor(async () => {
      expect(await history.list('dev:ada@example.com')).toHaveLength(1);
    });
    const [entry] = await history.list('dev:ada@example.com');
    expect(entry).toMatchObject({ id: JOB_ID, result: transcriptResult });
    expect(JSON.stringify(entry)).not.toContain('talk.mp3');
  });

  it('shows the elapsed time and Cancel while the job runs, the total once done', async () => {
    renderTranscribePage();
    const source = await acceptUpload(await submit());
    emit(source, { type: 'snapshot', job: pending }, { type: 'stage', stage: 'transcribing' });

    expect(screen.getByText(/^Elapsed \d+:\d\d$/)).toBeDefined();
    expect(cancelButton()).toBeDefined();

    emit(source, { type: 'completed', result: transcriptResult });

    expect(await screen.findByText(/^Finished in \d+:\d\d$/)).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
  });

  it('uploads the file as a job, follows its events and shows the transcript', async () => {
    renderTranscribePage();

    const xhr = await submit();
    const source = await acceptUpload(xhr);
    emit(
      source,
      { type: 'snapshot', job: pending },
      { type: 'stage', stage: 'transcribing' },
      { type: 'completed', result: transcriptResult },
    );

    expect(await screen.findByText('Hello, world.')).toBeDefined();
    expect(xhr.open).toHaveBeenCalledWith('POST', '/api/jobs');
    expect(source.url).toBe(`/api/jobs/${JOB_ID}/events`);
    expect(source.close).toHaveBeenCalled();
    // Focus moves to the result so keyboard and screen reader users land on it.
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Transcript' }));
  });

  it('shows the stages of a translation in order, with the chunk count', async () => {
    renderTranscribePage();
    chooseMode('Translation');
    selectLanguage('Translate into', 'de');

    const xhr = await submit();
    act(() => {
      xhr.progress(50, 100);
    });
    expect(stepperLines()).toEqual([
      'Preparing (done)',
      'Uploading 50% (in progress)',
      'Transcribing (not started)',
      'Translating (not started)',
      'Done (not started)',
    ]);

    const source = await acceptUpload(xhr);
    emit(
      source,
      { type: 'snapshot', job: pending },
      { type: 'stage', stage: 'transcribing' },
      { type: 'stage', stage: 'translating' },
      { type: 'progress', stage: 'translating', done: 2, total: 5 },
    );

    // TanStack Query notifies its observers on a timer, so wait for the re-render.
    await vi.waitFor(() => {
      expect(stepperLines()).toContain('Translating 2/5 (in progress)');
    });
    expect(stepperLines()).toEqual([
      'Preparing (done)',
      'Uploading (done)',
      'Transcribing (done)',
      'Translating 2/5 (in progress)',
      'Done (not started)',
    ]);
    // The live region announces the stage, not every number.
    expect(screen.getByText('Translating', { selector: '.sr-only' })).toBeDefined();
  });

  it('disables the form while the job runs', async () => {
    renderTranscribePage();

    await submit();

    // Disabled through the surrounding <fieldset>: the elements' own `disabled` stays false,
    // so check the `:disabled` state the browser actually applies.
    expect(submitButton().matches(':disabled')).toBe(true);
    expect(screen.getByLabelText('Spoken language').matches(':disabled')).toBe(true);
  });

  it.each([
    // `none`: these tests switch browser extraction off.
    ['Transcript', { sourceLang: 'auto', mode: 'transcript', extraction: 'none' }],
    [
      'Translation',
      { sourceLang: 'de', mode: 'translation', targetLang: 'uk', extraction: 'none' },
    ],
    ['Summary', { sourceLang: 'de', mode: 'summary', targetLang: 'uk', extraction: 'none' }],
  ] as const)('sends the right fields in %s mode', async (modeName, expected) => {
    renderTranscribePage();
    chooseMode(modeName);
    if (modeName !== 'Transcript') {
      selectLanguage('Spoken language', 'de');
      selectLanguage(modeName === 'Summary' ? 'Summary language' : 'Translate into', 'uk');
    }

    const xhr = await submit();

    const body = xhr.send.mock.calls[0]?.[0] as FormData;
    const { file, ...fields } = Object.fromEntries(body.entries());
    expect(file).toBeInstanceOf(File);
    // `toEqual` on the whole object: no `targetLang` may be sent for a transcript.
    expect(fields).toEqual(expected);
  });
});

describe('TranscribePage — cancel', () => {
  it('cancels during the upload: aborts it and calls nothing else', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    renderTranscribePage();
    const xhr = await submit();

    fireEvent.click(cancelButton());

    expect(xhr.abort).toHaveBeenCalledOnce();
    expect(await screen.findByText(/cancelled/i)).toBeDefined();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(FakeEventSource.instances).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
  });

  it('cancels a running job with DELETE and shows the cancel', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })));
    vi.stubGlobal('fetch', fetchMock);
    renderTranscribePage();
    const source = await acceptUpload(await submit());
    emit(source, { type: 'snapshot', job: pending }, { type: 'stage', stage: 'transcribing' });

    fireEvent.click(cancelButton());

    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(`/api/jobs/${JOB_ID}`, { method: 'DELETE' });
    });
    emit(source, { type: 'cancelled' });
    expect(await screen.findByText(/cancelled/i)).toBeDefined();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('closes the event stream when the page unmounts', async () => {
    const { unmount } = renderTranscribePage();
    const source = await acceptUpload(await submit());

    unmount();

    expect(source.close).toHaveBeenCalled();
  });
});

describe('TranscribePage — errors', () => {
  it('shows a friendly message for a failed job', async () => {
    renderTranscribePage();
    const source = await acceptUpload(await submit());

    emit(
      source,
      { type: 'snapshot', job: pending },
      { type: 'failed', error: { code: 'MEDIA_TOO_LONG', message: 'Too long.' } },
    );

    expect(
      await screen.findByText('The recording is too long. The limit is 60 minutes.'),
    ).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
  });

  it('asks to upload again when a deploy cut the job off', async () => {
    renderTranscribePage();
    const source = await acceptUpload(await submit());

    emit(
      source,
      { type: 'snapshot', job: pending },
      { type: 'failed', error: { code: 'SERVER_RESTARTING', message: 'Restarting.' } },
    );

    expect(
      await screen.findByText(
        'VoxScribe is restarting for an update. Please upload the file again in a minute.',
      ),
    ).toBeDefined();
  });

  it('names the server’s own limit when it refuses a recording as too long', async () => {
    probeMock.mockResolvedValue(undefined);
    renderTranscribePage({ config: { maxMediaDurationSec: 1800, auditRetentionMonths: 12 } });
    const source = await acceptUpload(await submit());

    emit(
      source,
      { type: 'snapshot', job: pending },
      { type: 'failed', error: { code: 'MEDIA_TOO_LONG', message: 'Too long.' } },
    );

    expect(
      await screen.findByText('The recording is too long. The limit is 30 minutes.'),
    ).toBeDefined();
  });

  it('shows a friendly message when the upload is refused', async () => {
    renderTranscribePage();
    const xhr = await submit();

    act(() => {
      xhr.respond(503, { error: { code: 'JOB_QUEUE_FULL', message: 'Busy.' } });
    });

    expect(await screen.findByText('The server is busy')).toBeDefined();
    expect(screen.getByText(/try again in a few minutes/i)).toBeDefined();
  });

  it('says VoxScribe is updating when the proxy answers during a deploy, and retries', async () => {
    renderTranscribePage();
    const file = mp3();
    const xhr = await submit(file);

    act(() => {
      xhr.respond(502, '<html>Bad gateway</html>');
    });

    expect(await screen.findByText('VoxScribe is updating')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    // The same request goes up again.
    await vi.waitFor(() => {
      expect(FakeXhr.instances).toHaveLength(2);
    });
    const body = FakeXhr.last().send.mock.calls[0]?.[0] as FormData;
    expect((body.get('file') as File).name).toBe(file.name);
    expect(screen.queryByText('VoxScribe is updating')).toBeNull();
  });

  it('says when to try again after a rate limit, without a retry button', async () => {
    renderTranscribePage();
    const xhr = await submit();

    act(() => {
      xhr.respond(
        429,
        { error: { code: 'RATE_LIMITED', message: 'Too many.' } },
        { 'Retry-After': '90' },
      );
    });

    expect(await screen.findByText('Too many jobs for now')).toBeDefined();
    expect(screen.getByText(/try again in 2 minutes/i)).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('shows a friendly message when the server is unreachable', async () => {
    renderTranscribePage();
    const xhr = await submit();

    act(() => {
      xhr.dispatchEvent(new Event('error'));
    });

    expect(await screen.findByText(/could not reach the server/i)).toBeDefined();
  });
});

describe('TranscribePage — quota', () => {
  it('refuses a recording longer than the minutes left before uploading anything', async () => {
    probeMock.mockResolvedValue(125);
    renderTranscribePage({ quota: { ...plentyOfMinutes, usedTodayMin: 29, remainingTodayMin: 1 } });

    chooseFile(mp3());
    await waitForSubmitEnabled();
    fireEvent.click(submitButton());

    expect(
      await screen.findByText(
        `This recording is 2.1 min, and you have 1 min left today. Minutes reset at ${formatResetTime(RESETS_AT)}.`,
      ),
    ).toBeDefined();
    expect(FakeXhr.instances).toHaveLength(0);
  });

  it('refuses any recording when no minutes are left, even of unknown length', async () => {
    probeMock.mockResolvedValue(undefined);
    renderTranscribePage({ quota: { ...plentyOfMinutes, usedTodayMin: 30, remainingTodayMin: 0 } });

    chooseFile(mp3());
    await waitForSubmitEnabled();
    fireEvent.click(submitButton());

    expect(await screen.findByText(/you have used up your minutes for today/i)).toBeDefined();
    expect(FakeXhr.instances).toHaveLength(0);
  });

  it('leaves a recording within the rounding of the quota to the server', async () => {
    // 1 min shown may be up to 1 min 5 s on the server.
    probeMock.mockResolvedValue(64);
    renderTranscribePage({ quota: { ...plentyOfMinutes, usedTodayMin: 29, remainingTodayMin: 1 } });

    await submit();

    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('does not limit a user without a quota', async () => {
    probeMock.mockResolvedValue(59 * 60);
    renderTranscribePage({
      quota: { dailyLimitMin: null, usedTodayMin: 0, remainingTodayMin: null, resetsAt: RESETS_AT },
    });

    await submit();
  });

  it('says when the minutes reset when the server refuses the job for the quota', async () => {
    renderTranscribePage();
    const source = await acceptUpload(await submit());

    emit(
      source,
      { type: 'snapshot', job: pending },
      { type: 'failed', error: { code: 'QUOTA_EXCEEDED', message: 'No minutes left.' } },
    );

    expect(
      await screen.findByText(
        `You have used up your minutes for today. Minutes reset at ${formatResetTime(RESETS_AT)}.`,
      ),
    ).toBeDefined();
  });
});

describe('TranscribePage — modes and languages', () => {
  it('hides the target language in transcript mode and shows it otherwise', () => {
    renderTranscribePage();

    expect(screen.queryByLabelText('Translate into')).toBeNull();
    chooseMode('Translation');
    expect(screen.getByLabelText('Translate into')).toBeDefined();
    chooseMode('Summary');
    expect(screen.getByLabelText('Summary language')).toBeDefined();
    chooseMode('Transcript');
    expect(screen.queryByLabelText('Summary language')).toBeNull();
  });

  it('labels the submit button by mode', () => {
    renderTranscribePage();

    chooseMode('Translation');
    expect(submitButton().textContent).toBe('Translate');
    chooseMode('Summary');
    expect(submitButton().textContent).toBe('Summarize');
  });

  it('blocks a translation into the source language and sends nothing', async () => {
    renderTranscribePage();

    chooseFile(mp3());
    chooseMode('Translation');
    selectLanguage('Translate into', 'ru');
    selectLanguage('Spoken language', 'ru');

    expect((await screen.findByRole('alert')).textContent).toMatch(/nothing to translate/i);
    fireEvent.click(submitButton());
    // Give a would-be submit time to happen.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(FakeXhr.instances).toHaveLength(0);
  });

  it('shows the output and the collapsible transcript', async () => {
    const result: TranscribeResponse = {
      mode: 'translation',
      sourceLang: 'en',
      targetLang: 'de',
      transcript: 'Hello, world.',
      output: 'Hallo, Welt.',
      models: { transcription: 'gpt-4o-transcribe', llm: 'claude-sonnet-5' },
      usage: { llmInputTokens: 50, llmOutputTokens: 10 },
      processingMs: 2000,
    };
    renderTranscribePage();
    chooseMode('Translation');
    selectLanguage('Translate into', 'de');

    const source = await acceptUpload(await submit());
    emit(source, { type: 'snapshot', job: pending }, { type: 'completed', result });

    expect(await screen.findByText('Hallo, Welt.')).toBeDefined();
    expect(screen.getByText('Hello, world.')).toBeDefined();
  });
});

// The page on its own, without the site shell: `landmarks: false` (the shell has its own tests).
describe('TranscribePage — accessibility', () => {
  const check = () => expectNoAxeViolations(document.body, { landmarks: false });

  it('the empty form has no axe violations', async () => {
    renderTranscribePage();

    await check();
  });

  it('a chosen file with its preview has no axe violations', async () => {
    renderTranscribePage();
    chooseMode('Summary');
    chooseFile(mp3());
    await waitForSubmitEnabled();

    await check();
  });

  it('a running job with its stepper has no axe violations', async () => {
    renderTranscribePage();
    const source = await acceptUpload(await submit());
    emit(source, { type: 'snapshot', job: pending }, { type: 'stage', stage: 'transcribing' });

    expect(cancelButton()).toBeDefined();
    await check();
  });

  it('a translation result has no axe violations', async () => {
    renderTranscribePage();
    chooseMode('Translation');
    selectLanguage('Translate into', 'de');
    const source = await acceptUpload(await submit());
    emit(
      source,
      { type: 'snapshot', job: pending },
      {
        type: 'completed',
        result: {
          mode: 'translation',
          sourceLang: 'en',
          targetLang: 'de',
          transcript: 'Hello, world.',
          output: 'Hallo, Welt.',
          models: { transcription: 'gpt-4o-transcribe', llm: 'claude-sonnet-5' },
          usage: { llmInputTokens: 50, llmOutputTokens: 10 },
          processingMs: 2000,
        },
      },
    );

    await screen.findByText('Hallo, Welt.');
    await check();
  });

  it('an error notice has no axe violations', async () => {
    renderTranscribePage();
    const source = await acceptUpload(await submit());
    emit(
      source,
      { type: 'snapshot', job: pending },
      { type: 'failed', error: { code: 'UPSTREAM_ERROR', message: 'Upstream.' } },
    );

    await screen.findAllByText(/transcription service is having trouble/);
    await check();
  });
});

/**
 * The main flow with the keyboard only: user-event moves the focus with Tab the way a browser
 * does (`fireEvent` can't), so these fail if a control drops out of the tab order or the focus
 * gets lost. Choosing the file itself is the OS dialog — `user.upload` stands in for it.
 */
describe('TranscribePage — keyboard only', () => {
  /** Tabs forward until the element named `name` has the focus — at most a dozen stops. */
  async function tabTo(user: ReturnType<typeof userEvent.setup>, name: RegExp) {
    for (let stop = 0; stop < 12; stop++) {
      await user.tab();
      const focused = document.activeElement;
      // The name a user hears: an explicit label, the field's <label>, or the text.
      const label =
        focused instanceof HTMLInputElement || focused instanceof HTMLSelectElement
          ? focused.labels?.[0]?.textContent
          : undefined;
      const heard = focused?.getAttribute('aria-label') ?? label ?? focused?.textContent ?? '';
      if (focused instanceof HTMLElement && name.test(heard)) {
        return focused;
      }
    }
    throw new Error(`Tab never reached ${String(name)}`);
  }

  it('chooses a file and a mode, submits, and lands on the result', async () => {
    const user = userEvent.setup();
    renderTranscribePage();

    // The drop zone's button opens the file dialog; the dialog returns a file.
    await tabTo(user, /^Choose a file$/);
    await user.upload(screen.getByLabelText(/audio or video file/i), mp3());

    // The mode is a radio group: Tab enters it, an arrow key moves the choice.
    const transcript = await tabTo(user, /^Transcript/);
    expect(transcript).toBe(screen.getByRole('radio', { name: /^Transcript/ }));
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole<HTMLInputElement>('radio', { name: /^Translation/ }).checked).toBe(
      true,
    );

    const target = await tabTo(user, /^Translate into$/);
    expect(target).toBe(screen.getByLabelText('Translate into'));
    await user.selectOptions(target, 'de');

    await waitForSubmitEnabled();
    await tabTo(user, /^Translate$/);
    await user.keyboard('{Enter}');
    await vi.waitFor(() => {
      expect(FakeXhr.instances).toHaveLength(1);
    });
    const source = await acceptUpload(FakeXhr.last());
    emit(
      source,
      { type: 'snapshot', job: pending },
      {
        type: 'completed',
        result: {
          mode: 'translation',
          sourceLang: 'en',
          targetLang: 'de',
          transcript: 'Hello, world.',
          output: 'Hallo, Welt.',
          models: { transcription: 'gpt-4o-transcribe', llm: 'claude-sonnet-5' },
          usage: { llmInputTokens: 50, llmOutputTokens: 10 },
          processingMs: 2000,
        },
      },
    );

    // The focus is on the result, and its actions come next.
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(
        screen.getByRole('heading', { name: /^Translation · German/ }),
      );
    });
    await tabTo(user, /^Copy translation$/);
  });

  it('lands on the error after a failure, with "Try again" as the next stop', async () => {
    const user = userEvent.setup();
    renderTranscribePage();
    await tabTo(user, /^Choose a file$/);
    await user.upload(screen.getByLabelText(/audio or video file/i), mp3());
    await waitForSubmitEnabled();
    await tabTo(user, /^Transcribe$/);
    await user.keyboard('{Enter}');
    await vi.waitFor(() => {
      expect(FakeXhr.instances).toHaveLength(1);
    });

    act(() => {
      FakeXhr.last().respond(502, '<html>Bad gateway</html>');
    });

    const notice = (await screen.findByText('VoxScribe is updating')).parentElement;
    expect(document.activeElement).toBe(notice);
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Try again' }));
    await user.keyboard('{Enter}');
    await vi.waitFor(() => {
      expect(FakeXhr.instances).toHaveLength(2);
    });
  });
});
