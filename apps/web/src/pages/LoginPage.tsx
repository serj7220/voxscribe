import { ApiErrorCodeSchema } from '@voxscribe/shared';
import { useEffect, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router';

import { getLoginUrl, useMeQuery, useProvidersQuery } from '../api/auth';
import { ApiRequestError } from '../api/client';
import { Alert } from '../components/ui/Alert';
import { buttonClass } from '../components/ui/Button';
import { DevLoginForm } from '../features/auth/DevLoginForm';
import { safeReturnTo } from '../features/auth/return-to';
import { legalLinkClass } from '../features/legal/legal';
import { getMessageForCode } from '../features/transcribe/errorMessages';
import { tRich } from '../i18n/rich';
import { t } from '../i18n/t';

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
    : t('login.providersFailed');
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
        <h1 className="text-3xl font-semibold tracking-tight">{t('login.title')}</h1>
        <p className="text-fg-muted">{t('login.lead')}</p>
      </header>

      {errorMessage !== undefined && (
        <Alert tone="error" role="alert">
          {errorMessage}
        </Alert>
      )}

      {providers.isPending && (
        <p role="status" className="text-fg-subtle">
          {t('login.loading')}
        </p>
      )}
      {providers.isError && (
        <p role="alert" className="text-danger-fg">
          {describeProvidersError(providers.error)}
        </p>
      )}
      {providers.isSuccess && options.length === 0 && (
        <p className="text-fg-muted">{t('login.noMethod')}</p>
      )}

      {idp && (
        <div className="flex flex-col gap-3">
          {/* Plain links, not a router `Link` or `fetch`: a full page load, because the browser
              itself must travel to the IdP and back (see `getLoginUrl`). */}
          <a
            href={getLoginUrl(idp.id, returnTo)}
            className={buttonClass({ variant: 'primary', className: 'w-full py-2.5' })}
          >
            {t('login.signIn')}
          </a>
          <a
            href={getLoginUrl(idp.id, returnTo, 'signup')}
            className={buttonClass({ className: 'w-full py-2.5' })}
          >
            {t('login.signUp')}
          </a>
          {/* Here, not on the IdP's page: Auth0's New Universal Login has no field for these links. */}
          <p className="text-sm text-fg-muted">
            {tRich('login.legal', {
              terms: (
                <Link to="/terms" className={legalLinkClass}>
                  {t('login.legal.terms')}
                </Link>
              ),
              privacy: (
                <Link to="/privacy" className={legalLinkClass}>
                  {t('login.legal.privacy')}
                </Link>
              ),
            })}
          </p>
          <p className="text-xs text-fg-subtle">{t('login.idpNote', { provider: idp.label })}</p>
        </div>
      )}

      {hasDevLogin && <DevLoginForm />}
    </section>
  );
}
