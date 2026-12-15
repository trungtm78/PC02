/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AxiosError, AxiosHeaders } from 'axios';
import { describe, it, expect } from 'vitest';
import { stayRegister as L } from '@/locales/stayRegister.vi';
import { explainStayError, stayCodeMessage } from '../errors';

/**
 * GATE: every code the server of the stay registers can send has words on the screen. The codes are read from the
 * backend sources, so a code added there without a sentence here turns this spec red.
 */
const BACKEND = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../backend/src/stay-register');

function codesOf(file: string, constant: string): string[] {
  const source = readFileSync(resolve(BACKEND, file), 'utf8');
  const block = source.match(new RegExp(`export const ${constant} = \\{([\\s\\S]*?)\\} as const;`));
  return [...(block?.[1] ?? '').matchAll(/:\s*'(STAY_[A-Z_]+)'/g)].map((match) => match[1]);
}

const RULE_CODES = codesOf('stay-register.codes.ts', 'STAY_ERROR');
const CELL_CODES = codesOf('stay-import/cell-parsers.ts', 'CELL_PARSE_ERROR');
const IMPORT_CODES = [
  ...codesOf('stay-import/stay-import.codes.ts', 'STAY_IMPORT_ERROR'),
  ...codesOf('stay-import/stay-import.codes.ts', 'STAY_IMPORT_ISSUE'),
];
const withoutWords = (codes: string[]) => codes.filter((code) => !stayCodeMessage(code));

describe('words for every code of the registers', () => {
  it('reads the codes from the server sources (a gate that reads nothing proves nothing)', () => {
    expect(RULE_CODES.length).toBeGreaterThanOrEqual(36);
    expect(RULE_CODES).toContain('STAY_ENTRY_CHANGED');
    expect(CELL_CODES.length).toBeGreaterThanOrEqual(6);
    expect(CELL_CODES).toContain('STAY_IMPORT_DATE_UNREADABLE');
    expect(IMPORT_CODES.length).toBeGreaterThanOrEqual(23);
    expect(IMPORT_CODES).toEqual(
      expect.arrayContaining(['STAY_IMPORT_FILE_NOT_XLSX', 'STAY_IMPORT_OFFICER_UNMATCHED']),
    );
  });

  it('has a sentence for every code', () => {
    expect(withoutWords([...RULE_CODES, ...CELL_CODES, ...IMPORT_CODES])).toEqual([]);
  });

  it('keeps no sentence for a code the server no longer has', () => {
    const known = new Set([...RULE_CODES, ...CELL_CODES, ...IMPORT_CODES]);
    const stale = [
      ...Object.keys(L.errors),
      ...Object.keys(L.importCellErrors),
      ...Object.keys(L.importErrors),
    ].filter((code) => !known.has(code));
    expect(stale).toEqual([]);
  });

  it('catches a code with no sentence (seeded fault)', () => {
    expect(withoutWords([...RULE_CODES, 'STAY_SEEDED_WITHOUT_WORDS'])).toEqual(['STAY_SEEDED_WITHOUT_WORDS']);
  });
});

function refusal(status: number, code: string | undefined, details: unknown = []): AxiosError {
  const config = { headers: new AxiosHeaders() };
  return new AxiosError('refused', 'ERR_BAD_REQUEST', config, null, {
    status,
    statusText: '',
    headers: {},
    config,
    data: { success: false, error: { code, message: 'server text', details } },
  });
}

describe('explainStayError', () => {
  it('translates the code and passes the details on to the form', () => {
    const explained = explainStayError(refusal(400, 'STAY_REQUIRED_FIELD_MISSING', [{ field: 'content' }, 'noise']));
    expect(explained).toEqual({
      status: 400,
      code: 'STAY_REQUIRED_FIELD_MISSING',
      message: L.errors.STAY_REQUIRED_FIELD_MISSING,
      conflict: false,
      details: [{ field: 'content' }],
    });
  });

  it.each(['STAY_ENTRY_CHANGED', 'STAY_RECORD_CHANGED'])('%s is a conflict: the way forward is to reload', (code) => {
    expect(explainStayError(refusal(409, code)).conflict).toBe(true);
  });

  it('reads a top-level code when the envelope has none', () => {
    const error = refusal(409, undefined);
    error.response!.data = { code: 'STAY_DUPLICATE_DECISION' };
    expect(explainStayError(error).message).toBe(L.errors.STAY_DUPLICATE_DECISION);
  });

  it.each([
    [403, 'FORBIDDEN', L.forbidden],
    [404, 'NOT_FOUND', L.unavailable],
    [400, 'BAD_REQUEST', L.unknownError],
    [500, 'INTERNAL_ERROR', L.unknownError],
  ])('a %i without a code of the registers never shows the server text', (status, code, message) => {
    expect(explainStayError(refusal(status, code))).toMatchObject({ status, message, conflict: false, details: [] });
  });

  it('says the server was not reached', () => {
    const error = new AxiosError('Network Error', 'ERR_NETWORK');
    expect(explainStayError(error)).toEqual({ status: 0, message: L.networkError, conflict: false, details: [] });
  });

  it('says something went wrong for what is not a refused request', () => {
    expect(explainStayError(new Error('boom'))).toEqual({ message: L.unknownError, conflict: false, details: [] });
  });
});

describe('a delete that is refused invites to archive (AC-71)', () => {
  it.each(['STAY_DELETE_EVER_LINKED', 'STAY_DELETE_NOT_ACTIVE'] as const)('%s', (code) => {
    expect(L.errors[code]).toMatch(/lưu trữ/i);
  });
});
