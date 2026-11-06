import { zodResolver } from '@hookform/resolvers/zod';
import { type DevLoginRequest, DevLoginRequestSchema } from '@voxscribe/shared';
import { useId } from 'react';
import { useForm } from 'react-hook-form';

import { useDevLoginMutation } from '../../api/auth';
import { ApiRequestError } from '../../api/client';
import { getMessageForCode } from '../transcribe/errorMessages';

const inputClass =
  'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm aria-invalid:border-red-500';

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
      className="flex flex-col gap-3 rounded-lg border border-dashed border-amber-400 bg-amber-50 p-4 text-left"
    >
      <p className="text-sm font-medium text-amber-900">Dev login — local development only</p>
      <fieldset disabled={devLogin.isPending} className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <label htmlFor={emailId} className="text-sm font-medium text-slate-700">
            Email
          </label>
          <input
            id={emailId}
            type="email"
            autoComplete="email"
            aria-invalid={errors.email !== undefined}
            className={inputClass}
            {...register('email')}
          />
          {errors.email && <p className="text-sm text-red-600">Enter a valid email.</p>}
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={nameId} className="text-sm font-medium text-slate-700">
            Name
          </label>
          <input
            id={nameId}
            type="text"
            autoComplete="name"
            aria-invalid={errors.name !== undefined}
            className={inputClass}
            {...register('name')}
          />
          {errors.name && <p className="text-sm text-red-600">Enter a name.</p>}
        </div>
        <button
          type="submit"
          className="self-start rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:bg-slate-400"
        >
          Sign in
        </button>
      </fieldset>
      {failure !== undefined && (
        <p role="alert" className="text-sm text-red-600">
          {failure}
        </p>
      )}
    </form>
  );
}
