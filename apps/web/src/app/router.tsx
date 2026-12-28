import { type ComponentType, lazy, Suspense } from 'react';
import { createBrowserRouter, type RouteObject } from 'react-router';

import { t } from '../i18n/t';
import { LoginPage } from '../pages/LoginPage';
import { NotFoundPage } from '../pages/NotFoundPage';
import { PrivacyPage } from '../pages/PrivacyPage';
import { TermsPage } from '../pages/TermsPage';
import { TranscribePage } from '../pages/TranscribePage';
import { HomeRoute } from './HomeRoute';
import { RequireAdmin } from './RequireAdmin';
import { RequireAuth } from './RequireAuth';
import { RootLayout } from './RootLayout';

/**
 * A page in its own chunk, fetched when it is first shown — the demo pages carry the demo
 * texts, which nobody else needs; the history pages are for signed-in users only. `React.lazy` rather than a route `lazy`: that one would make
 * the router wait for the chunk before the first render (and want a `HydrateFallback`).
 */
function lazyPage(load: () => Promise<ComponentType>): ComponentType {
  const Page = lazy(async () => ({ default: await load() }));
  return function LazyPage() {
    return (
      <Suspense
        fallback={
          <p role="status" className="text-center text-fg-subtle">
            {t('common.loading')}
          </p>
        }
      >
        <Page />
      </Suspense>
    );
  };
}

const DemoListPage = lazyPage(async () => (await import('../pages/DemoListPage')).DemoListPage);
const DemoPage = lazyPage(async () => (await import('../pages/DemoPage')).DemoPage);
const HistoryPage = lazyPage(async () => (await import('../pages/HistoryPage')).HistoryPage);
const HistoryEntryPage = lazyPage(
  async () => (await import('../pages/HistoryEntryPage')).HistoryEntryPage,
);

/** Exported for tests, which mount the same tree in a memory router. */
export const routes: RouteObject[] = [
  {
    Component: RootLayout,
    children: [
      // Public: the landing page (signed-in users go on to the app), sign-in, the demo and the
      // legal pages (the IdP's branding links to them).
      { index: true, Component: HomeRoute },
      { path: 'login', Component: LoginPage },
      { path: 'demo', Component: DemoListPage },
      { path: 'demo/:id', Component: DemoPage },
      { path: 'privacy', Component: PrivacyPage },
      { path: 'terms', Component: TermsPage },
      {
        // Everything inside needs a signed-in, allowed user.
        Component: RequireAuth,
        children: [
          { path: 'transcribe', Component: TranscribePage },
          // The history is per account, though it lives in the browser.
          { path: 'history', Component: HistoryPage },
          { path: 'history/:id', Component: HistoryEntryPage },
          { path: 'admin', Component: RequireAdmin },
        ],
      },
      { path: '*', Component: NotFoundPage },
    ],
  },
];

export const router = createBrowserRouter(routes);
