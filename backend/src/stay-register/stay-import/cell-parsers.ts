import { phanNgayVN } from '../../common/utils/thoi-gian-vn.util';

/**
 * Pure readers of one cell of the Excel import of the stay registers (AC-57, AC-59, E-02).
 *
 * A reader takes what the Excel library hands over for a cell (text, number, date, rich text, formula result) and
 * returns the value read, or a failure the preview can show against that cell. It touches no database, no clock (the
 * caller passes `today`) and never throws for a cell: garbage in a cell is a result, not an exception.
 *
 * How the owner's workbook writes a decision (SPEC AC-57):
 *  - "47 ↵ 11/01/2000": number, line break, date, in one text cell;
 *  - "↵ 26/7/1999": no number, only the date after a line break;
 *  - a numeric cell (47) and a date cell (a serial number with a date format) in separate columns.
 *
 * Decisions made here, on the points the SPEC leaves open:
 *  - A date is day first (dd/mm/yyyy). Day and month are never swapped to make a date valid: "07/26/1999" is refused.
 *  - Separators: slash, dot or dash, the same one twice, with single spaces allowed around it. A year is two or four
 *    digits; a time of day, a year first (2026-12-05) or a spelled-out date is "unreadable".
 *  - A two-digit year is 20yy, unless that year is after the current year in Việt Nam, then 19yy: every date the
 *    register reads is a date that has already happened, so "27" read in 2026 is 1927, not a decision of next year.
 *  - A year is 1900 to 9999, the years Excel holds. 29/02/1900 does not exist (1900 is not a leap year).
 *  - Excel serial dates use the 1900 system with its leap-year bug: day 60 is the 29 February 1900 that never was and
 *    is refused, days 1 to 59 count from 31 December 1899, days 61 onwards from 30 December 1899. The time of day, the
 *    fraction of a serial, is dropped. (The 1904 system is not read: the Excel library converts date-formatted cells of
 *    such a workbook to dates itself, and only those reach `parseDateCell` as dates.)
 *  - A numeric cell in a "number ↵ date" cell is the number, never a serial date: a date cell reaches us as a date.
 *  - A single line that is only a date is a date; a single line that ends in a blank and a date ("47 11/01/2000") is
 *    refused, so a date is never swallowed into the decision number.
 *  - A date is returned as a date-only value: midnight UTC, the shape the register stores.
 *  - The cell "Ngày tiếp nhận nguồn tin/ Ngày xảy ra" holds one date, the day of the offence (G-01), or two: the date of
 *    receipt then the day of the offence, as the header orders them, on two lines or on one line separated by ";", ",",
 *    "/" or a dash. "-" on one of two lines leaves that date empty. Two complete dates cannot be taken for one.
 */

/** WIRE FORMAT: the import screen translates a failed cell by these codes; never rename one without the screen. */
export const CELL_PARSE_ERROR = {
  /** The text is not a day, month and year at all (details on the screen: write it as dd/mm/yyyy). */
  DATE_UNREADABLE: 'STAY_IMPORT_DATE_UNREADABLE',
  /** Day, month and year are there but the calendar has no such day (31/02/2020, month 13, serial 60). */
  DATE_NOT_A_DAY: 'STAY_IMPORT_DATE_NOT_A_DAY',
  /** A year before 1900 or after 9999, or a serial outside the days Excel counts. */
  DATE_YEAR_OUT_OF_RANGE: 'STAY_IMPORT_DATE_YEAR_OUT_OF_RANGE',
  /** The cell of the two dates holds neither one date nor two in a way they can be told apart. */
  DATE_PAIR_UNREADABLE: 'STAY_IMPORT_DATE_PAIR_UNREADABLE',
  /** The cell holds a kind of value that cannot be read here: a boolean, an error, a fraction as a number, a date as a number. */
  VALUE_UNSUPPORTED: 'STAY_IMPORT_CELL_VALUE_UNSUPPORTED',
  /** More lines than the cell can hold: two ("number ↵ date") in a combined cell, one in a number cell. */
  TOO_MANY_LINES: 'STAY_IMPORT_CELL_TOO_MANY_LINES',
  /** One line of a number and a date, with no line break between them. */
  NUMBER_CONTAINS_DATE: 'STAY_IMPORT_CELL_NUMBER_CONTAINS_DATE',
} as const;

