import * as path from 'path';
import * as fs from 'fs';
import * as ExcelJS from 'exceljs';
import JSZip from 'jszip';
import {
  CELL_PARSE_ERROR,
  RECEIVED_MAX_LENGTH,
  cutText,
  parseDateCell,
  parseDecisionNumberCell,
  parseNumberAndDateCell,
  parseReceivedAndOccurredCell,
  type CellFailure,
} from './cell-parsers';

/**
 * Oracles come from the approved spec and the owner's sample workbook, never from the parser:
 *  - SPEC AC-57 / V-07 / E-02: "47 ↵ 11/01/2000" is number 47 and date 11/01/2000; "↵ 26/7/1999" is a date with no number.
 *  - uat/approved/06-nhap-excel SDC-06-03: the six shapes of a decision cell and what each must read as.
 *  - SPEC V-04: 08/03/2018 is the occurrence date of the first row of the sample (its expiry cell caches 08/03/2028).
 *  - The day numbers of the Excel serial dates were computed with Python `(date - date(1899, 12, 30)).days`.
 */

/** A fixed "today": 13 Dec 2026, midday in Việt Nam. */
const TODAY = new Date('2026-12-13T05:00:00.000Z');

/** The same instant a New Year's Eve evening in UTC is already New Year's Day in Việt Nam. */
const NEW_YEAR_IN_VN = new Date('2026-12-31T20:00:00.000Z');

const utcDay = (iso: string): Date => new Date(`${iso}T00:00:00.000Z`);

function failureOf(result: { ok: boolean }): CellFailure {
  expect(result.ok).toBe(false);
  return result as CellFailure;
}

/** The sample workbook of the project owner, cut down to the columns that hold a decision number or a date. */
const WORKBOOK_PATH = path.resolve(
  __dirname,
  '../../../test/fixtures/stay-register/mau-tam-dinh-chi.so-va-ngay.xlsx',
);

