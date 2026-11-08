import { useNavigate } from 'react-router';

import { useLogoutMutation } from '../../api/auth';
import { leaveApp } from './leave-app';

export interface SignOutButtonProps {
  label?: string;
  className?: string;
}

/**
 * Signs out of VoxScribe and of the IdP: the server ends our session and answers where to go —
 * the IdP's logout page, which ends its session and comes back to `/login`, or `/login` itself
 * (dev login). Without the IdP step the next "Sign in" would reuse the IdP session silently,
 * and "Sign in with another account" couldn't work.
 */
export function SignOutButton({ label = 'Sign out', className }: SignOutButtonProps) {
  const logout = useLogoutMutation();
  const navigate = useNavigate();

  return (
    <>
      <button
        type="button"
        // Stays disabled after success: the page is about to be left.
        disabled={logout.isPending || logout.isSuccess}
        onClick={() => {
          logout.mutate(undefined, {
            onSuccess: ({ redirectTo }) => {
              // Our own path: a router navigation, no reload. Anything else is the IdP.
              if (redirectTo.startsWith('/')) {
                void navigate(redirectTo, { replace: true });
              } else {
                leaveApp(redirectTo);
              }
            },
          });
        }}
        className={
          className ??
          'rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60'
        }
      >
        {label}
      </button>
      {logout.isError && (
        <span role="alert" className="text-sm text-red-600">
          Could not sign out. Please try again.
        </span>
      )}
    </>
  );
}
