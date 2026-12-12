import { Navigate } from 'react-router';

import { useMeQuery } from '../api/auth';
import { t } from '../i18n/t';
import { LandingPage } from '../pages/LandingPage';

/**
 * `/`: the landing page for visitors; anyone signed in goes straight to the app (where a user
 * without access sees why). Waits for `me` rather than flashing the landing page at a user.
 * If `me` fails, the landing page is still the right answer: it needs nothing from the API.
 */
export function HomeRoute() {
  const me = useMeQuery();
  if (me.data?.user) {
    return <Navigate to="/transcribe" replace />;
  }
  if (me.isPending) {
    return (
      <p role="status" className="text-center text-fg-subtle">
        {t('common.loading')}
      </p>
    );
  }
  return <LandingPage />;
}