describe('the cells of the owner sample workbook', () => {
  let workbook: ExcelJS.Workbook;

  beforeAll(async () => {
    workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(WORKBOOK_PATH);
  });

  const raw = (sheet: string, address: string): unknown =>
    workbook.getWorksheet(sheet)!.getCell(address).value;

  describe('sheet "Vụ việc TĐC": separate number and date columns', () => {
    const SHEET = 'Vụ việc TĐC';

    it('reads the Phân công and Quyết định số columns (numeric cells) as the number written in them', () => {
      const cells: Array<[string, string]> = [
        ['G5', '149'],
        ['I5', '22'],
        ['G6', '21'],
        ['I6', '27'],
      ];
      for (const [address, number] of cells) {
        expect(parseDecisionNumberCell(raw(SHEET, address))).toEqual({
          ok: true,
          number,
        });
        expect(parseNumberAndDateCell(raw(SHEET, address), TODAY)).toEqual({
          ok: true,
          number,
          date: null,
        });
      }
    });

    it('reads the date-formatted cells as the day they show (08/03/2018 is the occurrence date of V-04)', () => {
      const cells: Array<[string, string]> = [
        ['H5', '2018-03-08'],
        ['J5', '2018-07-08'],
        ['H6', '2018-11-16'],
        ['J6', '2019-03-08'],
      ];
      for (const [address, day] of cells) {
        expect(parseDateCell(raw(SHEET, address), TODAY)).toEqual({
          ok: true,
          date: utcDay(day),
        });
        expect(parseNumberAndDateCell(raw(SHEET, address), TODAY)).toEqual({
          ok: true,
          number: null,
          date: utcDay(day),
        });
      }
    });

    it('reads the serial number stored in the file for each date cell as the same day Excel shows', async () => {
      const zip = await JSZip.loadAsync(fs.readFileSync(WORKBOOK_PATH));
      const xml = await zip.file('xl/worksheets/sheet1.xml')!.async('string');
      const stored: Array<[string, number]> = [
        ['H5', 43167],
        ['J5', 43289],
        ['H6', 43420],
        ['J6', 43532],
      ];
      for (const [address, serial] of stored) {
        const found = new RegExp(
          `<c r="${address}"[^>]*><v>([0-9.]+)</v>`,
        ).exec(xml);
        expect(Number(found?.[1])).toBe(serial);
        expect(parseDateCell(serial, TODAY)).toEqual({
          ok: true,
          date: raw(SHEET, address) as Date,
        });
      }
    });
  });

  describe('sheet "Vụ án TĐC": a number, a newline and a date', () => {
    const SHEET = 'Vụ án TĐC';

    it('holds the text the spec quotes (the guard that this fixture is the cells AC-57 talks about)', () => {
      expect(raw(SHEET, 'G6')).toBe('\n11/01/2000');
      expect(raw(SHEET, 'G7')).toBe('\n26/7/1999');
      expect(raw(SHEET, 'J6')).toBe('47\n11/01/2000');
      expect(raw(SHEET, 'J7')).toBe('270\n20/04/1999');
      expect(raw(SHEET, 'F6')).toBe(47);
      expect(raw(SHEET, 'F7')).toBe(49);
    });

    it('splits "47 ↵ 11/01/2000" into number 47 and date 11/01/2000 (AC-57, V-07)', () => {
      expect(parseNumberAndDateCell(raw(SHEET, 'J6'), TODAY)).toEqual({
        ok: true,
        number: '47',
        date: utcDay('2000-01-11'),
      });
    });

    it('reads a cell with only a date ("↵ 26/7/1999") as no number and 26 July 1999, not 7 June or an error (AC-57)', () => {
      expect(parseNumberAndDateCell(raw(SHEET, 'G7'), TODAY)).toEqual({
        ok: true,
        number: null,
        date: utcDay('1999-07-26'),
      });
      expect(parseNumberAndDateCell(raw(SHEET, 'G6'), TODAY)).toEqual({
        ok: true,
        number: null,
        date: utcDay('2000-01-11'),
      });
    });

    it('reads the same text cells in a date column as the date they hold', () => {
      expect(parseDateCell(raw(SHEET, 'G7'), TODAY)).toEqual({
        ok: true,
        date: utcDay('1999-07-26'),
      });
      expect(parseDateCell(raw(SHEET, 'G6'), TODAY)).toEqual({
        ok: true,
        date: utcDay('2000-01-11'),
      });
    });

    it('reads another "number ↵ date" cell the same way', () => {
      expect(parseNumberAndDateCell(raw(SHEET, 'J7'), TODAY)).toEqual({
        ok: true,
        number: '270',
        date: utcDay('1999-04-20'),
      });
    });

    it('reads the numeric Quyết định KTVAHS cells as the number', () => {
      expect(parseDecisionNumberCell(raw(SHEET, 'F6'))).toEqual({
        ok: true,
        number: '47',
      });
      expect(parseDecisionNumberCell(raw(SHEET, 'F7'))).toEqual({
        ok: true,
        number: '49',
      });
    });
  });

  it('reads every number or date cell the sample holds, and none of them is refused', () => {
    let read = 0;
    for (const sheet of workbook.worksheets) {
      sheet.eachRow((row, rowNumber) => {
        if (rowNumber < 5) return; // the two header rows
        row.eachCell((cell) => {
          const result = parseNumberAndDateCell(cell.value, TODAY);
          expect(result).toMatchObject({ ok: true });
          read += 1;
        });
      });
    }
    // 8 cells on the first sheet and 6 on the second: a fixture cut down by mistake fails here, not silently.
    expect(read).toBe(14);
  });
});

describe('the decision cells of uat/approved/06-nhap-excel SDC-06-03', () => {
  it('row 1: "47 ↵ 11/01/2000" is number 47 and 11/01/2000', () => {
    expect(parseNumberAndDateCell('47\n11/01/2000', TODAY)).toEqual({
      ok: true,
      number: '47',
      date: utcDay('2000-01-11'),
    });
  });

  it('row 2: "↵ 26/7/1999" has a date and no number', () => {
    expect(parseNumberAndDateCell('\n26/7/1999', TODAY)).toEqual({
      ok: true,
      number: null,
      date: utcDay('1999-07-26'),
    });
  });

  it('row 3: number "1949A/QĐ-ĐTTH" with an Excel date cell for 26/07/1999', () => {
    expect(parseDecisionNumberCell('1949A/QĐ-ĐTTH')).toEqual({
      ok: true,
      number: '1949A/QĐ-ĐTTH',
    });
    expect(parseDateCell(utcDay('1999-07-26'), TODAY)).toEqual({
      ok: true,
      date: utcDay('1999-07-26'),
    });
    expect(parseDateCell(36367, TODAY)).toEqual({
      ok: true,
      date: utcDay('1999-07-26'),
    });
  });

  it('row 4: "105/QĐ ↵ 02/06/2026" is number 105/QĐ and 2 June 2026, not 6 February', () => {
    expect(parseNumberAndDateCell('105/QĐ\n02/06/2026', TODAY)).toEqual({
      ok: true,
      number: '105/QĐ',
      date: utcDay('2026-06-02'),
    });
  });

  it('row 5: "88 ↵ 31/02/2020" is refused at the date, saying there is no such day', () => {
    const failure = failureOf(parseNumberAndDateCell('88\n31/02/2020', TODAY));
    expect(failure).toEqual({
      ok: false,
      code: CELL_PARSE_ERROR.DATE_NOT_A_DAY,
      part: 'DATE',
      received: '31/02/2020',
    });
  });

  it('row 6: "99 ↵ ngày mười tháng ba" is refused at the date as unreadable', () => {
    const failure = failureOf(
      parseNumberAndDateCell('99\nngày mười tháng ba', TODAY),
    );
    expect(failure).toEqual({
      ok: false,
      code: CELL_PARSE_ERROR.DATE_UNREADABLE,
      part: 'DATE',
      received: 'ngày mười tháng ba',
    });
  });
});

