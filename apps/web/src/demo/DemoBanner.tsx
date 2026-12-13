import { Link } from 'react-router';

import { useMeQuery } from '../api/auth';
import { Alert } from '../components/ui/Alert';
import { t } from '../i18n/t';

const linkClass = 'font-medium text-accent-fg underline underline-offset-4';

/**
 * Says it's a demo, and where to go to process one's own file: Transcribe for users with
 * access, the request form for a signed-in user without it (the Transcribe route shows it),
 * sign-in for everyone else.
 */
export function DemoBanner() {
  const user = useMeQuery().data?.user;

  let text = t('demo.banner');
  let link = { to: '/login', label: t('demo.signIn') };
  if (user?.allowed) {
    text = t('demo.bannerSignedIn');
    link = { to: '/transcribe', label: t('demo.transcribe') };
  } else if (user) {
    text = t('demo.bannerNoAccess');
    link = { to: '/transcribe', label: t('demo.requestAccess') };
  }

  return (
    <Alert tone="info" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <p>{text}</p>
      <Link to={link.to} className={linkClass}>
        {link.label}
      </Link>
    </Alert>
  );
}
