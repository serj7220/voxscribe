import { Navigate, Outlet, useLocation } from 'react-router';

import { useMeQuery } from '../api/auth';
import { Button } from '../components/ui/Button';
import { getLoginPath } from '../features/auth/return-to';
import { t } from '../i18n/t';
import { NotAllowedPage } from '../pages/NotAllowedPage';

/**
 * Layout route around the pages that need an allowed user. It renders from the `me` query, so it
 * also reacts after the first render: a 401 anywhere invalidates `me` (see `createQueryClient`),
 * the refetch says "nobody", and this sends the user to the login page — no loader to re-run.
 *
 * A user who is signed in but not allowed sees the "no access" page at the URL they asked for:
 * once they are let in, a reload is all it takes.
 */
export function RequireAuth() {
  const me = useMeQuery();
  const location = useLocation();

  // Cached data wins over a failed background refetch: a blip shouldn't sign anyone out.
  if (me.data) {
    const { user } = me.data;
    if (!user) {
      const here = `${location.pathname}${location.search}${location.hash}`;
      return <Navigate to={getLoginPath(here)} replace />;
    }
    return user.allowed ? <Outlet /> : <NotAllowedPage user={user} />;
  }

  if (me.isError) {
    return (
      <section
        role="alert"
        className="mx-auto flex max-w-md flex-col items-center gap-4 text-center"
      >
        <p className="text-fg-muted">{t('auth.checkFailed')}</p>
        <Button onClick={() => void me.refetch()}>{t('error.tryAgain')}</Button>
      </section>
    );
  }

  return (
    <p role="status" className="text-center text-fg-subtle">
      {t('common.loading')}
    </p>
  );
}
