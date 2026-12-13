import { Link } from 'react-router';

import { Badge } from '../components/ui/Badge';
import { Card } from '../components/ui/Card';
import { DemoBanner } from '../demo/DemoBanner';
import { DEMO_EXAMPLES } from '../demo/examples';
import { describeResult } from '../features/transcribe/describe-result';
import { t } from '../i18n/t';
import { formatDuration } from '../lib/format';

/** The demo examples — no sign-in, no API call: the results are static files in the bundle. */
export function DemoListPage() {
  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">{t('demo.title')}</h1>
        <p className="text-fg-muted">{t('demo.lead')}</p>
      </header>
      <DemoBanner />
      <ul aria-label={t('demo.listLabel')} className="grid gap-4 sm:grid-cols-2">
        {DEMO_EXAMPLES.map((example) => (
          <Card as="li" key={example.id} className="flex flex-col gap-3">
            <Badge tone="accent" className="self-start">
              {describeResult(example.result)}
            </Badge>
            <h2 className="text-lg font-semibold">
              {/* The whole title is the link; the card's other text describes it. */}
              <Link
                to={`/demo/${example.id}`}
                className="text-accent-fg underline-offset-4 hover:underline"
              >
                {example.title}
              </Link>
            </h2>
            <p className="text-sm text-fg-muted">{example.description}</p>
            <p className="mt-auto text-xs text-fg-subtle">
              {formatDuration(example.durationSec)} · {example.recording.licence}
            </p>
          </Card>
        ))}
      </ul>
    </div>
  );
}
