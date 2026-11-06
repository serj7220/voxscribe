import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import type { AuthProvidersResponse, MeResponse } from '@voxscribe/shared';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';

import { createQueryClient } from '../app/query-client';
import { routes } from '../app/router';
import { ada, calledRoutes, installFakeApi } from '../test/fake-api';
import { installNetworkFakes } from '../test/fakes';

const providers: AuthProvidersResponse = {
  providers: [
    { id: 'google', label: 'Google' },
    { id: 'github', label: 'GitHub' },
  ],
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

const providerLink = (label: string) =>
  screen.findByRole<HTMLAnchorElement>('link', { name: `Continue with ${label}` });

beforeEach(() => {
  installNetworkFakes();
});

describe('LoginPage', () => {
  it('offers the providers the server has, each a link that leaves for its sign-in', async () => {
    installFakeApi({
      'GET /api/me': anonymous,
      'GET /api/auth/providers': () => Response.json(providers),
    });

    renderLogin('/login?returnTo=%2F%3Fextraction%3Dserver');

    expect((await providerLink('Google')).getAttribute('href')).toBe(
      `/api/auth/login/google?returnTo=${encodeURIComponent('/?extraction=server')}`,
    );
    expect((await providerLink('GitHub')).getAttribute('href')).toBe(
      '/api/auth/login/github?returnTo=%2F%3Fextraction%3Dserver',
    );
    expect(screen.queryByText(/dev login/i)).toBeNull();
  });

  it('never passes a way back that leaves the site', async () => {
    installFakeApi({
      'GET /api/me': anonymous,
      'GET /api/auth/providers': () => Response.json(providers),
    });

    renderLogin(`/login?returnTo=${encodeURIComponent('//evil.example')}`);

    expect((await providerLink('Google')).getAttribute('href')).toBe(
      '/api/auth/login/google?returnTo=%2F',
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
