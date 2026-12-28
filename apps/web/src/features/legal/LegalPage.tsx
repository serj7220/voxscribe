import type { ReactNode } from 'react';

import { t } from '../../i18n/t';
import { LEGAL_UPDATED_AT, legalLinkClass } from './legal';

/** A link to another site inside legal text. */
export function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} className={legalLinkClass} rel="noreferrer">
      {children}
    </a>
  );
}

export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
      {children}
    </section>
  );
}

/** The frame of `/privacy` and `/terms`: a narrow column of plain text with its date. */
export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  const updated = new Date(`${LEGAL_UPDATED_AT}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

  return (
    <article className="mx-auto flex max-w-2xl flex-col gap-8 leading-relaxed text-fg-muted">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight text-fg">{title}</h1>
        <p className="text-sm text-fg-subtle">{t('legal.updated', { date: updated })}</p>
      </header>
      {children}
    </article>
  );
}
