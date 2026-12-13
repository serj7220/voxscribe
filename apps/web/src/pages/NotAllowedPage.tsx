import { zodResolver } from '@hookform/resolvers/zod';
import { focusManager, useQueryClient } from '@tanstack/react-query';
import {
  ACCESS_REQUEST_NOTE_MAX,
  type AccessRequestCreate,
  type AccessRequestCreateInput,
  AccessRequestCreateSchema,
  type User,
} from '@voxscribe/shared';
import { useEffect, useId, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';

import { useMyAccessRequestQuery, useRequestAccessMutation } from '../api/access-requests';
import { meQueryKey, useMeQuery } from '../api/auth';
import { ApiRequestError } from '../api/client';
import { Alert } from '../components/ui/Alert';
import { Button } from '../components/ui/Button';
import { cx } from '../components/ui/cx';
import { fieldClass, labelClass } from '../components/ui/field';
import { SignOutButton } from '../features/auth/SignOutButton';
import { getMessageForCode } from '../features/transcribe/errorMessages';
import { t } from '../i18n/t';
import { formatDateTime } from '../lib/format';

function requestErrorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) {
    return error.code === 'RATE_LIMITED' ? t('access.rateLimited') : getMessageForCode(error.code);
  }
  return getMessageForCode('INTERNAL_ERROR');
}

function RequestForm() {
  const noteId = useId();
  const requestAccess = useRequestAccessMutation();
  const { register, handleSubmit, control, formState } = useForm<
    AccessRequestCreateInput,
    unknown,
    AccessRequestCreate
  >({ resolver: zodResolver(AccessRequestCreateSchema), defaultValues: { note: '' } });
  const note = useWatch({ control, name: 'note' }) ?? '';
  const noteError = formState.errors.note?.message;

  return (
    <form
      noValidate
      className="flex flex-col gap-3 text-left"
      onSubmit={(event) =>
        void handleSubmit((values) => {
          requestAccess.mutate(values);
        })(event)
      }
    >
      <p className="text-fg-muted">{t('access.ask')}</p>
      <label htmlFor={noteId} className={labelClass}>
        {t('access.noteLabel')}
      </label>
      <textarea
        id={noteId}
        rows={3}
        placeholder={t('access.notePlaceholder')}
        aria-invalid={noteError ? true : undefined}
        aria-describedby={`${noteId}-count${noteError ? ` ${noteId}-error` : ''}`}
        className={cx(fieldClass, 'resize-y')}
        {...register('note')}
      />
      <p id={`${noteId}-count`} className="text-xs text-fg-subtle tabular-nums">
        {t('access.noteCount', { count: note.trim().length, max: ACCESS_REQUEST_NOTE_MAX })}
      </p>
      {noteError && (
        <p id={`${noteId}-error`} className="text-sm text-danger-fg">
          {noteError}
        </p>
      )}
      <Button
        type="submit"
        variant="primary"
        disabled={requestAccess.isPending}
        className="self-start"
      >
        {requestAccess.isPending ? t('access.sending') : t('access.request')}
      </Button>
      {requestAccess.isError && (
        <Alert tone="error" role="alert">
          {requestErrorMessage(requestAccess.error)}
        </Alert>
      )}
    </form>
  );
}

export interface NotAllowedPageProps {
  user: User;
}

/**
 * Signed in, but not on the allowlist. The server still gave them a session, so the page can say
 * which account it is (the most common mistake is signing in with the wrong one) and take a
 * request for access. Access is evaluated per request on the server: once an admin approves,
 * the next `/api/me` says so and the app opens — on "Check again" or when the tab gets focus.
 */
export function NotAllowedPage({ user }: NotAllowedPageProps) {
  const queryClient = useQueryClient();
  const me = useMeQuery();
  const mine = useMyAccessRequestQuery();
  const [checked, setChecked] = useState(false);
  const pending = mine.data?.request;

  // Back on the tab (e.g. after the admin said "done"): ask again, even within `staleTime`.
  useEffect(
    () =>
      focusManager.subscribe((focused) => {
        if (focused) {
          void queryClient.invalidateQueries({ queryKey: meQueryKey });
        }
      }),
    [queryClient],
  );

  return (
    <section className="mx-auto flex max-w-lg flex-col gap-5">
      <div className="flex flex-col gap-3 text-center">
        <h1 className="text-3xl font-semibold tracking-tight">{t('access.title')}</h1>
        <p className="text-fg-muted">{t('access.signedInAs', { email: user.email })}</p>
      </div>

      {pending ? (
        <Alert tone="success" title={t('access.sentTitle')}>
          <p>{t('access.sentText', { date: formatDateTime(pending.requestedAt) })}</p>
        </Alert>
      ) : (
        mine.isSuccess && <RequestForm />
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button
          disabled={me.isFetching}
          onClick={() => {
            void me.refetch().then(() => {
              setChecked(true);
            });
          }}
        >
          {me.isFetching ? t('access.checking') : t('access.checkAgain')}
        </Button>
        {/* Approved → this page is gone; still here → say so. */}
        <p aria-live="polite" className="text-sm text-fg-muted">
          {checked && !me.isFetching ? t('access.stillWaiting') : ''}
        </p>
      </div>

      <div className="flex flex-col items-start gap-2 border-t border-border pt-4">
        <p className="text-sm text-fg-muted">{t('access.otherAccount')}</p>
        <SignOutButton label={t('access.signOut')} />
      </div>
    </section>
  );
}
