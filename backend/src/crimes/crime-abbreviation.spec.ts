import {
  abbreviateCrimeName,
  ABBREVIATION_MAX_LENGTH,
} from './crime-abbreviation';

describe('abbreviateCrimeName', () => {
  it('drops the leading word "Tội" and capitalises the rest', () => {
    expect(abbreviateCrimeName('Tội giết người')).toBe('Giết người');
  });

  it('is case-insensitive on the prefix and keeps the rest of the wording', () => {
    expect(abbreviateCrimeName('TỘI trộm cắp tài sản')).toBe(
      'Trộm cắp tài sản',
    );
    expect(abbreviateCrimeName('tội Cướp giật tài sản')).toBe(
      'Cướp giật tài sản',
    );
  });

  it('leaves a name without the prefix as it is, only trimmed', () => {
    expect(abbreviateCrimeName('  Cố ý gây thương tích  ')).toBe(
      'Cố ý gây thương tích',
    );
  });

  it('does not cut a word that merely starts with "tội"', () => {
    expect(abbreviateCrimeName('Tộiphạm')).toBe('Tộiphạm');
  });

  it('falls back to the whole name when nothing is left after the prefix', () => {
    expect(abbreviateCrimeName('Tội')).toBe('Tội');
    expect(abbreviateCrimeName('Tội   ')).toBe('Tội');
  });

  it('returns an empty string for an empty or missing name', () => {
    expect(abbreviateCrimeName('')).toBe('');
    expect(abbreviateCrimeName(null)).toBe('');
    expect(abbreviateCrimeName(undefined)).toBe('');
  });

  it('collapses inner whitespace', () => {
    expect(abbreviateCrimeName('Tội  lừa   đảo chiếm đoạt tài sản')).toBe(
      'Lừa đảo chiếm đoạt tài sản',
    );
  });

  it('cuts a very long name at a word boundary within the register cell limit', () => {
    const long = `Tội ${'từ '.repeat(120)}cuối`;
    const out = abbreviateCrimeName(long);
    expect(out.length).toBeLessThanOrEqual(ABBREVIATION_MAX_LENGTH);
    expect(out.endsWith(' ')).toBe(false);
    expect(out.startsWith('Từ từ')).toBe(true);
  });

  it('hard-cuts a single word longer than the limit', () => {
    const out = abbreviateCrimeName('x'.repeat(ABBREVIATION_MAX_LENGTH + 50));
    expect(out).toHaveLength(ABBREVIATION_MAX_LENGTH);
  });
});
