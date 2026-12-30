import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import {
  UpdateWardContactsDto,
  CreateWardAssignmentDto,
} from './dto/ward-assignment.dto';
import { isContactPhone, contactsOf } from './ward-contacts';

describe('contacts of a ward request: the phone rule (BR-21)', () => {
  it.each([
    '0903.123.456',
    '028 3838 1234',
    '+84903123456',
    '028-3838-1234',
    '12345678',
    '123456789012345',
    '  0903123456  ',
  ])('accepts %s', (v) => expect(isContactPhone(v)).toBe(true));

  it.each([
    'abc',
    '1234567',
    '1234567890123456',
    '0903123456a',
    '++84903123456',
    '84+903123456',
    '(028) 38381234',
    '.0903123456',
    '0903123456.',
    '０９０３１２３４５６',
  ])('refuses %s', (v) => expect(isContactPhone(v)).toBe(false));

  it('keeps an absent field absent, clears a null or blank one, keeps the phone as typed (trimmed)', () => {
    expect(
      contactsOf({
        wardChiefName: '  Nguyễn A ',
        wardChiefPhone: ' 028 3838.1234 ',
        wardOfficerName: '   ',
        wardOfficerPhone: null,
      }),
    ).toEqual({
      wardChiefName: 'Nguyễn A',
      wardChiefPhone: '028 3838.1234',
      wardOfficerName: null,
      wardOfficerPhone: null,
    });
    expect(
      contactsOf({ wardOfficerName: 'B', wardChiefName: undefined }),
    ).toEqual({ wardOfficerName: 'B' });
    expect(contactsOf({})).toEqual({});
  });

  it('reads a non-breaking space of a pasted phone as a space, and keeps an ordinary one', () => {
    expect(isContactPhone('0903\u00a0123\u00a0456')).toBe(true);
    expect(
      contactsOf({
        wardChiefPhone: '\u00a0028\u00a03838 1234',
        wardOfficerPhone: '0903\u00a0123456',
      }),
    ).toEqual({
      wardChiefPhone: '028 3838 1234',
      wardOfficerPhone: '0903 123456',
    });
  });

  it('refuses with a code, naming every bad phone field', () => {
    expect(() =>
      contactsOf({ wardChiefPhone: 'abc', wardOfficerPhone: '123' }),
    ).toThrow(
      expect.objectContaining({
        response: {
          code: 'WARD_PHONE_INVALID',
          details: [{ field: 'wardChiefPhone' }, { field: 'wardOfficerPhone' }],
        },
      }) as Error,
    );
  });

  it('names are limited to 200 characters in both bodies; the four fields are optional', async () => {
    const long = 'a'.repeat(201);
    const patch = await validate(
      plainToInstance(UpdateWardContactsDto, {
        expectedUpdatedAt: '2026-11-16T10:00:00.000Z',
        wardChiefName: long,
        wardOfficerName: 'a'.repeat(200),
      }),
    );
    expect(patch.map((e) => e.property)).toEqual(['wardChiefName']);
    const create = await validate(
      plainToInstance(CreateWardAssignmentDto, {
        caseType: 'CASE',
        kind: 'NEW',
        summary: '',
        content: '',
        subjectsUnknown: true,
        subjects: [],
        entryOfficerName: '',
        wardOfficerName: long,
      }),
    );
    expect(create.map((e) => e.property)).toEqual(['wardOfficerName']);
    const none = await validate(
      plainToInstance(UpdateWardContactsDto, {
        expectedUpdatedAt: '2026-11-16T10:00:00.000Z',
      }),
    );
    expect(none).toEqual([]);
  });
});
