import { Link, NavLink, useLocation } from 'react-router';

import { useAccessRequestsQuery } from '../../api/admin';
import { useMeQuery } from '../../api/auth';
import { UserMenu } from '../../features/auth/UserMenu';
import { t } from '../../i18n/t';
import { ThemeToggle } from '../../theme/ThemeToggle';
import { LogoMark } from '../brand/LogoMark';
import { buttonClass } from '../ui/Button';
import { cx } from '../ui/cx';

const navLinkClass =
  'rounded-control px-3 py-1.5 text-sm font-medium text-fg-muted hover:bg-subtle hover:text-fg aria-[current=page]:bg-subtle aria-[current=page]:text-fg';

/** "Admin", with the number of access requests waiting — rendered for admins only. */
function AdminNavLink() {
  const count = useAccessRequestsQuery().data?.requests.length ?? 0;
  return (
    <NavLink
      to="/admin"
      // The number alone would be read as "Admin 2": the label says what it counts.
      aria-label={count > 0 ? t('nav.adminPending', { count }) : undefined}
      className={cx(navLinkClass, 'inline-flex items-center gap-1.5')}
    >
      {t('nav.admin')}
      {count > 0 && (
        <span className="rounded-full bg-accent px-1.5 text-xs leading-5 text-on-accent tabular-nums">
          {count}
        </span>
      )}
    </NavLink>
  );
}

/**
 * Logo, the sections (the app's only for users who may use them, the demo for everyone), the
 * theme and the account. Signed-out
 * visitors get "Sign in" instead of the account — except on the sign-in page itself.
 */
export function SiteHeader() {
  const me = useMeQuery();
  const { pathname } = useLocation();
  const user = me.data?.user;

  return (
    <header className="border-b border-border bg-surface">
      <div className="mx-auto flex max-w-4xl flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3">
        {/* Phones get rows — [logo … theme], [sections], [account] — through `order`; from `sm`
            on it is one row: logo, sections, theme, account. */}
        <Link
          to="/"
          className="order-1 flex items-center gap-2 text-lg font-semibold tracking-tight"
        >
          <LogoMark className="size-7" />
          {t('app.name')}
        </Link>

        <nav aria-label={t('nav.label')} className="order-3 w-full sm:order-2 sm:w-auto">
          <ul className="flex items-center gap-1">
            {user?.allowed && (
              <li>
                <NavLink to="/transcribe" className={navLinkClass}>
                  {t('nav.transcribe')}
                </NavLink>
              </li>
            )}
            {user?.allowed && (
              <li>
                <NavLink to="/history" className={navLinkClass}>
                  {t('nav.history')}
                </NavLink>
              </li>
            )}
            <li>
              <NavLink to="/demo" className={navLinkClass}>
                {t('nav.demo')}
              </NavLink>
            </li>
            {user?.allowed && user.role === 'admin' && (
              <li>
                <AdminNavLink />
              </li>
            )}
          </ul>
        </nav>

        <div className="order-2 ml-auto flex items-center gap-3 sm:order-3">
          <ThemeToggle />
          {/* Only once we know nobody is signed in: no "Sign in" flashing for a signed-in user.
              Short enough to stay in the first row on a phone. */}
          {!user && me.data && pathname !== '/login' && (
            <Link to="/login" className={buttonClass({ variant: 'primary', size: 'sm' })}>
              {t('nav.signIn')}
            </Link>
          )}
        </div>
        {user && (
          <div className="order-4 w-full border-t border-border pt-3 sm:w-auto sm:border-0 sm:pt-0">
            <UserMenu />
          </div>
        )}
      </div>
    </header>
  );
}
