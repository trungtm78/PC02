import { assertSenderIdentity } from './sender-identity.rule';

/** BH-33: a birth year of 3000 was saved. The form refuses the same values (`validate.ts`). */
describe('assertSenderIdentity', () => {
  it.each([
    [{ senderBirthYear: '3000' }, /Năm sinh/],
    [{ senderBirthYear: '1899' }, /Năm sinh/],
    [{ senderBirthYear: '85' }, /Năm sinh/],
    [{ senderIdNumber: '123' }, /CCCD/],
    [{ senderIdNumber: '0790000000012' }, /CCCD/],
    [{ senderIdIssueDate: '2999-01-01' }, /Ngày cấp CCCD.*tương lai/],
    [{ ngayXayRa: '2999-01-01' }, /xảy ra.*tương lai/],
    [{ receivedDate: '0206-01-05' }, /Ngày tiếp nhận.*1900/],
  ])('refuses %j', (value, message) => {
    expect(() => assertSenderIdentity(value)).toThrow(message);
  });

  it.each([
    {},
    { senderBirthYear: null, senderIdNumber: null },
    { senderBirthYear: '', senderIdNumber: '' },
    { senderBirthYear: '1985', senderIdNumber: '079000000001' },
    { senderIdNumber: '012345678' },
    { senderIdNumber: '079 000 000 001' },
    { senderIdNumber: 'B1234567' },
  ])('accepts %j', (value) => {
    expect(() => assertSenderIdentity(value)).not.toThrow();
  });

  it('an old record keeps what it holds, however odd, while it is not changed', () => {
    const stored = {
      senderBirthYear: '1980 và 1985',
      senderIdNumber: '012, 013',
      senderIdIssueDate: new Date('2999-01-01T00:00:00Z'),
    };
    expect(() =>
      assertSenderIdentity(
        { ...stored, senderIdIssueDate: '2999-01-01' },
        stored,
      ),
    ).not.toThrow();
    expect(() =>
      assertSenderIdentity({ senderBirthYear: '1980 và 1986' }, stored),
    ).toThrow(/Năm sinh/);
  });
});
