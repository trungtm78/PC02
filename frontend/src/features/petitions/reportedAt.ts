import { formatVNDate, formatVNTime } from '@/lib/dates';

/** `31/12/2026 08:05`, Vietnam time; a dash when the moment is not known (BR-14). */
export function formatReportedAt(value: string | null | undefined): string {
  return value ? `${formatVNDate(value)} ${formatVNTime(value)}` : formatVNDate(value);
}
