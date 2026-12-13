import { StaySource } from '@prisma/client';
import { requiredFieldsFor } from '../stay-entry.rules';
import {
  CELL_PARSE_ERROR,
  parseDateCell,
  parseDecisionNumberCell,
  parseNumberAndDateCell,
} from './cell-parsers';
import {
  STAY_IMPORT_SHEETS,
  columnsOf,
  type ColumnValue,
  type PlacedColumn,
} from './sheet-layout';
import {
  CELL_PARSER_OF_KIND,
  articleOf,
  limitationInFile,
  severityOf,
  zipMemberNames,
} from './stay-import.preview';
import { buildImportTemplate } from './template';

const TODAY = new Date('2026-12-13T03:00:00.000Z');
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

/** The fields a column fills (two for a "number ↵ date" cell). */
const fieldsOf = (column: PlacedColumn): string[] => {
  const value = column.value;
  if (value.kind === 'ROW_NUMBER') return [];
  if (value.kind === 'NUMBER_AND_DATE')
    return [value.number.field, value.date.field];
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
});