describe('parseDateCell: text dates', () => {
  const day = (text: unknown, today: Date = TODAY) =>
    parseDateCell(text, today);

  it('reads dd/mm/yyyy with day first, with or without leading zeros', () => {
    expect(day('05/12/2026')).toEqual({ ok: true, date: utcDay('2026-12-05') });
    expect(day('5/2/2026')).toEqual({ ok: true, date: utcDay('2026-02-05') });
    expect(day('26/7/1999')).toEqual({ ok: true, date: utcDay('1999-07-26') });
  });

  it('never swaps day and month: a month-first date with a day above 12 is refused, not reread', () => {
    expect(failureOf(day('07/26/1999')).code).toBe(
      CELL_PARSE_ERROR.DATE_NOT_A_DAY,
    );
  });

  it('reads a dot or a dash between the parts as the slash', () => {
    expect(day('26.7.1999')).toEqual({ ok: true, date: utcDay('1999-07-26') });
    expect(day('26-7-1999')).toEqual({ ok: true, date: utcDay('1999-07-26') });
  });

  it('reads spaces around the separators', () => {
    expect(day(' 26 / 7 / 1999 ')).toEqual({
      ok: true,
      date: utcDay('1999-07-26'),
    });
  });

  it('ignores blanks of every kind around the date: no-break space, tab, newline, zero-width space, BOM', () => {
    expect(day('\u00A026/7/1999\t')).toEqual({
      ok: true,
      date: utcDay('1999-07-26'),
    });
    expect(day('\n26/7/1999\r\n')).toEqual({
      ok: true,
      date: utcDay('1999-07-26'),
    });
    expect(day('\u200B26/7/\uFEFF1999')).toEqual({
      ok: true,
      date: utcDay('1999-07-26'),
    });
  });

  it('refuses mixed separators, a one- or three-digit year, a year first and a text date', () => {
    for (const text of [
      '26/7.1999',
      '26/7/199',
      '26/7/19999',
      '26/7/9',
      '2026-12-05',
      '26/7',
      '26',
      '26/7/1999 08:30',
      'ngày mười tháng ba',
      'abc',
      '26/7/1999\n27/7/1999',
      '26/\n7/1999',
    ]) {
      const failure = failureOf(day(text));
      expect(failure.code).toBe(CELL_PARSE_ERROR.DATE_UNREADABLE);
      expect(failure.part).toBe('DATE');
    }
  });

  describe('a day that does not exist on the calendar', () => {
    it.each([
      ['day 0', '00/01/2020'],
      ['month 0', '01/00/2020'],
      ['day 32', '32/01/2020'],
      ['month 13', '01/13/2020'],
      ['31 February', '31/02/2020'],
      ['30 February in a leap year', '30/02/2020'],
      ['29 February in a common year', '29/02/2021'],
      [
        '29 February 1900, the year Excel wrongly counts as a leap year',
        '29/02/1900',
      ],
      ['31 April', '31/04/2020'],
    ])('refuses %s', (_name, text) => {
      expect(failureOf(day(text)).code).toBe(CELL_PARSE_ERROR.DATE_NOT_A_DAY);
    });

    it.each([
      ['29 February in a leap year', '29/02/2020', '2020-02-29'],
      [
        '29 February 2000, a leap year of the 400 rule',
        '29/02/2000',
        '2000-02-29',
      ],
      ['the last day of a 31-day month', '31/12/2020', '2020-12-31'],
      ['the last day of a 30-day month', '30/04/2020', '2020-04-30'],
      ['the last day of February in a common year', '28/02/2021', '2021-02-28'],
    ])('accepts %s', (_name, text, iso) => {
      expect(day(text)).toEqual({ ok: true, date: utcDay(iso) });
    });
  });

  describe('a year out of range', () => {
    it('accepts the first and the last year Excel holds', () => {
      expect(day('01/01/1900')).toEqual({
        ok: true,
        date: utcDay('1900-01-01'),
      });
      expect(day('31/12/9999')).toEqual({
        ok: true,
        date: utcDay('9999-12-31'),
      });
    });

    it('refuses a four-digit year before 1900, written with leading zeros or not', () => {
      expect(failureOf(day('31/12/1899')).code).toBe(
        CELL_PARSE_ERROR.DATE_YEAR_OUT_OF_RANGE,
      );
      expect(failureOf(day('01/01/0202')).code).toBe(
        CELL_PARSE_ERROR.DATE_YEAR_OUT_OF_RANGE,
      );
      expect(failureOf(day('01/01/0000')).code).toBe(
        CELL_PARSE_ERROR.DATE_YEAR_OUT_OF_RANGE,
      );
    });
  });

  describe('a two-digit year: 20yy unless that is after this year, then 19yy', () => {
    it('reads the years up to this one as 20yy', () => {
      expect(day('05/12/26')).toEqual({ ok: true, date: utcDay('2026-12-05') });
      expect(day('13/12/26')).toEqual({ ok: true, date: utcDay('2026-12-13') });
      expect(day('01/01/00')).toEqual({ ok: true, date: utcDay('2000-01-01') });
      expect(day('1/7/15')).toEqual({ ok: true, date: utcDay('2015-07-01') });
    });

    it('reads the years after this one as 19yy, a decision date never being in the future', () => {
      expect(day('05/12/27')).toEqual({ ok: true, date: utcDay('1927-12-05') });
      expect(day('31/12/99')).toEqual({ ok: true, date: utcDay('1999-12-31') });
      expect(day('26/7/99')).toEqual({ ok: true, date: utcDay('1999-07-26') });
    });

    it('takes this year from the calendar of Việt Nam: New Year has already come there', () => {
      expect(day('01/01/27', NEW_YEAR_IN_VN)).toEqual({
        ok: true,
        date: utcDay('2027-01-01'),
      });
      expect(day('01/01/27', TODAY)).toEqual({
        ok: true,
        date: utcDay('1927-01-01'),
      });
    });

    it('still checks the day against the year it picked', () => {
      // 2028 is a leap year, 1928 too, but 29/02/27 is 1927 and 1927 is not.
      expect(failureOf(day('29/02/27')).code).toBe(
        CELL_PARSE_ERROR.DATE_NOT_A_DAY,
      );
      expect(day('29/02/24')).toEqual({ ok: true, date: utcDay('2024-02-29') });
    });

    it('needs a valid "today" for a two-digit year, and for nothing else', () => {
      expect(() => day('05/12/26', new Date(Number.NaN))).toThrow(RangeError);
      expect(day('05/12/2026', new Date(Number.NaN))).toEqual({
        ok: true,
        date: utcDay('2026-12-05'),
      });
    });
  });

  it('puts what it could not read in the failure, on one line and no longer than 100 characters', () => {
    expect(failureOf(day('hôm qua\n')).received).toBe('hôm qua');
    expect(failureOf(day('a\nb')).received).toBe('a ↵ b');
    const hundred = 'x'.repeat(100);
    expect(failureOf(day(hundred)).received).toBe(hundred);
    const longer = failureOf(day('x'.repeat(101))).received;
    expect(longer).toHaveLength(100);
    expect(longer.endsWith('…')).toBe(true);
  });
});

