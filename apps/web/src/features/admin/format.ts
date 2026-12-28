import { ApiRequestError } from '../../api/client';
import { t } from '../../i18n/t';
import { getMessageForCode } from '../transcribe/errorMessages';

/** `7` → `7 min`, `0.133` → `0.1 min`: one decimal, as the header's quota. */
export function formatMinutes(minutes: number): string {
  return t('unit.minutes', { value: (Math.round(minutes * 10) / 10).toLocaleString('en-US') });
}

const usd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});

/** Costs are estimates of fractions of a cent: up to four decimals. `null` — no price known. */
export function formatUsd(value: number | null): string {
  return value === null ? t('admin.cost.unknown') : usd.format(value);
}

/** What to show for a failed admin request. */
export function getAdminErrorMessage(error: unknown): string {
  return getMessageForCode(error instanceof ApiRequestError ? error.code : 'INTERNAL_ERROR');
}
