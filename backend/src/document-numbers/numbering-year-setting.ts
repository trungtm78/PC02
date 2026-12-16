import { Logger } from '@nestjs/common';
import { SETTINGS_KEY } from '../common/constants/settings-keys.constants';
import {
  isValidYearStart,
  UNIT_NUMBERING_YEAR_STARTS_ON,
  type YearStart,
} from './period-key.util';

/**
 * The day the numbering year begins, ONE setting for every number (owner's decision, 16/12/2026): the 14
 * document-number series and the register codes (`TDC-`/`DC-`). Stored as `DD/MM` in `system_settings`
 * (`NAM_DANH_SO_BAT_DAU`), edited on "Cấu hình hệ thống". The statistics periods do not read it.
 *
 * Read at every number, in the client or transaction that gives the number, never through a cache: an administrator
 * who sets 01/01 puts the next number back on the calendar year at once (the quick way back of the hotfix).
 */
const logger = new Logger('NumberingYearSetting');

const pad2 = (n: number) => String(n).padStart(2, '0');

/** `15/12` → { month: 12, day: 15 }; a day that some year has not (29/02), or anything else, → null. */
export function parseYearStart(
  value: string | null | undefined,
): YearStart | null {
  const match = /^\s*(\d{1,2})\/(\d{1,2})\s*$/.exec(value ?? '');
  if (!match) return null;
  const start = { day: Number(match[1]), month: Number(match[2]) };
  return isValidYearStart(start) ? start : null;
}

export function formatYearStart(start: YearStart): string {
  return `${pad2(start.day)}/${pad2(start.month)}`;
}

/** What a fresh installation stores: 15/12. */
export const NUMBERING_YEAR_START_DEFAULT = formatYearStart(
  UNIT_NUMBERING_YEAR_STARTS_ON,
);

type SettingReader = {
  systemSetting: {
    findUnique(args: {
      where: { key: string };
      select: { value: true };
    }): Promise<{ value: string } | null>;
  };
};

/**
 * The start day the setting holds, read through `client` (the Prisma client or the transaction of the number).
 * No row, or a value that is not a day of every year: the calendar year (`undefined`), the behaviour before
 * 16/12/2026; a broken value is logged, since the save refuses it and only a hand edit of the table can store it.
 */
export async function readNumberingYearStart(
  client: unknown,
): Promise<YearStart | undefined> {
  const row = await (client as SettingReader).systemSetting.findUnique({
    where: { key: SETTINGS_KEY.NAM_DANH_SO_BAT_DAU },
    select: { value: true },
  });
  if (!row) return undefined;
  const start = parseYearStart(row.value);
  if (!start) {
    logger.warn(
      `${SETTINGS_KEY.NAM_DANH_SO_BAT_DAU} = '${row.value}' is not a day of every year: numbers follow the calendar year`,
    );
    return undefined;
  }
  return start;
}
