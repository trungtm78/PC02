import { BadRequestException } from '@nestjs/common';
import { WARD_ERROR } from './ward-assignment.codes';
import { wardBody } from './ward-errors';

/** The contacts of the ward unit on a request (SPEC BR-21, BR-22), in the order of the screen. All optional. */
export const CONTACT_FIELDS = [
  'wardChiefName',
  'wardChiefPhone',
  'wardOfficerName',
  'wardOfficerPhone',
] as const;
export type ContactField = (typeof CONTACT_FIELDS)[number];
export type ContactsInput = Partial<Record<ContactField, string | null>>;

const PHONE_FIELDS: readonly ContactField[] = [
  'wardChiefPhone',
  'wardOfficerPhone',
];
/** 8 to 15 digits, an optional leading "+", spaces, dots and dashes only between digits. */
const PHONE = /^\+?\d(?:[ .-]*\d){7,14}$/;

/** A pasted non-breaking space is a space. */
const plainSpaces = (value: string): string =>
  value.replace(/\u00a0/g, ' ').trim();

export const isContactPhone = (value: string): boolean =>
  PHONE.test(plainSpaces(value));

/**
 * What a body says about the contacts: an absent key is absent here too (the stored value stays), null or blank
 * clears, anything else is kept as typed, trimmed. Refuses (400), naming every phone that is not one.
 */
export function contactsOf(input: ContactsInput): ContactsInput {
  const out: ContactsInput = {};
  for (const field of CONTACT_FIELDS) {
    const value = input[field];
    if (value !== undefined)
      out[field] =
        (PHONE_FIELDS.includes(field)
          ? value && plainSpaces(value)
          : value?.trim()) || null;
  }
  const bad = PHONE_FIELDS.filter(
    (field) => !!out[field] && !isContactPhone(out[field]),
  );
  if (bad.length > 0)
    throw new BadRequestException(
      wardBody(WARD_ERROR.PHONE_INVALID, ...bad.map((field) => ({ field }))),
    );
  return out;
}

/** The fields whose stored value `next` would change. */
export const changedContacts = (
  stored: Record<ContactField, string | null>,
  next: ContactsInput,
): ContactField[] =>
  CONTACT_FIELDS.filter(
    (field) => next[field] !== undefined && next[field] !== stored[field],
  );
