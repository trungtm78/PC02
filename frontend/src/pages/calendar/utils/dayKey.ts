/**
 * `YYYY-MM-DD` of a cell of the calendar grid. A cell is a LOCAL date (year, month, day at local midnight), so its key is
 * read with the local getters: `toISOString()` gave the day before in Vietnam, and every event sat one cell too late.
 */
export function dayKey(cell: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${cell.getFullYear()}-${two(cell.getMonth() + 1)}-${two(cell.getDate())}`;
}
