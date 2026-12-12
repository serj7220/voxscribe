import { Outlet } from 'react-router';

import { SiteFooter } from '../components/layout/SiteFooter';
import { SiteHeader } from '../components/layout/SiteHeader';

/** The shell of every page: header, the page itself, footer. */
export function RootLayout() {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main id="main" className="mx-auto w-full max-w-4xl flex-1 px-4 py-12">
        <Outlet />
      </main>
      <SiteFooter />
    </div>
  );
}
