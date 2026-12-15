import { describe, it, expect } from 'vitest';
import { StayRegisterKind } from '@/shared/enums/generated';
import {
  accusedCellLabel,
  accusedErrorsOf,
  accusedRowsFrom,
  blankAccusedRow,
  hiddenAccusedColumns,
  sameAccused,
  toAccusedInput,
  validateAccused,
  type AccusedRow,
} from '../accusedModel';
import type { StayEntryAccused } from '../types';

/**
 * The list of accused as the form edits it (AC-19): strings for every cell, a stable key per row, and the conversions to
 * and from the wire. Pure.
 */
const stored = (over: Partial<StayEntryAccused> = {}): StayEntryAccused => ({
  id: 'a1',
  entryId: 'e1',
  fullName: 'Nguyễn Văn A',
  birthYear: 1980,
  prosecutionDecisionNumber: '12/QĐ-KT',
  prosecutionDecisionDate: '2084-02-01T00:00:00.000Z',
  stayDecisionNumber: '7/QĐ-TĐC',
  stayDecisionDate: '2084-03-01T00:00:00.000Z',
  subjectId: 's1',
  position: 1,
  ...over,
});

const row = (over: Partial<AccusedRow> = {}): AccusedRow => ({ ...blankAccusedRow(), ...over });

describe('accusedRowsFrom', () => {
  it('turns the stored rows into text cells in the stored order, days cut to the day', () => {
    const rows = accusedRowsFrom([stored({ id: 'b', position: 2, fullName: 'B' }), stored()]);
    expect(rows.map((r) => r.fullName)).toEqual(['Nguyễn Văn A', 'B']);
    expect(rows[0]).toMatchObject({
      id: 'a1',
      birthYear: '1980',
      prosecutionDecisionNumber: '12/QĐ-KT',
      prosecutionDecisionDate: '2084-02-01',
      stayDecisionDate: '2084-03-01',
      subjectId: 's1',
    });
  });

  it('empty cells are empty strings, a row without a year has none', () => {
    const [r] = accusedRowsFrom([
      stored({ birthYear: null, prosecutionDecisionNumber: null, prosecutionDecisionDate: null, subjectId: null }),
    ]);
    expect(r).toMatchObject({ birthYear: '', prosecutionDecisionNumber: '', prosecutionDecisionDate: '', subjectId: '' });
  });

  it('gives every row its own key, kept when the list is read again from the same rows', () => {
    const rows = accusedRowsFrom([stored(), stored({ id: 'b' })]);
    expect(new Set(rows.map((r) => r.key)).size).toBe(2);
  });
});

describe('sameAccused', () => {
  it('compares what the person would see, not the keys', () => {
    const a = accusedRowsFrom([stored()]);
    const b = accusedRowsFrom([stored()]);
    expect(sameAccused(a, b)).toBe(true);
    expect(sameAccused(a, [{ ...b[0], fullName: 'Other' }])).toBe(false);
    expect(sameAccused(a, [])).toBe(false);
    expect(sameAccused(accusedRowsFrom([stored(), stored({ id: 'b' })]), accusedRowsFrom([stored({ id: 'b' }), stored()]))).toBe(false);
  });

  it('a blank new row is a change: it has to be said or removed before leaving', () => {
    expect(sameAccused([], [blankAccusedRow()])).toBe(false);
  });
});

