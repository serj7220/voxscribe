import type { AdminSummary } from '@voxscribe/shared';

import { useAdminSummaryQuery } from '../../api/admin';
import { Alert } from '../../components/ui/Alert';
import { Card } from '../../components/ui/Card';
import { t } from '../../i18n/t';
import { formatMinutes, formatUsd, getAdminErrorMessage } from './format';

/** The numbers of a period, without its day or month. */
type Totals = Omit<AdminSummary['today'], 'day'>;

function TotalsCards({ totals }: { totals: Totals }) {
  const items = [
    [t('admin.usage.jobs'), totals.jobs.toLocaleString('en-US')],
    [t('admin.usage.minutes'), formatMinutes(totals.minutes)],
    [t('admin.usage.cost'), formatUsd(totals.costUsd)],
  ] as const;
  return (
    <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      {items.map(([label, value]) => (
        <Card key={label} className="p-4">
          <dt className="text-sm text-fg-subtle">{label}</dt>
          <dd className="text-2xl font-semibold tabular-nums">{value}</dd>
        </Card>
      ))}
    </dl>
  );
}

function GlobalCap({ cap }: { cap: AdminSummary['globalCap'] }) {
  const percent = cap.limitMin === 0 ? 100 : Math.min(100, (cap.usedMin / cap.limitMin) * 100);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex justify-between text-sm">
        <span id="global-cap-label" className="font-medium text-fg-muted">
          {t('admin.usage.globalCap')}
        </span>
        <span className="tabular-nums text-fg-muted">
          {t('admin.usage.usedOf', {
            used: formatMinutes(cap.usedMin),
            limit: formatMinutes(cap.limitMin),
          })}
        </span>
      </div>
      <div
        role="progressbar"
        aria-labelledby="global-cap-label"
        aria-valuemin={0}
        aria-valuemax={cap.limitMin}
        aria-valuenow={cap.usedMin}
        className="h-2 overflow-hidden rounded-full bg-muted"
      >
        <div
          className={`h-full ${percent >= 90 ? 'bg-danger' : 'bg-accent'}`}
          style={{ width: `${String(percent)}%` }}
        />
      </div>
      <p className="text-xs text-fg-subtle">{t('admin.usage.globalCapNote')}</p>
    </div>
  );
}

/** "Today" and "This month" with the global cap and the notes that keep the numbers honest. */
export function UsageSummary() {
  const summary = useAdminSummaryQuery();

  if (summary.isError) {
    return (
      <p role="alert" className="text-sm text-danger-fg">
        {getAdminErrorMessage(summary.error)}
      </p>
    );
  }
  if (!summary.data) {
    return (
      <p role="status" className="text-fg-subtle">
        {t('admin.usage.loading')}
      </p>
    );
  }

  const { today, month, globalCap, pricesAsOf, audit } = summary.data;
  const unpriced = month.unpricedRecords > 0;
  return (
    <>
      <section aria-labelledby="admin-today" className="flex flex-col gap-4">
        <h2 id="admin-today" className="text-xl font-semibold">
          {t('admin.usage.today')}{' '}
          <span className="text-base font-normal text-fg-subtle">
            {t('admin.usage.todayDay', { day: today.day })}
          </span>
        </h2>
        <TotalsCards totals={today} />
        <GlobalCap cap={globalCap} />
      </section>

      <section aria-labelledby="admin-month" className="flex flex-col gap-4">
        <h2 id="admin-month" className="text-xl font-semibold">
          {t('admin.usage.month')}{' '}
          <span className="text-base font-normal text-fg-subtle">
            {t('admin.usage.monthKey', { month: month.month })}
          </span>
        </h2>
        <TotalsCards totals={month} />
        <p className="text-xs text-fg-subtle">
          {t('admin.usage.pricesNote', { date: pricesAsOf })}
          {unpriced && ` ${t('admin.usage.unpriced', { count: month.unpricedRecords })}`}
        </p>
      </section>

      {(audit.writeFailures > 0 || audit.malformedLines > 0) && (
        <Alert tone="warning">
          {t('admin.usage.auditProblems', {
            writeFailures: audit.writeFailures,
            malformedLines: audit.malformedLines,
          })}
        </Alert>
      )}
    </>
  );
}
