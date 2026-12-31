import { phoneDigits } from './ward-phone-search';

describe('phoneDigits: a phone is searched by its digits, however it is typed', () => {
  it.each([
    ['0900 000 123', '0900000123'],
    ['0900.000.123', '0900000123'],
    ['0900-000-123', '0900000123'],
    ['+84900000123', '0900000123'],
    ['+84 900 000 123', '0900000123'],
    ['+84 0900 000 123', '0900000123'],
    ['84900000123', '0900000123'],
    ['0900\u00a0000\u00a0123', '0900000123'],
    ['0123', '0123'],
    // The start of an international number, still being typed.
    ['+84 900', '0900'],
    // Part of a number: not the country code.
    ['8400', '8400'],
  ])('%s -> %s', (typed, digits) => expect(phoneDigits(typed)).toBe(digits));

  it.each(['', '12', '090', 'Nguyễn', '2026-1a', '0900 abc'])('%s is not one', (typed) => expect(phoneDigits(typed)).toBeNull());
});
