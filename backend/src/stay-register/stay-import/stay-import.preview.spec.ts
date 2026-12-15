import { StaySource } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import * as ExcelJS from 'exceljs';
import { StayEntryFieldsDto } from '../dto/create-stay-entry.dto';
import { STAY_ENTRY_TEXT_MAX } from '../stay-entry.limits';
import { requiredFieldsFor } from '../stay-entry.rules';
import {
  RECEIVED_MAX_LENGTH,
  CELL_PARSE_ERROR,
  parseDateCell,
  parseDecisionNumberCell,
  parseNumberAndDateCell,
  parseReceivedAndOccurredCell,
} from './cell-parsers';
import {
  STAY_IMPORT_SHEETS,
  columnsOf,
  readDataRows,
  type ColumnValue,
  type PlacedColumn,
} from './sheet-layout';
import {
  CELL_PARSER_OF_KIND,
  articleOf,
  limitationInFile,
  safeText,
  severityOf,
  shownText,
  zipMemberNames,
} from './stay-import.preview';
import { safeCellValue } from './stay-import.file';
import { buildImportTemplate } from './template';

const TODAY = new Date('2026-12-13T03:00:00.000Z');
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

/** The fields a column fills (two for a "number ↵ date" cell). */
const fieldsOf = (column: PlacedColumn): string[] => {
  const value = column.value;
  if (value.kind === 'ROW_NUMBER') return [];
  if (value.kind === 'NUMBER_AND_DATE')
    return [value.number.field, value.date.field];
  if (value.kind === 'RECEIVED_AND_OCCURRED')
    return [value.received.field, value.occurred.field];
  return [value.target.field];
};

describe('every kind of column has its reader (gate)', () => {
  /** The kinds the preview reads itself: a free text, the four levels, a year; the row number is not read. */
  const READ_BY_THE_PREVIEW: ColumnValue['kind'][] = [
    'ROW_NUMBER',
    'TEXT',
    'SEVERITY',
    'YEAR',
  ];

  it('the number, the date and the "number ↵ date" cells are read by the readers of cell-parsers.ts', () => {
    expect(CELL_PARSER_OF_KIND).toEqual({
      CODE: parseDecisionNumberCell,
      DATE: parseDateCell,
      NUMBER_AND_DATE: parseNumberAndDateCell,
      RECEIVED_AND_OCCURRED: parseReceivedAndOccurredCell,
    });
  });

  it('every kind the declaration uses is read by one of the two, never by both', () => {
    const used = new Set(
      STAY_IMPORT_SHEETS.flatMap((sheet) =>
        columnsOf(sheet).map((column) => column.value.kind),
      ),
    );
    for (const kind of used) {
      const byParser = kind in CELL_PARSER_OF_KIND;
      expect([kind, byParser || READ_BY_THE_PREVIEW.includes(kind)]).toEqual([
        kind,
        true,
      ]);
      expect([kind, byParser && READ_BY_THE_PREVIEW.includes(kind)]).toEqual([
        kind,
        false,
      ]);
    }
  });
});

describe('the required columns of the declaration are the cells BR-27 requires of an Excel row (AC-59)', () => {
  /** BR-27 for an Excel row: the six of the form without the decision number; the kind of record is the sheet's. */
  const REQUIRED = requiredFieldsFor(StaySource.EXCEL, 'CREATE').filter(
    (field) => field !== 'recordKind',
  );

  it.each(STAY_IMPORT_SHEETS.map((sheet) => [sheet.name, sheet] as const))(
    '%s',
    (_, sheet) => {
      const required = columnsOf(sheet).filter((c) => c.required === true);
      expect(required.flatMap(fieldsOf).sort()).toEqual([...REQUIRED].sort());
      // The decision number and the officer may be missing; no "number ↵ date" cell is required.
      expect(REQUIRED).not.toContain('decisionNumber');
      for (const column of required)
        expect(column.value.kind).not.toBe('NUMBER_AND_DATE');
    },
  );
});

