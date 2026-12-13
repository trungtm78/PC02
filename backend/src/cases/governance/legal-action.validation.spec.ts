import { BadRequestException } from '@nestjs/common';
import { planLegalAction } from './legal-action.validation';
import {
  CASE_ACTION_CATALOG,
  STAY_REGISTER_EFFECTS,
} from './legal-action.catalog';
const decision = {
  type: 'SYNTHETIC',
  number: '01',
  date: '2026-10-01',
  effectiveDate: '2026-10-02',
  issuer: 'Authority',
  signatory: 'Signer',
  legalBasis: 'Specific provision',
  sourceDocumentId: 'doc',
};
describe('CG04/05 all frozen legal actions', () => {
  it.each(CASE_ACTION_CATALOG)(
    '$legacyId $code positive and wrong source/phase negative',
    (a) => {
      const record = {
        status: a.source.status,
        investigationPhase: a.source.phase,
      };
      const payload = {
        decision,
        expirationEvaluation: 'EXPIRED_VERIFIED',
        destinationAgency: 'External authority',
        targetCaseId: 'target',
      };
      expect(planLegalAction(a.code, record, payload)).toMatchObject({
        status: a.target.status,
        investigationPhase: a.target.phase,
      });
      expect(() =>
        planLegalAction(a.code, { ...record, status: 'WRONG' }, payload),
      ).toThrow();
      expect(() =>
        planLegalAction(
          a.code,
          {
            ...record,
            investigationPhase: a.source.phase === null ? 'INITIAL' : null,
          },
          payload,
        ),
      ).toThrow();
      expect(() =>
        planLegalAction(a.code, record, {
          ...payload,
          decision: { ...decision, date: '2026-10' },
        }),
      ).toThrow();
    },
  );
  it('expiration evaluation does not discontinue and discontinuation requires persisted evaluation', () => {
    expect(
      planLegalAction(
        'REVIEW_EXPIRY',
        { status: 'TAM_DINH_CHI', investigationPhase: null },
        { decision, expirationEvaluation: 'EXPIRED_VERIFIED' },
      ).status,
    ).toBe('TAM_DINH_CHI');
    expect(() =>
      planLegalAction(
        'DISCONTINUE_EXPIRED',
        { status: 'TAM_DINH_CHI', investigationPhase: null },
        { decision },
      ),
    ).toThrow();
  });
  it('verify phase only changes explicitly unknown investigation phase', () => {
    expect(
      planLegalAction(
        'VERIFY_PHASE',
        { status: 'DANG_DIEU_TRA', investigationPhase: null },
        { decision, verifiedPhase: 'INITIAL' },
      ),
    ).toMatchObject({ status: 'DANG_DIEU_TRA', investigationPhase: 'INITIAL' });
    expect(() =>
      planLegalAction(
        'VERIFY_PHASE',
        { status: 'DANG_DIEU_TRA', investigationPhase: 'INITIAL' },
        { decision, verifiedPhase: 'RESTORED' },
      ),
    ).toThrow();
  });
  it('external transfer requires real destination independently of internal handoff', () =>
    expect(() =>
      planLegalAction(
        'TRANSFER_INITIAL',
        { status: 'DANG_DIEU_TRA', investigationPhase: 'INITIAL' },
        { decision, toTeamId: 'internal' },
      ),
    ).toThrow());
});

