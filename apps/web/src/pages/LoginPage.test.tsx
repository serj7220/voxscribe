import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import type { AuthProvidersResponse, MeResponse } from '@voxscribe/shared';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createQueryClient } from '../app/query-client';
import { routes } from '../app/router';
import { ada, calledRoutes, installFakeApi } from '../test/fake-api';
import { installNetworkFakes } from '../test/fakes';

const providers: AuthProvidersResponse = {
  providers: [{ id: 'oidc', label: 'Auth0' }],
};
const withDevLogin: AuthProvidersResponse = {
  providers: [...providers.providers, { id: 'dev', label: 'Dev login' }],
};

const anonymous = () => Response.json({ user: null } satisfies MeResponse);

function renderLogin(path: string) {
  const queryClient = createQueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { location: () => `${router.state.location.pathname}${router.state.location.search}` };
}

/**
 * 3 s instead of RTL's 1 s: the file's first render pays for loading the router and the page,
 * which takes longer than a second when the whole suite runs at once.
 */
const link = (name: string) =>
  screen.findByRole<HTMLAnchorElement>('link', { name }, { timeout: 3000 });

beforeEach(() => {
  installNetworkFakes();
});

describe('LoginPage', () => {
  it('offers sign-in and sign-up at the IdP, as links that leave for its pages', async () => {
    installFakeApi({
      'GET /api/me': anonymous,
      'GET /api/auth/providers': () => Response.json(providers),
    });

    renderLogin('/login?returnTo=%2F%3Fextraction%3Dserver');

    expect((await link('Sign in')).getAttribute('href')).toBe(
      `/api/auth/login/oidc?returnTo=${encodeURIComponent('/?extraction=server')}`,
    );
    expect((await link('Create account')).getAttribute('href')).toBe(
      '/api/auth/login/oidc?returnTo=%2F%3Fextraction%3Dserver&intent=signup',
    );
    expect(screen.getByText(/secure page of Auth0/)).toBeDefined();
    expect(screen.queryByText(/dev login/i)).toBeNull();
  });

  it('says so when the server has no sign-in method', async () => {
    installFakeApi({
      'GET /api/me': anonymous,
      'GET /api/auth/providers': () => Response.json({ providers: [] }),
    });

    renderLogin('/login');

    expect(
      await screen.findByText('No sign-in method is configured on this server.'),
    ).toBeDefined();
    expect(screen.queryByRole('link', { name: 'Sign in' })).toBeNull();
  });

  it('never passes a way back that leaves the site', async () => {
    installFakeApi({
      'GET /api/me': anonymous,
      'GET /api/auth/providers': () => Response.json(providers),
    });

    renderLogin(`/login?returnTo=${encodeURIComponent('//evil.example')}`);

    expect((await link('Sign in')).getAttribute('href')).toBe('/api/auth/login/oidc?returnTo=%2F');
    expect((await link('Create account')).getAttribute('href')).toBe(
      '/api/auth/login/oidc?returnTo=%2F&intent=signup',
    );
  });

  it('explains a failed sign-in from the callback', async () => {
    installFakeApi({
      'GET /api/me': anonymous,
      'GET /api/auth/providers': () => Response.json(providers),
    });

    renderLogin('/login?error=AUTH_FAILED');

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Sign-in failed. Please try again.',
    );
  });

  it('tells a user with an unverified email what to do', async () => {
    installFakeApi({
      'GET /api/me': anonymous,
      'GET /api/auth/providers': () => Response.json(providers),
    });

    renderLogin('/login?error=EMAIL_NOT_VERIFIED');

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Confirm your email first: open the link in the verification email we sent you, then sign in again.',
    );
    // Sign-in stays on offer: after the link, signing in again is the next step.
    expect(await link('Sign in')).toBeDefined();
  });

  it('shows the error once: the code leaves the address, the way back stays', async () => {
    installFakeApi({
      'GET /api/me': anonymous,
      'GET /api/auth/providers': () => Response.json(providers),
    });

    const { location } = renderLogin('/login?returnTo=%2Fjobs&error=EMAIL_NOT_VERIFIED');

    expect((await screen.findByRole('alert')).textContent).toMatch(/^Confirm your email first/);
    await vi.waitFor(() => {
      expect(location()).toBe('/login?returnTo=%2Fjobs');
    });
    // Still on screen after the address changed; a reload of the clean address won't show it.
    expect(screen.getByRole('alert')).toBeDefined();
    expect((await link('Sign in')).getAttribute('href')).toBe(
      '/api/auth/login/oidc?returnTo=%2Fjobs',
    );
  });

  it('asks to wait, not to reload, when the sign-in options are rate limited', async () => {
    installFakeApi({
      'GET /api/me': anonymous,
      'GET /api/auth/providers': () =>
        Response.json(
          { error: { code: 'RATE_LIMITED', message: 'Too many requests.' } },
          { status: 429 },
        ),
    });

    renderLogin('/login');

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Too many requests. Please wait a moment and try again.',
    );
  });

  it('says to wait when the server refused a sign-in start over its limit', async () => {
    installFakeApi({
      'GET /api/me': anonymous,
      'GET /api/auth/providers': () => Response.json(providers),
    });

    renderLogin('/login?error=RATE_LIMITED');

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Too many requests. Please wait a moment and try again.',
    );
  });

  it('treats an unknown error code as a failed sign-in', async () => {
    installFakeApi({
      'GET /api/me': anonymous,
      'GET /api/auth/providers': () => Response.json(providers),
    });

    renderLogin('/login?error=%3Cscript%3E');

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Sign-in failed. Please try again.',
    );
  });

  it('signs in with the dev login and returns to the page the user came from', async () => {
    let me: MeResponse = { user: null };
    const { fetchMock } = installFakeApi({
      'GET /api/me': () => Response.json(me),
      'GET /api/auth/providers': () => Response.json(withDevLogin),
      'POST /api/auth/dev-login': (init) => {
        expect(init?.headers).toEqual({ 'Content-Type': 'application/json' });
        expect(typeof init?.body).toBe('string');
        const body = JSON.parse(init?.body as string) as unknown;
        expect(body).toEqual({ email: 'ada@example.com', name: 'Ada Lovelace' });
        me = { user: ada };
        return Response.json(me);
      },
    });
    const { location } = renderLogin('/login?returnTo=%2F%3Fextraction%3Dserver');

    fireEvent.change(await screen.findByLabelText('Email'), {
      target: { value: 'ada@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Ada Lovelace' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('heading', { name: 'VoxScribe', level: 1 })).toBeDefined();
    expect(location()).toBe('/?extraction=server');
    expect(calledRoutes(fetchMock)).toContain('POST /api/auth/dev-login');
  });

  it('checks the dev login form with the API’s schema before sending', async () => {
    const { fetchMock } = installFakeApi({
      'GET /api/me': anonymous,
      'GET /api/auth/providers': () => Response.json(withDevLogin),
    });
    renderLogin('/login');

    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'not-an-email' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('Enter a valid email.')).toBeDefined();
    expect(screen.getByText('Enter a name.')).toBeDefined();
    expect(calledRoutes(fetchMock)).not.toContain('POST /api/auth/dev-login');
  });

  it('sends a user who is already signed in on to the way back', async () => {
    installFakeApi({
      'GET /api/me': () => Response.json({ user: ada } satisfies MeResponse),
      'GET /api/auth/providers': () => Response.json(providers),
    });

    const { location } = renderLogin('/login?returnTo=%2F%3Fextraction%3Dserver');

    expect(await screen.findByRole('heading', { name: 'VoxScribe', level: 1 })).toBeDefined();
    expect(location()).toBe('/?extraction=server');
  });
});
