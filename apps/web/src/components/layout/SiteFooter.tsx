import { Link } from 'react-router';

import { t } from '../../i18n/t';
import { ApiStatus } from '../ApiStatus';

const linkClass = 'underline-offset-4 hover:text-fg hover:underline';

/** Read at render, not at import: tests can switch it with `vi.stubEnv`. */
function repoUrl(): string | undefined {
  const url = import.meta.env.VITE_REPO_URL?.trim();
  return url === '' ? undefined : url;
}

/** Legal pages, the source code (once public) and which build of the API is live. */
export function SiteFooter() {
  const source = repoUrl();

  return (
    <footer className="border-t border-border">
      <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-4 px-4 py-6 text-sm text-fg-muted">
        <nav aria-label={t('footer.label')}>
          <ul className="flex flex-wrap gap-x-5 gap-y-2">
            <li>
              <Link to="/privacy" className={linkClass}>
                {t('footer.privacy')}
              </Link>
            </li>
            <li>
              <Link to="/terms" className={linkClass}>
                {t('footer.terms')}
              </Link>
            </li>
            {source !== undefined && (
              <li>
                <a href={source} className={linkClass}>
                  {t('footer.source')}
                </a>
              </li>
            )}
          </ul>
        </nav>
        <ApiStatus />
      </div>
    </footer>
  );
}
