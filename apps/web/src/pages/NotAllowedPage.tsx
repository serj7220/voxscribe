import type { User } from '@voxscribe/shared';

import { SignOutButton } from '../features/auth/SignOutButton';

export interface NotAllowedPageProps {
  user: User;
}

/**
 * Signed in, but not on the allowlist. The server still gave them a session, so the page can say
 * which account it is — the most common mistake is signing in with the wrong one.
 */
export function NotAllowedPage({ user }: NotAllowedPageProps) {
  return (
    <section className="mx-auto flex max-w-lg flex-col items-center gap-4 text-center">
      <h1 className="text-3xl font-semibold tracking-tight">No access yet</h1>
      <p className="text-slate-600">
        You are signed in as <strong className="font-medium text-slate-900">{user.email}</strong>,
        but this account doesn&apos;t have access to VoxScribe.
      </p>
      <p className="text-slate-600">
        To get access, ask the person who runs this VoxScribe to add this email to the allowlist.
        Used another account before? Sign out and sign in with that one.
      </p>
      <SignOutButton label="Sign in with another account" />
    </section>
  );
}
