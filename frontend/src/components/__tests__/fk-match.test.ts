import { describe, it, expect } from 'vitest';
import { matchesAbbreviation, smartMatch } from '../fk-match';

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

  it('does not match initials the words do not have', () => {
    expect(smartMatch('Tổ Thanh Đa', 'xyz')).toBe(false);
  });
});
