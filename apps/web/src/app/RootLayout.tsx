import { Outlet } from 'react-router';

import { SiteFooter } from '../components/layout/SiteFooter';
import { SiteHeader } from '../components/layout/SiteHeader';
import { t } from '../i18n/t';

/**
 * The shell of every page: header, the page itself, footer. The skip link is the first stop of
 * Tab, visible only while focused, and jumps past the header; `main` takes the focus for it.
 */
export function RootLayout() {
  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#main"
        className="sr-only rounded-control bg-surface px-4 py-2 font-medium text-fg shadow focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50"
      >
        {t('nav.skip')}
      </a>
      <SiteHeader />
      <main
        id="main"
        tabIndex={-1}
        className="mx-auto w-full max-w-4xl flex-1 px-4 py-12 outline-none"
      >
        <Outlet />
      </main>
      <SiteFooter />
    </div>
  );
}
