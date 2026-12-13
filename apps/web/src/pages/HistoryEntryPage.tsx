import { Link, useNavigate, useParams } from 'react-router';

import { Alert } from '../components/ui/Alert';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { useDeleteHistoryEntry, useHistoryQuery } from '../features/history/useHistory';
import { describeResult } from '../features/transcribe/describe-result';
import { ResultView } from '../features/transcribe/ResultView';
import { t } from '../i18n/t';
import { formatDateTime } from '../lib/format';

const backLinkClass = 'self-start text-sm text-fg-muted underline-offset-4 hover:underline';

/** One saved result, shown like a fresh one — read from this browser, nothing from the server. */
export function HistoryEntryPage() {
  const { id } = useParams<{ id: string }>();
  const history = useHistoryQuery();
  const deleteEntry = useDeleteHistoryEntry();
  const navigate = useNavigate();
  const entry = history.data?.find((saved) => saved.id === id);

  const back = (
    <Link to="/history" className={backLinkClass}>
      ← {t('history.back')}
    </Link>
  );

  if (history.isError) {
    return (
      <div className="flex flex-col gap-6">
        {back}
        <Alert tone="warning">{t('history.unavailable')}</Alert>
      </div>
    );
  }
  if (!history.isSuccess) {
    return (
      <p role="status" className="text-center text-fg-subtle">
        {t('common.loading')}
      </p>
    );
  }
  if (!entry) {
    return (
      <div className="flex flex-col gap-6">
        {back}
        <p className="text-fg-muted">{t('history.notFound')}</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {back}
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-3">
          <Badge tone="accent" className="self-start">
            {describeResult(entry.result)}
          </Badge>
          <h1 className="text-3xl font-semibold tracking-tight">{formatDateTime(entry.savedAt)}</h1>
        </div>
        <Button
          variant="danger"
          size="sm"
          onClick={() => {
            deleteEntry.mutate(entry.id, {
              onSuccess: () => {
                void navigate('/history');
              },
            });
          }}
        >
          {t('history.delete')}
        </Button>
      </header>
      <p className="text-sm text-fg-subtle">{t('history.localNote')}</p>
      {/* No job id: the job is gone from the server by now, so no "Summarize" — a summary made
          earlier is kept with the entry. */}
      <ResultView
        result={entry.result}
        summary={entry.summary}
        finishedAt={entry.savedAt}
        focusOnShow={false}
      />
    </div>
  );
}
