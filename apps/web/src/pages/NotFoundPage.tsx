import { Link } from 'react-router';

import { t } from '../i18n/t';

export function NotFoundPage() {
  return (
    <section className="flex flex-col items-center gap-4 text-center">
      <h1 className="text-3xl font-semibold tracking-tight">{t('notFound.title')}</h1>
      <p className="text-fg-muted">{t('notFound.text')}</p>
      <Link to="/" className="font-medium text-accent-fg underline-offset-4 hover:underline">
        {t('notFound.home')}
      </Link>
    </section>
  );
}
