import type { UserRole } from '@voxscribe/shared';

/** From `ALLOWED_EMAILS`, `ALLOWED_EMAIL_DOMAINS` and `ADMIN_EMAILS`, lowercased by the env schema. */
export interface AccessLists {
  allowedEmails: readonly string[];
  /** Exact domains: `example.com` doesn't cover `sub.example.com`. */
  allowedEmailDomains: readonly string[];
  adminEmails: readonly string[];
}

export interface Access {
  role: UserRole;
  allowed: boolean;
}

/** Who may use the app — asked on every request (`loadUser`) and at sign-in. */
export interface AccessControl {
  resolve(email: string): Access;
}

/**
 * Role and access for a verified email. Admins are always allowed; everyone else must be on the
 * email list or have an email at a listed domain — or be added on the admin page (`isAdded`).
 * Empty lists allow no one — a server that forgot to configure them stays closed rather than
 * open to the world.
 */
export function resolveAccess(
  email: string,
  lists: AccessLists,
  isAdded: (email: string) => boolean = () => false,
): Access {
  const normalized = email.trim().toLowerCase();
  if (lists.adminEmails.includes(normalized)) {
    return { role: 'admin', allowed: true };
  }
  const domain = normalized.slice(normalized.lastIndexOf('@') + 1);
  return {
    role: 'user',
    allowed:
      lists.allowedEmails.includes(normalized) ||
      lists.allowedEmailDomains.includes(domain) ||
      isAdded(normalized),
  };
}
