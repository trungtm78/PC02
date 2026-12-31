import { BadRequestException } from '@nestjs/common';
import { homNayVN } from '../common/utils/thoi-gian-vn.util';

const FIRST_YEAR = 1900;
/** CCCD (12 digits), the old CMND (9), or a passport. */
const ID_NUMBER = /^(?:\d{12}|\d{9}|[A-Z]{1,2}\d{6,8})$/;

export interface SenderIdentity {
  senderBirthYear?: string | null;
  senderIdNumber?: string | null;
  senderIdIssueDate?: string | Date | null;
  ngayXayRa?: string | Date | null;
  receivedDate?: string | Date | null;
}

const text = (value: string | Date | null | undefined): string =>
  value instanceof Date
    ? value.toISOString().slice(0, 10)
    : (value ?? '').trim();

/**
 * Refuses a birth year, an identity number or a date that cannot be true. Only a value this save CHANGES is judged:
 * records from the old system hold several people's numbers or a note in these cells, and saving another field of
 * such a record must still work. `validate.ts` of the petition form applies the same rules before sending.
 */
export function assertSenderIdentity(
  next: SenderIdentity,
  stored?: SenderIdentity,
): void {
  const changed = (key: keyof SenderIdentity, day = false): string => {
    const cut = (value: string) => (day ? value.slice(0, 10) : value);
    const value = cut(text(next[key]));
    return value !== '' && value !== cut(text(stored?.[key])) ? value : '';
  };
  const today = homNayVN();
  const thisYear = Number(today.slice(0, 4));

  const birthYear = changed('senderBirthYear');
  if (
    birthYear &&
    (!/^\d{4}$/.test(birthYear) ||
      Number(birthYear) < FIRST_YEAR ||
      Number(birthYear) > thisYear)
  )
    throw new BadRequestException(
      `Năm sinh không hợp lệ: nhập 4 chữ số, từ ${FIRST_YEAR} đến ${thisYear}`,
    );

  const idNumber = changed('senderIdNumber');
  if (
    idNumber &&
    !ID_NUMBER.test(idNumber.replace(/[\s.-]/g, '').toUpperCase())
  )
    throw new BadRequestException(
      'Số CCCD không hợp lệ: CCCD có 12 số, CMND có 9 số, hoặc nhập số hộ chiếu',
    );

  const dates = [
    ['receivedDate', 'Ngày tiếp nhận'],
    ['senderIdIssueDate', 'Ngày cấp CCCD'],
    ['ngayXayRa', 'Ngày tội phạm xảy ra'],
  ] as const;
  for (const [key, caption] of dates) {
    const value = changed(key, true);
    if (!value) continue;
    if (Number(value.slice(0, 4)) < FIRST_YEAR)
      throw new BadRequestException(
        `${caption} không hợp lệ: năm phải từ ${FIRST_YEAR}`,
      );
    if (value > today)
      throw new BadRequestException(`${caption} không được là ngày tương lai`);
  }
}
