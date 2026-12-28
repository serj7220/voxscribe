import { Link } from 'react-router';

import { useConfigQuery } from '../api/config';
import { CONTACT_EMAIL, legalLinkClass } from '../features/legal/legal';
import { ExternalLink, LegalPage, LegalSection } from '../features/legal/LegalPage';
import { tRich } from '../i18n/rich';
import { t } from '../i18n/t';

/** Who else handles data, what for, and their own privacy policy. */
const PROCESSORS = [
  { text: 'privacy.processors.openai', href: 'https://openai.com/policies/privacy-policy/' },
  { text: 'privacy.processors.anthropic', href: 'https://www.anthropic.com/legal/privacy' },
  { text: 'privacy.processors.auth0', href: 'https://www.okta.com/legal/privacy-policy/' },
  { text: 'privacy.processors.google', href: 'https://policies.google.com/privacy' },
  { text: 'privacy.processors.resend', href: 'https://resend.com/legal/privacy-policy' },
  { text: 'privacy.processors.cloudflare', href: 'https://www.cloudflare.com/privacypolicy/' },
] as const;

/**
 * What VoxScribe does with data, in plain words. Public — the sign-in page and the IdP's
 * branding link here. The audit log's retention is the server's own setting (`GET /api/config`),
 * so the page can't drift from it.
 */
export function PrivacyPage() {
  const config = useConfigQuery();
  const retention = config.data
    ? t('privacy.audit.retention', { months: config.data.auditRetentionMonths })
    : t('privacy.audit.retentionUnknown');

  return (
    <LegalPage title={t('legal.privacy.title')}>
      <p>{t('privacy.intro')}</p>

      <LegalSection title={t('privacy.files.title')}>
        <p>{t('privacy.files.upload')}</p>
        <p>{t('privacy.files.results')}</p>
      </LegalSection>

      <LegalSection title={t('privacy.processors.title')}>
        <p>{t('privacy.processors.intro')}</p>
        <ul className="flex list-disc flex-col gap-2 pl-5">
          {PROCESSORS.map(({ text, href }) => (
            <li key={text}>
              {tRich(text, {
                policy: <ExternalLink href={href}>{t('privacy.processors.policy')}</ExternalLink>,
              })}
            </li>
          ))}
        </ul>
      </LegalSection>

      <LegalSection title={t('privacy.account.title')}>
        <p>{t('privacy.account.text')}</p>
      </LegalSection>

      <LegalSection title={t('privacy.audit.title')}>
        <p>{t('privacy.audit.text')}</p>
        <p>
          {retention} {t('privacy.audit.access')}
        </p>
      </LegalSection>

      <LegalSection title={t('privacy.logs.title')}>
        <p>{t('privacy.logs.text')}</p>
      </LegalSection>

      <LegalSection title={t('privacy.browser.title')}>
        <p>
          {tRich('privacy.browser.history', {
            history: (
              <Link to="/history" className={legalLinkClass}>
                {t('privacy.browser.historyLink')}
              </Link>
            ),
          })}
        </p>
        <p>{t('privacy.browser.cookies')}</p>
      </LegalSection>

      <LegalSection title={t('privacy.contact.title')}>
        <p>
          {tRich('privacy.contact.text', {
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
