import { Link, useParams } from 'react-router';

import { Badge } from '../components/ui/Badge';
import { DemoBanner } from '../demo/DemoBanner';
import { findDemoExample } from '../demo/examples';
import { describeResult } from '../features/transcribe/describe-result';
import { ResultView } from '../features/transcribe/ResultView';
import { t } from '../i18n/t';
import { formatDuration } from '../lib/format';
import { NotFoundPage } from './NotFoundPage';

/** One demo: where the recording comes from, then the result exactly as the app shows one. */
export function DemoPage() {
  const example = findDemoExample(useParams<{ id: string }>().id);
  if (!example) {
    return <NotFoundPage />;
  }
  const { recording } = example;

  return (
    <div className="flex flex-col gap-6">
      <Link
        to="/demo"
        className="self-start text-sm text-fg-muted underline-offset-4 hover:underline"
      >
        ← {t('demo.all')}
      </Link>
      <header className="flex flex-col gap-3">
        <Badge tone="accent" className="self-start">
          {describeResult(example.result)}
        </Badge>
        <h1 className="text-3xl font-semibold tracking-tight">{example.title}</h1>
        <p className="text-fg-muted">{example.description}</p>
        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
          <dt className="font-medium text-fg-muted">{t('demo.recording')}</dt>
          <dd>
            <a href={recording.url} className="text-accent-fg underline underline-offset-4">
              {recording.name}
            </a>
          </dd>
          <dt className="font-medium text-fg-muted">{t('demo.licence')}</dt>
          <dd>{recording.licence}</dd>
          <dt className="font-medium text-fg-muted">{t('demo.duration')}</dt>
          <dd className="tabular-nums">{formatDuration(example.durationSec)}</dd>
        </dl>
      </header>
      <DemoBanner />
      {/* No job behind it: no "Summarize", and the page opens at the top, not at the result. */}
      <ResultView result={example.result} focusOnShow={false} />
    </div>
  );
}
