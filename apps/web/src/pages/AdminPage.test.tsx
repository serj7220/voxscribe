import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type {
  AccessList,
  AccessRequestList,
  AdminJobsPage,
  AdminSummary,
  AdminUsersResponse,
  JobAuditRecord,
  MeResponse,
} from '@voxscribe/shared';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createQueryClient } from '../app/query-client';
import { routes } from '../app/router';
import { expectNoAxeViolations } from '../test/axe';
import { ada, admin, calledRoutes, type FakeRoutes, installFakeApi } from '../test/fake-api';

const summary: AdminSummary = {
  today: { day: '2026-11-30', jobs: 3, minutes: 7, costUsd: 0.039, unpricedRecords: 1 },
  month: { month: '2026-11', jobs: 4, minutes: 17, costUsd: 0.099, unpricedRecords: 1 },
  pricesAsOf: '2026-11-28',
  globalCap: { limitMin: 180, usedMin: 1.5 },
  audit: { writeFailures: 0, malformedLines: 0 },
};

const users: AdminUsersResponse = {
  month: '2026-11',
  users: [
    {
      email: 'ada@example.com',
      userIds: ['oidc:ada'],
      jobsToday: 1,
      minToday: 5,
      jobsMonth: 2,
      minMonth: 15,
      costMonthUsd: 0.097,
      lastJobAt: '2026-11-30T09:00:00.000Z',
    },
    {
      email: 'lin@example.com',
      userIds: ['oidc:lin'],
      jobsToday: 0,
      minToday: 0,
      jobsMonth: 0,
      minMonth: 0,
      costMonthUsd: 0.002,
      lastJobAt: null,
    },
  ],
};

function job(jobId: string, overrides: Partial<JobAuditRecord> = {}): JobAuditRecord {
  return {
    v: 1,
    ts: '2026-11-30T09:00:00.000Z',
    type: 'job',
    requestId: 'req-1',
    jobId,
    userId: 'oidc:ada',
    email: 'ada@example.com',
    mode: 'translation',
    sourceLang: 'en',
    targetLang: 'ru',
    mimeType: 'audio/mpeg',
    sizeBytes: 1000,
    durationSec: 385.6,
    billedMin: 6.427,
    billedAt: '2026-11-30T08:59:00.000Z',
    extraction: 'browser',
    models: { transcription: 'gpt-4o-transcribe', llm: 'claude-sonnet-5' },
    promptVersion: 'translate@1',
    tokens: { in: 1508, out: 1622 },
    chunks: 1,
    costUsd: 0.0612,
    processingMs: 30_661,
    status: 'completed',
    refunded: false,
    ...overrides,
  };
}

const JOB_1 = '3f2b8c1e-4a5d-4e6f-9a7b-8c9d0e1f2a01';
const JOB_2 = '3f2b8c1e-4a5d-4e6f-9a7b-8c9d0e1f2a02';
const JOB_3 = '3f2b8c1e-4a5d-4e6f-9a7b-8c9d0e1f2a03';

const failedJob = job(JOB_2, {
  email: 'grace@example.com',
  status: 'failed',
  errorCode: 'EXTRACTION_FAILED',
  durationSec: null,
  billedMin: 0,
  billedAt: undefined,
  refunded: true,
  tokens: undefined,
  costUsd: 0,
});

const firstPage: AdminJobsPage = { jobs: [job(JOB_1), failedJob], nextCursor: 'c1' };
const secondPage: AdminJobsPage = { jobs: [job(JOB_3)], nextCursor: null };

const accessList: AccessList = {
  entries: [
    { email: 'ada@example.com', source: 'env' },
    {
      email: 'grace@example.com',
      source: 'admin',
      addedAt: '2026-11-29T09:00:00.000Z',
      addedBy: 'root@example.com',
    },
    {
      email: 'lin@example.org',
      source: 'admin',
      addedAt: '2026-11-29T10:00:00.000Z',
      addedBy: 'root@example.com',
    },
  ],
  domains: ['example.org'],
  admins: ['root@example.com'],
};

const json =
  (body: unknown, status = 200) =>
  () =>
    Response.json(body, { status });
const signedIn = (me: MeResponse) => json(me);

/** The admin API with its fixtures; `overrides` replace single routes. */
function installAdminApi(overrides: FakeRoutes = {}) {
  return installFakeApi({
    'GET /api/me': signedIn({ user: admin }),
    'GET /api/admin/summary': json(summary),
    'GET /api/admin/users': json(users),
    'GET /api/admin/jobs': json(firstPage),
    'GET /api/admin/jobs?cursor=c1': json(secondPage),
    'GET /api/admin/access': json(accessList),
    'GET /api/admin/access-requests': json({ requests: [] }),
    ...overrides,
  });
}

