import { AccessRequestsSection } from '../features/admin/AccessRequestsSection';
import { AccessSection } from '../features/admin/AccessSection';
import { RecentJobs } from '../features/admin/RecentJobs';
import { UsageSummary } from '../features/admin/UsageSummary';
import { UsersTable } from '../features/admin/UsersTable';
import { t } from '../i18n/t';

/**
 * Usage, costs and access — for admins only (`RequireAdmin`), loaded as its own chunk. Every
 * section reads its own query, so one failing request doesn't blank the whole page.
 */
export function AdminPage() {
  return (
    <div className="flex flex-col gap-10">
      <h1 className="text-3xl font-semibold tracking-tight">{t('admin.title')}</h1>
      {/* First: the one thing here that waits for an admin. */}
      <AccessRequestsSection />
      <UsageSummary />
      <UsersTable />
      <RecentJobs />
      <AccessSection />
    </div>
  );
}
