import {
  validateRuleDefinition,
  validateFieldDefinition,
  validateCustomValues,
} from './configuration.validation';
const source = {
  instrument: 'Synthetic instrument',
  provision: 'Article 1',
  url: 'https://example.test/law',
  authority: 'Reviewed authority',
  effectiveFrom: '2026-01-01',
};
describe('CG06 rules and runtime typed field schemas', () => {
  it('requires sources separately for every action', () => {
    expect(() =>
      validateRuleDefinition({
        actions: [{ code: 'CONCLUDE_INITIAL', legalSources: [source] }],
      }),
    ).not.toThrow();
    expect(() =>
      validateRuleDefinition({
        actions: [
          { code: 'CONCLUDE_INITIAL', legalSources: [source] },
          { code: 'SUSPEND_INITIAL' },
        ],
      }),
    ).toThrow();
    expect(() =>
      validateRuleDefinition({
        actions: [{ code: 'AUTOMATIC_DISCONTINUE', legalSources: [source] }],
      }),
    ).toThrow();
  });
  it('takes RESTORE_DISCONTINUED into a rule only with a reviewed calculation of the RESTORED phase, as RESTORE_SUSPENDED (AC-36)', () => {
    const restoredEffect = {
      mode: 'CALCULATE',
      algorithm: 'CIVIL_PERIOD',
      version: 1,
      phase: 'RESTORED',
      anchors: { restoration: 'payload.deadlineFacts.restoration' },
      gravityPath: 'payload.deadlineFacts.gravity',
      durations: [{ gravity: 'IT_NGHIEM_TRONG', value: 1, unit: 'MONTHS' }],
      calendar: {
        id: 'synthetic-calendar',
        version: '1',
        effectiveFrom: '2026-01-01',
        effectiveTo: '2030-01-01',
        weekendDays: [0, 6],
        nonworkingDates: [],
        workingOverrides: [],
        sourceReferenceIds: ['synthetic-law'],
      },
      sourceReferenceIds: ['synthetic-law'],
    };
    const rule = (deadlineEffect: unknown) => ({
      actions: [
        {
          code: 'RESTORE_DISCONTINUED',
          legalSources: [{ ...source, id: 'synthetic-law' }],
          ...(deadlineEffect === undefined ? {} : { deadlineEffect }),
        },
      ],
    });
    expect(() => validateRuleDefinition(rule(restoredEffect))).not.toThrow();
    // No effect at all is refused before the phase is even read.
    expect(() => validateRuleDefinition(rule(undefined))).toThrow();
    for (const wrong of [
      { mode: 'PRESERVE' },
      {
        ...restoredEffect,
        phase: 'INITIAL',
        anchors: { initiation: 'payload.deadlineFacts.initiation' },
      },
    ])
      expect(() => validateRuleDefinition(rule(wrong))).toThrow(
        'New investigation phase requires reviewed actual deadline effect',
      );
  });
  it('rejects source reference lacking specific provision/effective date', () => {
    for (const key of Object.keys(source))
      expect(() =>
        validateRuleDefinition({
          actions: [
            {
              code: 'CONCLUDE_INITIAL',
              legalSources: [{ ...source, [key]: '' }],
            },
          ],
        }),
      ).toThrow();
  });
  it('supports false/zero and enforces required/type/options without canonical hijack', () => {
    const d = {
      fields: [
        { key: 'custom_flag', label: 'Flag', type: 'boolean', required: true },
        { key: 'custom_count', label: 'Count', type: 'number', required: true },
        {
          key: 'custom_choice',
          label: 'Choice',
          type: 'select',
          required: false,
          options: ['a', 'b'],
        },
      ],
    };
    expect(() => validateFieldDefinition(d)).not.toThrow();
    expect(
      validateCustomValues(d, { custom_flag: false, custom_count: 0 }),
    ).toEqual({ custom_flag: false, custom_count: 0 });
    expect(() =>
      validateCustomValues(d, { custom_flag: 'false', custom_count: 0 }),
    ).toThrow();
    expect(() =>
      validateCustomValues(d, {
        custom_flag: false,
        custom_count: 0,
        custom_choice: 'c',
      }),
    ).toThrow();
    expect(() =>
      validateCustomValues(d, {
        custom_flag: false,
        custom_count: 0,
        status: 'DINH_CHI',
      }),
    ).toThrow();
    expect(() =>
      validateFieldDefinition({
        fields: [
          { key: 'status', label: 'Status', type: 'text', required: false },
        ],
      }),
    ).toThrow();
    expect(() =>
      validateFieldDefinition({
        fields: [
          { key: '__proto__', label: 'Unsafe', type: 'text', required: false },
        ],
      }),
    ).toThrow();
  });
});

describe('a rule naming DISCONTINUE_SUSPENDED (AC-112, BR-42)', () => {
  it('is taken without a calculated deadline: a discontinuation brings the case back to no investigation phase', () => {
    for (const deadlineEffect of [undefined, { mode: 'PRESERVE' }])
      expect(() =>
        validateRuleDefinition({
          actions: [
            {
              code: 'DISCONTINUE_SUSPENDED',
              legalSources: [source],
              ...(deadlineEffect ? { deadlineEffect } : {}),
            },
          ],
        }),
      ).not.toThrow();
  });
});
