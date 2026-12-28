/** `AUDIT_RETENTION_MONTHS` when it is not set. */
export const DEFAULT_AUDIT_RETENTION_MONTHS = 12;

/**
 * The longest `AUDIT_RETENTION_MONTHS` the server accepts. Shared because the privacy page shows
 * the server's value (`GET /api/config`) and the response schema checks the same range.
 */
export const MAX_AUDIT_RETENTION_MONTHS = 120;
