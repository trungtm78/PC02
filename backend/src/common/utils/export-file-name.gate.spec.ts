import { readdirSync, readFileSync } from 'fs';
import { join, relative, resolve } from 'path';
import { homNayVN } from './thoi-gian-vn.util';

/**
 * The name of an exported file carries the day in Vietnam. `toISOString()` gives the day in UTC: a file exported
 * before seven in the morning was named after the day before (BH-51). `homNayVN()` here and `today()` on the screens
 * give the right one.
 */
const BACKEND = resolve(__dirname, '../..');
const FRONTEND = resolve(BACKEND, '../../frontend/src');
const UTC_DAY_IN_FILE_NAME = /toISOString\(\).*\.(?:xlsx|csv|zip|docx)\b|\.(?:xlsx|csv|zip|docx)\b.*toISOString\(\)/;

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sources(path);
    return /\.tsx?$/.test(entry.name) && !/\.(?:spec|test)\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

const offenders = (root: string) =>
  sources(root).flatMap((path) =>
    readFileSync(path, 'utf8')
      .split('\n')
      .flatMap((line, i) =>
        UTC_DAY_IN_FILE_NAME.test(line) ? [`${relative(root, path)}:${i + 1}`] : [],
      ),
  );

describe('names of exported files carry the day in Vietnam', () => {
  it('sees a name built from the UTC day', () => {
    expect('a-${new Date().toISOString().slice(0, 10)}.xlsx').toMatch(UTC_DAY_IN_FILE_NAME);
  });

  it('no exported file of the server or of the screens is named after the UTC day', () => {
    expect([...offenders(BACKEND), ...offenders(FRONTEND)]).toEqual([]);
  });

  it('half past midnight in Vietnam is already the new day', () => {
    expect(homNayVN(new Date('2026-12-30T17:30:00Z'))).toBe('2026-12-31');
  });
});