export type CellParseCode =
  (typeof CELL_PARSE_ERROR)[keyof typeof CELL_PARSE_ERROR];

/** Which part of the cell a failure is about: its number, its date, or the cell as a whole (its layout or kind). */
export type CellPart = 'NUMBER' | 'DATE' | 'CELL';

export interface CellFailure {
  ok: false;
  code: CellParseCode;
  part: CellPart;
  /** What was in the cell, on one line (line breaks shown as " ↵ "), cut to {@link RECEIVED_MAX_LENGTH} characters. */
  received: string;
}

export type DateCellResult = { ok: true; date: Date | null } | CellFailure;
export type ReceivedAndOccurredCellResult =
  | {
      ok: true;
      received: Date | null;
      occurred: Date | null;
      /** Each date as typed, or null when the cell did not hold it as text. */
      written: { received: string | null; occurred: string | null };
    }
  | CellFailure;
export type DecisionNumberCellResult =
  | { ok: true; number: string | null }
  | CellFailure;
export type NumberAndDateCellResult =
  | { ok: true; number: string | null; date: Date | null }
  | CellFailure;

export const EARLIEST_YEAR = 1900;
export const LATEST_YEAR = 9999;
/** The longest `received` a failure carries: a cell can hold 32,000 characters and the preview shows one line. */
export const RECEIVED_MAX_LENGTH = 100;
/** Excel counts 31 December 9999 as day 2,958,465. */
const LAST_SERIAL = 2958465;
/** The day Excel calls 29 February 1900. */
const SERIAL_OF_THE_DAY_THAT_NEVER_WAS = 60;
const DAY_MS = 86_400_000;
/** Day 0 of the serial count from day 61 onwards (day 61 is 1 March 1900). */
const SERIAL_ZERO = Date.UTC(1899, 11, 30);
/** Days 1 to 59 sit one day earlier than the leap-year bug lets the later days be. */
const SERIAL_ZERO_BEFORE_THE_BUG = Date.UTC(1899, 11, 31);

// ── What is in a cell ───────────────────────────────────────────────────────────────────────────────────────────

type CellContent =
  | { kind: 'empty' }
  | { kind: 'text'; text: string }
  | { kind: 'number'; value: number }
  | { kind: 'date'; value: Date }
  | { kind: 'unsupported'; received: string };

const EMPTY: CellContent = { kind: 'empty' };
const ZERO_WIDTH = /[\u200B-\u200D\uFEFF]/g;
const BLANKS_BUT_LINE_BREAKS = /[^\S\r\n]+/g;
const LINE_BREAK = /\r\n|\r|\n/;

/** Text with no zero-width characters and its accents in one form (a Mac keyboard types them apart). */
function cleaned(text: string): string {
  return text.replace(ZERO_WIDTH, '').normalize('NFC');
}

/** One line: ends trimmed, runs of blanks (no-break space, tab) as one space. */
function squashed(line: string): string {
  return line.replace(BLANKS_BUT_LINE_BREAKS, ' ').trim();
}

function unsupported(received: string): CellContent {
  return { kind: 'unsupported', received };
}

/** What the Excel library calls the value of a cell, down to the kinds this module reads. */
function contentOf(raw: unknown): CellContent {
  if (raw === null || raw === undefined) return EMPTY;
  if (typeof raw === 'string') {
    const text = cleaned(raw);
    return text.trim() === '' ? EMPTY : { kind: 'text', text };
  }
  if (typeof raw === 'number')
    return Number.isFinite(raw)
      ? { kind: 'number', value: raw }
      : unsupported(String(raw));
  if (typeof raw === 'boolean') return unsupported(String(raw));
  if (raw instanceof Date)
    return Number.isNaN(raw.getTime())
      ? unsupported('Invalid Date')
      : { kind: 'date', value: raw };
  if (typeof raw === 'object')
    return contentOfObject(raw as Record<string, unknown>);
  return unsupported('');
}

