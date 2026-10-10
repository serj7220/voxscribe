import { Link, Outlet } from 'react-router';

import { ApiStatus } from '../components/ApiStatus';

export function RootLayout() {
  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-4 px-4 py-3">
          <Link to="/" className="text-lg font-semibold tracking-tight">
            VoxScribe
          </Link>
          <ApiStatus />
        </div>
      </header>
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-12">
        <Outlet />
      </main>
    </div>
  );
}
