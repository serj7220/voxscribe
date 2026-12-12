import { ApiErrorCodeSchema } from '@voxscribe/shared';
import { useEffect, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router';

import { getLoginUrl, useMeQuery, useProvidersQuery } from '../api/auth';
import { ApiRequestError } from '../api/client';
import { Alert } from '../components/ui/Alert';
import { buttonClass } from '../components/ui/Button';
import { DevLoginForm } from '../features/auth/DevLoginForm';
import { safeReturnTo } from '../features/auth/return-to';
import { getMessageForCode } from '../features/transcribe/errorMessages';

/** `?error=` comes from the server's callback redirect; anything unknown reads as a failed sign-in. */
function describeLoginError(value: string | null): string | undefined {
  if (value === null) {
    return undefined;
  }
  const code = ApiErrorCodeSchema.safeParse(value);
  return getMessageForCode(code.success ? code.data : 'AUTH_FAILED');
}

/** After a rate limit, waiting helps and a reload doesn't; a reload is the way out of the rest. */
function describeProvidersError(error: Error): string {
  return error instanceof ApiRequestError && error.code === 'RATE_LIMITED'
    ? getMessageForCode('RATE_LIMITED')
    : 'Could not load the sign-in options. Please reload the page.';
}

export function LoginPage() {
  const [params, setParams] = useSearchParams();
  const returnTo = safeReturnTo(params.get('returnTo'));
  // Shown once: the code leaves the address right away, so a reload (say, after confirming the
  // email) or Back doesn't bring back a message about a sign-in that is over.
  const [errorMessage] = useState(() => describeLoginError(params.get('error')));
  const me = useMeQuery();

  useEffect(() => {
    if (params.has('error')) {
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          next.delete('error');
          return next;
        },
        { replace: true },
      );
    }
  }, [params, setParams]);
  const providers = useProvidersQuery();

  // Already signed in (or just now, with the dev login): on to where they were going.
  if (me.data?.user) {
    return <Navigate to={returnTo} replace />;
  }

  const options = providers.data?.providers ?? [];
  // One identity provider (ADR-0009); its own page offers Google and email + password.
  const idp = options.find(({ id }) => id === 'oidc');
  const hasDevLogin = options.some(({ id }) => id === 'dev');

  return (
    <section className="mx-auto flex max-w-sm flex-col gap-6 text-center">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">Sign in to VoxScribe</h1>
        <p className="text-fg-muted">
          Transcripts, translations and summaries of your audio and video. Access is by invitation:
          use an account the owner of this VoxScribe has let in.
        </p>
      </header>

      {errorMessage !== undefined && (
        <Alert tone="error" role="alert">
          {errorMessage}
        </Alert>
      )}

      {providers.isPending && (
        <p role="status" className="text-fg-subtle">
          Loading sign-in options…
        </p>
      )}
      {providers.isError && (
        <p role="alert" className="text-danger-fg">
          {describeProvidersError(providers.error)}
        </p>
      )}
      {providers.isSuccess && options.length === 0 && (
        <p className="text-fg-muted">No sign-in method is configured on this server.</p>
      )}

      {idp && (
        <div className="flex flex-col gap-3">
          {/* Plain links, not a router `Link` or `fetch`: a full page load, because the browser
              itself must travel to the IdP and back (see `getLoginUrl`). */}
          <a
            href={getLoginUrl(idp.id, returnTo)}
            className={buttonClass({ variant: 'primary', className: 'w-full py-2.5' })}
          >
            Sign in
          </a>
          <a
            href={getLoginUrl(idp.id, returnTo, 'signup')}
            className={buttonClass({ className: 'w-full py-2.5' })}
          >
            Create account
          </a>
          <p className="text-xs text-fg-subtle">
            You sign in on the secure page of {idp.label} and come back here.
          </p>
        </div>
      )}

      {hasDevLogin && <DevLoginForm />}
    </section>
  );
}
