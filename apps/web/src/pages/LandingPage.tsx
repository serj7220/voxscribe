import {
  MAX_CLIENT_VIDEO_BYTES,
  MAX_MEDIA_DURATION_SEC,
  SUPPORTED_LANGUAGES,
} from '@voxscribe/shared';
import { Link } from 'react-router';

import { useMaxDurationSec } from '../api/config';
import { buttonClass } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { legalLinkClass } from '../features/legal/legal';
import { tRich } from '../i18n/rich';
import { t } from '../i18n/t';

const STEPS = [
  { title: 'landing.step1.title', text: 'landing.step1.text' },
  { title: 'landing.step2.title', text: 'landing.step2.text' },
  { title: 'landing.step3.title', text: 'landing.step3.text' },
] as const;

/**
 * What VoxScribe does, for a visitor who isn't signed in — readable in ten seconds, with the
 * demo one click away. The limits come from the same constants (and the server's `/api/config`)
 * the upload checks use, so the page can't promise more than the app does.
 */
export function LandingPage() {
  const minutes = Math.floor((useMaxDurationSec() ?? MAX_MEDIA_DURATION_SEC) / 60);
  const megabytes = Math.floor(MAX_CLIENT_VIDEO_BYTES / (1024 * 1024));
  const languages = SUPPORTED_LANGUAGES.map(({ name }) => name).join(', ');

  return (
    <div className="flex flex-col gap-14">
      <section className="flex flex-col items-center gap-6 text-center">
        <h1 className="max-w-3xl text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
          {t('landing.title')}
        </h1>
        <p className="max-w-2xl text-lg text-fg-muted">{t('landing.lead')}</p>
        <div className="flex flex-wrap justify-center gap-3">
          <Link
            to="/demo"
            className={buttonClass({ variant: 'primary', className: 'px-5 py-2.5' })}
          >
            {t('landing.seeDemo')}
          </Link>
          <Link to="/login" className={buttonClass({ className: 'px-5 py-2.5' })}>
            {t('landing.signIn')}
          </Link>
        </div>
        <p className="text-sm text-fg-subtle">{t('landing.access')}</p>
      </section>

      <section aria-labelledby="how-it-works" className="flex flex-col gap-5">
        <h2 id="how-it-works" className="text-2xl font-semibold tracking-tight">
          {t('landing.howItWorks')}
        </h2>
        <ol className="grid gap-4 sm:grid-cols-3">
          {STEPS.map((step, index) => (
            <Card as="li" key={step.title} className="flex flex-col gap-2">
              <span
                aria-hidden="true"
                className="flex size-8 items-center justify-center rounded-full bg-accent-subtle text-sm font-semibold text-accent-fg"
              >
                {index + 1}
              </span>
              <h3 className="font-semibold">{t(step.title)}</h3>
              <p className="text-sm text-fg-muted">{t(step.text, { minutes, megabytes })}</p>
            </Card>
          ))}
        </ol>
      </section>

      <section aria-labelledby="languages" className="flex flex-col gap-3">
        <h2 id="languages" className="text-2xl font-semibold tracking-tight">
          {t('landing.languages')}
        </h2>
        <p className="text-fg-muted">{t('landing.languagesText', { languages })}</p>
        <p className="text-fg-muted">{t('landing.privacy')}</p>
        <p className="text-fg-muted">
          {tRich('landing.legal', {
            privacy: (
              <Link to="/privacy" className={legalLinkClass}>
                {t('legal.privacy.title')}
              </Link>
            ),
            terms: (
              <Link to="/terms" className={legalLinkClass}>
                {t('legal.terms.title')}
              </Link>
            ),
          })}
        </p>
      </section>
    </div>
  );
}
