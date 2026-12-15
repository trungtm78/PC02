/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import {
  AUDIT_ACTION_LABEL,
  getAuditActionLabel,
} from '../audit-action-labels';

describe('AUDIT_ACTION_LABEL', () => {
  it('maps CASE_CREATED to "Tạo vụ án"', () => {
    expect(AUDIT_ACTION_LABEL.CASE_CREATED).toBe('Tạo vụ án');
  });

  it('maps USER_LOGIN to "Đăng nhập"', () => {
    expect(AUDIT_ACTION_LABEL.USER_LOGIN).toBe('Đăng nhập');
  });

  it('maps USER_LOGIN_FAILED to "Đăng nhập thất bại"', () => {
    expect(AUDIT_ACTION_LABEL.USER_LOGIN_FAILED).toBe('Đăng nhập thất bại');
  });

  it('maps PASSWORD_CHANGED to "Đổi mật khẩu"', () => {
    expect(AUDIT_ACTION_LABEL.PASSWORD_CHANGED).toBe('Đổi mật khẩu');
  });

  it('maps PETITION_CONVERTED_TO_CASE to "Chuyển đơn thư thành vụ án"', () => {
    expect(AUDIT_ACTION_LABEL.PETITION_CONVERTED_TO_CASE).toBe(
      'Chuyển đơn thư thành vụ án',
    );
  });
});

describe('getAuditActionLabel', () => {
  it('returns Vietnamese label for known action', () => {
    expect(getAuditActionLabel('CASE_CREATED')).toBe('Tạo vụ án');
  });

  it('returns lowercased+spaced fallback for unknown action', () => {
    expect(getAuditActionLabel('TOTALLY_UNKNOWN_ACTION')).toBe(
      'totally unknown action',
    );
  });

  it('returns empty string for null', () => {
    expect(getAuditActionLabel(null)).toBe('');
  });

  it('returns empty string for undefined', () => {
    expect(getAuditActionLabel(undefined)).toBe('');
  });
});

/**
 * GATE: every audit action of the stay registers has words in the activity log. The actions are read from the backend
 * source, so an action added there without a label here turns this spec red.
 */
describe('labels of the stay register actions', () => {
  const source = readFileSync(
    resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../backend/src/stay-register/stay-register.codes.ts'),
    'utf8',
  );
  const block = source.match(/export const STAY_AUDIT = \{([\s\S]*?)\} as const;/)?.[1] ?? '';
  const actions = [...block.matchAll(/:\s*'(STAY_[A-Z_]+)'/g)].map((match) => match[1]);

  it('has a label for each of them', () => {
    expect(actions.length).toBeGreaterThan(20);
    expect(actions.filter((action) => !AUDIT_ACTION_LABEL[action])).toEqual([]);
  });

  it('names an export and an import in Vietnamese', () => {
    expect(getAuditActionLabel('STAY_ENTRIES_EXPORTED')).toBe('Xuất Excel sổ');
    expect(getAuditActionLabel('STAY_IMPORT_CONFIRMED')).toBe('Nhập sổ từ Excel');
  });
});
