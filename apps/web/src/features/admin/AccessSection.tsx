import { zodResolver } from '@hookform/resolvers/zod';
import {
  type AccessAddRequest,
  type AccessAddRequestInput,
  AccessAddRequestSchema,
  type AccessEntry,
} from '@voxscribe/shared';
import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';

import { useAccessListQuery, useAllowEmailMutation, useRevokeEmailMutation } from '../../api/admin';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { cx } from '../../components/ui/cx';
import { fieldClass, labelClass } from '../../components/ui/field';
import { t } from '../../i18n/t';
import { formatDateTime } from '../../lib/format';
import { getAdminErrorMessage } from './format';

const domainOf = (email: string) => email.slice(email.lastIndexOf('@') + 1);

function SourceBadge({ source }: { source: AccessEntry['source'] }) {
  return (
    <Badge tone={source === 'env' ? 'neutral' : 'accent'}>
      {source === 'env' ? t('admin.access.source.env') : t('admin.access.source.admin')}
    </Badge>
  );
}

function AddEmailForm() {
  const emailId = useId();
  const allow = useAllowEmailMutation();
  const [added, setAdded] = useState<string>();
  const { register, handleSubmit, reset, formState } = useForm<
    AccessAddRequestInput,
    unknown,
    AccessAddRequest
  >({ resolver: zodResolver(AccessAddRequestSchema) });
  const { errors } = formState;

  return (
    <form
      noValidate
      className="flex flex-col gap-2"
      onSubmit={(event) =>
        void handleSubmit((values) => {
          setAdded(undefined);
          allow.mutate(values, {
            onSuccess: (entry) => {
              setAdded(entry.email);
              reset();
            },
          });
        })(event)
      }
    >
      <label htmlFor={emailId} className={labelClass}>
        {t('admin.access.addLabel')}
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          id={emailId}
          type="email"
          autoComplete="off"
          placeholder={t('admin.access.addPlaceholder')}
          aria-invalid={errors.email ? true : undefined}
          aria-describedby={errors.email ? `${emailId}-error` : undefined}
          className={cx(fieldClass, 'min-w-0 flex-1')}
          {...register('email')}
        />
        <Button type="submit" variant="primary" disabled={allow.isPending}>
          {t('admin.access.add')}
        </Button>
      </div>
      {errors.email && (
        <p id={`${emailId}-error`} className="text-sm text-danger-fg">
          {errors.email.message}
        </p>
      )}
      {allow.isError && (
        <p role="alert" className="text-sm text-danger-fg">
          {getAdminErrorMessage(allow.error)}
        </p>
      )}
      {added && (
        <p role="status" className="text-sm text-success-fg">
          {t('admin.access.added', { email: added })}
        </p>
      )}
    </form>
  );
}

function EntryRow({ entry, domains }: { entry: AccessEntry; domains: readonly string[] }) {
  const [confirming, setConfirming] = useState(false);
  const revoke = useRevokeEmailMutation();
  const staysByDomain = domains.includes(domainOf(entry.email));

  return (
    <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-col gap-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{entry.email}</span>
          <SourceBadge source={entry.source} />
        </div>
        {entry.source === 'admin' && (
          <span className="text-xs text-fg-subtle">
            {t('admin.access.addedBy', {
              date: formatDateTime(entry.addedAt),
              email: entry.addedBy,
            })}
          </span>
        )}
      </div>

      {entry.source === 'admin' &&
        (confirming ? (
          <div className="flex flex-col gap-2 sm:items-end">
            <p className="text-sm text-fg-muted">
              {t('admin.access.removeQuestion', { email: entry.email })}
              {staysByDomain &&
                ` ${t('admin.access.staysByDomain', { domain: domainOf(entry.email) })}`}
            </p>
            <div className="flex gap-2">
              <Button
                variant="danger"
                size="sm"
                disabled={revoke.isPending}
                onClick={() => {
                  revoke.mutate(entry.email);
                }}
              >
                {t('admin.access.confirmRemove')}
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  setConfirming(false);
                  revoke.reset();
                }}
              >
                {t('common.cancel')}
              </Button>
            </div>
            {revoke.isError && (
              <p role="alert" className="text-sm text-danger-fg">
                {getAdminErrorMessage(revoke.error)}
              </p>
            )}
          </div>
        ) : (
          <Button
            size="sm"
            aria-label={t('admin.access.removeLabel', { email: entry.email })}
            onClick={() => {
              setConfirming(true);
            }}
          >
            {t('admin.access.remove')}
          </Button>
        ))}
    </li>
  );
}

/**
 * Who may use VoxScribe. Entries from the server's config are read-only here; admins add and
 * remove the others, and the change applies to that user's next request.
 */
export function AccessSection() {
  const access = useAccessListQuery();

  return (
    <section aria-labelledby="admin-access" className="flex flex-col gap-4">
      <h2 id="admin-access" className="text-xl font-semibold">
        {t('admin.access.title')}
      </h2>
      <AddEmailForm />
      {access.isError ? (
        <p role="alert" className="text-sm text-danger-fg">
          {getAdminErrorMessage(access.error)}
        </p>
      ) : !access.data ? (
        <p role="status" className="text-fg-subtle">
          {t('admin.access.loading')}
        </p>
      ) : (
        <>
          {access.data.entries.length === 0 ? (
            <p className="text-fg-subtle">{t('admin.access.empty')}</p>
          ) : (
            <ul
              aria-label={t('admin.access.listLabel')}
              className="divide-y divide-border rounded-card border border-border bg-surface px-4"
            >
              {access.data.entries.map((entry) => (
                <EntryRow key={entry.email} entry={entry} domains={access.data.domains} />
              ))}
            </ul>
          )}
          <dl className="grid gap-2 text-sm text-fg-muted sm:grid-cols-2">
            <div>
              <dt className="font-medium text-fg-muted">{t('admin.access.domains')}</dt>
              <dd>
                {access.data.domains.length > 0
                  ? access.data.domains.join(', ')
                  : t('admin.access.noDomains')}
              </dd>
            </div>
            <div>
              <dt className="font-medium text-fg-muted">{t('admin.access.admins')}</dt>
              <dd>{access.data.admins.join(', ')}</dd>
            </div>
          </dl>
        </>
      )}
    </section>
  );
}
