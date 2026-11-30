import { Link } from 'react-router';

import { useMeQuery } from '../../api/auth';
import { describeQuota } from './quota';
import { SignOutButton } from './SignOutButton';

/**
 * The header's account area: who is signed in, today's minutes, the admin page (admins only),
 * sign-out. Nothing when signed out.
 */
export function UserMenu() {
  const { data } = useMeQuery();
  const user = data?.user;
  if (!user) {
    return null;
  }
  const quotaLine = data.quota && describeQuota(data.quota);

  return (
    <div className="flex items-center gap-3">
      {user.avatarUrl ? (
        // `no-referrer`: some providers' avatar hosts refuse requests with a foreign Referer.
        <img
          src={user.avatarUrl}
          alt=""
          referrerPolicy="no-referrer"
          className="size-8 rounded-full"
        />
      ) : (
        <span
          aria-hidden="true"
          className="flex size-8 items-center justify-center rounded-full bg-slate-200 text-sm font-medium text-slate-700"
        >
          {user.name.charAt(0).toUpperCase()}
        </span>
      )}
      <div className="flex flex-col text-sm leading-tight">
        <span className="font-medium" title={user.email}>
          {user.name}
        </span>
        {quotaLine !== undefined && <span className="text-slate-500">{quotaLine}</span>}
      </div>
      {user.role === 'admin' && (
        <Link
          to="/admin"
          className="text-sm font-medium text-indigo-600 underline-offset-4 hover:underline"
        >
          Admin
        </Link>
      )}
      <SignOutButton />
    </div>
  );
}
