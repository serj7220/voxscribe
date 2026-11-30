import { AccessEmailInputSchema, type JobAuditRecord } from '@voxscribe/shared';
import { useId, useState } from 'react';

import { type AdminJobsFilters, useAdminJobsQuery } from '../../api/admin';
import { formatDateTime, formatMinutes, formatUsd, getAdminErrorMessage } from './format';
import { tdClass, thClass } from './table';

const STATUSES = ['completed', 'failed', 'cancelled'] as const;

const controlClass = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';

/** `385.6` → `6:26`. */
function formatDuration(sec: number | null): string {
  if (sec === null) {
    return '—';
  }
  const total = Math.round(sec);
  return `${String(Math.floor(total / 60))}:${String(total % 60).padStart(2, '0')}`;
}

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
      <td className={tdClass}>{formatDuration(job.durationSec)}</td>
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
              ? 'text-emerald-700'
              : job.status === 'failed'
                ? 'text-red-700'
                : 'text-slate-600'
          }
        >
          {job.status}
        </span>
        {job.errorCode !== undefined && (
          <span className="ml-1 font-mono text-xs text-slate-500">{job.errorCode}</span>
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
      setEmailError('Enter a valid email address.');
      return;
    }
    setEmailError(undefined);
    setFilters((current) => ({ ...current, email: parsed.data }));
  };

  return (
    <section aria-labelledby="admin-jobs" className="flex flex-col gap-4">
      <h2 id="admin-jobs" className="text-xl font-semibold">
        Recent jobs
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
          <label htmlFor={statusId} className="text-sm font-medium text-slate-700">
            Status
          </label>
          <select
            id={statusId}
            className={controlClass}
            value={filters.status ?? ''}
            onChange={(event) => {
              const status = STATUSES.find((value) => value === event.target.value);
              setFilters(({ status: _, ...rest }) => (status ? { ...rest, status } : rest));
            }}
          >
            <option value="">All</option>
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {status}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={emailId} className="text-sm font-medium text-slate-700">
            Email
          </label>
          <input
            id={emailId}
            type="email"
            className={`${controlClass} aria-invalid:border-red-500`}
            value={emailText}
            aria-invalid={emailError !== undefined}
            aria-describedby={emailError ? `${emailId}-error` : undefined}
            onChange={(event) => {
              setEmailText(event.target.value);
            }}
          />
        </div>
        <button
          type="submit"
          className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          Filter
        </button>
        {emailError && (
          <p id={`${emailId}-error`} className="w-full text-sm text-red-600">
            {emailError}
          </p>
        )}
      </form>

      {jobs.isError ? (
        <p role="alert" className="text-sm text-red-600">
          {getAdminErrorMessage(jobs.error)}
        </p>
      ) : !jobs.data ? (
        <p role="status" className="text-slate-500">
          Loading jobs…
        </p>
      ) : rows.length === 0 ? (
        <p className="text-slate-500">No jobs match.</p>
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full text-sm">
              <caption className="sr-only">Recent jobs, newest first</caption>
              <thead className="border-b border-slate-200 bg-slate-50">
                <tr>
                  {[
                    'Time',
                    'Email',
                    'Mode',
                    'Languages',
                    'Duration',
                    'Billed',
                    'Models',
                    'Tokens in / out',
                    'Cost',
                    'Status',
                  ].map((name) => (
                    <th key={name} scope="col" className={thClass}>
                      {name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((job) => (
                  <JobRow key={job.jobId} job={job} />
                ))}
              </tbody>
            </table>
          </div>
          {jobs.hasNextPage && (
            <button
              type="button"
              disabled={jobs.isFetchingNextPage}
              onClick={() => void jobs.fetchNextPage()}
              className="self-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:text-slate-400"
            >
              {jobs.isFetchingNextPage ? 'Loading…' : 'Load more'}
            </button>
          )}
        </>
      )}
    </section>
  );
}
