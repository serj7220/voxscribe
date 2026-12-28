import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { MeResponse, SummaryResponse, TranscribeResponse } from '@voxscribe/shared';
import { IDBFactory } from 'fake-indexeddb';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createQueryClient } from '../app/query-client';
import { routes } from '../app/router';
import {
  createHistoryStore,
  type HistoryStore,
  HistoryUnavailableError,
} from '../features/history/history-store';
import { HistoryStoreContext } from '../features/history/useHistory';
import { expectNoAxeViolations } from '../test/axe';
import { ada, installFakeApi } from '../test/fake-api';

const translation: TranscribeResponse = {
  mode: 'translation',
  sourceLang: 'en',
  targetLang: 'de',
  transcript: 'Good morning, everyone.',
  output: 'Guten Morgen, alle zusammen.',
  models: { transcription: 'fake', llm: 'fake' },
  usage: { llmInputTokens: 10, llmOutputTokens: 6 },
  processingMs: 900,
  durationSec: 125,
};

const transcript: TranscribeResponse = {
  mode: 'transcript',
  sourceLang: 'fr',
  transcript: 'Bonjour.',
  models: { transcription: 'fake' },
  processingMs: 400,
};

const summary: SummaryResponse = {
  lang: 'en',
  summary: 'A morning greeting.',
  model: 'fake',
  usage: { llmInputTokens: 10, llmOutputTokens: 4 },
  processingMs: 300,
};

const OLDER = '2026-12-12T09:00:00.000Z';
const NEWER = '2026-12-13T09:00:00.000Z';

let store: HistoryStore;

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  store = createHistoryStore();
  installFakeApi({ 'GET /api/me': () => Response.json({ user: ada } satisfies MeResponse) });
});

async function seed() {
  await store.add(ada.id, { id: 'older', savedAt: OLDER, result: transcript });
  await store.add(ada.id, { id: 'newer', savedAt: NEWER, result: translation });
  await store.setSummary(ada.id, 'newer', summary);
}

function renderApp(path: string, history: HistoryStore = store) {
  const queryClient = createQueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={queryClient}>
      <HistoryStoreContext value={history}>
        <RouterProvider router={router} />
      </HistoryStoreContext>
    </QueryClientProvider>,
  );
  return { location: () => router.state.location.pathname };
}

const list = () => screen.findByRole('list', { name: 'Saved results' });

describe('HistoryPage', () => {
  it('lists the saved results newest first and says where they are stored', async () => {
    await seed();
    renderApp('/history');

    const items = within(await list()).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]?.textContent).toContain('Translation · English → German');
    expect(items[0]?.textContent).toContain('Guten Morgen');
    expect(items[0]?.textContent).toContain('Length: 2:05');
    expect(items[1]?.textContent).toContain('Transcript · French');
    expect(screen.getByText('Stored only in this browser. Not on our servers.')).toBeDefined();
  });

  it('deletes one result and announces it', async () => {
    await seed();
    renderApp('/history');
    // The newest entry's button: the first in the list.
    const [deleteNewest] = within(await list()).getAllByRole('button', {
      name: /^Delete the result of/,
    });
    if (!deleteNewest) {
      throw new Error('no delete button');
    }
    fireEvent.click(deleteNewest);

    expect(await screen.findByText('Result deleted.')).toBeDefined();
    expect(within(await list()).getAllByRole('listitem')).toHaveLength(1);
    expect((await store.list(ada.id)).map((entry) => entry.id)).toEqual(['older']);
  });

  it('clears the history after a confirmation', async () => {
    await seed();
    renderApp('/history');
    await list();

    fireEvent.click(screen.getByRole('button', { name: 'Clear history' }));
    const dialog = screen.getByRole('dialog', { name: 'Clear the history?' });
    expect(dialog.textContent).toContain('All 2 saved results are deleted');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Clear history' }));

    expect(await screen.findByText('History cleared.')).toBeDefined();
    expect(await screen.findByText(/Nothing here yet/)).toBeDefined();
    expect(await store.list(ada.id)).toEqual([]);
  });

  it('keeps the history when the confirmation is cancelled', async () => {
    await seed();
    renderApp('/history');
    await list();

    fireEvent.click(screen.getByRole('button', { name: 'Clear history' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await store.list(ada.id)).toHaveLength(2);
  });

  it('offers the Transcribe page when there is nothing yet', async () => {
    renderApp('/history');

    expect(await screen.findByText(/Nothing here yet/)).toBeDefined();
    expect(screen.getByRole('link', { name: 'Go to Transcribe' }).getAttribute('href')).toBe(
      '/transcribe',
    );
  });

  it('says the history is unavailable when the browser storage fails', async () => {
    const broken: HistoryStore = {
      ...store,
      list: () => Promise.reject(new HistoryUnavailableError()),
    };
    renderApp('/history', broken);

    expect(await screen.findByText(/History is not available in this browser/)).toBeDefined();
    // The rest of the app still works.
    expect(screen.getByRole('link', { name: 'Transcribe' })).toBeDefined();
  });
});

describe('HistoryEntryPage', () => {
  it('shows a saved result with its summary, without asking the server', async () => {
    await seed();
    renderApp('/history/newer');

    expect(
      await screen.findByRole('heading', { name: 'Translation · German', level: 2 }),
    ).toBeDefined();
    expect(screen.getByText('Guten Morgen, alle zusammen.')).toBeDefined();
    expect(screen.getByText('A morning greeting.')).toBeDefined();
    // A saved result can't be summarized again: its job is gone from the server.
    expect(screen.queryByRole('button', { name: 'Summarize' })).toBeNull();
  });

  it('deletes the result and goes back to the list', async () => {
    await seed();
    const app = renderApp('/history/newer');

    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));

    await vi.waitFor(() => {
      expect(app.location()).toBe('/history');
    });
    expect((await store.list(ada.id)).map((entry) => entry.id)).toEqual(['older']);
  });

  it('says when the result is no longer there', async () => {
    renderApp('/history/gone');

    expect(await screen.findByText('This result is no longer in your history.')).toBeDefined();
  });
});

describe('HistoryPage — accessibility', () => {
  it('the list has no axe violations', async () => {
    await seed();
    renderApp('/history');

    await list();
    await expectNoAxeViolations(document.body);
  });

  it('the empty history has no axe violations', async () => {
    renderApp('/history');

    await screen.findByText(/Nothing here yet/);
    await expectNoAxeViolations(document.body);
  });

  it('the open confirmation dialog has no axe violations', async () => {
    await seed();
    renderApp('/history');
    await list();

    fireEvent.click(screen.getByRole('button', { name: 'Clear history' }));
    await expectNoAxeViolations(screen.getByRole('dialog', { name: 'Clear the history?' }), {
      landmarks: false,
    });
  });

  it('a saved entry with its summary has no axe violations', async () => {
    await seed();
    renderApp('/history/newer');

    await screen.findByText('Guten Morgen', { exact: false });
    await expectNoAxeViolations(document.body);
  });
});
