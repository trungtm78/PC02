import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import type { DataScope } from '../auth/services/unit-scope.service';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import {
  ELIGIBLE_RECORDS_LIMIT,
  legalActionIntoRegister,
  StayEligibleRecordsService,
} from './stay-eligible-records.service';

/**
 * "Thêm từ hồ sơ" (AC-29), ON REAL POSTGRESQL: the records the register may take now, to type-to-search.
 *
 * Expected values come from the SPEC, not from running the code:
 *   only records allowed to be suspended or discontinued are listed: an incident from Đang xác minh, Phục hồi nguồn tin
 *   or Quá hạn (the edges of the incident map into Tạm đình chỉ); a case that has not ended and is not suspended already
 *   (the suspension register) or not discontinued already (the discontinuation register, which also takes a suspended
 *   case, BR-33); never a record with an entry in force in that register, nor a deleted one, nor an incident handed on
 *   and not yet received;
 *   only within what the person may CHANGE (the write scope), never their read scope;
 *   the discontinuation register takes cases only (BR-01);
 *   a case under legal actions is listed with the legal action that takes it in from its state, and not at all when no
 *   action fits.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

// In CI a missing database is a failure, not a suite silently skipped.
if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

const TAG_PREFIX = 'stay-eligible-';
/** The case policy keys behind the code and the name of a case as the picker names it. */
const HIDDEN_KEYS = ['name', 'caseCode'];

describe('legalActionIntoRegister', () => {
  it('names the action of the catalogue whose source state is the case’s own', () => {
    expect(
      legalActionIntoRegister('SUSPENSION', {
        status: 'DANG_DIEU_TRA',
        investigationPhase: 'INITIAL',
      }),
    ).toBe('SUSPEND_INITIAL');
    expect(
      legalActionIntoRegister('SUSPENSION', {
        status: 'DANG_DIEU_TRA',
        investigationPhase: 'REINVESTIGATION',
      }),
    ).toBe('SUSPEND_REINVESTIGATION');
    expect(
      legalActionIntoRegister('DISCONTINUATION', {
        status: 'DANG_DIEU_TRA',
        investigationPhase: 'RESTORED',
      }),
    ).toBe('DISCONTINUE_RESTORED');
    expect(
      legalActionIntoRegister('DISCONTINUATION', {
        status: 'TAM_DINH_CHI',
        investigationPhase: null,
      }),
    ).toBe('DISCONTINUE_SUSPENDED');
  });

  it('names none when no action starts from that state, or only the one that waits for the expiry', () => {
    expect(
      legalActionIntoRegister('SUSPENSION', {
        status: 'DANG_DIEU_TRA',
        investigationPhase: null,
      }),
    ).toBeNull();
    expect(
      legalActionIntoRegister('SUSPENSION', {
        status: 'TAM_DINH_CHI',
        investigationPhase: null,
      }),
    ).toBeNull();
  });
});

