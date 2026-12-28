import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { MeResponse, Quota } from '@voxscribe/shared';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DEMO_EXAMPLES } from '../demo/examples';
import { leaveApp } from '../features/auth/leave-app';
import { probeDuration } from '../features/media/probe-duration';
import { expectNoAxeViolations } from '../test/axe';
import { ada, admin, calledRoutes, eve, installFakeApi } from '../test/fake-api';
import { FakeXhr, installNetworkFakes } from '../test/fakes';
import { createQueryClient } from './query-client';
import { routes } from './router';

vi.mock('../features/media/probe-duration', () => ({ probeDuration: vi.fn() }));
// jsdom doesn't navigate; the IdP logout page is a full page load.
vi.mock('../features/auth/leave-app', () => ({ leaveApp: vi.fn() }));

const quota: Quota = {
  dailyLimitMin: 30,
  usedTodayMin: 22,
  remainingTodayMin: 8,
  resetsAt: '2026-10-18T00:00:00.000Z',
};

const signedIn = (me: MeResponse) => () => Response.json(me);
const anonymous = signedIn({ user: null });

/** The whole app — router, guard, header — at `path`, with the app's own QueryClient setup. */
function renderApp(path: string) {
  const queryClient = createQueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  const location = () => `${router.state.location.pathname}${router.state.location.search}`;
  return { router, location };
}

const homeHeading = () => screen.findByRole('heading', { name: 'VoxScribe', level: 1 });
const loginHeading = () => screen.findByRole('heading', { name: 'Sign in to VoxScribe' });

beforeEach(() => {
  installNetworkFakes();
  vi.mocked(probeDuration).mockResolvedValue(125);
  vi.mocked(leaveApp).mockClear();
});

describe('route guard', () => {
  it('sends an anonymous user to the login page with the way back', async () => {
    installFakeApi({
      'GET /api/me': anonymous,
      'GET /api/auth/providers': () => Response.json({ providers: [] }),
    });

    const { location } = renderApp('/transcribe?extraction=server');

    await loginHeading();
    expect(location()).toBe(
      `/login?returnTo=${encodeURIComponent('/transcribe?extraction=server')}`,
    );
  });

  it('shows a signed-in user who is not allowed who they are, at the page they asked for', async () => {
    installFakeApi({ 'GET /api/me': signedIn({ user: eve }) });

    const { location } = renderApp('/transcribe');

    expect(await screen.findByRole('heading', { name: 'No access yet' })).toBeDefined();
    expect(screen.getByText(/signed in as eve@example\.com/)).toBeDefined();
    expect(location()).toBe('/transcribe');
    expect(screen.queryByRole('heading', { name: 'VoxScribe', level: 1 })).toBeNull();
  });

  it('lets an allowed user in', async () => {
    installFakeApi({ 'GET /api/me': signedIn({ user: ada, quota }) });

    renderApp('/transcribe');

    await homeHeading();
  });

  it('offers to try again when "who am I" cannot be answered', async () => {
    const { routes: api } = installFakeApi({
      'GET /api/me': () =>
        Response.json({ error: { code: 'INTERNAL_ERROR', message: 'x' } }, { status: 500 }),
    });

    renderApp('/transcribe');

    const tryAgain = await screen.findByRole('button', { name: 'Try again' });
    api['GET /api/me'] = signedIn({ user: ada, quota });
    fireEvent.click(tryAgain);

    await homeHeading();
  });
});

