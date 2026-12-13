import { useRef, useState } from 'react';
import { Link } from 'react-router';

import { Alert } from '../components/ui/Alert';
import { Badge } from '../components/ui/Badge';
import { Button, buttonClass } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Dialog } from '../components/ui/Dialog';
import { HISTORY_LIMIT, type HistoryEntry } from '../features/history/history-store';
import {
  useClearHistory,
  useDeleteHistoryEntry,
  useHistoryQuery,
} from '../features/history/useHistory';
import { describeResult } from '../features/transcribe/describe-result';
import { t } from '../i18n/t';
import { formatDateTime, formatDuration } from '../lib/format';

const mainText = ({ result }: HistoryEntry) =>
  result.mode === 'transcript' ? result.transcript : result.output;

function EntryCard({ entry, onDelete }: { entry: HistoryEntry; onDelete: () => void }) {
  const date = formatDateTime(entry.savedAt);
  return (
    <Card as="li" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <Badge tone="accent">{describeResult(entry.result)}</Badge>
        <Button
          size="sm"
          variant="ghost"
          onClick={onDelete}
          aria-label={t('history.deleteLabel', { date })}
        >
          {t('history.delete')}
        </Button>
      </div>
      <h2 className="font-semibold">
        {/* The date is the link: it is what tells the entries apart. */}
        <Link
          to={`/history/${entry.id}`}
          className="text-accent-fg underline-offset-4 hover:underline"
        >
          {date}
        </Link>
      </h2>
      <p className="line-clamp-2 text-sm text-fg-muted">{mainText(entry)}</p>
      {entry.result.durationSec !== undefined && (
        <p className="text-xs text-fg-subtle tabular-nums">
          {t('history.length')}: {formatDuration(entry.result.durationSec)}
        </p>
      )}
    </Card>
  );
}

/** The results kept in this browser for the signed-in account (`features/history`). */
export function HistoryPage() {
  const history = useHistoryQuery();
  const deleteEntry = useDeleteHistoryEntry();
  const clearHistory = useClearHistory();
  const [confirmClear, setConfirmClear] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const headingRef = useRef<HTMLHeadingElement>(null);

  // The button that had the focus is gone after a delete: continue from the page heading.
  const afterChange = (message: string) => {
    setAnnouncement(message);
    headingRef.current?.focus();
  };

  const entries = history.data ?? [];

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3">
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="text-3xl font-semibold tracking-tight outline-none"
        >
          {t('history.title')}
        </h1>
        <p className="text-fg-muted">{t('history.lead', { limit: HISTORY_LIMIT })}</p>
        <Alert tone="info">{t('history.localNote')}</Alert>
      </header>

      {/* Always rendered: deletes and the clear are announced here. */}
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>

      {history.isPending && history.fetchStatus !== 'idle' && (
        <p role="status" className="text-fg-subtle">
          {t('common.loading')}
        </p>
      )}

      {history.isError && <Alert tone="warning">{t('history.unavailable')}</Alert>}

      {history.isSuccess && entries.length === 0 && (
        <Card className="flex flex-col items-start gap-3">
          <p className="text-fg-muted">{t('history.empty')}</p>
          <Link to="/transcribe" className={buttonClass({ variant: 'primary' })}>
            {t('history.goTranscribe')}
          </Link>
        </Card>
      )}

      {entries.length > 0 && (
        <>
          <ul aria-label={t('history.listLabel')} className="flex flex-col gap-4">
            {entries.map((entry) => (
              <EntryCard
                key={entry.id}
                entry={entry}
                onDelete={() => {
                  deleteEntry.mutate(entry.id, {
                    onSuccess: () => {
                      afterChange(t('history.deleted'));
                    },
                  });
                }}
              />
            ))}
          </ul>
          <Button
            variant="danger"
            className="self-start"
            onClick={() => {
              setConfirmClear(true);
            }}
          >
            {t('history.clear')}
          </Button>
        </>
      )}

      <Dialog
        open={confirmClear}
        onClose={() => {
          setConfirmClear(false);
        }}
        title={t('history.clearTitle')}
        description={t('history.clearText', { count: entries.length })}
        actions={
          <>
            <Button
              onClick={() => {
                setConfirmClear(false);
              }}
            >
              {t('history.cancel')}
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                setConfirmClear(false);
                clearHistory.mutate(undefined, {
                  onSuccess: () => {
                    afterChange(t('history.cleared'));
                  },
                });
              }}
            >
              {t('history.clearConfirm')}
            </Button>
          </>
        }
      />
    </div>
  );
}
