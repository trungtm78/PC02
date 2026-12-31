import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * A record code is shown in one form on every screen: `27-686`, as on the lists, never the stored `2027-686` (BH-47).
 * A code printed straight from the data, or put in a sentence, goes through `formatHoSoCode`.
 */
const SRC = resolve(__dirname, '../../../..');
const CODE = String.raw`(?!(?:errors|recordReview)\b)\w[\w?.]*\.(?:stt|caseCode|recordCode|recordNumber|caseNumber)`;
const RAW_CODE = [
  new RegExp(String.raw`>\s*(?:\S+ )?\{${CODE}(?:\s*(?:\?\?|\|\|)[^{}]*)?\}\s*<`),
  new RegExp(String.raw`(?:đơn thư|vụ án|vụ việc|ủy thác) \$\{${CODE}`, 'i'),
];
/** Not a record code: the running number of a row, or the appendix 1-6 shown as it is printed. */
const NOT_A_CODE = ['pages/reports/PhuLuc16Page.tsx', 'pages/workflow/CaseExchangePage.tsx', 'pages/classification/ProsecutorProposalPage.tsx'];

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return e.name === '__tests__' ? [] : sources(path);
    return /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [path] : [];
  });
}
const isRaw = (line: string) => RAW_CODE.some((r) => r.test(line));

describe('record codes on the screens', () => {
  it('the gate sees a code printed as stored', () => {
    expect(isRaw('<span className="x">{p.stt}</span>')).toBe(true);
    expect(isRaw('bulkRowLabel={(r) => `đơn thư ${r.stt}`}')).toBe(true);
    expect(isRaw('<span>{formatHoSoCode(p.stt)}</span>')).toBe(false);
  });

  it('no screen prints a stored code', () => {
    const found = sources(SRC).flatMap((path) => {
      const name = relative(SRC, path).replace(/\\/g, '/');
      if (NOT_A_CODE.includes(name)) return [];
      return readFileSync(path, 'utf8')
        .split('\n')
        .flatMap((line, i) => (isRaw(line) ? [`${name}:${i + 1}`] : []));
    });
    expect(found).toEqual([]);
  });
});
