import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { MeResponse, Quota } from '@voxscribe/shared';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { leaveApp } from '../features/auth/leave-app';
import { probeDuration } from '../features/media/probe-duration';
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

    const { location } = renderApp('/?extraction=server');

    await loginHeading();
    expect(location()).toBe(`/login?returnTo=${encodeURIComponent('/?extraction=server')}`);
  });

  it('shows a signed-in user who is not allowed who they are, at the page they asked for', async () => {
    installFakeApi({ 'GET /api/me': signedIn({ user: eve }) });

    const { location } = renderApp('/');

    expect(await screen.findByRole('heading', { name: 'No access yet' })).toBeDefined();
    expect(screen.getByText('eve@example.com')).toBeDefined();
    expect(location()).toBe('/');
    expect(screen.queryByRole('heading', { name: 'VoxScribe', level: 1 })).toBeNull();
  });

  it('lets an allowed user in', async () => {
    installFakeApi({ 'GET /api/me': signedIn({ user: ada, quota }) });

    renderApp('/');

    await homeHeading();
  });

  it('offers to try again when "who am I" cannot be answered', async () => {
    const { routes: api } = installFakeApi({
      'GET /api/me': () =>
        Response.json({ error: { code: 'INTERNAL_ERROR', message: 'x' } }, { status: 500 }),
    });

    renderApp('/');

    const tryAgain = await screen.findByRole('button', { name: 'Try again' });
    api['GET /api/me'] = signedIn({ user: ada, quota });
    fireEvent.click(tryAgain);

    await homeHeading();
  });
});

describe('header', () => {
  it('shows the user and the minutes left today', async () => {
    installFakeApi({ 'GET /api/me': signedIn({ user: ada, quota }) });

    renderApp('/');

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

    renderApp('/');

    expect(await screen.findByText('Today: 7.5 of 30 min left')).toBeDefined();
  });

  it('has no quota line for an admin', async () => {
    installFakeApi({
      'GET /api/me': signedIn({
        user: admin,
        quota: { ...quota, dailyLimitMin: null, usedTodayMin: 12, remainingTodayMin: 168 },
      }),
    });

    renderApp('/');

    expect(await screen.findByText('Root')).toBeDefined();
    expect(screen.queryByText(/^Today:/)).toBeNull();
  });

  it('signs out: clears the user and goes to the login page', async () => {
    const { routes: api, fetchMock } = installFakeApi({
      'GET /api/me': signedIn({ user: ada, quota }),
      'POST /api/auth/logout': () => Response.json({ redirectTo: '/login' }),
      'GET /api/auth/providers': () => Response.json({ providers: [] }),
    });
    const { location } = renderApp('/');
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
    renderApp('/');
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
    const { location } = renderApp('/');
    api['GET /api/me'] = anonymous;

    fireEvent.click(await screen.findByRole('button', { name: 'Sign in with another account' }));

    await loginHeading();
    expect(location()).toBe('/login');
  });
});

describe('an expired session', () => {
  it('goes back to the login page when the API answers 401 during a job', async () => {
    const { routes: api } = installFakeApi({
      'GET /api/me': signedIn({ user: ada, quota }),
      'GET /api/auth/providers': () => Response.json({ providers: [] }),
    });
    const { location } = renderApp('/');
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
