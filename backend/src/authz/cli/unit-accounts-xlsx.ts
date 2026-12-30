import * as ExcelJS from 'exceljs';
import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { outPathProblem } from './ap-so-do-pc02';
import { PROCESSING_UNITS } from './unit-accounts';

/** One line of the hand-over file. `password` is empty when the account keeps the one it has. */
export interface AccountRow {
  unit: string;
  name: string;
  username: string;
  password: string;
  address: string;
  note: string;
}

const COLUMNS: Partial<ExcelJS.Column>[] = [
  { header: 'Đơn vị', key: 'unit', width: 22 },
  { header: 'Họ tên', key: 'name', width: 38 },
  { header: 'Tên đăng nhập', key: 'username', width: 18 },
  { header: 'Mật khẩu ban đầu', key: 'password', width: 24 },
  { header: 'Địa chỉ truy cập', key: 'address', width: 32 },
  { header: 'Ghi chú', key: 'note', width: 42 },
];

export const OVERVIEW_FILE = 'tai-khoan-17-don-vi';

export interface HandoverFile {
  path: string;
  /** Null: the overview of all units. */
  unit: string | null;
}

/**
 * The folder of one run and its 18 files: the overview for the owner, and one per unit that holds that unit's accounts
 * only. A folder per run, so that no run can overwrite or clean up the passwords of another.
 */
export function handoverFiles(
  parent: string,
  stamp: string,
): { folder: string; files: HandoverFile[] } {
  const folder = join(resolve(parent), `tai-khoan-don-vi-${stamp}`);
  return {
    folder,
    files: [
      { path: join(folder, `${OVERVIEW_FILE}.xlsx`), unit: null },
      ...PROCESSING_UNITS.map((u) => ({
        path: join(folder, `tai-khoan-${u.slug}.xlsx`),
        unit: u.label,
      })),
    ],
  };
}

/** Why the run's folder cannot be made there (no such parent, in the repository, already there), or null. */
export function handoverProblem(
  folder: string,
  repoRoot: string,
): string | null {
  if (existsSync(folder)) return `Thư mục ${folder} đã có: không ghi đè.`;
  return outPathProblem(`${folder}.xlsx`, repoRoot);
}

/** Makes the folder; fails when another run made it first. Only who made it may delete it. */
export function claimFolder(folder: string): void {
  mkdirSync(folder, { mode: 0o700 });
}

export async function writeHandover(
  files: readonly HandoverFile[],
  rows: readonly AccountRow[],
): Promise<void> {
  for (const file of files) {
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet('Tài khoản');
    sheet.columns = COLUMNS;
    // Text, so that nothing in a password or a username is ever read as a number or a formula.
    for (const column of sheet.columns) column.numFmt = '@';
    sheet.addRows(
      rows.filter((r) => file.unit === null || r.unit === file.unit),
    );
    sheet.getRow(1).font = { bold: true };
    sheet.views = [{ state: 'frozen', ySplit: 1 }];
    await book.xlsx.writeFile(file.path);
    try {
      chmodSync(file.path, 0o600);
    } catch {
      // Windows: no POSIX modes.
    }
  }
}
