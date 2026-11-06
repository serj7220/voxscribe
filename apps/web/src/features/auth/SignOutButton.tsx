import { useNavigate } from 'react-router';

import { useLogoutMutation } from '../../api/auth';

export interface SignOutButtonProps {
  label?: string;
  className?: string;
}

/** Signs out and goes to the login page (without a `returnTo`: leaving was the point). */
export function SignOutButton({ label = 'Sign out', className }: SignOutButtonProps) {
  const logout = useLogoutMutation();
  const navigate = useNavigate();

  return (
    <>
      <button
        type="button"
        disabled={logout.isPending}
        onClick={() => {
          logout.mutate(undefined, {
            onSuccess: () => void navigate('/login', { replace: true }),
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