describe('parseDateCell: Excel serial dates (1900 system)', () => {
  const serial = (value: number) => parseDateCell(value, TODAY);

  it('counts day 1 as 1 January 1900', () => {
    expect(serial(1)).toEqual({ ok: true, date: utcDay('1900-01-01') });
  });

  it('keeps the 1900 leap-year bug: day 60 is the 29 February 1900 that never was, 59 and 61 are on either side', () => {
    expect(serial(59)).toEqual({ ok: true, date: utcDay('1900-02-28') });
    expect(failureOf(serial(60)).code).toBe(CELL_PARSE_ERROR.DATE_NOT_A_DAY);
    expect(serial(61)).toEqual({ ok: true, date: utcDay('1900-03-01') });
  });

  it('is on the 30 December 1899 base from day 61 onwards', () => {
    expect(serial(25569)).toEqual({ ok: true, date: utcDay('1970-01-01') });
    expect(serial(36526)).toEqual({ ok: true, date: utcDay('2000-01-01') });
    expect(serial(36367)).toEqual({ ok: true, date: utcDay('1999-07-26') });
    expect(serial(43167)).toEqual({ ok: true, date: utcDay('2018-03-08') });
  });

  it('drops the time of day and does not round a late hour up to the next day', () => {
    expect(serial(43167.75)).toEqual({ ok: true, date: utcDay('2018-03-08') });
    expect(serial(43167.999)).toEqual({ ok: true, date: utcDay('2018-03-08') });
    expect(serial(59.5)).toEqual({ ok: true, date: utcDay('1900-02-28') });
  });

  it('ends at day 2958465, 31 December 9999', () => {
    expect(serial(2958465)).toEqual({ ok: true, date: utcDay('9999-12-31') });
    expect(serial(2958465.9)).toEqual({ ok: true, date: utcDay('9999-12-31') });
    expect(failureOf(serial(2958466)).code).toBe(
      CELL_PARSE_ERROR.DATE_YEAR_OUT_OF_RANGE,
    );
  });

  it('refuses day 0 and everything below, however small the fraction', () => {
    for (const value of [0, 0.9, -1, -43167]) {
      expect(failureOf(serial(value)).code).toBe(
        CELL_PARSE_ERROR.DATE_YEAR_OUT_OF_RANGE,
      );
    }
  });

  it('refuses a number that is not a number, saying the cell value is not supported', () => {
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY]) {
      const failure = failureOf(serial(value));
      expect(failure.code).toBe(CELL_PARSE_ERROR.VALUE_UNSUPPORTED);
      expect(failure.part).toBe('DATE');
    }
  });
});

