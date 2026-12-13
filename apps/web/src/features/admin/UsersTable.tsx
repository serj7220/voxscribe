import { useAdminUsersQuery } from '../../api/admin';
import { formatDateTime } from '../../lib/format';
import { formatMinutes, formatUsd, getAdminErrorMessage } from './format';
import { tdClass, thClass } from './table';

/** This month's usage per email, most minutes first (the server's order). */
export function UsersTable() {
  const users = useAdminUsersQuery();

  return (
    <section aria-labelledby="admin-users" className="flex flex-col gap-4">
      <h2 id="admin-users" className="text-xl font-semibold">
        Users
      </h2>
      {users.isError ? (
        <p role="alert" className="text-sm text-danger-fg">
          {getAdminErrorMessage(users.error)}
        </p>
      ) : !users.data ? (
        <p role="status" className="text-fg-subtle">
          Loading users…
        </p>
      ) : users.data.users.length === 0 ? (
        <p className="text-fg-subtle">Nobody has used VoxScribe this month yet.</p>
      ) : (
        // Scrolls sideways on a phone instead of squeezing the columns.
        <div className="overflow-x-auto rounded-card border border-border bg-surface">
          <table className="w-full text-sm">
            <caption className="sr-only">Usage per user in {users.data.month}</caption>
            <thead className="border-b border-border bg-subtle">
              <tr>
                <th scope="col" className={thClass}>
                  Email
                </th>
                <th scope="col" className={thClass}>
                  Today
                </th>
                <th scope="col" className={thClass}>
                  This month
                </th>
                <th scope="col" className={thClass}>
                  Jobs (month)
                </th>
                <th scope="col" className={thClass}>
                  Cost (month)
                </th>
                <th scope="col" className={thClass}>
                  Last job
                </th>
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
