import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import type { MeResponse, MyAccessRequest } from '@voxscribe/shared';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';

import { createQueryClient } from '../app/query-client';
import { routes } from '../app/router';
import { expectNoAxeViolations } from '../test/axe';
import { ada, calledRoutes, eve, type FakeRoutes, installFakeApi } from '../test/fake-api';

const REQUESTED_AT = '2026-12-13T09:00:00.000Z';
const none: MyAccessRequest = { request: null };
const sent: MyAccessRequest = { request: { requestedAt: REQUESTED_AT } };

const json =
  (body: unknown, status = 200) =>
  () =>
    Response.json(body, { status });

function installApi(routes: FakeRoutes = {}) {
  return installFakeApi({
    'GET /api/me': json({ user: eve } satisfies MeResponse),
    'GET /api/access-requests/mine': json(none),
    ...routes,
  });
}

function renderApp(path = '/transcribe') {
  const queryClient = createQueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

const noteField = () => screen.findByLabelText('Anything the admin should know? (optional)');
const requestButton = () => screen.getByRole('button', { name: 'Request access' });

describe('NotAllowedPage — request access', () => {
  it('sends the request with its note and says it was sent', async () => {
    const post = vi.fn((init: RequestInit | undefined) => {
      expect(typeof init?.body === 'string' && JSON.parse(init.body)).toEqual({
        note: 'I teach French.',
      });
      return Response.json(sent, { status: 201 });
    });
    installApi({ 'POST /api/access-requests': post });
    renderApp();

    fireEvent.change(await noteField(), { target: { value: '  I teach French.  ' } });
    fireEvent.click(requestButton());

    expect(await screen.findByText('Request sent')).toBeDefined();
    expect(post).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: 'Request access' })).toBeNull();
  });

  it('sends a request without a note', async () => {
    const { fetchMock } = installApi({ 'POST /api/access-requests': json(sent, 201) });
    renderApp();
    await noteField();

    fireEvent.click(requestButton());

    expect(await screen.findByText('Request sent')).toBeDefined();
    expect(calledRoutes(fetchMock)).toContain('POST /api/access-requests');
  });

  it('refuses a note that is too long, before sending anything', async () => {
    const { fetchMock } = installApi();
    renderApp();

    fireEvent.change(await noteField(), { target: { value: 'a'.repeat(301) } });
    fireEvent.click(requestButton());

    expect(await screen.findByText('Keep the note to 300 characters or fewer.')).toBeDefined();
    expect(calledRoutes(fetchMock)).not.toContain('POST /api/access-requests');
  });

  it('shows a request sent earlier instead of the form', async () => {
    installApi({ 'GET /api/access-requests/mine': json(sent) });
    renderApp();

    expect(await screen.findByText('Request sent')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Request access' })).toBeNull();
  });

  it('explains the daily limit', async () => {
    installApi({
      'POST /api/access-requests': json(
        { error: { code: 'RATE_LIMITED', message: 'Too many.' } },
        429,
      ),
    });
    renderApp();
    await noteField();

    fireEvent.click(requestButton());

    expect((await screen.findByRole('alert')).textContent).toBe(
      'You have sent several requests today. Please wait for an answer.',
    );
  });
});

describe('NotAllowedPage — check again', () => {
  it('opens the app once an admin has approved', async () => {
    const { routes: api } = installApi({ 'GET /api/access-requests/mine': json(sent) });
    renderApp();
    await screen.findByText('Request sent');

    api['GET /api/me'] = json({ user: { ...eve, allowed: true } } satisfies MeResponse);
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));

    expect(await screen.findByRole('heading', { name: 'VoxScribe', level: 1 })).toBeDefined();
  });

  it('says the request is still waiting', async () => {
    installApi({ 'GET /api/access-requests/mine': json(sent) });
    renderApp();
    await screen.findByText('Request sent');

    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));

    expect(await screen.findByText('No access yet — the request is still waiting.')).toBeDefined();
  });
});

describe('demo banner', () => {
  it('points a signed-in user without access to the request form', async () => {
    installApi();
    renderApp('/demo');

    const link = await screen.findByRole('link', { name: 'Request access' });
    expect(link.getAttribute('href')).toBe('/transcribe');
  });

  it('points a user with access to Transcribe', async () => {
    installFakeApi({ 'GET /api/me': json({ user: ada } satisfies MeResponse) });
    renderApp('/demo');

    expect(await screen.findByRole('link', { name: 'Go to Transcribe' })).toBeDefined();
  });
});

describe('NotAllowedPage — accessibility', () => {
  it.each([
    ['the request form', none],
    ['a sent request', sent],
  ])('%s has no axe violations', async (_state, mine) => {
    installApi({ 'GET /api/access-requests/mine': json(mine) });
    renderApp();

    await screen.findByRole('heading', { name: 'No access yet', level: 1 });
    await screen.findByRole('button', { name: mine.request ? 'Check again' : 'Request access' });
    await expectNoAxeViolations(document.body);
  });
});
