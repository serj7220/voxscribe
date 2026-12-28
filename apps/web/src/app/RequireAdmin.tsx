import { lazy, Suspense } from 'react';

import { useMeQuery } from '../api/auth';
import { t } from '../i18n/t';
import { NotFoundPage } from '../pages/NotFoundPage';

/**
 * Its own chunk, fetched only once the guard has seen an admin: everyone else never downloads
 * the admin page. (A route-level `lazy` would load it while matching the URL, for anyone.)
 */
const AdminPage = lazy(() =>
  import('../pages/AdminPage').then(({ AdminPage }) => ({ default: AdminPage })),
);

/**
 * Inside `RequireAuth`, so the user is signed in and allowed. Anyone but an admin gets the
 * ordinary "Page not found": the admin area isn't advertised. If the server stops treating the
 * user as an admin, its 403 refreshes `me` (see `createQueryClient`) and this page goes away.
 */
export function RequireAdmin() {
  const { data } = useMeQuery();
  if (data?.user?.role !== 'admin') {
    return <NotFoundPage />;
  }
  return (
    <Suspense
      fallback={
        <p role="status" className="text-center text-fg-subtle">
          {t('common.loading')}
        </p>
      }
    >
      <AdminPage />
    </Suspense>
  );
}