/** Rich text, a formula with its last result, a link, an error: what the Excel library wraps a cell value in. */
function contentOfObject(cell: Record<string, unknown>): CellContent {
  if (Array.isArray(cell.richText)) {
    const text = (cell.richText as Array<{ text?: unknown }>)
      .map((part) => (typeof part.text === 'string' ? part.text : ''))
      .join('');
    return contentOf(text);
  }
  if ('formula' in cell || 'sharedFormula' in cell)
    return cell.result === undefined ? unsupported('') : contentOf(cell.result);
  if (typeof cell.text === 'string') return contentOf(cell.text);
  if ('error' in cell) return unsupported(String(cell.error));
  return unsupported('');
}

// ── Failures ────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * `text` cut to at most `max` characters (UTF-16 units), "…" in place of what is cut. THE one cut of the import: a cut
 * between the two halves of a pair (an emoji) drops the first half too, because half a pair is a character no JSON of
 * the database takes.
 */
export function cutText(text: string, max: number): string {
  if (text.length <= max) return text;
  let kept = text.slice(0, max - 1);
  const last = kept.charCodeAt(kept.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) kept = kept.slice(0, -1);
  return `${kept}…`;
}

function oneLine(text: string): string {
  const shown = text
    .split(LINE_BREAK)
    .map(squashed)
    .filter((line) => line !== '')
    .join(' ↵ ');
  return cutText(shown, RECEIVED_MAX_LENGTH);
}

function fail(
  code: CellParseCode,
  part: CellPart,
  received: string,
): CellFailure {
  return { ok: false, code, part, received: oneLine(received) };
}

// ── Dates ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** Day, month, year, with one separator of the three kinds used twice and a single optional blank around each. */
const DATE_TEXT = /^(\d{1,2}) ?([/.-]) ?(\d{1,2}) ?\2 ?(\d{2}|\d{4})$/;
/** A date after a blank at the end of a line that has something before it. */
const DATE_AFTER_TEXT = /^.+ \d{1,2} ?([/.-]) ?\d{1,2} ?\1 ?(?:\d{2}|\d{4})$/;

type DateOutcome =
  | { ok: true; date: Date }
  | { ok: false; code: CellParseCode };

const refuse = (code: CellParseCode): DateOutcome => ({ ok: false, code });

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** The date-only value of a calendar day, or why the day cannot be (the one place a day is checked). */
function civilDay(year: number, month: number, day: number): DateOutcome {
  if (year < EARLIEST_YEAR || year > LATEST_YEAR)
    return refuse(CELL_PARSE_ERROR.DATE_YEAR_OUT_OF_RANGE);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month))
    return refuse(CELL_PARSE_ERROR.DATE_NOT_A_DAY);
  return { ok: true, date: new Date(Date.UTC(year, month - 1, day)) };
}

/** A year written with two digits: 20yy, unless that is after this year (in Việt Nam), then 19yy. */
function fullYear(twoDigits: number, today: Date): number {
  const now = phanNgayVN(today);
  if (now === null) throw new RangeError('today is not a valid date');
  return 2000 + twoDigits > now.nam ? 1900 + twoDigits : 2000 + twoDigits;
}

function dateFromText(line: string, today: Date): DateOutcome {
  const found = DATE_TEXT.exec(line);
  if (found === null) return refuse(CELL_PARSE_ERROR.DATE_UNREADABLE);
  const [, day, , month, year] = found;
  return civilDay(
    year.length === 2 ? fullYear(Number(year), today) : Number(year),
    Number(month),
    Number(day),
  );
}

function dateFromSerial(serial: number): DateOutcome {
  const day = Math.floor(serial);
  if (day < 1 || day > LAST_SERIAL)
    return refuse(CELL_PARSE_ERROR.DATE_YEAR_OUT_OF_RANGE);
  if (day === SERIAL_OF_THE_DAY_THAT_NEVER_WAS)
    return refuse(CELL_PARSE_ERROR.DATE_NOT_A_DAY);
  const zero =
    day < SERIAL_OF_THE_DAY_THAT_NEVER_WAS
      ? SERIAL_ZERO_BEFORE_THE_BUG
      : SERIAL_ZERO;
  return { ok: true, date: new Date(zero + day * DAY_MS) };
}

