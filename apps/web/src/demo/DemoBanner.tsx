import { Link } from 'react-router';

import { useMeQuery } from '../api/auth';
import { Alert } from '../components/ui/Alert';
import { t } from '../i18n/t';

const linkClass = 'font-medium text-accent-fg underline underline-offset-4';

/** Says it's a demo, and where to go to process one's own file. */
export function DemoBanner() {
  const signedIn = useMeQuery().data?.user?.allowed === true;
  return (
    <Alert tone="info" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <p>{signedIn ? t('demo.bannerSignedIn') : t('demo.banner')}</p>
      {signedIn ? (
        <Link to="/transcribe" className={linkClass}>
          {t('demo.transcribe')}
        </Link>
      ) : (
        <Link to="/login" className={linkClass}>
          {t('demo.signIn')}
        </Link>
      )}
    </Alert>
  );
}
