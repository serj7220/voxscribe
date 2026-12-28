import { useMeQuery } from '../../api/auth';
import { describeQuota } from './quota';
import { SignOutButton } from './SignOutButton';

/**
 * The header's account area: who is signed in, today's minutes, sign-out. Nothing when signed
 * out. (The admin page is in the header's navigation.)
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
          className="flex size-8 items-center justify-center rounded-full bg-muted text-sm font-medium text-fg"
        >
          {user.name.charAt(0).toUpperCase()}
        </span>
      )}
      <div className="flex flex-col text-sm leading-tight">
        <span className="font-medium" title={user.email}>
          {user.name}
        </span>
        {quotaLine !== undefined && <span className="text-fg-muted">{quotaLine}</span>}
      </div>
      {/* On a phone the account has a row of its own: sign-out goes to its end. */}
      <div className="ml-auto flex items-center gap-2 sm:ml-0">
        <SignOutButton />
      </div>
    </div>
  );
}
