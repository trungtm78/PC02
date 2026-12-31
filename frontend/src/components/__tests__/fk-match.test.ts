import { describe, it, expect } from 'vitest';
import { matchesAbbreviation, matchesWordsInOrder, smartMatch } from '../fk-match';

describe('type-to-find matching (AC-80, BR-23)', () => {
  it('finds by initials typed without accents, "đ" typed as "d"', () => {
    expect(matchesAbbreviation('Tổ Thanh Đa', 'ttd')).toBe(true);
    expect(matchesAbbreviation('Ít nghiêm trọng', 'int')).toBe(true);
  });

  it('still finds by initials typed with their accents', () => {
    expect(matchesAbbreviation('Tổ Thanh Đa', 'ttđ')).toBe(true);
  });

  it('does not read one letter as initials', () => {
    expect(matchesAbbreviation('Tổ Thanh Đa', 't')).toBe(false);
  });

  /** BH-35: "to 7" found nothing and the picker offered to create a new unit. */
  it.each([
    ['to 7', 'Tổ công tác Số 7'],
    ['tổ 7', 'Tổ công tác Số 7'],
    ['TO7', 'Tổ công tác Số 7'],
    ['to so 7', 'Tổ công tác Số 7'],
    ['doi 4', 'Đội 4 (TT)'],
    ['doi4', 'Đội 4 (TT)'],
    ['to 10', 'Tổ công tác Số 10'],
  ])('finds a unit the way people type it: %s', (typed, unit) => {
    expect(smartMatch(unit, typed)).toBe(true);
  });

  it.each([
    ['to 1', 'Tổ công tác Số 10'],
    ['7 to', 'Tổ công tác Số 7'],
    ['to 7', 'Đội 7'],
  ])('does not take %s for %s', (typed, unit) => {
    expect(matchesWordsInOrder(unit, typed)).toBe(false);
  });

  it('does not match initials the words do not have', () => {
    expect(smartMatch('Tổ Thanh Đa', 'xyz')).toBe(false);
  });
});