function renderApp(path = '/admin') {
  const queryClient = createQueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { location: () => `${router.state.location.pathname}${router.state.location.search}` };
}

const adminHeading = () => screen.findByRole('heading', { name: 'Admin', level: 1 });

/** The element at `index`, failing the test when there is none. */
function at(elements: readonly HTMLElement[], index: number): HTMLElement {
  const element = elements[index];
  if (!element) {
    throw new Error(`No element at ${String(index)}`);
  }
  return element;
}

const section = (name: string) => screen.getByRole('region', { name });

beforeEach(() => {
  vi.unstubAllGlobals();
});

describe('admin page guard', () => {
  it('sends nobody to the login page', async () => {
    installFakeApi({ 'GET /api/me': signedIn({ user: null }) });

    const { location } = renderApp();

    expect(await screen.findByRole('heading', { name: 'Sign in to VoxScribe' })).toBeDefined();
    expect(location()).toBe('/login?returnTo=%2Fadmin');
  });

  it('shows a user the ordinary "not found" page and asks the admin API nothing', async () => {
    const { fetchMock } = installAdminApi({ 'GET /api/me': signedIn({ user: ada }) });

    renderApp();

    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeDefined();
    expect(calledRoutes(fetchMock).filter((route) => route.includes('/api/admin'))).toEqual([]);
    expect(screen.queryByRole('link', { name: 'Admin' })).toBeNull();
  });

  it('shows an admin the page and the link to it in the header', async () => {
    installAdminApi();

    renderApp('/');

    fireEvent.click(await screen.findByRole('link', { name: 'Admin' }));
    expect(await adminHeading()).toBeDefined();
  });
});

describe('admin page', () => {
  it("shows today's and this month's totals, the global cap and the price date", async () => {
    installAdminApi();

    renderApp();
    await adminHeading();

    const today = await screen.findByRole('region', { name: /Today/ });
    expect(within(today).getByText('3')).toBeDefined();
    expect(within(today).getByText('7 min')).toBeDefined();
    expect(within(today).getByText('$0.039')).toBeDefined();
    const cap = within(today).getByRole('progressbar', { name: 'Daily cap for everyone' });
    expect(cap.getAttribute('aria-valuenow')).toBe('1.5');
    expect(within(today).getByText('1.5 min of 180 min')).toBeDefined();
    const month = section('This month (2026-11)');
    expect(within(month).getByText('17 min')).toBeDefined();
    expect(within(month).getByText(/prices as of 2026-11-28/)).toBeDefined();
    expect(
      within(month).getByText(/1 record\(s\) this month use a model without a price/),
    ).toBeDefined();
    expect(screen.queryByText(/Audit log problems/)).toBeNull();
  });

  it('warns about audit log problems', async () => {
    installAdminApi({
      'GET /api/admin/summary': json({
        ...summary,
        audit: { writeFailures: 2, malformedLines: 1 },
      }),
    });

    renderApp();

    expect(await screen.findByText(/Audit log problems: 2 record\(s\)/)).toBeDefined();
  });

  it('lists the users of the month in a table', async () => {
    installAdminApi();

    renderApp();

    const table = await screen.findByRole('table', { name: 'Usage per user in 2026-11' });
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(3);
    expect(within(at(rows, 1)).getByRole('rowheader').textContent).toBe('ada@example.com');
    expect(within(at(rows, 1)).getByText('15 min')).toBeDefined();
    expect(within(at(rows, 2)).getByText('$0.002')).toBeDefined();
    expect(within(at(rows, 2)).getByText('—')).toBeDefined();
  });

  it('lists recent jobs and loads more with the cursor', async () => {
    const { fetchMock } = installAdminApi();

    renderApp();

    const table = await screen.findByRole('table', { name: 'Recent jobs, newest first' });
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    expect(within(table).getByText('6:26')).toBeDefined();
    expect(within(table).getAllByText('en → ru')).toHaveLength(2);
    expect(within(table).getByText('1508 / 1622')).toBeDefined();
    expect(within(table).getByText('EXTRACTION_FAILED')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));

    await vi.waitFor(() => {
      expect(within(table).getAllByRole('row')).toHaveLength(4);
    });
    expect(calledRoutes(fetchMock)).toContain('GET /api/admin/jobs?cursor=c1');
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });

  it('filters the jobs by status at once and by email on "Filter"', async () => {
    const { fetchMock } = installAdminApi({
      'GET /api/admin/jobs?status=failed': json({ jobs: [failedJob], nextCursor: null }),
      'GET /api/admin/jobs?status=failed&email=grace%40example.com': json({
        jobs: [failedJob],
        nextCursor: null,
      }),
    });

    renderApp();
    await screen.findByRole('table', { name: 'Recent jobs, newest first' });
    const jobs = section('Recent jobs');

    fireEvent.change(within(jobs).getByLabelText('Status'), { target: { value: 'failed' } });
    await vi.waitFor(() => {
      expect(within(jobs).getAllByRole('row')).toHaveLength(2);
    });

    const email = within(jobs).getByLabelText('Email');
    fireEvent.change(email, { target: { value: 'not-an-email' } });
    fireEvent.click(within(jobs).getByRole('button', { name: 'Filter' }));
    expect(within(jobs).getByText('Enter a valid email address.')).toBeDefined();

    fireEvent.change(email, { target: { value: ' Grace@Example.com ' } });
    fireEvent.click(within(jobs).getByRole('button', { name: 'Filter' }));
    await vi.waitFor(() => {
      expect(calledRoutes(fetchMock)).toContain(
        'GET /api/admin/jobs?status=failed&email=grace%40example.com',
      );
    });
    expect(within(jobs).queryByText('Enter a valid email address.')).toBeNull();
  });

  it('shows one section failing without blanking the others', async () => {
    installAdminApi({
      'GET /api/admin/users': json(
        { error: { code: 'INTERNAL_ERROR', message: 'boom', requestId: 'r' } },
        500,
      ),
    });

    renderApp();

    expect(
      await within(await screen.findByRole('region', { name: 'Users' })).findByRole('alert'),
    ).toBeDefined();
    expect(await screen.findByRole('table', { name: 'Recent jobs, newest first' })).toBeDefined();
  });
});