describe('header', () => {
  it('shows the user and the minutes left today', async () => {
    installFakeApi({ 'GET /api/me': signedIn({ user: ada, quota }) });

    renderApp('/transcribe');

    expect(await screen.findByText('Ada Lovelace')).toBeDefined();
    expect(screen.getByText('Today: 8 of 30 min left')).toBeDefined();
  });

  it('shows fractional minutes with one decimal', async () => {
    installFakeApi({
      'GET /api/me': signedIn({
        user: ada,
        quota: { ...quota, usedTodayMin: 22.5, remainingTodayMin: 7.5 },
      }),
    });

    renderApp('/transcribe');

    expect(await screen.findByText('Today: 7.5 of 30 min left')).toBeDefined();
  });

  it('has no quota line for an admin', async () => {
    installFakeApi({
      'GET /api/me': signedIn({
        user: admin,
        quota: { ...quota, dailyLimitMin: null, usedTodayMin: 12, remainingTodayMin: 168 },
      }),
    });

    renderApp('/transcribe');

    expect(await screen.findByText('Root')).toBeDefined();
    expect(screen.queryByText(/^Today:/)).toBeNull();
  });

  it('signs out: clears the user and goes to the login page', async () => {
    const { routes: api, fetchMock } = installFakeApi({
      'GET /api/me': signedIn({ user: ada, quota }),
      'POST /api/auth/logout': () => Response.json({ redirectTo: '/login' }),
      'GET /api/auth/providers': () => Response.json({ providers: [] }),
    });
    const { location } = renderApp('/transcribe');
    await homeHeading();
    api['GET /api/me'] = anonymous;

    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    await loginHeading();
    expect(location()).toBe('/login');
    expect(screen.queryByText('Ada Lovelace')).toBeNull();
    expect(calledRoutes(fetchMock)).toContain('POST /api/auth/logout');
    expect(leaveApp).not.toHaveBeenCalled();
  });

  it('signs out of the IdP too: leaves for its logout page', async () => {
    const idpLogout = 'https://tenant.eu.auth0.com/oidc/logout?client_id=x&logout_hint=sid-1';
    const { routes: api } = installFakeApi({
      'GET /api/me': signedIn({ user: ada, quota }),
      'POST /api/auth/logout': () => Response.json({ redirectTo: idpLogout }),
    });
    renderApp('/transcribe');
    await homeHeading();
    api['GET /api/me'] = anonymous;

    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    await vi.waitFor(() => {
      expect(leaveApp).toHaveBeenCalledWith(idpLogout);
    });
    // The user's data is gone at once: the guard shows the login page while the browser leaves.
    expect(screen.queryByText('Ada Lovelace')).toBeNull();
  });

  it('lets a user who is not allowed sign out to use another account', async () => {
    const { routes: api } = installFakeApi({
      'GET /api/me': signedIn({ user: eve }),
      'POST /api/auth/logout': () => Response.json({ redirectTo: '/login' }),
      'GET /api/auth/providers': () => Response.json({ providers: [] }),
    });
    const { location } = renderApp('/transcribe');
    api['GET /api/me'] = anonymous;

    fireEvent.click(await screen.findByRole('button', { name: 'Sign in with another account' }));

    await loginHeading();
    expect(location()).toBe('/login');
  });
});

describe('site shell', () => {
  it('shows the sections to an allowed user, the admin page only to admins', async () => {
    installFakeApi({ 'GET /api/me': signedIn({ user: ada, quota }) });

    renderApp('/transcribe');
    await homeHeading();

    const nav = screen.getByRole('navigation', { name: 'Main' });
    const transcribe = within(nav).getByRole('link', { name: 'Transcribe' });
    expect(transcribe.getAttribute('aria-current')).toBe('page');
    expect(within(nav).queryByRole('link', { name: 'Admin' })).toBeNull();
  });

  it('shows the admin page link to an admin', async () => {
    installFakeApi({ 'GET /api/me': signedIn({ user: admin, quota }) });

    renderApp('/transcribe');

    const nav = await screen.findByRole('navigation', { name: 'Main' });
    expect((await within(nav).findByRole('link', { name: 'Admin' })).getAttribute('href')).toBe(
      '/admin',
    );
  });

  it('offers a visitor on a public page to sign in, without the app sections', async () => {
    installFakeApi({ 'GET /api/me': anonymous });

    renderApp('/nowhere');

    const signIn = await screen.findByRole('link', { name: 'Sign in' });
    expect(signIn.getAttribute('href')).toBe('/login');
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Demo' }).getAttribute('href')).toBe('/demo');
    expect(within(nav).queryByRole('link', { name: 'Transcribe' })).toBeNull();
  });

  it('links the legal pages and shows which build of the API is live', async () => {
    installFakeApi({ 'GET /api/me': anonymous });

    renderApp('/nowhere');

    const footer = screen.getByRole('contentinfo');
    expect(within(footer).getByRole('link', { name: 'Privacy' }).getAttribute('href')).toBe(
      '/privacy',
    );
    expect(within(footer).getByRole('link', { name: 'Terms' }).getAttribute('href')).toBe('/terms');
    expect(await within(footer).findByText('API ok · v0.0.0')).toBeDefined();
    // The repository is private until it is configured as public.
    expect(within(footer).queryByRole('link', { name: 'Source on GitHub' })).toBeNull();
  });

  it('starts the tab order with a link that skips to the page content', async () => {
    const user = userEvent.setup();
    installFakeApi({ 'GET /api/me': anonymous });
    renderApp('/demo');
    await screen.findByRole('heading', { name: 'Demo', level: 1 });

    await user.tab();

    const skip = screen.getByRole('link', { name: 'Skip to content' });
    expect(document.activeElement).toBe(skip);
    expect(skip.getAttribute('href')).toBe('#main');
    // The target takes the focus, so the next Tab goes on from the content.
    expect(screen.getByRole('main').id).toBe('main');
    expect(screen.getByRole('main').tabIndex).toBe(-1);
  });

  it('links the source code once the repository URL is configured', () => {
    vi.stubEnv('VITE_REPO_URL', 'https://github.com/example/voxscribe');
    installFakeApi({ 'GET /api/me': anonymous });

    renderApp('/nowhere');

    expect(screen.getByRole('link', { name: 'Source on GitHub' }).getAttribute('href')).toBe(
      'https://github.com/example/voxscribe',
    );
  });
});

