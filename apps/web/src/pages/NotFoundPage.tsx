import { Link } from 'react-router';

export function NotFoundPage() {
  return (
    <section className="flex flex-col items-center gap-4 text-center">
      <h1 className="text-3xl font-semibold tracking-tight">Page not found</h1>
      <p className="text-fg-muted">The page you are looking for doesn&apos;t exist.</p>
      <Link to="/" className="font-medium text-accent-fg underline-offset-4 hover:underline">
        Back to home
      </Link>
    </section>
  );
}