describe('parseDateCell: date objects and other kinds of cell', () => {
  it('reads a date at midnight UTC as the day it is', () => {
    expect(parseDateCell(utcDay('2018-03-08'), TODAY)).toEqual({
      ok: true,
      date: utcDay('2018-03-08'),
    });
  });

  it('reads the UTC day of a date with a time, as Excel shows the day of the serial', () => {
    expect(parseDateCell(new Date('2018-03-08T17:30:00.000Z'), TODAY)).toEqual({
      ok: true,
      date: utcDay('2018-03-08'),
    });
    expect(parseDateCell(new Date('2018-03-08T23:59:59.999Z'), TODAY)).toEqual({
      ok: true,
      date: utcDay('2018-03-08'),
    });
  });

  it('returns a date at midnight UTC, the shape the register stores (never a time of day)', () => {
    const result = parseDateCell('05/12/2026', TODAY);
    expect(result).toMatchObject({ ok: true });
    expect((result as { date: Date }).date.toISOString()).toBe(
      '2026-12-05T00:00:00.000Z',
    );
  });

  it('refuses the date Excel gives to day 0, and years above 9999', () => {
    expect(failureOf(parseDateCell(utcDay('1899-12-30'), TODAY)).code).toBe(
      CELL_PARSE_ERROR.DATE_YEAR_OUT_OF_RANGE,
    );
    expect(
      failureOf(parseDateCell(new Date(Date.UTC(10000, 0, 1)), TODAY)).code,
    ).toBe(CELL_PARSE_ERROR.DATE_YEAR_OUT_OF_RANGE);
  });

  it('refuses an invalid Date, a boolean, an error cell and an object it does not know', () => {
    for (const value of [
      new Date(Number.NaN),
      true,
      false,
      { error: '#REF!' },
      {},
      { formula: 'A1+1' },
      10n,
    ]) {
      const failure = failureOf(parseDateCell(value, TODAY));
      expect(failure.code).toBe(CELL_PARSE_ERROR.VALUE_UNSUPPORTED);
      expect(failure.part).toBe('DATE');
    }
  });

  it('shows what an unsupported cell held when that is a short value, and nothing for an object', () => {
    expect(failureOf(parseDateCell(true, TODAY)).received).toBe('true');
    expect(failureOf(parseDateCell({ error: '#REF!' }, TODAY)).received).toBe(
      '#REF!',
    );
    expect(failureOf(parseDateCell({}, TODAY)).received).toBe('');
    expect(failureOf(parseDateCell(new Date(Number.NaN), TODAY)).received).toBe(
      'Invalid Date',
    );
  });

  it('treats an empty cell as no date, not as a failure', () => {
    for (const value of [null, undefined, '', '   ', '\n', '\u00A0\u200B']) {
      expect(parseDateCell(value, TODAY)).toEqual({ ok: true, date: null });
    }
  });

  it('reads rich text, a formula result, and a link by the text they show', () => {
    expect(
      parseDateCell(
        { richText: [{ text: '26/7/' }, { font: {}, text: '1999' }, {}] },
        TODAY,
      ),
    ).toEqual({ ok: true, date: utcDay('1999-07-26') });
    expect(
      parseDateCell({ formula: 'A1', result: '26/7/1999' }, TODAY),
    ).toEqual({ ok: true, date: utcDay('1999-07-26') });
    expect(
      parseDateCell({ sharedFormula: 'A1', result: 36367 }, TODAY),
    ).toEqual({ ok: true, date: utcDay('1999-07-26') });
    expect(
      parseDateCell({ formula: 'A1', result: utcDay('1999-07-26') }, TODAY),
    ).toEqual({ ok: true, date: utcDay('1999-07-26') });
    expect(
      parseDateCell({ text: '26/7/1999', hyperlink: 'mailto:x' }, TODAY),
    ).toEqual({ ok: true, date: utcDay('1999-07-26') });
  });

  it('reads a formula that holds no value yet as no cell it can trust, and one that holds an empty value as empty', () => {
    expect(failureOf(parseDateCell({ formula: 'A1' }, TODAY)).code).toBe(
      CELL_PARSE_ERROR.VALUE_UNSUPPORTED,
    );
    expect(parseDateCell({ formula: 'A1', result: null }, TODAY)).toEqual({
      ok: true,
      date: null,
    });
    expect(
      failureOf(
        parseDateCell({ formula: 'A1', result: { error: '#REF!' } }, TODAY),
      ).code,
    ).toBe(CELL_PARSE_ERROR.VALUE_UNSUPPORTED);
  });
});

