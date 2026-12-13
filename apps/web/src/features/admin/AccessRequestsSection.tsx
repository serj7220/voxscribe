import type { AccessRequest } from '@voxscribe/shared';
import { useState } from 'react';

import {
  useAccessRequestsQuery,
  useApproveRequestMutation,
  useDismissRequestMutation,
} from '../../api/admin';
import { ApiRequestError } from '../../api/client';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { t } from '../../i18n/t';
import { formatDateTime } from '../../lib/format';
import { getAdminErrorMessage } from './format';

function errorText(error: unknown): string {
  // Another admin approved or dismissed it first.
  return error instanceof ApiRequestError && error.code === 'NOT_FOUND'
    ? t('admin.requests.gone')
    : getAdminErrorMessage(error);
}

function RequestRow({
  request,
  onDone,
}: {
  request: AccessRequest;
  onDone: (message: string) => void;
}) {
  const approve = useApproveRequestMutation();
  const dismiss = useDismissRequestMutation();
  const busy = approve.isPending || dismiss.isPending;
  const failed = approve.error ?? dismiss.error;

  return (
    <li className="flex flex-col gap-2 py-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="font-medium break-all">{request.email}</span>
          <span className="text-xs text-fg-subtle">
            {t('admin.requests.requested', { date: formatDateTime(request.requestedAt) })}
          </span>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button
            size="sm"
            variant="primary"
            disabled={busy}
            aria-label={t('admin.requests.approveLabel', { email: request.email })}
            onClick={() => {
              approve.mutate(request.email, {
                onSuccess: () => {
                  onDone(t('admin.requests.approved', { email: request.email }));
                },
              });
            }}
          >
            {t('admin.requests.approve')}
          </Button>
          <Button
            size="sm"
            disabled={busy}
            aria-label={t('admin.requests.dismissLabel', { email: request.email })}
            onClick={() => {
              dismiss.mutate(request.email, {
                onSuccess: () => {
                  onDone(t('admin.requests.dismissed', { email: request.email }));
                },
              });
            }}
          >
            {t('admin.requests.dismiss')}
          </Button>
        </div>
      </div>
      {/* The user's own words: shown as text, line breaks kept. */}
      {request.note === undefined ? (
        <p className="text-sm text-fg-subtle italic">{t('admin.requests.noNote')}</p>
      ) : (
        <p className="text-sm whitespace-pre-wrap text-fg-muted">{request.note}</p>
      )}
      {failed && (
        <p role="alert" className="text-sm text-danger-fg">
          {errorText(failed)}
        </p>
      )}
    </li>
  );
}

/**
 * Requests from signed-in users without access. Approve = add the email to the allowlist (as on
 * the form below, with an audit record); Dismiss = drop the request. Either way it leaves the list.
 */
export function AccessRequestsSection() {
  const requests = useAccessRequestsQuery();
  const [done, setDone] = useState('');
  const count = requests.data?.requests.length ?? 0;

  return (
    <section aria-labelledby="admin-requests" className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <h2 id="admin-requests" className="text-xl font-semibold">
          {t('admin.requests.title')}
        </h2>
        {count > 0 && <Badge tone="accent">{t('admin.requests.count', { count })}</Badge>}
      </div>
      <p aria-live="polite" className="text-sm text-success-fg">
        {done}
      </p>
      {requests.isError ? (
        <p role="alert" className="text-sm text-danger-fg">
          {getAdminErrorMessage(requests.error)}
        </p>
      ) : !requests.data ? (
        <p role="status" className="text-fg-subtle">
          {t('common.loading')}
        </p>
      ) : count === 0 ? (
        <p className="text-fg-subtle">{t('admin.requests.empty')}</p>
      ) : (
        <ul
          aria-label={t('admin.requests.title')}
          className="divide-y divide-border rounded-card border border-border bg-surface px-4"
        >
          {requests.data.requests.map((request) => (
            <RequestRow key={request.email} request={request} onDone={setDone} />
          ))}
        </ul>
      )}
    </section>
  );
}
