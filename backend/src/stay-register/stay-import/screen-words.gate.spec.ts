import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import * as prisma from '@prisma/client';
import * as ts from 'typescript';
import { ISSUE_TEXT } from './error-file';

/**
 * One wording for one finding: the error file says of a row what the import dialog says of it, sentence for sentence.
 * The dialog's words are the ones the person reads first (`stayRegister.vi.ts`).
 */
function screenWords(): Record<string, string> {
  const source = readFileSync(
    join(__dirname, '../../../../frontend/src/locales/stayRegister.vi.ts'),
    'utf8',
  );
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  });
  const exported: { stayRegister?: Record<string, Record<string, string>> } =
    {};
  // The locale imports nothing but the enums it keys some words by: the generated ones are the Prisma enums.
  const require_ = () => prisma;
  runInNewContext(outputText, { exports: exported, require: require_ });
  const words = exported.stayRegister!;
  return { ...words.errors, ...words.importCellErrors, ...words.importErrors };
}

describe('the error file and the import dialog word a finding the same way', () => {
  const words = screenWords();

  it('reads the words of the screen (a gate that reads nothing proves nothing)', () => {
    expect(words.STAY_IMPORT_TEAM_UNKNOWN).toContain('tổ');
  });

  it.each(Object.keys(ISSUE_TEXT))('%s', (code) => {
    expect(ISSUE_TEXT[code]).toBe(words[code]);
  });
});