describe('toAccusedInput', () => {
  it('sends every row whole: the id of a stored one, trimmed text, a year as a number, blank as null', () => {
    const input = toAccusedInput(
      [
        row({ id: 'a1', fullName: '  Nguyễn Văn A ', birthYear: '1980', prosecutionDecisionNumber: ' 12/QĐ ', stayDecisionDate: '2084-03-01' }),
        row({ fullName: 'B' }),
      ],
      new Set(),
    );
    expect(input).toEqual([
      {
        id: 'a1',
        fullName: 'Nguyễn Văn A',
        birthYear: 1980,
        prosecutionDecisionNumber: '12/QĐ',
        prosecutionDecisionDate: null,
        stayDecisionNumber: null,
        stayDecisionDate: '2084-03-01',
        subjectId: null,
      },
      {
        fullName: 'B',
        birthYear: null,
        prosecutionDecisionNumber: null,
        prosecutionDecisionDate: null,
        stayDecisionNumber: null,
        stayDecisionDate: null,
        subjectId: null,
      },
    ]);
  });

  it('never sends a decision cell the person may not read, whatever the row holds', () => {
    const [sent] = toAccusedInput(
      [row({ id: 'a1', fullName: 'A', prosecutionDecisionNumber: 'x', stayDecisionDate: '2084-03-01' })],
      new Set(['prosecutionDecisionNumber', 'stayDecisionDate'] as const),
    );
    expect(sent.prosecutionDecisionNumber).toBeNull();
    expect(sent.stayDecisionDate).toBeNull();
  });
});

describe('hiddenAccusedColumns', () => {
  it('maps the hidden cells of the entry to the decision cells of the accused that follow them', () => {
    expect(hiddenAccusedColumns(['decisionNumber', 'prosecutionDecisionDate', 'note'])).toEqual(
      new Set(['stayDecisionNumber', 'prosecutionDecisionDate']),
    );
    expect(hiddenAccusedColumns([])).toEqual(new Set());
  });
});

describe('validateAccused', () => {
  const messages = (rows: AccusedRow[], thisYear = 2026) =>
    Object.fromEntries(Object.entries(validateAccused(rows, thisYear)).map(([key, errors]) => [key, Object.keys(errors)]));

  it('a name is required, spaces do not count', () => {
    const a = row({ fullName: '   ' });
    expect(messages([a])).toEqual({ [a.key]: ['fullName'] });
  });

  it('a year is 1900 to this year, whole; a row that fails says which cell', () => {
    for (const bad of ['1899', '2027', '19x0', '1980.5']) {
      const r = row({ fullName: 'A', birthYear: bad });
      expect(messages([r])).toEqual({ [r.key]: ['birthYear'] });
    }
    for (const good of ['', '1900', '2026']) expect(messages([row({ fullName: 'A', birthYear: good })])).toEqual({});
  });

  it('says nothing of a good list', () => {
    expect(validateAccused([row({ fullName: 'A' }), row({ fullName: 'B', birthYear: '1990' })], 2026)).toEqual({});
    expect(validateAccused([], 2026)).toEqual({});
  });
});

describe('accusedCellLabel', () => {
  it('names the decision of the stay as the register does', () => {
    expect(accusedCellLabel('stayDecisionNumber', StayRegisterKind.SUSPENSION)).toBe('Số QĐ tạm đình chỉ bị can');
    expect(accusedCellLabel('stayDecisionDate', StayRegisterKind.DISCONTINUATION)).toBe('Ngày QĐ đình chỉ bị can');
    expect(accusedCellLabel('fullName', StayRegisterKind.SUSPENSION)).toBe('Họ và tên');
  });
});

describe('accusedErrorsOf', () => {
  const rows = [row({ fullName: 'A' }), row({ fullName: '' }), row({ fullName: 'C' })];
  const refused = (details: Record<string, unknown>[]) => ({ code: 'X', message: 'sentence', details });

  it('puts a year out of range on the row its position names (counted from 1)', () => {
    expect(accusedErrorsOf(refused([{ field: 'birthYear', position: 3 }]), rows)).toEqual({ [rows[2].key]: { birthYear: 'sentence' } });
  });

  it('puts a missing name on the first row without one', () => {
    expect(Object.keys(accusedErrorsOf(refused([{ field: 'fullName' }]), rows))).toEqual([rows[1].key]);
  });

  it('leaves what is not about the rows to the banner, and a position past the list to nobody', () => {
    expect(accusedErrorsOf(refused([{ field: 'content' }, { field: 'birthYear', position: 9 }]), rows)).toEqual({});
  });
});