describe('access section', () => {
  it('lists the entries with their source; only admin-page entries can be removed', async () => {
    installAdminApi();

    renderApp();

    const list = await screen.findByRole('list', { name: 'Allowed emails' });
    const items = within(list).getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual([
      expect.stringContaining('ada@example.comconfig'),
      expect.stringContaining('grace@example.comadmin'),
      expect.stringContaining('lin@example.orgadmin'),
    ]);
    expect(within(at(items, 0)).queryByRole('button')).toBeNull();
    expect(screen.getByRole('button', { name: 'Remove grace@example.com' })).toBeDefined();
    expect(screen.getByText('example.org')).toBeDefined();
  });

  it('allows an email and refreshes the list', async () => {
    const { fetchMock, routes } = installAdminApi();
    let body: unknown;
    routes['POST /api/admin/access'] = (init) => {
      body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
      return Response.json(
        {
          email: 'alan@example.com',
          source: 'admin',
          addedAt: '2026-11-30T10:00:00.000Z',
          addedBy: 'root@example.com',
        },
        { status: 201 },
      );
    };

    renderApp();
    const field = await screen.findByLabelText('Allow an email');
    fireEvent.change(field, { target: { value: ' Alan@Example.com ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Allow' }));

    expect(await screen.findByText(/alan@example.com can use VoxScribe now/)).toBeDefined();
    expect(body).toEqual({ email: 'alan@example.com' });
    await vi.waitFor(() => {
      expect(
        calledRoutes(fetchMock).filter((route) => route === 'GET /api/admin/access'),
      ).toHaveLength(2);
    });
    expect((field as HTMLInputElement).value).toBe('');
  });

  it('checks the email before sending it', async () => {
    const { fetchMock } = installAdminApi();

    renderApp();
    fireEvent.change(await screen.findByLabelText('Allow an email'), {
      target: { value: 'not-an-email' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Allow' }));

    expect(await screen.findByText('Enter a valid email address.')).toBeDefined();
    expect(calledRoutes(fetchMock)).not.toContain('POST /api/admin/access');
  });

  it("explains an email from the server's config", async () => {
    installAdminApi({
      'POST /api/admin/access': json(
        { error: { code: 'ACCESS_MANAGED_IN_CONFIG', message: 'x', requestId: 'r' } },
        409,
      ),
    });

    renderApp();
    fireEvent.change(await screen.findByLabelText('Allow an email'), {
      target: { value: 'ada@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Allow' }));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'This email is managed in the server configuration and can only be changed there.',
    );
  });

  it('removes an email only after a confirmation', async () => {
    const { fetchMock } = installAdminApi({
      'DELETE /api/admin/access/grace%40example.com': () => new Response(null, { status: 204 }),
    });

    renderApp();
    fireEvent.click(await screen.findByRole('button', { name: 'Remove grace@example.com' }));
    expect(screen.getByText('Remove grace@example.com?')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(calledRoutes(fetchMock)).not.toContain('DELETE /api/admin/access/grace%40example.com');

    fireEvent.click(screen.getByRole('button', { name: 'Remove grace@example.com' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm removal' }));

    await vi.waitFor(() => {
      expect(calledRoutes(fetchMock)).toContain('DELETE /api/admin/access/grace%40example.com');
    });
  });

  it('says when a removed email stays allowed through its domain', async () => {
    installAdminApi();

    renderApp();
    fireEvent.click(await screen.findByRole('button', { name: 'Remove lin@example.org' }));

    expect(
      screen.getByText(/They stay allowed through the domain example.org in the config/),
    ).toBeDefined();
  });
});

describe('pending access requests', () => {
  const pending: AccessRequestList = {
    requests: [
      {
        email: 'eve@example.com',
        note: 'I teach French.\nLectures, mostly.',
        requestedAt: '2026-12-13T09:00:00.000Z',
      },
      { email: 'lin@example.com', requestedAt: '2026-12-13T09:30:00.000Z' },
    ],
  };

  it('lists the requests with their notes, a count in the heading and on the Admin link', async () => {
    installAdminApi({ 'GET /api/admin/access-requests': json(pending) });
    renderApp();
    await adminHeading();

    const requests = await screen.findByRole('list', { name: 'Pending requests' });
    expect(within(requests).getAllByRole('listitem')).toHaveLength(2);
    expect(within(requests).getByText(/I teach French\.\s+Lectures, mostly\./)).toBeDefined();
    expect(within(requests).getByText('No note.')).toBeDefined();
    expect(section('Pending requests').textContent).toContain('2 pending');
    expect(screen.getByRole('link', { name: 'Admin, 2 pending access requests' })).toBeDefined();
  });

  it('approves a request: the email gets access, the lists are read again', async () => {
    let requests = pending;
    const { fetchMock } = installAdminApi({
      'GET /api/admin/access-requests': () => Response.json(requests),
      'POST /api/admin/access-requests/eve%40example.com/approve': () => {
        requests = { requests: pending.requests.slice(1) };
        return new Response(null, { status: 204 });
      },
    });
    renderApp();
    await screen.findByRole('list', { name: 'Pending requests' });

    fireEvent.click(screen.getByRole('button', { name: 'Approve eve@example.com' }));

    expect(await screen.findByText('eve@example.com has access now.')).toBeDefined();
    await vi.waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Approve eve@example.com' })).toBeNull();
    });
    expect(calledRoutes(fetchMock)).toContain(
      'POST /api/admin/access-requests/eve%40example.com/approve',
    );
    // The allowlist below is read again too.
    expect(
      calledRoutes(fetchMock).filter((route) => route === 'GET /api/admin/access'),
    ).toHaveLength(2);
  });

  it('dismisses a request', async () => {
    const { fetchMock } = installAdminApi({
      'GET /api/admin/access-requests': json(pending),
      'DELETE /api/admin/access-requests/lin%40example.com': () =>
        new Response(null, { status: 204 }),
    });
    renderApp();
    await screen.findByRole('list', { name: 'Pending requests' });

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss the request of lin@example.com' }));

    expect(await screen.findByText('The request of lin@example.com was dismissed.')).toBeDefined();
    expect(calledRoutes(fetchMock)).toContain(
      'DELETE /api/admin/access-requests/lin%40example.com',
    );
  });

  it('says so when another admin handled the request first', async () => {
    installAdminApi({
      'GET /api/admin/access-requests': json(pending),
      'POST /api/admin/access-requests/eve%40example.com/approve': json(
        { error: { code: 'NOT_FOUND', message: 'Gone.' } },
        404,
      ),
    });
    renderApp();
    await screen.findByRole('list', { name: 'Pending requests' });

    fireEvent.click(screen.getByRole('button', { name: 'Approve eve@example.com' }));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'This request was already handled.',
    );
  });

  it('shows an empty list without a count', async () => {
    installAdminApi();
    renderApp();

    expect(await screen.findByText('No pending requests.')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Admin' })).toBeDefined();
  });
});

describe('admin page — accessibility', () => {
  it('has no axe violations with every section filled', async () => {
    installAdminApi({
      'GET /api/admin/access-requests': json({
        requests: [
          {
            email: 'lin@example.com',
            note: 'I teach French.',
            requestedAt: '2026-11-30T08:00:00.000Z',
          },
        ],
      }),
    });
    renderApp();

    await adminHeading();
    await screen.findByRole('table', { name: 'Recent jobs, newest first' });
    await screen.findByRole('list', { name: 'Allowed emails' });
    await screen.findByText('I teach French.');
    await expectNoAxeViolations(document.body);
  });
});