describe('parseDecisionNumberCell', () => {
  const number = (value: unknown) => parseDecisionNumberCell(value);

  it('keeps a decision number as it is written, case and punctuation included', () => {
    expect(number('1949A/QĐ-ĐTTH')).toEqual({
      ok: true,
      number: '1949A/QĐ-ĐTTH',
    });
    expect(number('22/qđ')).toEqual({ ok: true, number: '22/qđ' });
  });

  it('trims the ends and gathers runs of blanks into one space', () => {
    expect(number('  22/qđ ')).toEqual({ ok: true, number: '22/qđ' });
    expect(number('105 \u00A0\t /QĐ')).toEqual({ ok: true, number: '105 /QĐ' });
  });

  it('drops zero-width characters and puts accents in one form, so the same number matches however it was typed', () => {
    expect(number('12/QD-é')).toEqual({ ok: true, number: '12/QD-é' });
    expect(number('12\u200B/QĐ')).toEqual({ ok: true, number: '12/QĐ' });
  });

  it('reads a numeric cell as the whole number it holds', () => {
    expect(number(149)).toEqual({ ok: true, number: '149' });
    expect(number(0)).toEqual({ ok: true, number: '0' });
    expect(number(Number.MAX_SAFE_INTEGER)).toEqual({
      ok: true,
      number: '9007199254740991',
    });
  });

  it('refuses a number with a fraction, a negative one, and one too big to be exact', () => {
    for (const value of [47.5, -1, Number.MAX_SAFE_INTEGER + 2, 1e21]) {
      const failure = failureOf(number(value));
      expect(failure.code).toBe(CELL_PARSE_ERROR.VALUE_UNSUPPORTED);
      expect(failure.part).toBe('NUMBER');
    }
  });

  it('treats an empty cell as no number', () => {
    for (const value of [null, undefined, '', '  ', '\n']) {
      expect(number(value)).toEqual({ ok: true, number: null });
    }
  });

  it('ignores a blank line around the number but refuses a second line of text', () => {
    expect(number('47\n')).toEqual({ ok: true, number: '47' });
    expect(number('\n47\r\n')).toEqual({ ok: true, number: '47' });
    const failure = failureOf(number('47\n11/01/2000'));
    expect(failure).toEqual({
      ok: false,
      code: CELL_PARSE_ERROR.TOO_MANY_LINES,
      part: 'NUMBER',
      received: '47 ↵ 11/01/2000',
    });
  });

  it('refuses a date, which Excel makes of a number typed like 22/7', () => {
    const failure = failureOf(number(utcDay('2026-07-22')));
    expect(failure.code).toBe(CELL_PARSE_ERROR.VALUE_UNSUPPORTED);
    expect(failure.part).toBe('NUMBER');
    expect(failure.received).toBe('2026-07-22');
  });

  it('refuses a boolean and an error cell', () => {
    expect(failureOf(number(true)).code).toBe(
      CELL_PARSE_ERROR.VALUE_UNSUPPORTED,
    );
    expect(failureOf(number({ error: '#N/A' })).received).toBe('#N/A');
  });

  it('reads rich text and a formula result like text', () => {
    expect(number({ richText: [{ text: '47' }, { text: '/QĐ' }] })).toEqual({
      ok: true,
      number: '47/QĐ',
    });
    expect(number({ formula: 'A1', result: 47 })).toEqual({
      ok: true,
      number: '47',
    });
  });
});

