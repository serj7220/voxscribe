import { useAdminUsersQuery } from '../../api/admin';
import { t } from '../../i18n/t';
import { formatDateTime } from '../../lib/format';
import { formatMinutes, formatUsd, getAdminErrorMessage } from './format';
import { tdClass, thClass } from './table';

const COLUMNS = [
  'admin.users.email',
  'admin.users.today',
  'admin.users.month',
  'admin.users.jobs',
  'admin.users.cost',
  'admin.users.lastJob',
] as const;

/** This month's usage per email, most minutes first (the server's order). */
export function UsersTable() {
  const users = useAdminUsersQuery();

  return (
    <section aria-labelledby="admin-users" className="flex flex-col gap-4">
      <h2 id="admin-users" className="text-xl font-semibold">
        {t('admin.users.title')}
      </h2>
      {users.isError ? (
        <p role="alert" className="text-sm text-danger-fg">
          {getAdminErrorMessage(users.error)}
        </p>
      ) : !users.data ? (
        <p role="status" className="text-fg-subtle">
          {t('admin.users.loading')}
        </p>
      ) : users.data.users.length === 0 ? (
        <p className="text-fg-subtle">{t('admin.users.empty')}</p>
      ) : (
        // Scrolls sideways on a phone instead of squeezing the columns.
        <div className="overflow-x-auto rounded-card border border-border bg-surface">
          <table className="w-full text-sm">
            <caption className="sr-only">
              {t('admin.users.caption', { month: users.data.month })}
            </caption>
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
              {users.data.users.map((user) => (
                <tr key={user.email}>
                  <th scope="row" className={`${tdClass} text-left font-medium`}>
                    {user.email}
                  </th>
                  <td className={tdClass}>{formatMinutes(user.minToday)}</td>
                  <td className={tdClass}>{formatMinutes(user.minMonth)}</td>
                  <td className={tdClass}>{user.jobsMonth}</td>
                  <td className={tdClass}>{formatUsd(user.costMonthUsd)}</td>
                  <td className={tdClass}>
                    {user.lastJobAt === null ? '—' : formatDateTime(user.lastJobAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
