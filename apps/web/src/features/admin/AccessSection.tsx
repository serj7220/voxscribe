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
import { formatDateTime, getAdminErrorMessage } from './format';

const buttonClass =
  'rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:text-slate-400';

const domainOf = (email: string) => email.slice(email.lastIndexOf('@') + 1);

function SourceBadge({ source }: { source: AccessEntry['source'] }) {
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-xs font-medium ${
        source === 'env' ? 'bg-slate-100 text-slate-700' : 'bg-indigo-50 text-indigo-700'
      }`}
    >
      {source === 'env' ? 'config' : 'admin'}
    </span>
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
      <label htmlFor={emailId} className="text-sm font-medium text-slate-700">
        Allow an email
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          id={emailId}
          type="email"
          autoComplete="off"
          placeholder="name@example.com"
          aria-invalid={errors.email ? true : undefined}
          aria-describedby={errors.email ? `${emailId}-error` : undefined}
          className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm aria-invalid:border-red-500"
          {...register('email')}
        />
        <button
          type="submit"
          disabled={allow.isPending}
          className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:bg-slate-400"
        >
          Allow
        </button>
      </div>
      {errors.email && (
        <p id={`${emailId}-error`} className="text-sm text-red-600">
          {errors.email.message}
        </p>
      )}
      {allow.isError && (
        <p role="alert" className="text-sm text-red-600">
          {getAdminErrorMessage(allow.error)}
        </p>
      )}
      {added && (
        <p role="status" className="text-sm text-emerald-700">
          {added} can use VoxScribe now — no sign-in again needed.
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
          <span className="text-xs text-slate-500">
            Added {formatDateTime(entry.addedAt)} by {entry.addedBy}
          </span>
        )}
      </div>

      {entry.source === 'admin' &&
        (confirming ? (
          <div className="flex flex-col gap-2 sm:items-end">
            <p className="text-sm text-slate-700">
              Remove {entry.email}?
              {staysByDomain &&
                ` They stay allowed through the domain ${domainOf(entry.email)} in the config.`}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={revoke.isPending}
                className={`${buttonClass} border-red-300 text-red-700 hover:bg-red-50`}
                onClick={() => {
                  revoke.mutate(entry.email);
                }}
              >
                Confirm removal
              </button>
              <button
                type="button"
                className={buttonClass}
                onClick={() => {
                  setConfirming(false);
                  revoke.reset();
                }}
              >
                Cancel
              </button>
            </div>
            {revoke.isError && (
              <p role="alert" className="text-sm text-red-600">
                {getAdminErrorMessage(revoke.error)}
              </p>
            )}
          </div>
        ) : (
          <button
            type="button"
            className={buttonClass}
            aria-label={`Remove ${entry.email}`}
            onClick={() => {
              setConfirming(true);
            }}
          >
            Remove
          </button>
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
        Access
      </h2>
      <AddEmailForm />
      {access.isError ? (
        <p role="alert" className="text-sm text-red-600">
          {getAdminErrorMessage(access.error)}
        </p>
      ) : !access.data ? (
        <p role="status" className="text-slate-500">
          Loading access…
        </p>
      ) : (
        <>
          {access.data.entries.length === 0 ? (
            <p className="text-slate-500">No emails are allowed one by one.</p>
          ) : (
            <ul
              aria-label="Allowed emails"
              className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white px-4"
            >
              {access.data.entries.map((entry) => (
                <EntryRow key={entry.email} entry={entry} domains={access.data.domains} />
              ))}
            </ul>
          )}
          <dl className="grid gap-2 text-sm text-slate-600 sm:grid-cols-2">
            <div>
              <dt className="font-medium text-slate-700">Allowed domains (config)</dt>
              <dd>{access.data.domains.length > 0 ? access.data.domains.join(', ') : 'none'}</dd>
            </div>
            <div>
              <dt className="font-medium text-slate-700">Admins (config only)</dt>
              <dd>{access.data.admins.join(', ')}</dd>
            </div>
          </dl>
        </>
      )}
    </section>
  );
}