describe('parseNumberAndDateCell', () => {
  const pair = (value: unknown, today: Date = TODAY) =>
    parseNumberAndDateCell(value, today);

  it('reads an empty cell as no number and no date', () => {
    for (const value of [null, undefined, '', ' \n ']) {
      expect(pair(value)).toEqual({ ok: true, number: null, date: null });
    }
  });

  it('reads every kind of line break Excel and its writers use between the number and the date', () => {
    for (const text of [
      '47\n11/01/2000',
      '47\r\n11/01/2000',
      '47\r11/01/2000',
    ]) {
      expect(pair(text)).toEqual({
        ok: true,
        number: '47',
        date: utcDay('2000-01-11'),
      });
    }
  });

  it('ignores blanks around each line, and a line break after the date', () => {
    expect(pair('  47 \u00A0\n\t11/01/2000  \n')).toEqual({
      ok: true,
      number: '47',
      date: utcDay('2000-01-11'),
    });
  });

  it('reads a number with no date, with or without a trailing line break', () => {
    expect(pair('47')).toEqual({ ok: true, number: '47', date: null });
    expect(pair('47\n')).toEqual({ ok: true, number: '47', date: null });
    expect(pair('1949A/QĐ-ĐTTH')).toEqual({
      ok: true,
      number: '1949A/QĐ-ĐTTH',
      date: null,
    });
  });

  it('reads a line that is only a date as a date, whatever separator and year length it has', () => {
    expect(pair('26/7/1999')).toEqual({
      ok: true,
      number: null,
      date: utcDay('1999-07-26'),
    });
    expect(pair('26.7.99')).toEqual({
      ok: true,
      number: null,
      date: utcDay('1999-07-26'),
    });
  });

  it('refuses a line that is only a date but not a day that exists, saying so', () => {
    expect(failureOf(pair('31/02/2020'))).toEqual({
      ok: false,
      code: CELL_PARSE_ERROR.DATE_NOT_A_DAY,
      part: 'DATE',
      received: '31/02/2020',
    });
  });

  it('reads a decision number that merely has slashes as a number, not as a date', () => {
    for (const text of [
      '105/QĐ',
      '12/2020',
      '12/03/2020/QĐ-CA',
      'QĐ 12/2020',
    ]) {
      expect(pair(text)).toEqual({ ok: true, number: text, date: null });
    }
  });

  it('refuses a number and a date on one line, with no line break between them, and says so', () => {
    for (const text of ['47 11/01/2000', '105/QĐ  02.06.2026', '47 11/01/00']) {
      const failure = failureOf(pair(text));
      expect(failure.code).toBe(CELL_PARSE_ERROR.NUMBER_CONTAINS_DATE);
      expect(failure.part).toBe('CELL');
      expect(failure.received).toBe(text.replace(/\s+/g, ' '));
    }
  });

  it('refuses a cell of more than two lines, and a blank line before the date', () => {
    for (const text of [
      '47\n11/01/2000\nghi chú',
      '47\n\n11/01/2000',
      '\n\n11/01/2000',
    ]) {
      const failure = failureOf(pair(text));
      expect(failure.code).toBe(CELL_PARSE_ERROR.TOO_MANY_LINES);
      expect(failure.part).toBe('CELL');
    }
  });

  it('names the date as the part at fault when the second line is not one, even with no number', () => {
    const failure = failureOf(pair('\nsau'));
    expect(failure).toEqual({
      ok: false,
      code: CELL_PARSE_ERROR.DATE_UNREADABLE,
      part: 'DATE',
      received: 'sau',
    });
  });

  it('passes the two-digit year rule and the year range of the date through', () => {
    expect(pair('47\n11/01/00')).toEqual({
      ok: true,
      number: '47',
      date: utcDay('2000-01-11'),
    });
    expect(failureOf(pair('47\n11/01/1800')).code).toBe(
      CELL_PARSE_ERROR.DATE_YEAR_OUT_OF_RANGE,
    );
    expect(pair('47\n11/01/27', NEW_YEAR_IN_VN)).toEqual({
      ok: true,
      number: '47',
      date: utcDay('2027-01-11'),
    });
  });

  it('reads a numeric cell as a number, never as a serial date: that is a "Số" cell', () => {
    expect(pair(47)).toEqual({ ok: true, number: '47', date: null });
    expect(pair(43167)).toEqual({ ok: true, number: '43167', date: null });
  });

  it('refuses a numeric cell that is not a whole number, naming the number as the part at fault', () => {
    const failure = failureOf(pair(47.5));
    expect(failure.code).toBe(CELL_PARSE_ERROR.VALUE_UNSUPPORTED);
    expect(failure.part).toBe('NUMBER');
  });

  it('reads a date cell as a date', () => {
    expect(pair(utcDay('1999-07-26'))).toEqual({
      ok: true,
      number: null,
      date: utcDay('1999-07-26'),
    });
  });

  it('refuses a date cell outside the years Excel holds, naming the date', () => {
    const failure = failureOf(pair(utcDay('1899-12-30')));
    expect(failure.code).toBe(CELL_PARSE_ERROR.DATE_YEAR_OUT_OF_RANGE);
    expect(failure.part).toBe('DATE');
  });

  it('refuses a boolean, an error cell and an invalid date as a cell it cannot read', () => {
    for (const value of [true, { error: '#REF!' }, new Date(Number.NaN)]) {
      const failure = failureOf(pair(value));
      expect(failure.code).toBe(CELL_PARSE_ERROR.VALUE_UNSUPPORTED);
      expect(failure.part).toBe('CELL');
    }
  });

  it('reads rich text by the text it shows', () => {
    expect(
      pair({ richText: [{ text: '47\n' }, { text: '11/01/2000' }] }),
    ).toEqual({ ok: true, number: '47', date: utcDay('2000-01-11') });
  });

  it('accents in one form and no zero-width characters in the number', () => {
    expect(pair('12/QD-é\u200B\n11/01/2000')).toEqual({
      ok: true,
      number: '12/QD-é',
      date: utcDay('2000-01-11'),
    });
  });
});

