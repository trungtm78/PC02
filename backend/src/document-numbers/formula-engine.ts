import { vnDateParts } from './period-key.util';

type Resolvable = Date | string | number;

/**
 * Date patterns read the Vietnam calendar, the same calendar the counter decides its period on. Before 16/12/2026 they
 * read UTC, so from 00:00 to 06:59 on 1 January the number printed the previous year next to a counter that had
 * restarted at 1: a number already given (refused as a duplicate, or silently repeated where nothing is unique).
 *
 * `numberingYear`: the year of the counter's period when the template counts by numbering year; YYYY and YY print it
 * instead of the calendar year (15/12/2026 prints 2027). Month and day stay those of the calendar.
 */
interface FormatOptions {
  numberingYear?: number;
}

type DateParts = { y: number; m: number; d: number };

const pad2 = (n: number) => String(n).padStart(2, '0');

const DATE_PATTERNS: Record<string, (p: DateParts, year: number) => string> = {
  YYYY: (_p, year) => String(year),
  YY: (_p, year) => String(year).slice(-2),
  MM: (p) => pad2(p.m),
  DD: (p) => pad2(p.d),
  YYYYMM: (p) => String(p.y) + pad2(p.m),
  YYYYMMDD: (p) => String(p.y) + pad2(p.m) + pad2(p.d),
};

function isZeroPadPattern(pattern: string): boolean {
  return /^0+$/.test(pattern);
}

export function formatValue(
  value: Resolvable,
  pattern: string,
  options: FormatOptions = {},
): string {
  if (pattern === '') {
    if (value instanceof Date) return value.toISOString();
    return String(value);
  }

  if (value instanceof Date) {
    // CHỈ tra OWN key — tránh lookup lên prototype (pattern="valueOf"/"toString"/"constructor"...
    // trả Object.prototype.* kế thừa → fn(value) gọi không this → TypeError). (property test DN-FZ).
    const fn = Object.hasOwn(DATE_PATTERNS, pattern)
      ? DATE_PATTERNS[pattern]
      : undefined;
    if (!fn) return value.toISOString();
    const parts = vnDateParts(value);
    return fn(parts, options.numberingYear ?? parts.y);
  }

  if (typeof value === 'number' && isZeroPadPattern(pattern)) {
    return String(value).padStart(pattern.length, '0');
  }

  return String(value);
}
