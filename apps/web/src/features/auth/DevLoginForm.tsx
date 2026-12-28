import { zodResolver } from '@hookform/resolvers/zod';
import { type DevLoginRequest, DevLoginRequestSchema } from '@voxscribe/shared';
import { useId } from 'react';
import { useForm } from 'react-hook-form';

import { useDevLoginMutation } from '../../api/auth';
import { ApiRequestError } from '../../api/client';
import { Button } from '../../components/ui/Button';
import { fieldClass, labelClass } from '../../components/ui/field';
import { t } from '../../i18n/t';
import { getMessageForCode } from '../transcribe/errorMessages';

/**
 * Sign in as any email without a provider — only offered when the server runs with
 * `AUTH_MODE=dev`. Validated with the API's own schema; allowlist and admin rules apply as for a
 * real sign-in. On success the `me` query changes and the login page moves on by itself.
 */
export function DevLoginForm() {
  const emailId = useId();
  const nameId = useId();
  const devLogin = useDevLoginMutation();
  const { register, handleSubmit, formState } = useForm<DevLoginRequest>({
    resolver: zodResolver(DevLoginRequestSchema),
  });
  const { errors } = formState;

  const failure =
    devLogin.error instanceof ApiRequestError
      ? getMessageForCode(devLogin.error.code)
      : devLogin.isError
        ? getMessageForCode('INTERNAL_ERROR')
        : undefined;

  return (
    <form
      onSubmit={(event) =>
        void handleSubmit((values) => {
          devLogin.mutate(values);
        })(event)
      }
      noValidate
      className="flex flex-col gap-3 rounded-control border border-dashed border-warning-border bg-warning-subtle p-4 text-left"
    >
      <p className="text-sm font-medium text-warning-fg">{t('devLogin.title')}</p>
      <fieldset disabled={devLogin.isPending} className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <label htmlFor={emailId} className={labelClass}>
            {t('devLogin.email')}
          </label>
          <input
            id={emailId}
            type="email"
            autoComplete="email"
            aria-invalid={errors.email !== undefined}
            className={fieldClass}
            {...register('email')}
          />
          {errors.email && <p className="text-sm text-danger-fg">{t('devLogin.emailInvalid')}</p>}
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={nameId} className={labelClass}>
            {t('devLogin.name')}
          </label>
          <input
            id={nameId}
            type="text"
            autoComplete="name"
            aria-invalid={errors.name !== undefined}
            className={fieldClass}
            {...register('name')}
          />
          {errors.name && <p className="text-sm text-danger-fg">{t('devLogin.nameMissing')}</p>}
        </div>
        <Button type="submit" variant="primary" className="self-start">
          {t('devLogin.submit')}
        </Button>
      </fieldset>
      {failure !== undefined && (
        <p role="alert" className="text-sm text-danger-fg">
          {failure}
        </p>
      )}
    </form>
  );
}