/** The UTC day of a date: Excel shows the day of the serial, and the library converts the serial to UTC. */
function dateFromDate(value: Date): DateOutcome {
  return civilDay(
    value.getUTCFullYear(),
    value.getUTCMonth() + 1,
    value.getUTCDate(),
  );
}

/**
 * A cell of a date column: text (dd/mm/yyyy), an Excel serial number, or a date. An empty cell is "no date", not a
 * failure: whether a date is required is the caller's rule. `today` is only read to place a two-digit year.
 */
export function parseDateCell(raw: unknown, today: Date): DateCellResult {
  const content = contentOf(raw);
  switch (content.kind) {
    case 'empty':
      return { ok: true, date: null };
    case 'unsupported':
      return fail(CELL_PARSE_ERROR.VALUE_UNSUPPORTED, 'DATE', content.received);
    case 'text': {
      const line = squashed(content.text);
      const outcome = dateFromText(line, today);
      return outcome.ok ? outcome : fail(outcome.code, 'DATE', content.text);
    }
    case 'number': {
      const outcome = dateFromSerial(content.value);
      return outcome.ok
        ? outcome
        : fail(outcome.code, 'DATE', String(content.value));
    }
    case 'date': {
      const outcome = dateFromDate(content.value);
      return outcome.ok
        ? outcome
        : fail(outcome.code, 'DATE', content.value.toISOString().slice(0, 10));
    }
  }
}

// ── Two dates in one cell ─────────────────────────────────────────────────────────────────────────────────────────

/** WIRE FORMAT of the template and the export: what stands for the date a cell of two dates does not hold. */
export const NO_DATE_MARK = '-';
const NO_DATE = new Set(['', NO_DATE_MARK, '–', '—']);
const ONE_DATE = String.raw`\d{1,2} ?[/.-] ?\d{1,2} ?[/.-] ?(?:\d{4}|\d{2})`;
const TWO_DATES_ON_ONE_LINE = new RegExp(
  `^(${ONE_DATE}) ?[;,/–—-] ?(${ONE_DATE})$`,
);

function receivedAndOccurredFromText(
  text: string,
  today: Date,
): ReceivedAndOccurredCellResult {
  const unreadable = () =>
    fail(CELL_PARSE_ERROR.DATE_PAIR_UNREADABLE, 'CELL', text);
  let parts = text.split(LINE_BREAK).map(squashed);
  while (parts[parts.length - 1] === '') parts.pop();
  if (parts.length > 2) return unreadable();
  if (parts.length === 1) {
    const [line] = parts;
    if (DATE_TEXT.test(line)) parts = ['', line];
    else {
      const two = TWO_DATES_ON_ONE_LINE.exec(line);
      if (two === null) return unreadable();
      parts = [two[1], two[2]];
    }
  }
  const dates: (Date | null)[] = [];
  for (const part of parts) {
    if (NO_DATE.has(part)) {
      dates.push(null);
      continue;
    }
    const outcome = dateFromText(part, today);
    if (!outcome.ok)
      return outcome.code === CELL_PARSE_ERROR.DATE_UNREADABLE
        ? unreadable()
        : fail(outcome.code, 'DATE', text);
    dates.push(outcome.date);
  }
  const [received, occurred] = parts.map((part) =>
    NO_DATE.has(part) ? null : part,
  );
  return {
    ok: true,
    received: dates[0],
    occurred: dates[1],
    written: { received, occurred },
  };
}

/** The cell of the two dates: see the top of the file. A lone number or date cell is the day of the offence. */
export function parseReceivedAndOccurredCell(
  raw: unknown,
  today: Date,
): ReceivedAndOccurredCellResult {
  const content = contentOf(raw);
  if (content.kind === 'text')
    return receivedAndOccurredFromText(content.text, today);
  const read = parseDateCell(raw, today);
  return read.ok
    ? {
        ok: true,
        received: null,
        occurred: read.date,
        written: { received: null, occurred: null },
      }
    : read;
}

// ── Decision numbers ────────────────────────────────────────────────────────────────────────────────────────────

/** The text of a numeric cell, when it is a whole number Excel kept exactly. */
function wholeNumberText(value: number): string | null {
  return Number.isSafeInteger(value) && value >= 0 ? String(value) : null;
}

