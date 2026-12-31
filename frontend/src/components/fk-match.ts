import { boDau, khopKhongDau as fuzzyMatch } from '@/lib/bo-dau';

/** "ttd" finds "Tổ Thanh Đa": the initials of the words, without accents, from two letters typed. */
export function matchesAbbreviation(text: string, query: string): boolean {
  if (!query || query.length < 2) return false;
  const initials = boDau(text)
    .split(/\s+/)
    .map((w) => w[0] ?? '')
    .join('');
  return initials.includes(boDau(query));
}

const wordsOf = (text: string): string[] => boDau(text).match(/\d+|\p{L}+/gu) ?? [];

/**
 * "to 7" finds "Tổ công tác Số 7": each word typed begins a word of the text, in the same order, whatever stands
 * between them. A number is a whole one: "to 1" is not "Tổ công tác Số 10".
 */
export function matchesWordsInOrder(text: string, query: string): boolean {
  const typed = wordsOf(query);
  if (typed.length < 2) return false;
  const words = wordsOf(text);
  let from = 0;
  return typed.every((word) => {
    const at = words.findIndex((w, i) => i >= from && (/^\d/.test(word) ? w === word : w.startsWith(word)));
    from = at + 1;
    return at >= 0;
  });
}

/**
 * How a type-to-find picker matches an option: accent-insensitive (`khopKhongDau`), by the initials of its words, or
 * by some of its words in order.
 * Shared by FKSelect and MultiFKSelect so both find the same things for the same typing.
 */
export function smartMatch(text: string, query: string): boolean {
  if (!query) return true;
  if (fuzzyMatch(text, query)) return true;
  if (matchesAbbreviation(text, query)) return true;
  if (matchesWordsInOrder(text, query)) return true;
  return false;
}

const plain = (s: string): string => s.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi');

/** The very same name, accents included; case and spacing aside. Nothing typed names nothing. */
export function sameName(text: string, typed: string): boolean {
  return plain(typed) !== '' && plain(text) === plain(typed);
}
