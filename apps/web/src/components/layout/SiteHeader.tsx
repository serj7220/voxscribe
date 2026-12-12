import { Link, NavLink, useLocation } from 'react-router';

import { useMeQuery } from '../../api/auth';
import { UserMenu } from '../../features/auth/UserMenu';
import { t } from '../../i18n/t';
import { ThemeToggle } from '../../theme/ThemeToggle';
import { LogoMark } from '../brand/LogoMark';
import { buttonClass } from '../ui/Button';

const navLinkClass =
  'rounded-control px-3 py-1.5 text-sm font-medium text-fg-muted hover:bg-subtle hover:text-fg aria-[current=page]:bg-subtle aria-[current=page]:text-fg';

/**
 * Logo, the app's sections (for users who may use them), the theme and the account. Signed-out
 * visitors get "Sign in" instead of the account — except on the sign-in page itself.
 */
export function SiteHeader() {
  const me = useMeQuery();
  const { pathname } = useLocation();
  const user = me.data?.user;

  return (
    <header className="border-b border-border bg-surface">
      <div className="mx-auto flex max-w-4xl flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3">
        <Link to="/" className="flex items-center gap-2 text-lg font-semibold tracking-tight">
          <LogoMark className="size-7" />
          {t('app.name')}
        </Link>

        {user?.allowed && (
          <nav aria-label={t('nav.label')}>
            <ul className="flex items-center gap-1">
              <li>
                <NavLink to="/" end className={navLinkClass}>
                  {t('nav.transcribe')}
                </NavLink>
              </li>
              {user.role === 'admin' && (
                <li>
                  <NavLink to="/admin" className={navLinkClass}>
                    {t('nav.admin')}
                  </NavLink>
                </li>
              )}
            </ul>
          </nav>
        )}

        <div className="ml-auto flex flex-wrap items-center gap-3">
          <ThemeToggle />
          {user ? (
            <UserMenu />
          ) : (
            // Only once we know nobody is signed in: no "Sign in" flashing for a signed-in user.
            me.data &&
            pathname !== '/login' && (
              <Link to="/login" className={buttonClass({ variant: 'primary', size: 'sm' })}>
                {t('nav.signIn')}
              </Link>
            )
          )}
        </div>
      </div>
    </header>
  );
}
