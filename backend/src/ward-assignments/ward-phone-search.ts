import { Prisma } from '@prisma/client';
import type { BoTimKiem } from '../common/tim-kiem/bo-tim-kiem';
import { KHOA_TAT_CA } from '../common/tim-kiem/dieu-kien';
import type { PrismaService } from '../prisma/prisma.service';

/**
 * Finding a request by a contact's phone however it is typed (BH-31). A phone is stored as the officer typed it
 * ("028 3838 1234", "0903.123.456", "+84903123456") and searched as another one types it, so the two are compared by
 * their digits, "+84" read as the leading "0". Only for the phone tags and "every column"; the common tag search
 * (`common/tim-kiem`) answers everything else, and this only adds rows to what a tag finds, inside the same AND.
 */

/** The phone columns each tag looks in. */
const PHONE_COLUMNS: Readonly<Record<string, readonly string[]>> = {
  sdtTruongPhoPhuong: ['wardChiefPhone'],
  sdtDtvPhuong: ['wardOfficerPhone'],
  [KHOA_TAT_CA]: ['wardChiefPhone', 'wardOfficerPhone'],
};

/** Fewer digits than this are in almost every phone: the common search (the characters as typed) is enough. */
const DIGITS_MIN = 4;

/** What was typed as the digits to look for, or null when it is not (part of) a phone. */
export function phoneDigits(typed: string): string | null {
  const value = typed.replace(/\u00a0/g, ' ').trim();
  if (!/^\+?[\d .()-]+$/.test(value)) return null;
  const all = value.replace(/\D/g, '');
  if (all.length < DIGITS_MIN) return null;
  // "+84903…" is "0903…"; without the "+", only a whole number is read so ("84" may be the middle of one).
  return value.startsWith('+84') || /^84\d{8,}$/.test(all) ? `0${all.slice(2).replace(/^0/, '')}` : all;
}

/** The same reading of a stored phone, in SQL. */
const storedDigits = (column: string): Prisma.Sql =>
  Prisma.sql`regexp_replace(regexp_replace(coalesce(${Prisma.raw(`"${column}"`)}, ''), '[^0-9]', '', 'g'), '^84(0?)([0-9]{8,})$', '0\\2')`;

type Query = { tk?: string[]; q?: string };
type Condition = Record<string, unknown>;

/** The conditions of the tags of `query`, each phone tag also matching by digits. */
export async function withPhones(prisma: PrismaService, search: BoTimKiem, query: Query): Promise<Condition[]> {
  // Asked whole first: it refuses an unknown tag, too many of them, a value too long.
  const plain = await search.dieuKien(query);
  const tags = [...(query.tk ?? []), ...(query.q?.trim() ? [`${KHOA_TAT_CA}~${query.q}`] : [])];
  const keyOf = (tag: string) => tag.slice(0, tag.indexOf('~'));
  const digitsByKey = new Map<string, string[]>();
  for (const tag of tags) {
    const key = keyOf(tag);
    const digits = PHONE_COLUMNS[key] ? phoneDigits(tag.slice(key.length + 1)) : null;
    if (digits) digitsByKey.set(key, [...(digitsByKey.get(key) ?? []), digits]);
  }
  if (digitsByKey.size === 0) return plain;

  const conditions = await search.dieuKien({ tk: tags.filter((tag) => !digitsByKey.has(keyOf(tag))) });
  for (const [key, digits] of digitsByKey) {
    const matches = PHONE_COLUMNS[key].flatMap((column) => digits.map((d) => Prisma.sql`${storedDigits(column)} LIKE ${`%${d}%`}`));
    const found = await prisma.$queryRaw<{ id: string }[]>`SELECT id FROM "ward_assignments" WHERE ${Prisma.join(matches, ' OR ')}`;
    // The values of one tag are alternatives, so the rows found by digits are one more alternative of that tag.
    const same = await search.dieuKien({ tk: tags.filter((tag) => keyOf(tag) === key).map((tag) => tag.slice(0, key.length + 1 + 200)) });
    conditions.push({ OR: [...(same.length > 0 ? [{ AND: same }] : []), { id: { in: found.map((r) => r.id) } }] });
  }
  return conditions;
}
