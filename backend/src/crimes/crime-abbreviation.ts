/** Longest "Tội danh viết tắt" a register cell accepts (the `crimeAbbreviation` DTO limit of the register). */
export const ABBREVIATION_MAX_LENGTH = 200;

/**
 * The abbreviated crime name of a crime article, as the register's "Tội danh (viết tắt)" cell is filled (AC-14).
 *
 * It is derived, never stored: the catalogue keeps one name per article, and the abbreviated form is that name without
 * the leading word "Tội", capitalised ("Tội giết người" gives "Giết người"). A name that is only "Tội" stays whole.
 * A name longer than the cell limit is cut at the last word boundary that fits.
 */
export function abbreviateCrimeName(name: string | null | undefined): string {
  const whole = (name ?? '').replace(/\s+/g, ' ').trim();
  if (!whole) return '';
  const stripped = whole.replace(/^tội(?:\s+|$)/iu, '');
  const base = stripped || whole;
  const capitalised = base.charAt(0).toLocaleUpperCase('vi-VN') + base.slice(1);
  return cutAtWord(capitalised, ABBREVIATION_MAX_LENGTH);
}

function cutAtWord(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const head = text.slice(0, limit);
  const lastSpace = head.lastIndexOf(' ');
  return (lastSpace > 0 ? head.slice(0, lastSpace) : head).trimEnd();
}
