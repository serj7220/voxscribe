import { Link, Outlet } from 'react-router';

export function RootLayout() {
  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-4xl items-center px-4 py-3">
          <Link to="/" className="text-lg font-semibold tracking-tight">
            VoxScribe
          </Link>
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-4xl flex-1 items-center justify-center px-4 py-12">
        <Outlet />
      </main>
    </div>
  );
}
