import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import type { MeResponse } from '@voxscribe/shared';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';

import { createQueryClient } from '../app/query-client';
import { routes } from '../app/router';
import { expectNoAxeViolations } from '../test/axe';
import { installFakeApi } from '../test/fake-api';
import { installNetworkFakes } from '../test/fakes';

const anonymous = () => Response.json({ user: null } satisfies MeResponse);

function renderAt(path: string) {
  const queryClient = createQueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { location: () => router.state.location.pathname };
}

beforeEach(() => {
  installNetworkFakes();
});

describe('privacy notice', () => {
  it('opens without signing in and names every processor with its policy', async () => {
    installFakeApi({ 'GET /api/me': anonymous });

    const { location } = renderAt('/privacy');

    expect(await screen.findByRole('heading', { name: 'Privacy notice', level: 1 })).toBeDefined();
    expect(location()).toBe('/privacy');
    const processors = screen
      .getByRole('heading', { name: 'Who else processes data' })
      .closest('section');
    if (!processors) {
      throw new Error('No processors section');
    }
    for (const name of ['OpenAI', 'Anthropic', 'Auth0 by Okta', 'Google', 'Resend', 'Cloudflare']) {
      expect(within(processors).getByText(new RegExp(`^${name} —`))).toBeDefined();
    }
    expect(within(processors).getAllByRole('link', { name: 'privacy policy' })).toHaveLength(6);
    expect(screen.getByRole('link', { name: 'privacy@bytlab.org' }).getAttribute('href')).toBe(
      'mailto:privacy@bytlab.org',
    );
    expect(screen.getByText(/Last updated: \d{1,2} \w+ 20\d\d/)).toBeDefined();
  });

  it('states the audit log retention the server is configured with', async () => {
    installFakeApi({
      'GET /api/me': anonymous,
      'GET /api/config': () =>
        Response.json({ maxMediaDurationSec: 3600, auditRetentionMonths: 6 }),
    });

    renderAt('/privacy');

    expect(
      await screen.findByText(/Log files are deleted 6 months after the month they cover\./),
    ).toBeDefined();
  });

  it('still reads correctly when the config cannot be loaded', async () => {
    installFakeApi({
      'GET /api/me': anonymous,
      'GET /api/config': () =>
        Response.json({ error: { code: 'INTERNAL_ERROR', message: 'x' } }, { status: 500 }),
    });

    renderAt('/privacy');

    expect(
      await screen.findByText(/deleted a fixed number of months after the month they cover/),
    ).toBeDefined();
  });
});

describe('terms of use', () => {
  it('opens without signing in and links the privacy notice', async () => {
    installFakeApi({ 'GET /api/me': anonymous });

    renderAt('/terms');

    expect(await screen.findByRole('heading', { name: 'Terms of use', level: 1 })).toBeDefined();
    expect(screen.getByRole('heading', { name: 'No guarantees' })).toBeDefined();
    const main = screen.getByRole('main');
    expect(within(main).getByRole('link', { name: 'Privacy notice' }).getAttribute('href')).toBe(
      '/privacy',
    );
  });
});

describe('links to the legal pages', () => {
  it('are on the landing page', async () => {
    installFakeApi({ 'GET /api/me': anonymous });

    renderAt('/');

    await screen.findByRole('heading', {
      name: 'Transcripts, translations and summaries of any recording',
      level: 1,
    });
    const main = screen.getByRole('main');
    expect(within(main).getByRole('link', { name: 'Privacy notice' }).getAttribute('href')).toBe(
      '/privacy',
    );
    expect(within(main).getByRole('link', { name: 'Terms of use' }).getAttribute('href')).toBe(
      '/terms',
    );
  });

  // The IdP's own page can't link them (Auth0's New Universal Login has no field for it).
  it('are under the sign-in button, as what signing in agrees to', async () => {
    installFakeApi({
      'GET /api/me': anonymous,
      'GET /api/auth/providers': () =>
        Response.json({ providers: [{ id: 'oidc', label: 'Auth0' }] }),
    });

    renderAt('/login');

    await screen.findByRole('link', { name: 'Sign in' });
    expect(screen.getByText(/^By signing in you agree to the/).textContent).toBe(
      'By signing in you agree to the Terms and Privacy Policy.',
    );
    const main = screen.getByRole('main');
    expect(within(main).getByRole('link', { name: 'Terms' }).getAttribute('href')).toBe('/terms');
    expect(within(main).getByRole('link', { name: 'Privacy Policy' }).getAttribute('href')).toBe(
      '/privacy',
    );
  });
});

describe('accessibility', () => {
  it.each([
    ['the privacy notice', '/privacy', 'Privacy notice'],
    ['the terms of use', '/terms', 'Terms of use'],
  ])('%s has no axe violations', async (_page, path, heading) => {
    installFakeApi({ 'GET /api/me': anonymous });

    renderAt(path);

    await screen.findByRole('heading', { name: heading, level: 1 });
    await expectNoAxeViolations(document.body);
  });

  it('the sign-in page, with the IdP and the dev login, has no axe violations', async () => {
    installFakeApi({
      'GET /api/me': anonymous,
      'GET /api/auth/providers': () =>
        Response.json({
          providers: [
            { id: 'oidc', label: 'Auth0' },
            { id: 'dev', label: 'Dev login' },
          ],
        }),
    });

    renderAt('/login');

    await screen.findByRole('link', { name: 'Sign in' });
    await screen.findByRole('textbox', { name: 'Email' });
    await expectNoAxeViolations(document.body);
  });
});