run('Eligible records of the registers on PostgreSQL', () => {
  jest.setTimeout(120_000);
  let scratch: ScratchDatabase;
  let service: StayEligibleRecordsService;
  const tag = `${TAG_PREFIX}${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  let n = 0;

  const actor = () => ({ id: id.officer });
  const editsBoth = (): DataScope => ({
    teamIds: [id.A, id.B],
    userIds: [],
    writableTeamIds: [id.A, id.B],
    writableUserIds: [],
  });
  /** Reads both teams' records but changes only team A's. */
  const changesA = (): DataScope => ({
    teamIds: [id.A, id.B],
    userIds: [],
    writableTeamIds: [id.A],
    writableUserIds: [],
  });

  const incident = async (
    over: Partial<Prisma.IncidentUncheckedCreateInput> = {},
  ) => {
    n += 1;
    return scratch.db.incident.create({
      data: {
        code: `${tag}-I${n}`,
        name: `${tag} incident ${n}`,
        description: `${tag} what happened ${n}`,
        status: 'DANG_XAC_MINH',
        deadline: new Date('2096-05-01T00:00:00.000Z'),
        assignedTeamId: id.A,
        ...over,
      },
    });
  };
  const caseRecord = async (
    over: Partial<Prisma.CaseUncheckedCreateInput> = {},
  ) => {
    n += 1;
    return scratch.db.case.create({
      data: {
        name: `${tag} case ${n}`,
        caseCode: `${tag}-C${n}`,
        moTaChiTiet: `${tag} what happened ${n}`,
        assignedTeamId: id.A,
        createdById: id.officer,
        caseProvenance: 'DIRECT_DISCOVERY',
        status: 'DANG_DIEU_TRA',
        investigationPhase: 'INITIAL',
        ...over,
      },
    });
  };
  /** An entry in force of `register` for a record (the columns the table requires, nothing else). */
  const entryOf = (
    register: 'SUSPENSION' | 'DISCONTINUATION',
    link: { incidentId?: string; caseId?: string },
  ) => {
    n += 1;
    return scratch.db.stayEntry.create({
      data: {
        code: `${tag}-E${n}`,
        register,
        recordKind: link.incidentId ? 'INCIDENT' : 'CASE',
        source: link.incidentId ? 'FROM_INCIDENT' : 'FROM_CASE',
        ...link,
      },
    });
  };
  const listed = async (
    register: 'SUSPENSION' | 'DISCONTINUATION',
    recordKind: 'INCIDENT' | 'CASE',
    q: string,
    scope: DataScope | null = editsBoth(),
  ) => (await service.find(actor(), scope, { register, recordKind, q })).items;
  /** The ids of what a search by the suite's tag finds. */
  const idsOf = async (
    register: 'SUSPENSION' | 'DISCONTINUATION',
    recordKind: 'INCIDENT' | 'CASE',
    scope: DataScope | null = editsBoth(),
  ) => (await listed(register, recordKind, tag, scope)).map((row) => row.id);

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
    const { db } = scratch;
    const permissionId = async (action: string, subject: string) =>
      (
        await db.permission.upsert({
          where: { action_subject: { action, subject } },
          update: {},
          create: { action, subject },
        })
      ).id;
    const readCase = await permissionId('read', 'Case');
    const readSensitive = await permissionId(
      'read_sensitive',
      'CaseGovernance',
    );
    for (const team of ['A', 'B']) {
      id[team] = (
        await db.team.create({
          data: { code: `${tag}-${team}`, name: `${tag} Tổ ${team}` },
        })
      ).id;
    }
    // The picker reads cases as the case list does: the person holds `read` of cases, and `read_sensitive` or not.
    for (const [who, held] of [
      ['officer', [readCase]],
      ['sensitive', [readCase, readSensitive]],
      ['blind', []],
    ] as [string, string[]][]) {
      const role = await db.role.create({ data: { name: `${tag}-${who}` } });
      await db.rolePermission.createMany({
        data: held.map((permissionId) => ({ roleId: role.id, permissionId })),
      });
      id[who] = (
        await db.user.create({
          data: {
            username: `${tag}-${who}`,
            passwordHash: 'x',
            roleId: role.id,
          },
        })
      ).id;
      await db.userTeam.createMany({
        data: [id.A, id.B].map((teamId) => ({ userId: id[who], teamId })),
      });
    }
    service = new StayEligibleRecordsService(db as never);
  });

  afterAll(async () => {
    const { db } = scratch;
    try {
      await db.stayEntry.deleteMany({ where: { code: { startsWith: tag } } });
      await db.incident.deleteMany({ where: { code: { startsWith: tag } } });
      await db.caseGovernanceGrant.deleteMany({
        where: { case: { name: { startsWith: tag } } },
      });
      await db.case.deleteMany({ where: { name: { startsWith: tag } } });
      await db.caseFieldDefinitionVersion.deleteMany({
        where: { code: { startsWith: tag } },
      });
      await db.userTeam.deleteMany({
        where: { user: { username: { startsWith: tag } } },
      });
      await db.team.deleteMany({ where: { code: { startsWith: tag } } });
      await db.user.deleteMany({ where: { username: { startsWith: tag } } });
      await db.rolePermission.deleteMany({
        where: { role: { name: { startsWith: tag } } },
      });
      await db.role.deleteMany({ where: { name: { startsWith: tag } } });
    } finally {
      await scratch.close();
    }
  });

  describe('incidents (the suspension register)', () => {
    it('lists the incidents that may be suspended, found by a part of the code or of the name', async () => {
      const made = await incident({ name: `${tag} Nguyen Van A` });
      const byCode = await listed(
        'SUSPENSION',
        'INCIDENT',
        made.code.slice(-8),
      );
      expect(byCode.map((row) => row.id)).toContain(made.id);
      const byName = await listed('SUSPENSION', 'INCIDENT', 'nguyen van a');
      expect(byName.map((row) => row.id)).toContain(made.id);
      expect(byName.find((row) => row.id === made.id)).toMatchObject({
        kind: 'INCIDENT',
        code: made.code,
        name: made.name,
        status: 'DANG_XAC_MINH',
        governed: false,
        actionCode: null,
        updatedAt: made.updatedAt,
      });
    });

    it.each([
      ['DANG_XAC_MINH', true],
      ['PHUC_HOI_NGUON_TIN', true],
      ['QUA_HAN', true],
      ['TIEP_NHAN', false],
      ['DA_GIAI_QUYET', false],
      ['TAM_DINH_CHI', false],
      ['KHONG_KHOI_TO', false],
    ] as const)('status %s is offered: %s', async (status, offered) => {
      const made = await incident({ status });
      const ids = await idsOf('SUSPENSION', 'INCIDENT');
      if (offered) expect(ids).toContain(made.id);
      else expect(ids).not.toContain(made.id);
    });

    it('does not list an incident that has an entry in force, nor a deleted one', async () => {
      const held = await incident();
      await entryOf('SUSPENSION', { incidentId: held.id });
      const gone = await incident({ deletedAt: new Date('2096-01-01') });
      const ids = await idsOf('SUSPENSION', 'INCIDENT');
      expect(ids).not.toContain(held.id);
      expect(ids).not.toContain(gone.id);
    });

    it('lists an incident whose earlier entry has ended', async () => {
      const again = await incident();
      const old = await entryOf('SUSPENSION', { incidentId: again.id });
      await scratch.db.stayEntry.update({
        where: { id: old.id },
        data: { status: 'RESTORED', endedAt: new Date('2096-02-01') },
      });
      expect(await idsOf('SUSPENSION', 'INCIDENT')).toContain(again.id);
    });

    it('does not list an incident handed to another team and not received yet', async () => {
      const waiting = await incident({ intakeStage: 'CHO_NHAN' });
      const received = await incident({ intakeStage: 'DA_NHAN' });
      const ids = await idsOf('SUSPENSION', 'INCIDENT');
      expect(ids).not.toContain(waiting.id);
      expect(ids).toContain(received.id);
    });

    it('lists only what the person may CHANGE, not what they may read', async () => {
      const mine = await incident({ assignedTeamId: id.A });
      const theirs = await incident({ assignedTeamId: id.B });
      const ids = await idsOf('SUSPENSION', 'INCIDENT', changesA());
      expect(ids).toContain(mine.id);
      expect(ids).not.toContain(theirs.id);
      expect(await idsOf('SUSPENSION', 'INCIDENT', editsBoth())).toContain(
        theirs.id,
      );
      // An administrator (no scope) reaches both.
      expect(await idsOf('SUSPENSION', 'INCIDENT', null)).toContain(theirs.id);
    });

    it('lists nothing for the discontinuation register, which takes cases only (BR-01)', async () => {
      await incident();
      expect(await listed('DISCONTINUATION', 'INCIDENT', tag)).toEqual([]);
    });

    it('lists at most the limit, the latest first', async () => {
      const prefix = `${tag}-many`;
      await scratch.db.incident.createMany({
        data: Array.from({ length: ELIGIBLE_RECORDS_LIMIT + 5 }, (_, i) => ({
          code: `${prefix}-${i}`,
          name: `${prefix} ${i}`,
          description: prefix,
          status: 'DANG_XAC_MINH' as const,
          deadline: new Date('2096-05-01T00:00:00.000Z'),
          assignedTeamId: id.A,
          updatedAt: new Date(2096, 0, 1, 0, i),
        })),
      });
      const rows = await listed('SUSPENSION', 'INCIDENT', prefix);
      expect(rows).toHaveLength(ELIGIBLE_RECORDS_LIMIT);
      expect(rows[0].code).toBe(`${prefix}-${ELIGIBLE_RECORDS_LIMIT + 4}`);
    });
  });

  describe('cases', () => {
    it('lists a case that may be suspended, with its stamp, and not one already suspended or discontinued', async () => {
      const open = await caseRecord();
      const suspended = await caseRecord({ status: 'TAM_DINH_CHI' });
      const stopped = await caseRecord({ status: 'DINH_CHI' });
      const concluded = await caseRecord({ status: 'DA_KET_LUAN' });
      const ids = await idsOf('SUSPENSION', 'CASE');
      expect(ids).toContain(open.id);
      expect(ids).not.toContain(suspended.id);
      expect(ids).not.toContain(stopped.id);
      expect(ids).not.toContain(concluded.id);
      expect(
        (await listed('SUSPENSION', 'CASE', open.caseCode!))[0],
      ).toMatchObject({
        kind: 'CASE',
        id: open.id,
        code: open.caseCode,
        name: open.name,
        status: 'DANG_DIEU_TRA',
        governed: false,
        actionCode: null,
        updatedAt: open.updatedAt,
      });
    });

    it('offers a suspended case to the discontinuation register, not one already discontinued', async () => {
      const suspended = await caseRecord({ status: 'TAM_DINH_CHI' });
      await entryOf('SUSPENSION', { caseId: suspended.id });
      const stopped = await caseRecord({ status: 'DINH_CHI' });
      const open = await caseRecord();
      const ids = await idsOf('DISCONTINUATION', 'CASE');
      expect(ids).toContain(suspended.id);
      expect(ids).toContain(open.id);
      expect(ids).not.toContain(stopped.id);
    });

    it('does not list a case that has an entry in force in that register', async () => {
      const held = await caseRecord();
      await entryOf('SUSPENSION', { caseId: held.id });
      const heldOnlyInOther = await caseRecord();
      await entryOf('DISCONTINUATION', { caseId: heldOnlyInOther.id });
      expect(await idsOf('SUSPENSION', 'CASE')).not.toContain(held.id);
      expect(await idsOf('SUSPENSION', 'CASE')).toContain(heldOnlyInOther.id);
      expect(await idsOf('DISCONTINUATION', 'CASE')).not.toContain(
        heldOnlyInOther.id,
      );
    });

    it('lists only what the person may change, and not a deleted case', async () => {
      const mine = await caseRecord({ assignedTeamId: id.A });
      const theirs = await caseRecord({ assignedTeamId: id.B });
      const gone = await caseRecord({ deletedAt: new Date('2019-01-01') });
      const ids = await idsOf('SUSPENSION', 'CASE', changesA());
      expect(ids).toContain(mine.id);
      expect(ids).not.toContain(theirs.id);
      expect(ids).not.toContain(gone.id);
    });

    it('lists a case under legal actions with the action that takes it in, and none that no action takes in', async () => {
      const governed = await caseRecord({
        governanceRevision: 1,
        investigationPhase: 'RESTORED',
      });
      const unknownPhase = await caseRecord({
        governanceRevision: 1,
        investigationPhase: null,
      });
      const suspended = await caseRecord({
        governanceRevision: 1,
        status: 'TAM_DINH_CHI',
        investigationPhase: null,
      });
      await entryOf('SUSPENSION', { caseId: suspended.id });
      const suspensionRows = await listed('SUSPENSION', 'CASE', tag);
      expect(
        suspensionRows.find((row) => row.id === governed.id),
      ).toMatchObject({
        governed: true,
        actionCode: 'SUSPEND_RESTORED',
      });
      expect(suspensionRows.map((row) => row.id)).not.toContain(
        unknownPhase.id,
      );
      const discontinuationRows = await listed('DISCONTINUATION', 'CASE', tag);
      expect(
        discontinuationRows.find((row) => row.id === governed.id),
      ).toMatchObject({ governed: true, actionCode: 'DISCONTINUE_RESTORED' });
      expect(
        discontinuationRows.find((row) => row.id === suspended.id),
      ).toMatchObject({ governed: true, actionCode: 'DISCONTINUE_SUSPENDED' });
    });
  });

  describe('the case policy of the person (BR-18, AC-76)', () => {
    let definitionId: string;
    const as = (who: string) => ({ id: id[who] });
    const find = async (
      who: string,
      q: string,
      register: 'SUSPENSION' | 'DISCONTINUATION' = 'SUSPENSION',
    ) =>
      (
        await service.find(as(who), editsBoth(), {
          register,
          recordKind: 'CASE',
          q,
        })
      ).items;
    /** A case that never had an entry in the register, under the definition that hides its name and code. */
    const hiddenCase = (over: Partial<Prisma.CaseUncheckedCreateInput> = {}) =>
      caseRecord({ fieldDefinitionVersionId: definitionId, ...over });

    beforeAll(async () => {
      definitionId = (
        await scratch.db.caseFieldDefinitionVersion.create({
          data: {
            code: `${tag}-def`,
            status: 'PUBLISHED',
            publishedAt: new Date(),
            authorId: id.officer,
            contentHash: `${tag}-def`,
            definition: {
              fields: [],
              fieldPolicies: HIDDEN_KEYS.map((key) => ({
                key,
                sensitivity: 'RESTRICTED',
              })),
            },
          },
        })
      ).id;
    });

    it('gives neither the code nor the name of a case that never had an entry, when the policy hides them', async () => {
      const fresh = await hiddenCase({ name: `${tag} SECRETNAME fresh` });
      const row = (await find('officer', '')).find(
        (item) => item.id === fresh.id,
      );
      expect(row).toBeDefined();
      expect(row).toMatchObject({ code: null, name: null });
      expect(JSON.stringify(row)).not.toContain('SECRETNAME');
    });

    it('does the same for a case whose earlier entry has ended', async () => {
      const again = await hiddenCase({ name: `${tag} SECRETNAME again` });
      const old = await entryOf('SUSPENSION', { caseId: again.id });
      await scratch.db.stayEntry.update({
        where: { id: old.id },
        data: { status: 'RESTORED', endedAt: new Date('2096-02-01') },
      });
      const row = (await find('officer', '')).find(
        (item) => item.id === again.id,
      );
      expect(row).toMatchObject({ code: null, name: null });
    });

    it('does not find a case by the name or the code the policy hides from the person', async () => {
      const fresh = await hiddenCase({
        name: `${tag} ORACLENAME fresh`,
        caseCode: `${tag}-ORACLECODE`,
      });
      expect(
        (await find('officer', 'ORACLENAME')).map((item) => item.id),
      ).not.toContain(fresh.id);
      expect(
        (await find('officer', 'ORACLECODE')).map((item) => item.id),
      ).not.toContain(fresh.id);
      // The same search by a person who may read them finds it, and shows what was typed.
      const seen = (await find('sensitive', 'ORACLENAME')).find(
        (item) => item.id === fresh.id,
      );
      expect(seen).toMatchObject({ code: fresh.caseCode, name: fresh.name });
    });

    it('shows the code and the name to a person who may read the restricted cells', async () => {
      const fresh = await hiddenCase({ name: `${tag} VISIBLE fresh` });
      const row = (await find('sensitive', '')).find(
        (item) => item.id === fresh.id,
      );
      expect(row).toMatchObject({ code: fresh.caseCode, name: fresh.name });
    });

    it('offers a RESTRICTED case neither in the list nor to a search by its name, unless access was granted on that case', async () => {
      const restricted = await caseRecord({
        sensitivity: 'RESTRICTED',
        name: `${tag} RESTRICTEDNAME`,
      });
      expect((await find('officer', '')).map((item) => item.id)).not.toContain(
        restricted.id,
      );
      expect(
        (await find('officer', 'RESTRICTEDNAME')).map((item) => item.id),
      ).not.toContain(restricted.id);
      expect(
        (await find('sensitive', 'RESTRICTEDNAME')).map((item) => item.id),
      ).toContain(restricted.id);
      await scratch.db.caseGovernanceGrant.create({
        data: {
          caseId: restricted.id,
          granteeId: id.officer,
          capabilities: ['read_sensitive'],
          startsAt: new Date('2020-01-01'),
          createdById: id.sensitive,
        },
      });
      expect(
        (await find('officer', 'RESTRICTEDNAME')).map((item) => item.id),
      ).toContain(restricted.id);
    });

    it('offers no case to a person who may not read cases at all', async () => {
      const open = await caseRecord();
      expect(await find('blind', open.caseCode!)).toEqual([]);
      expect(
        (await find('officer', open.caseCode!)).map((i) => i.id),
      ).toContain(open.id);
    });
  });
});