describe('what a cell names', () => {
  it.each([
    ['NT', 'NGHIEM_TRONG'],
    ['int', 'IT_NGHIEM_TRONG'],
    ['RNT', 'RAT_NGHIEM_TRONG'],
    ['ĐBNT', 'DAC_BIET_NGHIEM_TRONG'],
    ['dbnt', 'DAC_BIET_NGHIEM_TRONG'],
    ['Ít nghiêm trọng', 'IT_NGHIEM_TRONG'],
    ['  Rất   nghiêm trọng ', 'RAT_NGHIEM_TRONG'],
    ['dac biet nghiem trong', 'DAC_BIET_NGHIEM_TRONG'],
  ])('the severity %j is %s', (text, level) => {
    expect(severityOf(text)).toBe(level);
  });

  it.each(['Hơi nghiêm trọng', 'N T', 'Nghiêm trọng lắm', ''])(
    'the severity %j is none of the four',
    (text) => {
      expect(severityOf(text)).toBeUndefined();
    },
  );

  it.each([
    ['173', 173],
    ['Điều 173', 173],
    ['điều  173', 173],
    ['Đ.173', 173],
    ['D 142', 142],
  ])('the article %j is %i', (text, article) => {
    expect(articleOf(text)).toBe(article);
  });

  it.each(['Điều', '173a', 'khoản 1 Điều 173', '12345', 'Tội trộm cắp'])(
    'the article %j is not one',
    (text) => {
      expect(articleOf(text)).toBeUndefined();
    },
  );
});

describe('the limitation date a file writes (AC-58)', () => {
  it('a date cell, a date text and an empty cell', () => {
    expect(limitationInFile(day('2028-03-08'), TODAY)).toEqual({
      date: day('2028-03-08'),
    });
    expect(limitationInFile('08/03/2030', TODAY)).toEqual({
      date: day('2030-03-08'),
    });
    expect(limitationInFile(null, TODAY)).toEqual({ date: null });
  });

  it('a formula by its result', () => {
    expect(
      limitationInFile(
        { formula: 'DATE(2028,3,8)', result: day('2028-03-08') },
        TODAY,
      ),
    ).toEqual({ date: day('2028-03-08') });
  });

  it.each([
    [
      'a formula on a deleted column (#REF!) handed over as an invalid date',
      { formula: 'X', result: new Date(Number.NaN) },
    ],
    ['a formula without a result', { formula: 'X' }],
    ['a shared formula without a result', { sharedFormula: 'M5' }],
    [
      'a formula whose result is an error',
      { formula: 'X', result: { error: '#REF!' } },
    ],
    ['an error value', { error: '#VALUE!' }],
  ])('%s is no value at all', (_, raw) => {
    expect(limitationInFile(raw, TODAY)).toEqual({ date: null });
  });

  it('any other cell that cannot be read is said, with what it holds', () => {
    expect(limitationInFile('không rõ', TODAY)).toEqual({
      date: null,
      unreadable: 'không rõ',
    });
    expect(parseDateCell('không rõ', TODAY)).toMatchObject({
      code: CELL_PARSE_ERROR.DATE_UNREADABLE,
    });
  });
});

describe('the members of a zip', () => {
  it('lists the parts of a workbook from its central directory', async () => {
    const names = zipMemberNames(await buildImportTemplate());
    expect(names).toEqual(
      expect.arrayContaining([
        '[Content_Types].xml',
        'xl/workbook.xml',
        'xl/worksheets/sheet1.xml',
      ]),
    );
  });

  it('lists nothing of bytes that are no zip', () => {
    expect(zipMemberNames(Buffer.from('STT;Tội danh\n'))).toEqual([]);
  });

  it('a signature in the last 21 bytes is no end-of-directory record (it would be read past the end)', () => {
    const bytes = Buffer.concat([
      Buffer.alloc(30),
      Buffer.from([0x50, 0x4b, 0x05, 0x06]),
    ]);
    expect(zipMemberNames(bytes)).toEqual([]);
  });

  it('a directory that points past the end lists nothing rather than reading outside the bytes', () => {
    const bytes = Buffer.alloc(40);
    bytes.writeUInt32LE(0x06054b50, 10);
    bytes.writeUInt32LE(1000, 10 + 12);
    bytes.writeUInt32LE(5, 10 + 16);
    expect(zipMemberNames(bytes)).toEqual([]);
  });
});

