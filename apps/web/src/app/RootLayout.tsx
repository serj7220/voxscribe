import { Link, Outlet } from 'react-router';

import { ApiStatus } from '../components/ApiStatus';
import { UserMenu } from '../features/auth/UserMenu';

export function RootLayout() {
  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-4 px-4 py-3">
          <Link to="/" className="text-lg font-semibold tracking-tight">
            VoxScribe
          </Link>
          <div className="flex flex-wrap items-center gap-4">
            <ApiStatus />
            <UserMenu />
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-12">
        <Outlet />
      </main>
    </div>
  );
}