/**
 * A cell of a decision-number column ("47", "1949A/QĐ-ĐTTH", a numeric cell). The text is kept as it is written (case,
 * punctuation) with its ends trimmed and blanks gathered: matching two numbers ignoring blanks and case is the
 * duplicate rule's job (BR-15), and the length limit is the sanity rule's (AC-79). An empty cell is "no number": a
 * missing decision number is a warning of the preview, not a failure here.
 */
export function parseDecisionNumberCell(
  raw: unknown,
): DecisionNumberCellResult {
  const content = contentOf(raw);
  switch (content.kind) {
    case 'empty':
      return { ok: true, number: null };
    case 'text': {
      const lines = content.text
        .split(LINE_BREAK)
        .map(squashed)
        .filter((line) => line !== '');
      return lines.length === 1
        ? { ok: true, number: lines[0] }
        : fail(CELL_PARSE_ERROR.TOO_MANY_LINES, 'NUMBER', content.text);
    }
    case 'number': {
      const text = wholeNumberText(content.value);
      return text === null
        ? fail(
            CELL_PARSE_ERROR.VALUE_UNSUPPORTED,
            'NUMBER',
            String(content.value),
          )
        : { ok: true, number: text };
    }
    case 'date':
      return fail(
        CELL_PARSE_ERROR.VALUE_UNSUPPORTED,
        'NUMBER',
        content.value.toISOString().slice(0, 10),
      );
    case 'unsupported':
      return fail(
        CELL_PARSE_ERROR.VALUE_UNSUPPORTED,
        'NUMBER',
        content.received,
      );
  }
}

// ── "Number ↵ date" ─────────────────────────────────────────────────────────────────────────────────────────────

function numberAndDateFromText(
  text: string,
  today: Date,
): NumberAndDateCellResult {
  const lines = text.split(LINE_BREAK).map(squashed);
  while (lines[lines.length - 1] === '') lines.pop();
  if (lines.length > 2)
    return fail(CELL_PARSE_ERROR.TOO_MANY_LINES, 'CELL', text);
  if (lines.length === 2) {
    const outcome = dateFromText(lines[1], today);
    return outcome.ok
      ? {
          ok: true,
          number: lines[0] === '' ? null : lines[0],
          date: outcome.date,
        }
      : fail(outcome.code, 'DATE', lines[1]);
  }
  const [line] = lines;
  if (DATE_TEXT.test(line)) {
    const outcome = dateFromText(line, today);
    return outcome.ok
      ? { ok: true, number: null, date: outcome.date }
      : fail(outcome.code, 'DATE', line);
  }
  if (DATE_AFTER_TEXT.test(line))
    return fail(CELL_PARSE_ERROR.NUMBER_CONTAINS_DATE, 'CELL', line);
  return { ok: true, number: line, date: null };
}

/**
 * The cell that holds a decision as "number ↵ date": a text cell of one or two lines, or a lone numeric (the number) or
 * date cell. Returns the number and the date it holds, either `null` when the cell does not hold it ("↵ 26/7/1999" has
 * no number, "47" has no date). The part of the failure says whether the number, the date or the layout is at fault.
 */
export function parseNumberAndDateCell(
  raw: unknown,
  today: Date,
): NumberAndDateCellResult {
  const content = contentOf(raw);
  switch (content.kind) {
    case 'empty':
      return { ok: true, number: null, date: null };
    case 'unsupported':
      return fail(CELL_PARSE_ERROR.VALUE_UNSUPPORTED, 'CELL', content.received);
    case 'text':
      return numberAndDateFromText(content.text, today);
    case 'number': {
      const text = wholeNumberText(content.value);
      return text === null
        ? fail(
            CELL_PARSE_ERROR.VALUE_UNSUPPORTED,
            'NUMBER',
            String(content.value),
          )
        : { ok: true, number: text, date: null };
    }
    case 'date': {
      const outcome = dateFromDate(content.value);
      return outcome.ok
        ? { ok: true, number: null, date: outcome.date }
        : fail(outcome.code, 'DATE', content.value.toISOString().slice(0, 10));
    }
  }
}
