/** The contacts of the ward unit on a request: the four fields and the phone rule of the server (`ward-contacts.ts`). */
export const CONTACT_FIELDS = ['wardChiefName', 'wardChiefPhone', 'wardOfficerName', 'wardOfficerPhone'] as const;
export type ContactField = (typeof CONTACT_FIELDS)[number];
export type ContactValues = Record<ContactField, string>;

/** The two people, each a name and a phone, in the order of the screen. `testId`: of their cells in the form. */
export const CONTACT_PEOPLE = [
  { who: 'chief', name: 'wardChiefName', phone: 'wardChiefPhone' },
  { who: 'officer', name: 'wardOfficerName', phone: 'wardOfficerPhone' },
] as const;

/** The test ids of the form's cells; also where the focus goes on a refused phone. */
export const CONTACT_TEST_ID: Record<ContactField, string> = {
  wardChiefName: 'ward-chief-name',
  wardChiefPhone: 'ward-chief-phone',
  wardOfficerName: 'ward-officer-name',
  wardOfficerPhone: 'ward-officer-phone',
};

const PHONE = /^\+?\d(?:[ .-]*\d){7,14}$/;

export const contactValues = (from: Partial<Record<ContactField, string | null>> | null | undefined): ContactValues => ({
  wardChiefName: from?.wardChiefName ?? '',
  wardChiefPhone: from?.wardChiefPhone ?? '',
  wardOfficerName: from?.wardOfficerName ?? '',
  wardOfficerPhone: from?.wardOfficerPhone ?? '',
});

/** As typed, trimmed; a pasted non-breaking space is a space. */
export const plainSpaces = (value: string): string => value.replace(/\u00a0/g, ' ').trim();

/** The phones typed that are not phones (an empty one is allowed). */
export const badPhones = (v: ContactValues): ContactField[] =>
  CONTACT_PEOPLE.map((p) => p.phone).filter((field) => plainSpaces(v[field]) !== '' && !PHONE.test(plainSpaces(v[field])));

/** What the person's phone dials: the digits and the leading "+". */
export const telHref = (phone: string): string => `tel:${phone.replace(/[^\d+]/g, '')}`;
