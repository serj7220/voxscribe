import type { AccessAuditRecord, AccessEntry, AccessList, User } from '@voxscribe/shared';

import type { AuditLog } from '../audit/audit-log';
import { type AccessControl, type AccessLists, resolveAccess } from '../auth/access';
import { HttpError } from '../lib/http-error';
import type { AccessStore } from './access-store';

/** The allowlist as the app sees it: the config plus the admin page. */
export interface AccessManager extends AccessControl {
  /** For `GET /api/admin/access`. */
  list(): AccessList;
  /** `created: false` — the email was already added; nothing changed. */
  allow(email: string, by: User): Promise<{ entry: AccessEntry; created: boolean }>;
  /** Idempotent: an email that isn't on the admin list is simply not there afterwards. */
  revoke(email: string, by: User): Promise<void>;
}

export interface AccessManagerOptions {
  /** From the env — read-only here. */
  lists: AccessLists;
  store: AccessStore;
  audit: AuditLog;
  now?: () => number;
}

const managedInConfig = () =>
  new HttpError(
    409,
    'ACCESS_MANAGED_IN_CONFIG',
    'This email is managed in the server configuration, not on the admin page.',
  );

/**
 * Effective allowlist = `ALLOWED_EMAILS` / `ALLOWED_EMAIL_DOMAINS` ∪ the emails added on the
 * admin page, evaluated on every request: an added email works on the user's next request, a
 * revoked one is refused on the next. **Admins come only from `ADMIN_EMAILS`** — nothing here can
 * make someone an admin, so a stolen admin session can't create another admin.
 *
 * Emails from the config can't be added or removed here (409): the config would win at the
 * next restart anyway. Every change is audited (an `access` record); a repeated add or a
 * removal of nothing changes nothing and records nothing.
 */
export function createAccessManager({
  lists,
  store,
  audit,
  now = Date.now,
}: AccessManagerOptions): AccessManager {
  const inConfig = (email: string) =>
    lists.allowedEmails.includes(email) || lists.adminEmails.includes(email);

  const record = (action: AccessAuditRecord['action'], email: string, by: User) => {
    audit.write({
      v: 1,
      ts: new Date(now()).toISOString(),
      type: 'access',
      action,
      email,
      byUserId: by.id,
    });
  };

  return {
    resolve: (email) =>
      resolveAccess(email, lists, (normalized) => store.get(normalized) !== undefined),

    list() {
      const fromConfig: AccessEntry[] = lists.allowedEmails.map((email) => ({
        email,
        source: 'env',
      }));
      const added: AccessEntry[] = store
        .list()
        // Added before it went into the config: the config entry is the one that counts.
        .filter(({ email }) => !lists.allowedEmails.includes(email))
        .map((entry) => ({ ...entry, source: 'admin' }));
      return {
        entries: [...fromConfig, ...added].sort((a, b) => a.email.localeCompare(b.email)),
        domains: [...lists.allowedEmailDomains],
        admins: [...lists.adminEmails],
      };
    },

    async allow(email, by) {
      if (inConfig(email)) {
        throw managedInConfig();
      }
      const { entry, created } = await store.add({
        email,
        addedAt: new Date(now()).toISOString(),
        addedBy: by.email,
      });
      if (created) {
        record('allow', email, by);
      }
      return { entry: { ...entry, source: 'admin' }, created };
    },

    async revoke(email, by) {
      if (inConfig(email)) {
        throw managedInConfig();
      }
      if (await store.remove(email)) {
        record('revoke', email, by);
      }
    },
  };
}
