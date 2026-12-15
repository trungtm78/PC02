import { CASE_ACTION_CATALOG } from './legal-action.catalog';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
describe('CG04 frozen 21-action oracle', () => {
  it('preserves exact stable mappings and never seeds publication', () => {
    const inventory = JSON.parse(
      readFileSync(
        resolve(
          __dirname,
          '../../../../docs/requirements/case-governance/action-inventory.json',
        ),
        'utf8',
      ),
    ) as { rows: unknown };
    expect(CASE_ACTION_CATALOG.filter((x) => x.legacyId)).toEqual(
      inventory.rows,
    );
    expect(
      CASE_ACTION_CATALOG.find((x) => x.code === 'REVIEW_EXPIRY')!.target
        .status,
    ).toBe('TAM_DINH_CHI');
    expect(
      CASE_ACTION_CATALOG.every((x) =>
        x.legalSource.validation.startsWith('UNPUBLISHED'),
      ),
    ).toBe(true);
  });
});

describe('the new action RESTORE_DISCONTINUED (AC-36, BR-05, BR-42)', () => {
  const byCode = (code: string) =>
    CASE_ACTION_CATALOG.find((x) => x.code === code)!;

  it('restores a discontinued case to investigation in the RESTORED phase, outside the frozen legacy oracle', () => {
    const action = byCode('RESTORE_DISCONTINUED');
    expect(action).toBeDefined();
    // Not a legacy action: the frozen 21-action oracle above stays as it was.
    expect(action.legacyId).toBeUndefined();
    expect(action.source).toEqual({ status: 'DINH_CHI', phase: null });
    expect(action.target).toEqual({
      status: 'DANG_DIEU_TRA',
      phase: 'RESTORED',
    });
    expect(action.label).toBe('Phục hồi vụ án từ vụ án đình chỉ');
  });

  it('asks for what the restoration of a suspended case asks for, under the same source and oracles', () => {
    const restoreDiscontinued = byCode('RESTORE_DISCONTINUED');
    const restoreSuspended = byCode('RESTORE_SUSPENDED');
    for (const key of [
      'resultType',
      'required',
      'legalSource',
      'requirements',
      'oracles',
    ])
      expect(restoreDiscontinued[key]).toEqual(restoreSuspended[key]);
  });

  it('is the only action whose source is a discontinued case', () => {
    expect(
      CASE_ACTION_CATALOG.filter((x) => x.source.status === 'DINH_CHI').map(
        (x) => x.code,
      ),
    ).toEqual(['RESTORE_DISCONTINUED']);
  });
});

describe('the new action DISCONTINUE_SUSPENDED (AC-92, AC-112, BR-33, K-06)', () => {
  const byCode = (code: string) =>
    CASE_ACTION_CATALOG.find((x) => x.code === code)!;

  it('discontinues a suspended case, outside the frozen legacy oracle, without an expiry evaluation', () => {
    const action = byCode('DISCONTINUE_SUSPENDED');
    expect(action).toBeDefined();
    expect(action.legacyId).toBeUndefined();
    // No `expirationEvaluation` on either side: the stay ends on another ground than the limitation.
    expect(action.source).toEqual({ status: 'TAM_DINH_CHI', phase: null });
    expect(action.target).toEqual({ status: 'DINH_CHI', phase: null });
    expect(action.label).toBe(
      'Đình chỉ vụ án tạm đình chỉ (căn cứ khác thời hiệu)',
    );
  });

  it('asks for what the discontinuation of an expired suspension asks for, number, date and basis included', () => {
    const suspended = byCode('DISCONTINUE_SUSPENDED');
    const expired = byCode('DISCONTINUE_EXPIRED');
    for (const key of [
      'resultType',
      'required',
      'legalSource',
      'requirements',
      'oracles',
    ])
      expect(suspended[key]).toEqual(expired[key]);
    expect(suspended.required).toEqual(
      expect.arrayContaining([
        'decision.number',
        'decision.date',
        'decision.legalBasis',
      ]),
    );
  });
});