describe('the register effect of the legal actions (AC-27, K-03)', () => {
  const codesOf = (command: string, register: string) =>
    Object.entries(STAY_REGISTER_EFFECTS)
      .filter(([, e]) => e.command === command && e.register === register)
      .map(([code]) => code)
      .sort();

  it('every SUSPEND_* opens a suspension entry, every DISCONTINUE_* but the expired one opens a discontinuation entry, DISCONTINUE_EXPIRED moves, each RESTORE_* closes the entry of its register', () => {
    expect(codesOf('OPEN', 'SUSPENSION')).toEqual([
      'SUSPEND_INITIAL',
      'SUSPEND_REINVESTIGATION',
      'SUSPEND_RESTORED',
    ]);
    expect(codesOf('OPEN', 'DISCONTINUATION')).toEqual([
      'DISCONTINUE_INITIAL',
      'DISCONTINUE_REINVESTIGATION',
      'DISCONTINUE_RESTORED',
    ]);
    expect(codesOf('CLOSE_RESTORED', 'SUSPENSION')).toEqual([
      'RESTORE_SUSPENDED',
    ]);
    // The restoration of a discontinued case closes its discontinuation entry (AC-36).
    expect(codesOf('CLOSE_RESTORED', 'DISCONTINUATION')).toEqual([
      'RESTORE_DISCONTINUED',
    ]);
    // The discontinuation of a suspended case moves its entry (BR-33); no other action touches the register.
    expect(codesOf('MOVE_TO_DISCONTINUATION', 'DISCONTINUATION')).toEqual([
      'DISCONTINUE_EXPIRED',
    ]);
    expect(Object.keys(STAY_REGISTER_EFFECTS).sort()).toEqual(
      [
        ...codesOf('OPEN', 'SUSPENSION'),
        ...codesOf('OPEN', 'DISCONTINUATION'),
        'DISCONTINUE_EXPIRED',
        'RESTORE_SUSPENDED',
        'RESTORE_DISCONTINUED',
      ].sort(),
    );
  });

  it('the restoration of a discontinued case plans a closing of the discontinuation entry, and reads no register group', () => {
    const plan = planLegalAction(
      'RESTORE_DISCONTINUED',
      { status: 'DINH_CHI', investigationPhase: null },
      { decision, register: { colour: 'red' } },
    );
    expect(plan).toMatchObject({
      status: 'DANG_DIEU_TRA',
      investigationPhase: 'RESTORED',
      stayRegister: { command: 'CLOSE_RESTORED', register: 'DISCONTINUATION' },
      register: null,
    });
    // A case that is not discontinued cannot be restored from Đình chỉ, a suspended one included.
    expect(() =>
      planLegalAction(
        'RESTORE_DISCONTINUED',
        { status: 'TAM_DINH_CHI', investigationPhase: null },
        { decision },
      ),
    ).toThrow('Action source state/phase mismatch');
  });

  it('the discontinuation of a suspended case reads the register group, as an opening does', () => {
    const plan = planLegalAction(
      'DISCONTINUE_EXPIRED',
      { status: 'TAM_DINH_CHI', investigationPhase: null },
      {
        decision,
        expirationEvaluation: 'EXPIRED_VERIFIED',
        register: { assignedTeamId: ' team ' },
      },
    );
    expect(plan.stayRegister).toEqual({
      command: 'MOVE_TO_DISCONTINUATION',
      register: 'DISCONTINUATION',
    });
    expect(plan.register?.fields.assignedTeamId).toBe('team');
  });

  it('every action that opens an entry starts from a case under investigation, so the status before is never a stay', () => {
    for (const [code, effect] of Object.entries(STAY_REGISTER_EFFECTS)) {
      const action = CASE_ACTION_CATALOG.find((a) => a.code === code)!;
      expect(action).toBeDefined();
      if (effect.command === 'OPEN')
        expect(action.source.status).toBe('DANG_DIEU_TRA');
      // A closing starts from the stay its register keeps; a move from a suspension.
      else
        expect(action.source.status).toBe(
          effect.command === 'CLOSE_RESTORED' &&
            effect.register === 'DISCONTINUATION'
            ? 'DINH_CHI'
            : 'TAM_DINH_CHI',
        );
    }
  });

  const investigating = {
    status: 'DANG_DIEU_TRA',
    investigationPhase: 'INITIAL',
  };

  it('a suspension without the register group plans an opening with nothing chosen', () => {
    expect(
      planLegalAction('SUSPEND_INITIAL', investigating, { decision }),
    ).toMatchObject({
      stayRegister: { command: 'OPEN', register: 'SUSPENSION' },
      register: null,
    });
  });

  it('the register group is read into the cells of the entry, dates as days and names trimmed', () => {
    const plan = planLegalAction('DISCONTINUE_INITIAL', investigating, {
      decision,
      register: {
        severity: 'NGHIEM_TRONG',
        occurredOn: '2026-01-02',
        assignedTeamId: 'team',
        custodyOfficerId: 'officer',
        fileStatusId: 'file-status',
        reasonCodes: ['CHUA_XAC_DINH_BI_CAN'],
        accused: [
          {
            fullName: '  Nguyễn Văn A ',
            birthYear: 1990,
            prosecutionDecisionNumber: '7/QĐ',
            prosecutionDecisionDate: '2026-02-01',
            stayDecisionNumber: '8/QĐ',
            stayDecisionDate: '2026-03-01',
            subjectId: 'subject',
          },
          { fullName: 'Trần Thị B', birthYear: null },
        ],
      },
    });
    expect(plan.stayRegister).toEqual({
      command: 'OPEN',
      register: 'DISCONTINUATION',
    });
    expect(plan.register).toEqual({
      fields: {
        severity: 'NGHIEM_TRONG',
        occurredOn: new Date('2026-01-02T00:00:00.000Z'),
        assignedTeamId: 'team',
        custodyOfficerId: 'officer',
        fileStatusId: 'file-status',
      },
      reasonCodes: ['CHUA_XAC_DINH_BI_CAN'],
      accused: [
        {
          fullName: 'Nguyễn Văn A',
          birthYear: 1990,
          prosecutionDecisionNumber: '7/QĐ',
          prosecutionDecisionDate: new Date('2026-02-01T00:00:00.000Z'),
          stayDecisionNumber: '8/QĐ',
          stayDecisionDate: new Date('2026-03-01T00:00:00.000Z'),
          subjectId: 'subject',
        },
        {
          fullName: 'Trần Thị B',
          birthYear: null,
          prosecutionDecisionNumber: null,
          prosecutionDecisionDate: null,
          stayDecisionNumber: null,
          stayDecisionDate: null,
          subjectId: null,
        },
      ],
    });
  });

  it.each([
    ['not an object', ['x']],
    ['an unknown cell', { colour: 'red' }],
    ['an unknown severity', { severity: 'HUGE' }],
    ['a partial occurrence day', { occurredOn: '2026-01' }],
    ['a blank team', { assignedTeamId: '  ' }],
    ['a number as officer', { custodyOfficerId: 7 }],
    ['reasons that are not a list', { reasonCodes: 'A' }],
    ['a blank reason', { reasonCodes: [' '] }],
    ['accused that are not a list', { accused: {} }],
    ['an accused without a name', { accused: [{ birthYear: 1990 }] }],
    ['an accused with an unknown cell', { accused: [{ fullName: 'A', x: 1 }] }],
    [
      'a fractional birth year',
      { accused: [{ fullName: 'A', birthYear: 19.5 }] },
    ],
    [
      'a partial decision day of an accused',
      { accused: [{ fullName: 'A', stayDecisionDate: '2026' }] },
    ],
  ])(
    'a register group with %s is refused before anything is planned',
    (_, register) => {
      expect(() =>
        planLegalAction('SUSPEND_INITIAL', investigating, {
          decision,
          register,
        }),
      ).toThrow(BadRequestException);
    },
  );

  it('a register group sent with an action that does not open an entry is not read: the action plans as before', () => {
    const before = planLegalAction('CONCLUDE_INITIAL', investigating, {
      decision,
    });
    const withGroup = planLegalAction('CONCLUDE_INITIAL', investigating, {
      decision,
      register: { colour: 'red' },
    });
    expect(withGroup).toEqual(before);
    expect(before).toMatchObject({ stayRegister: null, register: null });
  });
});
