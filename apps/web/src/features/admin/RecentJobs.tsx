import { AccessEmailInputSchema, type JobAuditRecord } from '@voxscribe/shared';
import { useId, useState } from 'react';

import { type AdminJobsFilters, useAdminJobsQuery } from '../../api/admin';
import { Button } from '../../components/ui/Button';
import { fieldClass, labelClass } from '../../components/ui/field';
import { t } from '../../i18n/t';
import { formatDateTime, formatDuration } from '../../lib/format';
import { formatMinutes, formatUsd, getAdminErrorMessage } from './format';
import { tdClass, thClass } from './table';

const STATUSES = ['completed', 'failed', 'cancelled'] as const;

const COLUMNS = [
  'admin.jobs.col.time',
  'admin.jobs.col.email',
  'admin.jobs.col.mode',
  'admin.jobs.col.languages',
  'admin.jobs.col.duration',
  'admin.jobs.col.billed',
  'admin.jobs.col.models',
  'admin.jobs.col.tokens',
  'admin.jobs.col.cost',
  'admin.jobs.col.status',
] as const;

function JobRow({ job }: { job: JobAuditRecord }) {
  return (
    <tr>
      <td className={tdClass}>{formatDateTime(job.ts)}</td>
      <td className={tdClass}>{job.email}</td>
      <td className={tdClass}>{job.mode}</td>
      <td className={tdClass}>
        {job.sourceLang}
        {job.targetLang !== undefined && ` → ${job.targetLang}`}
      </td>
      <td className={tdClass}>
        {job.durationSec === null ? '—' : formatDuration(job.durationSec)}
      </td>
      <td className={tdClass}>{formatMinutes(job.billedMin)}</td>
      <td className={tdClass}>
        {job.models.transcription}
        {job.models.llm !== undefined && `, ${job.models.llm}`}
      </td>
      <td className={tdClass}>
        {job.tokens ? `${String(job.tokens.in)} / ${String(job.tokens.out)}` : '—'}
      </td>
      <td className={tdClass}>{formatUsd(job.costUsd)}</td>
      <td className={tdClass}>
        <span
          className={
            job.status === 'completed'
              ? 'text-success-fg'
              : job.status === 'failed'
                ? 'text-danger-fg'
                : 'text-fg-muted'
          }
        >
          {job.status}
        </span>
        {job.errorCode !== undefined && (
          <span className="ml-1 font-mono text-xs text-fg-subtle">{job.errorCode}</span>
        )}
      </td>
    </tr>
  );
}

/**
 * The newest job records with filters by status (applied at once) and email (applied on
 * "Filter", not on every keystroke), a page at a time.
 */
export function RecentJobs() {
  const statusId = useId();
  const emailId = useId();
  const [filters, setFilters] = useState<AdminJobsFilters>({});
  const [emailText, setEmailText] = useState('');
  const [emailError, setEmailError] = useState<string>();
  const jobs = useAdminJobsQuery(filters);
  const rows = jobs.data?.pages.flatMap((page) => page.jobs) ?? [];

  const applyEmail = () => {
    if (emailText.trim() === '') {
      setEmailError(undefined);
      setFilters(({ email: _, ...rest }) => rest);
      return;
    }
    const parsed = AccessEmailInputSchema.safeParse(emailText);
    if (!parsed.success) {
      setEmailError(t('admin.jobs.emailInvalid'));
      return;
    }
    setEmailError(undefined);
    setFilters((current) => ({ ...current, email: parsed.data }));
  };

  return (
    <section aria-labelledby="admin-jobs" className="flex flex-col gap-4">
      <h2 id="admin-jobs" className="text-xl font-semibold">
        {t('admin.jobs.title')}
      </h2>

      <form
        noValidate
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          applyEmail();
        }}
      >
        <div className="flex flex-col gap-1">
          <label htmlFor={statusId} className={labelClass}>
            {t('admin.jobs.status')}
          </label>
          <select
            id={statusId}
            className={fieldClass}
            value={filters.status ?? ''}
            onChange={(event) => {
              const status = STATUSES.find((value) => value === event.target.value);
              setFilters(({ status: _, ...rest }) => (status ? { ...rest, status } : rest));
            }}
          >
            <option value="">{t('admin.jobs.allStatuses')}</option>
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {status}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={emailId} className={labelClass}>
            {t('admin.jobs.email')}
          </label>
          <input
            id={emailId}
            type="email"
            className={fieldClass}
            value={emailText}
            aria-invalid={emailError !== undefined}
            aria-describedby={emailError ? `${emailId}-error` : undefined}
            onChange={(event) => {
              setEmailText(event.target.value);
            }}
          />
        </div>
        <Button type="submit">{t('admin.jobs.filter')}</Button>
        {emailError && (
          <p id={`${emailId}-error`} className="w-full text-sm text-danger-fg">
            {emailError}
          </p>
        )}
      </form>

      {jobs.isError ? (
        <p role="alert" className="text-sm text-danger-fg">
          {getAdminErrorMessage(jobs.error)}
        </p>
      ) : !jobs.data ? (
        <p role="status" className="text-fg-subtle">
          {t('admin.jobs.loading')}
        </p>
      ) : rows.length === 0 ? (
        <p className="text-fg-subtle">{t('admin.jobs.empty')}</p>
      ) : (
        <>
          <div className="overflow-x-auto rounded-card border border-border bg-surface">
            <table className="w-full text-sm">
              <caption className="sr-only">{t('admin.jobs.caption')}</caption>
              <thead className="border-b border-border bg-subtle">
                <tr>
                  {COLUMNS.map((column) => (
                    <th key={column} scope="col" className={thClass}>
                      {t(column)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((job) => (
                  <JobRow key={job.jobId} job={job} />
                ))}
              </tbody>
            </table>
          </div>
          {jobs.hasNextPage && (
            <Button
              disabled={jobs.isFetchingNextPage}
              onClick={() => void jobs.fetchNextPage()}
              className="self-center"
            >
              {jobs.isFetchingNextPage ? t('common.loading') : t('admin.jobs.loadMore')}
            </Button>
          )}
        </>
      )}
    </section>
  );
}