describe('landing page', () => {
  it('shows a visitor what VoxScribe does, with the demo and sign-in', async () => {
    installFakeApi({ 'GET /api/me': anonymous });

    const { location } = renderApp('/');

    expect(
      await screen.findByRole('heading', {
        name: 'Transcripts, translations and summaries of any recording',
        level: 1,
      }),
    ).toBeDefined();
    const main = screen.getByRole('main');
    expect(within(main).getByRole('link', { name: 'See a demo' }).getAttribute('href')).toBe(
      '/demo',
    );
    expect(within(main).getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/login');
    // The limits are the app's own: 60 minutes from `/api/config`, 500 MB from the constants.
    expect(within(main).getByText(/up to 60 minutes and 500 MB/)).toBeDefined();
    expect(location()).toBe('/');
  });

  it.each([
    ['an allowed user', ada],
    ['a user without access', eve],
  ])('sends %s on to the app', async (_who, user) => {
    installFakeApi({ 'GET /api/me': signedIn({ user, quota }) });

    const { location } = renderApp('/');

    await vi.waitFor(() => {
      expect(location()).toBe('/transcribe');
    });
  });
});

describe('demo', () => {
  const first = DEMO_EXAMPLES[0];

  it('lists the examples without signing in', async () => {
    installFakeApi({ 'GET /api/me': anonymous });

    renderApp('/demo');

    const list = await screen.findByRole('list', { name: 'Demo examples' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(DEMO_EXAMPLES.length);
    expect(screen.getByText('Demo — sign in to process your own files.')).toBeDefined();
  });

  it('shows an example as a result, with its source and without "Summarize"', async () => {
    if (!first) {
      throw new Error('No demo examples');
    }
    installFakeApi({ 'GET /api/me': anonymous });

    renderApp(`/demo/${first.id}`);

    expect(await screen.findByRole('heading', { name: first.title, level: 1 })).toBeDefined();
    expect(screen.getByRole('link', { name: first.recording.name }).getAttribute('href')).toBe(
      first.recording.url,
    );
    expect(screen.getByRole('article')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Summarize' })).toBeNull();
  });

  it('answers an unknown example with "Page not found"', async () => {
    installFakeApi({ 'GET /api/me': anonymous });

    renderApp('/demo/no-such-demo');

    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeDefined();
  });
});

describe('an expired session', () => {
  it('goes back to the login page when the API answers 401 during a job', async () => {
    const { routes: api } = installFakeApi({
      'GET /api/me': signedIn({ user: ada, quota }),
      'GET /api/auth/providers': () => Response.json({ providers: [] }),
    });
    const { location } = renderApp('/transcribe');
    await homeHeading();

    fireEvent.change(screen.getByLabelText(/audio or video file/i), {
      target: { files: [new File(['fake audio'], 'talk.mp3', { type: 'audio/mpeg' })] },
    });
    const submit = screen.getByRole<HTMLButtonElement>('button', { name: 'Transcribe' });
    await vi.waitFor(() => {
      expect(submit.disabled).toBe(false);
    });
    fireEvent.click(submit);
    await vi.waitFor(() => {
      expect(FakeXhr.instances).toHaveLength(1);
    });

    // The session expired meanwhile: the upload is refused, and "who am I" now says nobody.
    api['GET /api/me'] = anonymous;
    act(() => {
      FakeXhr.last().respond(401, {
        error: { code: 'UNAUTHENTICATED', message: 'Sign in first.' },
      });
    });

    await loginHeading();
    expect(location()).toBe('/login');
  });
});

describe('accessibility', () => {
  it.each([
    ['the landing page', '/', 'Transcripts, translations and summaries of any recording'],
    ['the demo list', '/demo', 'Demo'],
    ['"Page not found"', '/nowhere', 'Page not found'],
  ])('%s has no axe violations', async (_page, path, heading) => {
    installFakeApi({ 'GET /api/me': anonymous });

    renderApp(path);

    await screen.findByRole('heading', { name: heading, level: 1 });
    await expectNoAxeViolations(document.body);
  });

  it('a demo result has no axe violations', async () => {
    const first = DEMO_EXAMPLES[0];
    if (!first) {
      throw new Error('No demo examples');
    }
    installFakeApi({ 'GET /api/me': anonymous });

    renderApp(`/demo/${first.id}`);

    await screen.findByRole('heading', { name: first.title, level: 1 });
    await expectNoAxeViolations(document.body);
  });

  it('the shell of an admin, with every section in the header, has no axe violations', async () => {
    installFakeApi({ 'GET /api/me': signedIn({ user: admin, quota }) });

    renderApp('/transcribe');

    const nav = await screen.findByRole('navigation', { name: 'Main' });
    await within(nav).findByRole('link', { name: 'Admin' });
    await expectNoAxeViolations(document.body);
  });
});