describe('the codes of a cell that cannot be read', () => {
  it('are in the STAY_IMPORT namespace the import screen translates, and no two are alike', () => {
    const codes = Object.values(CELL_PARSE_ERROR);
    expect(new Set(codes).size).toBe(codes.length);
    for (const code of codes) expect(code).toMatch(/^STAY_IMPORT_[A-Z_]+$/);
  });
});

describe('a received value cut to its length keeps whole characters', () => {
  /** True when every surrogate has its other half: what JSON of the database takes. */
  const wellFormed = (text: string) =>
    !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(
      text,
    );

  it('an emoji on the cut is dropped whole, never halved', () => {
    const cell = `${'a'.repeat(98)}😀bbbb`;
    const failure = parseDateCell(cell, TODAY) as CellFailure;
    expect(failure.received.length).toBeLessThanOrEqual(RECEIVED_MAX_LENGTH);
    expect(wellFormed(failure.received)).toBe(true);
    expect(failure.received).toBe(`${'a'.repeat(98)}…`);
  });

  it('cutText: a pair before the cut is kept, a text within the length is as it is', () => {
    expect(cutText(`${'a'.repeat(97)}😀bbbb`, 100)).toBe(
      `${'a'.repeat(97)}😀…`,
    );
    expect(cutText('short', 100)).toBe('short');
    expect(cutText(`${'a'.repeat(4)}😀`, 5)).toBe('aaaa…');
  });
});

describe('parseReceivedAndOccurredCell: the cell "Ngày tiếp nhận nguồn tin/ Ngày xảy ra"', () => {
  const read = (raw: unknown) => parseReceivedAndOccurredCell(raw, TODAY);
  const RECEIVED = utcDay('2026-03-01');
  const OCCURRED = utcDay('2026-02-15');

  it('one date alone is the day of the offence (G-01): as text, as a date cell, as a serial', () => {
    for (const raw of ['15/02/2026', '15-02-2026', OCCURRED, 46068])
      expect(read(raw)).toMatchObject({
        ok: true,
        received: null,
        occurred: OCCURRED,
      });
  });

  it.each(['\n', '\r\n', ' - ', '-', '/ ', '/', '; ', ';', ', ', ' – '])(
    'two dates separated by %j are the date of receipt, then the day of the offence',
    (separator) => {
      expect(read(`01/03/2026${separator}15/02/2026`)).toMatchObject({
        ok: true,
        received: RECEIVED,
        occurred: OCCURRED,
      });
    },
  );

  it('a "-" on one of the two lines leaves that date empty', () => {
    expect(read('01/03/2026\n-')).toMatchObject({
      ok: true,
      received: RECEIVED,
      occurred: null,
    });
    for (const raw of ['-\n15/02/2026', '\n15/02/2026'])
      expect(read(raw)).toMatchObject({
        ok: true,
        received: null,
        occurred: OCCURRED,
      });
  });

  it('an empty cell holds neither date', () => {
    for (const raw of [null, '', '  '])
      expect(read(raw)).toMatchObject({
        ok: true,
        received: null,
        occurred: null,
      });
  });

  it.each([
    'ngày một',
    '-',
    '01/03/2026 15/02/2026',
    '01/03/2026 và 15/02/2026',
    '01/03/2026\nhôm qua',
    '01/03/2026\n15/02/2026\n01/01/2026',
  ])('%j is refused with the code that says how to write the cell', (raw) => {
    expect(failureOf(read(raw)).code).toBe(
      CELL_PARSE_ERROR.DATE_PAIR_UNREADABLE,
    );
  });

  it('a day that is not in the calendar keeps its own code', () => {
    for (const raw of ['31/02/2026', '01/03/2026 - 31/02/2026'])
      expect(failureOf(read(raw)).code).toBe(CELL_PARSE_ERROR.DATE_NOT_A_DAY);
  });
});
