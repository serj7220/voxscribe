import { Link } from 'react-router';

import { CONTACT_EMAIL, legalLinkClass } from '../features/legal/legal';
import { LegalPage, LegalSection } from '../features/legal/LegalPage';
import { tRich } from '../i18n/rich';
import { t } from '../i18n/t';

/** Short terms of a personal demo project: no guarantees, fair use, only your own content. */
export function TermsPage() {
  return (
    <LegalPage title={t('legal.terms.title')}>
      <p>{t('terms.intro')}</p>

      <LegalSection title={t('terms.service.title')}>
        <p>{t('terms.service.text')}</p>
      </LegalSection>

      <LegalSection title={t('terms.content.title')}>
        <p>{t('terms.content.text')}</p>
      </LegalSection>

      <LegalSection title={t('terms.fairUse.title')}>
        <p>{t('terms.fairUse.text')}</p>
      </LegalSection>

      <LegalSection title={t('terms.results.title')}>
        <p>{t('terms.results.text')}</p>
      </LegalSection>

      <LegalSection title={t('terms.privacy.title')}>
        <p>
          {tRich('terms.privacy.text', {
            privacy: (
              <Link to="/privacy" className={legalLinkClass}>
                {t('legal.privacy.title')}
              </Link>
            ),
          })}
        </p>
      </LegalSection>

      <LegalSection title={t('terms.contact.title')}>
        <p>
          {tRich('terms.contact.text', {
            email: (
              <a href={`mailto:${CONTACT_EMAIL}`} className={legalLinkClass}>
                {CONTACT_EMAIL}
              </a>
            ),
          })}
        </p>
      </LegalSection>
    </LegalPage>
  );
}