describe('text taken from a file', () => {
  it('drops NUL and lone surrogates, keeps a well-formed pair', () => {
    expect(safeText('a\u0000b\uD800c\uDC00d😀')).toBe('abcd😀');
  });

  it('makes every text in a cell value safe: rich text, a text result, the text of a link; other values as they are', () => {
    const date = new Date('2026-01-01T00:00:00.000Z');
    expect(safeCellValue('a\u0000b')).toBe('ab');
    expect(
      safeCellValue({ richText: [{ text: 'x\u0000' }, { text: 'y' }] }),
    ).toEqual({ richText: [{ text: 'x' }, { text: 'y' }] });
    expect(safeCellValue({ formula: 'A1', result: 'r\uD800' })).toEqual({
      formula: 'A1',
      result: 'r',
    });
    const numeric = { formula: 'A1', result: 3 };
    expect(safeCellValue(numeric)).toBe(numeric);
    expect(safeCellValue({ text: 'l\u0000', hyperlink: 'http://x' })).toEqual({
      text: 'l',
      hyperlink: 'http://x',
    });
    const error = { error: '#REF!' } as ExcelJS.CellValue;
    expect(safeCellValue(error)).toBe(error);
    expect(safeCellValue(date)).toBe(date);
    expect(safeCellValue(7)).toBe(7);
    expect(safeCellValue(null)).toBeNull();
  });

  it('cutting a cell never halves an emoji (a lone surrogate the database refuses)', () => {
    const shown = shownText(`${'a'.repeat(98)}😀bbbb`);
    expect(shown).toBe(`${'a'.repeat(98)}…`);
    expect(safeText(shown)).toBe(shown);
  });

  it('shows a cell on one line, cut to 100 characters', () => {
    const shown = shownText(`${'x'.repeat(150)}\nnext`);
    expect(shown).toHaveLength(RECEIVED_MAX_LENGTH);
    expect(shownText('a\n  b ')).toBe('a ↵ b');
  });
});

describe('the length limits of an entry are one declaration (DTO and import)', () => {
  it.each(
    Object.entries(STAY_ENTRY_TEXT_MAX).filter(
      ([f]) => f !== 'custodyOfficerName',
    ),
  )(
    'the form refuses %s one character over %i, and takes it at the limit',
    async (field, max) => {
      const errorsOf = (length: number) =>
        validate(
          plainToInstance(StayEntryFieldsDto, { [field]: 'x'.repeat(length) }),
        );
      expect(await errorsOf(max)).toEqual([]);
      expect((await errorsOf(max + 1)).map((e) => e.property)).toEqual([field]);
    },
  );
});

describe('the data rows of a sheet', () => {
  it('a row holding only the limitation formula the template may carry is not one', async () => {
    const layout = STAY_IMPORT_SHEETS[0];
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load((await buildImportTemplate()) as never);
    const sheet = workbook.getWorksheet(layout.name)!;
    const limitation = columnsOf(layout).find(
      (c) => c.key === 'limitationEndsOn',
    )!;
    sheet.getCell(`${limitation.letter}5`).value = {
      formula: 'DATE(1910,1,1)',
      result: day('1910-01-01'),
    };
    sheet.getCell(`${limitation.letter}6`).value = day('2030-01-01');
    sheet.getCell('D6').value = 'nội dung';
    expect(readDataRows(sheet, layout).map((r) => r.rowNumber)).toEqual([6]);
  });
});
