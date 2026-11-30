import { ApiRequestError } from '../../api/client';
import { getMessageForCode } from '../transcribe/errorMessages';

/** `7` → `7 min`, `0.133` → `0.1 min`: one decimal, as the header's quota. */
export function formatMinutes(minutes: number): string {
  return `${(Math.round(minutes * 10) / 10).toLocaleString('en-US')} min`;
}

const usd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});

/** Costs are estimates of fractions of a cent: up to four decimals. `null` — no price known. */
export function formatUsd(value: number | null): string {
  return value === null ? 'unknown' : usd.format(value);
}

/** An ISO time in the viewer's own time zone, e.g. `30 Nov 2026, 10:15`. */
export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** What to show for a failed admin request. */
export function getAdminErrorMessage(error: unknown): string {
  return getMessageForCode(error instanceof ApiRequestError ? error.code : 'INTERNAL_ERROR');
}
