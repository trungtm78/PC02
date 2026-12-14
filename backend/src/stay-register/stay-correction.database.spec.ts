import { randomUUID } from 'node:crypto';
import type { Prisma, StayEntry } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import type { DataScope } from '../auth/services/unit-scope.service';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { StayLinkService } from './stay-link.service';
import { describeStayRows, stayRowReader } from './stay-list-rows';
import { StayReconcileService } from './stay-reconcile.service';
import {
  STAY_AUDIT,
  STAY_CHANGE_KIND,
  STAY_ERROR,
} from './stay-register.codes';

/**
 * "Bỏ gộp" and "Đóng do đối soát" (BR-16, BR-36; AC-68, AC-103, AC-121, AC-122), ON REAL POSTGRESQL.
 *
 * Expected values come from the SPEC, not from running the code:
 *   un-merging works only while the entry of the record is as the merge left it (its stamp is the one kept); then both
 *   entries are as they were before the merge: the target has the cells it had, the accused the merge copied are gone,
 *   the entry merged in is "Đang hiệu lực" again and names no target, and the record follows (BR-34);
 *   a target that was changed since is refused, naming the cells that changed, and nothing is written;
 *   a reason is required, a stale stamp is refused, an entry that is not merged has nothing to un-merge;
 *   "Đóng do đối soát" is the administrator's alone (the role is read from the database), needs a reason, ends an ACTIVE
 *   entry linked to a record as "Đóng do đối soát" and leaves the record as it is; an entry linked to no record, and one
 *   that has ended, are refused;
 *   each is one transaction, one history row per effect (the reason on it) and one audit line of metadata, never a value.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

// In CI a missing database is a failure, not a suite silently skipped.
if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

interface Refusal {
  status: number;
  code: string | null;
  details: Record<string, unknown>[];
}

/** What a refused command was refused with: the HTTP status, the code and the details. */
async function refusal(promise: Promise<unknown>): Promise<Refusal> {
  const error = await promise.then(
    () => {
      throw new Error('expected the command to be refused');
    },
    (e: unknown) => e,
  );
  const http = error as {
    getStatus?: () => number;
    getResponse?: () => unknown;
  };
  if (!http.getStatus || !http.getResponse) throw error;
  const body = http.getResponse() as {
    code?: string;
    details?: Record<string, unknown>[];
  };
  return {
    status: http.getStatus(),
    code: body.code ?? null,
    details: body.details ?? [],
  };
}

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const NOW = new Date('2026-12-14T03:00:00.000Z');
const REASON = 'gắn nhầm hồ sơ khác';

run('StayLinkService.unmerge and StayReconcileService on PostgreSQL', () => {
  jest.setTimeout(180_000);
  let scratch: ScratchDatabase;
  let audit: AuditService;
  let links: StayLinkService;
  let reconciliation: StayReconcileService;
  const tag = `scr-${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  const adminGrants: string[] = [];
  let adminRoleMade: string | null = null;
  let n = 0;

  const actor = (who: 'officer' | 'admin' = 'officer') => ({
    id: id[who],
    ipAddress: '10.0.0.9',
    userAgent: 'jest',
  });
  /** Reads teams A and B, changes team A only. */
  const teamA = (): DataScope => ({
    teamIds: [id.A, id.B],
    userIds: [],
    writableTeamIds: [id.A],
    writableUserIds: [],
  });

  const reload = (entryId: string) =>
    scratch.db.stayEntry.findUniqueOrThrow({ where: { id: entryId } });
  const changesOf = (entryId: string) =>
    scratch.db.stayEntryChange.findMany({
      where: { entryId },
      orderBy: { changedAt: 'asc' },
    });
  const auditsOf = (entryId: string) =>
    scratch.db.auditLog.findMany({
      where: { subjectId: entryId },
      orderBy: { createdAt: 'asc' },
    });
  const accusedOf = (entryId: string) =>
    scratch.db.stayEntryAccused.findMany({
      where: { entryId },
      orderBy: { position: 'asc' },
    });

  const caseRecord = (over: Partial<Prisma.CaseUncheckedCreateInput> = {}) => {
    n += 1;
    return scratch.db.case.create({
      data: {
        name: `${tag} case ${n}`,
        caseCode: `${tag}-C${n}`,
        moTaChiTiet: `${tag} what happened ${n}`,
        assignedTeamId: id.A,
        createdById: id.officer,
        caseProvenance: 'DIRECT_DISCOVERY',
        status: 'TAM_DINH_CHI',
        investigationPhase: 'INITIAL',
        ...over,
      },
    });
  };
  const entry = (over: Partial<Prisma.StayEntryUncheckedCreateInput> = {}) => {
    n += 1;
    return scratch.db.stayEntry.create({
      data: {
        code: `${tag}-E${n}`,
        register: 'SUSPENSION',
        recordKind: 'CASE',
        source: 'MANUAL',
        content: `${tag} content ${n}`,
        decisionNumber: `${n}/${tag}/QĐ`,
        decisionDate: day('2026-03-10'),
        assignedTeamId: id.A,
        ...over,
      },
    });
  };
  const holder = (
    caseId: string,
    over: Partial<Prisma.StayEntryUncheckedCreateInput> = {},
  ) => entry({ caseId, source: 'FROM_CASE', everLinked: true, ...over });

  /** A case with an entry in force and an entry not attached, to merge into it. */
  const pair = async (
    target: Partial<Prisma.StayEntryUncheckedCreateInput> = {},
    source: Partial<Prisma.StayEntryUncheckedCreateInput> = {},
  ) => {
    const record = await caseRecord();
    const t = await holder(record.id, {
      content: 'target text',
      note: null,
      receivedOn: null,
      decisionDate: null,
      severity: 'RAT_NGHIEM_TRONG',
      occurredOn: day('2019-01-02'),
      ...target,
    });
    const s = await entry({
      note: 'source note',
      receivedOn: day('2019-02-03'),
      decisionDate: day('2026-03-10'),
      ...source,
    });
    await scratch.db.stayEntryAccused.create({
      data: {
        entryId: t.id,
        fullName: 'Nguyen Van An',
        birthYear: 1980,
        position: 1,
      },
    });
    await scratch.db.stayEntryAccused.createMany({
      data: [
        {
          entryId: s.id,
          fullName: 'Nguyễn Văn An',
          birthYear: 1980,
          position: 1,
        },
        {
          entryId: s.id,
          fullName: 'Trần Thị Bình',
          birthYear: 1990,
          position: 2,
        },
      ],
    });
    return { record, t, s };
  };
  const merged = async () => {
    const made = await pair();
    const before = {
      target: await reload(made.t.id),
      source: await reload(made.s.id),
      targetAccused: await accusedOf(made.t.id),
      record: await scratch.db.case.findUniqueOrThrow({
        where: { id: made.record.id },
      }),
    };
    await links.merge(
      actor(),
      teamA(),
      made.s.id,
      {
        recordId: made.record.id,
        expectedUpdatedAt: made.s.updatedAt,
        targetExpectedUpdatedAt: made.t.updatedAt,
      },
      NOW,
    );
    return { ...made, before, sourceNow: await reload(made.s.id) };
  };
  const unmerge = (
    sourceId: string,
    stamp: Date | string,
    reason: string | null = REASON,
  ) =>
    links.unmerge(actor(), teamA(), sourceId, {
      expectedUpdatedAt: stamp,
      reason,
    });
  /** The cells of an entry that "Bỏ gộp" puts back, without the stamp the writes moved. */
  const cellsOf = (e: StayEntry) => {
    const { updatedAt, ...rest } = e;
    void updatedAt;
    return rest;
  };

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
    const READS = [
      ['read', 'SuspensionEntry'],
      ['read', 'DiscontinuationEntry'],
      ['read', 'Incident'],
      ['read', 'Case'],
    ] as const;
    const reader = await db.role.create({ data: { name: `${tag}-reader` } });
    for (const [action, subject] of READS)
      await db.rolePermission.create({
        data: {
          roleId: reader.id,
          permissionId: await permissionId(action, subject),
        },
      });
    id.officer = (
      await db.user.create({
        data: {
          username: `${tag}-officer`,
          passwordHash: 'x',
          roleId: reader.id,
        },
      })
    ).id;
    for (const team of ['A', 'B'])
      id[team] = (
        await db.team.create({
          data: { code: `${tag}-${team}`, name: `${tag} Tổ ${team}` },
        })
      ).id;
    // The administrator: the role every installation has, with the rights to read both registers (the read policy stands
    // for the reconciliation as for any command). What this spec adds to the role it takes away again.
    let adminRole = await db.role.findUnique({ where: { name: 'ADMIN' } });
    if (!adminRole) {
      adminRole = await db.role.create({ data: { name: 'ADMIN' } });
      adminRoleMade = adminRole.id;
    }
    for (const [action, subject] of READS) {
      const permission = await permissionId(action, subject);
      const held = await db.rolePermission.findFirst({
        where: { roleId: adminRole.id, permissionId: permission },
      });
      if (!held) {
        await db.rolePermission.create({
          data: { roleId: adminRole.id, permissionId: permission },
        });
        adminGrants.push(permission);
      }
    }
    id.admin = (
      await db.user.create({
        data: {
          username: `${tag}-admin`,
          passwordHash: 'x',
          roleId: adminRole.id,
        },
      })
    ).id;
    await db.userTeam.createMany({
      data: ['officer', 'admin'].flatMap((who) =>
        ['A', 'B'].map((team) => ({ userId: id[who], teamId: id[team] })),
      ),
    });
    audit = new AuditService(db as never);
    links = new StayLinkService(db as never, audit);
    reconciliation = new StayReconcileService(db as never, audit);
  });

  afterAll(async () => {
    const { db } = scratch;
    try {
      const userIds = (
        await db.user.findMany({
          where: { username: { startsWith: tag } },
          select: { id: true },
        })
      ).map((u) => u.id);
      const entries = (
        await db.stayEntry.findMany({
          where: { code: { startsWith: tag } },
          select: { id: true },
        })
      ).map((e) => e.id);
      await db.auditLog.deleteMany({
        where: {
          OR: [{ userId: { in: userIds } }, { subjectId: { in: entries } }],
        },
      });
      await db.stayEntry.deleteMany({
        where: { id: { in: entries }, mergedIntoId: { not: null } },
      });
      await db.stayEntry.deleteMany({ where: { id: { in: entries } } });
      await db.case.deleteMany({ where: { name: { startsWith: tag } } });
      await db.userTeam.deleteMany({
        where: { user: { username: { startsWith: tag } } },
      });
      await db.team.deleteMany({ where: { code: { startsWith: tag } } });
      await db.user.deleteMany({ where: { username: { startsWith: tag } } });
      await db.role.deleteMany({ where: { name: { startsWith: tag } } });
      if (adminGrants.length > 0)
        await db.rolePermission.deleteMany({
          where: {
            permissionId: { in: adminGrants },
            role: { name: 'ADMIN' },
          },
        });
      if (adminRoleMade)
        await db.role.deleteMany({ where: { id: adminRoleMade } });
    } finally {
      await scratch.close();
    }
  });

  describe('unmerge (AC-68, AC-121)', () => {
    it('takes an archived entry out of the archive as it comes back in force (BR-19, AC-69, L11)', async () => {
      const m = await merged();
      const archived = await scratch.db.stayEntry.update({
        where: { id: m.s.id },
        data: { archivedAt: NOW, archivedById: id.officer },
      });

      const done = await unmerge(m.s.id, archived.updatedAt);

      expect(done.unmerged).toMatchObject({
        status: 'ACTIVE',
        archivedAt: null,
        archivedById: null,
      });
      expect(
        (await changesOf(m.s.id)).filter(
          (row) => row.kind === STAY_CHANGE_KIND.UNARCHIVE,
        ),
      ).toHaveLength(1);
      expect(
        (await auditsOf(m.s.id)).filter(
          (line) => line.action === STAY_AUDIT.ENTRY_UNARCHIVED,
        ),
      ).toHaveLength(1);
    });

    it('puts both entries back exactly as they were before the merge: the target cells, the accused, the link, and the record', async () => {
      const m = await merged();
      expect(m.sourceNow.status).toBe('MERGED');
      expect((await accusedOf(m.t.id)).length).toBe(2);

      const done = await unmerge(m.s.id, m.sourceNow.updatedAt);

      const target = await reload(m.t.id);
      const source = await reload(m.s.id);
      expect(done.unmerged.id).toBe(m.s.id);
      expect(done.target.id).toBe(m.t.id);
      // Every cell of both entries is as before the merge (the stamp aside), including the flags and the limitation.
      expect(cellsOf(target)).toEqual(cellsOf(m.before.target));
      expect(cellsOf(source)).toEqual(cellsOf(m.before.source));
      expect(source).toMatchObject({
        status: 'ACTIVE',
        mergedIntoId: null,
        endedAt: null,
        caseId: null,
      });
      expect(source.mergeSnapshot).toBeNull();
      // The accused the merge copied are gone; the target's own is untouched; the source keeps its own.
      expect(
        (await accusedOf(m.t.id)).map((p) => [p.fullName, p.birthYear]),
      ).toEqual([['Nguyen Van An', 1980]]);
      expect((await accusedOf(m.s.id)).length).toBe(2);
      // The record follows the entry in force (BR-34): what the merge gave it is taken back.
      const record = await scratch.db.case.findUniqueOrThrow({
        where: { id: m.record.id },
      });
      expect(record.receiveDate).toEqual(m.before.record.receiveDate);
      expect(record.ngayHetThoiHieu).toEqual(m.before.record.ngayHetThoiHieu);
    });

    /** A limitation date as the legacy data holds it: midnight in Việt Nam, not a day at midnight UTC. */
    const TYPED_LIMITATION = new Date('2030-05-04T17:00:00.000Z');
    const recordOf = (caseId: string) =>
      scratch.db.case.findUniqueOrThrow({
        where: { id: caseId },
        select: {
          capDoToiPham: true,
          ngayXayRa: true,
          receiveDate: true,
          ngayHetThoiHieu: true,
        },
      });
    /** A case holding values its entry does not: the merge computes a limitation over them. */
    const mergedOverRecordValues = async () => {
      const made = await pair(
        { severity: null, occurredOn: null },
        { severity: 'RAT_NGHIEM_TRONG', occurredOn: day('2019-01-02') },
      );
      await scratch.db.case.update({
        where: { id: made.record.id },
        data: {
          capDoToiPham: 'IT_NGHIEM_TRONG',
          ngayHetThoiHieu: TYPED_LIMITATION,
        },
      });
      const before = await recordOf(made.record.id);
      await links.merge(
        actor(),
        teamA(),
        made.s.id,
        {
          recordId: made.record.id,
          expectedUpdatedAt: made.s.updatedAt,
          targetExpectedUpdatedAt: made.t.updatedAt,
        },
        NOW,
      );
      const after = await recordOf(made.record.id);
      // The merge did write over them, so giving them back is something to see.
      expect(after.capDoToiPham).toBe('RAT_NGHIEM_TRONG');
      expect(after.ngayHetThoiHieu).not.toEqual(TYPED_LIMITATION);
      return { ...made, before, sourceNow: await reload(made.s.id) };
    };

    it('gives the record back the values it held before the merge, the earlier limitation date included (AC-121)', async () => {
      const m = await mergedOverRecordValues();

      await unmerge(m.s.id, m.sourceNow.updatedAt);

      expect(await recordOf(m.record.id)).toEqual(m.before);
      const audits = await scratch.db.auditLog.findMany({
        where: { subjectId: m.record.id, action: 'CASE_UPDATED' },
      });
      expect(
        audits.some((line) =>
          JSON.stringify(line.metadata).includes('ngayHetThoiHieu'),
        ),
      ).toBe(true);
      await scratch.db.auditLog.deleteMany({
        where: { subjectId: m.record.id },
      });
    });

    it('leaves a value changed on the record since the merge: only what the merge itself wrote is taken back', async () => {
      const m = await mergedOverRecordValues();
      const typedSince = new Date('2031-01-01T00:00:00.000Z');
      await scratch.db.case.update({
        where: { id: m.record.id },
        data: { ngayHetThoiHieu: typedSince },
      });

      await unmerge(m.s.id, m.sourceNow.updatedAt);

      expect(await recordOf(m.record.id)).toMatchObject({
        capDoToiPham: 'IT_NGHIEM_TRONG',
        ngayHetThoiHieu: typedSince,
      });
    });

    it('writes a history row on each entry (the reason on it) and one audit line of metadata, never a value', async () => {
      const m = await merged();
      await unmerge(m.s.id, m.sourceNow.updatedAt);

      const sourceRows = (await changesOf(m.s.id)).filter(
        (c) => c.kind === STAY_CHANGE_KIND.UNMERGE,
      );
      expect(sourceRows).toHaveLength(1);
      expect(sourceRows[0]).toMatchObject({
        reason: REASON,
        changedById: id.officer,
      });
      const targetRows = await changesOf(m.t.id);
      const targetUnmerge = targetRows.filter(
        (c) => c.kind === STAY_CHANGE_KIND.UNMERGE,
      );
      expect(targetUnmerge).toHaveLength(1);
      expect(targetUnmerge[0].newValue).toMatchObject({
        role: 'TARGET',
        entryId: m.s.id,
        accusedRemoved: 1,
      });
      // The cells the merge filled each have a row going back.
      expect(
        targetRows.some(
          (c) =>
            c.kind === STAY_CHANGE_KIND.UPDATE &&
            c.field === 'note' &&
            c.oldValue === 'source note',
        ),
      ).toBe(true);

      const audits = (await auditsOf(m.s.id)).filter(
        (a) => a.action === STAY_AUDIT.ENTRY_UNMERGED,
      );
      expect(audits).toHaveLength(1);
      expect(audits[0].subject).toBe('SuspensionEntry');
      expect(audits[0].metadata).toMatchObject({
        code: m.s.code,
        from: m.t.code,
        register: 'SUSPENSION',
        recordKind: 'CASE',
        recordId: m.record.id,
        accusedRemoved: 1,
      });
      const text = JSON.stringify(audits[0].metadata);
      expect(text).not.toContain('source note');
      expect(text).not.toContain(REASON);
    });

    it('can be merged again after it was taken back (the way back leaves nothing behind)', async () => {
      const m = await merged();
      await unmerge(m.s.id, m.sourceNow.updatedAt);
      const source = await reload(m.s.id);
      const target = await reload(m.t.id);

      const again = await links.merge(
        actor(),
        teamA(),
        m.s.id,
        {
          recordId: m.record.id,
          expectedUpdatedAt: source.updatedAt,
          targetExpectedUpdatedAt: target.updatedAt,
        },
        NOW,
      );

      expect(again.merged.status).toBe('MERGED');
      expect((await accusedOf(m.t.id)).length).toBe(2);
    });

    it('refuses a target that changed since the merge, names the cells that changed, and writes nothing (BR-16)', async () => {
      const m = await merged();
      // Somebody edits the target after the merge, and the edit leaves its row.
      const edited = await scratch.db.stayEntry.update({
        where: { id: m.t.id },
        data: { note: 'edited after the merge' },
      });
      await scratch.db.stayEntryChange.create({
        data: {
          entryId: m.t.id,
          kind: STAY_CHANGE_KIND.UPDATE,
          field: 'note',
          oldValue: 'source note',
          newValue: 'edited after the merge',
          changedById: id.officer,
        },
      });
      const before = {
        source: await reload(m.s.id),
        target: await reload(m.t.id),
        accused: await accusedOf(m.t.id),
        changes: await changesOf(m.t.id),
      };
      expect(edited.updatedAt.getTime()).toBeGreaterThan(
        m.sourceNow.updatedAt.getTime() - 1,
      );

      const refused = await refusal(unmerge(m.s.id, before.source.updatedAt));

      expect(refused).toMatchObject({
        status: 409,
        code: STAY_ERROR.UNMERGE_TARGET_CHANGED,
      });
      expect(refused.details.map((d) => d.field)).toContain('note');
      expect(await reload(m.s.id)).toEqual(before.source);
      expect(await reload(m.t.id)).toEqual(before.target);
      expect(await accusedOf(m.t.id)).toEqual(before.accused);
      expect(await changesOf(m.t.id)).toHaveLength(before.changes.length);
    });

    it('refuses a target that moved on without a row of its own, naming its status', async () => {
      const m = await merged();
      await scratch.db.stayEntry.update({
        where: { id: m.t.id },
        data: { status: 'RECONCILED', endedAt: NOW },
      });

      const refused = await refusal(unmerge(m.s.id, m.sourceNow.updatedAt));

      expect(refused).toMatchObject({
        status: 409,
        code: STAY_ERROR.UNMERGE_TARGET_CHANGED,
      });
      expect(refused.details).toEqual([{ status: 'RECONCILED' }]);
      expect((await reload(m.s.id)).status).toBe('MERGED');
    });

    it('needs a reason, and a stale stamp is refused (BR-20)', async () => {
      const m = await merged();

      expect(
        await refusal(unmerge(m.s.id, m.sourceNow.updatedAt, '   ')),
      ).toMatchObject({
        status: 400,
        code: STAY_ERROR.REQUIRED_FIELD_MISSING,
        details: [{ field: 'reason' }],
      });
      expect(
        await refusal(
          unmerge(m.s.id, new Date(m.sourceNow.updatedAt.getTime() - 5)),
        ),
      ).toMatchObject({ status: 409, code: STAY_ERROR.ENTRY_CHANGED });
      expect((await reload(m.s.id)).status).toBe('MERGED');
    });

    it('has nothing to un-merge in an entry that is not merged, or that kept no snapshot', async () => {
      const active = await entry();
      expect(await refusal(unmerge(active.id, active.updatedAt))).toMatchObject(
        {
          status: 409,
          code: STAY_ERROR.UNDO_NOTHING_TO_UNDO,
        },
      );
      const target = await entry();
      const bare = await entry({
        status: 'MERGED',
        mergedIntoId: target.id,
        endedAt: NOW,
      });
      expect(await refusal(unmerge(bare.id, bare.updatedAt))).toMatchObject({
        status: 409,
        code: STAY_ERROR.UNDO_NOTHING_TO_UNDO,
      });
    });

    it('is one transaction: a failing audit line leaves both entries, the accused and the record as they were', async () => {
      const m = await merged();
      const before = {
        source: await reload(m.s.id),
        target: await reload(m.t.id),
        accused: await accusedOf(m.t.id),
        record: await scratch.db.case.findUniqueOrThrow({
          where: { id: m.record.id },
        }),
      };
      const broken = new StayLinkService(db(), {
        log: () => Promise.reject(new Error('audit down')),
      } as unknown as AuditService);

      await expect(
        broken.unmerge(actor(), teamA(), m.s.id, {
          expectedUpdatedAt: before.source.updatedAt,
          reason: REASON,
        }),
      ).rejects.toThrow('audit down');

      expect(await reload(m.s.id)).toEqual(before.source);
      expect(await reload(m.t.id)).toEqual(before.target);
      expect(await accusedOf(m.t.id)).toEqual(before.accused);
      expect(
        await scratch.db.case.findUniqueOrThrow({ where: { id: m.record.id } }),
      ).toEqual(before.record);
    });
  });

  describe('what the list offers (AC-68, AC-103)', () => {
    const judged = async (entryId: string, who: 'officer' | 'admin') => {
      const [row] = await describeStayRows(
        [await reload(entryId)],
        'SUSPENSION',
        who === 'admin' ? null : teamA(),
        stayRowReader(
          scratch.db as never,
          () => Promise.resolve(true),
          id[who],
        ),
        NOW,
      );
      return row;
    };

    // AC-121: the person has to READ why it is refused, so the button stays; the command says no, naming the cells.
    it('keeps offering "Bỏ gộp" after somebody changed the target, so that the refusal can be read', async () => {
      const m = await merged();
      expect((await judged(m.s.id, 'officer')).can.unmerge).toBe(true);
      await scratch.db.stayEntry.update({
        where: { id: m.t.id },
        data: { note: 'edited after the merge' },
      });
      expect((await judged(m.s.id, 'officer')).can.unmerge).toBe(true);
    });

    it('offers "Đóng do đối soát" to the administrator alone, for an entry in force linked to a record', async () => {
      const record = await caseRecord({ status: 'DANG_DIEU_TRA' });
      const e = await holder(record.id);
      expect((await judged(e.id, 'admin')).can.reconcile).toBe(true);
      expect((await judged(e.id, 'officer')).can.reconcile).toBe(false);
    });

    it('says an entry diverges when its case is no longer in the status of the register, and offers the administrator to close it', async () => {
      const record = await caseRecord({ status: 'DANG_DIEU_TRA' });
      const e = await holder(record.id);
      const row = await judged(e.id, 'admin');
      expect(row.divergesFromRecord).toBe(true);
      expect(row.can.reconcile).toBe(true);
      const fine = await holder((await caseRecord()).id);
      expect((await judged(fine.id, 'admin')).divergesFromRecord).toBe(false);
    });
  });

  describe('reconcile (AC-103, AC-122)', () => {
    const close = (
      who: 'officer' | 'admin',
      e: StayEntry,
      reason: string | null = REASON,
    ) =>
      reconciliation.reconcile(
        actor(who),
        who === 'admin' ? null : teamA(),
        e.id,
        { expectedUpdatedAt: e.updatedAt, reason },
        NOW,
      );

    it('closes an ACTIVE linked entry as RECONCILED with the reason in its history, and leaves the record as it is', async () => {
      const record = await caseRecord({ status: 'DANG_DIEU_TRA' });
      const e = await holder(record.id);

      const closed = await close('admin', e);

      expect(closed).toMatchObject({ status: 'RECONCILED', endedAt: NOW });
      expect(await reload(e.id)).toMatchObject({
        status: 'RECONCILED',
        caseId: record.id,
        everLinked: true,
      });
      expect(
        await scratch.db.case.findUniqueOrThrow({ where: { id: record.id } }),
      ).toEqual(record);
      const rows = (await changesOf(e.id)).filter(
        (c) => c.kind === STAY_CHANGE_KIND.RECONCILE,
      );
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        reason: REASON,
        oldValue: { status: 'ACTIVE' },
        newValue: { status: 'RECONCILED' },
        changedById: id.admin,
      });
      const audits = (await auditsOf(e.id)).filter(
        (a) => a.action === STAY_AUDIT.ENTRY_RECONCILED,
      );
      expect(audits).toHaveLength(1);
      expect(audits[0].metadata).toEqual({
        code: e.code,
        register: 'SUSPENSION',
        recordKind: 'CASE',
      });
      expect(JSON.stringify(audits[0].metadata)).not.toContain(REASON);
    });

    it('is the administrator’s alone, whatever else the person may do: nothing is written for anyone else', async () => {
      const record = await caseRecord();
      const e = await holder(record.id);

      expect(await refusal(close('officer', e))).toMatchObject({
        status: 403,
        code: STAY_ERROR.RECONCILE_ADMIN_ONLY,
      });

      expect(await reload(e.id)).toEqual(e);
      expect(await changesOf(e.id)).toHaveLength(0);
    });

    it('needs a reason, a current stamp, an entry that is linked and still ACTIVE', async () => {
      const record = await caseRecord();
      const e = await holder(record.id);
      expect(await refusal(close('admin', e, ' '))).toMatchObject({
        status: 400,
        code: STAY_ERROR.REQUIRED_FIELD_MISSING,
        details: [{ field: 'reason' }],
      });
      expect(
        await refusal(
          reconciliation.reconcile(actor('admin'), null, e.id, {
            expectedUpdatedAt: new Date(e.updatedAt.getTime() - 5),
            reason: REASON,
          }),
        ),
      ).toMatchObject({ status: 409, code: STAY_ERROR.ENTRY_CHANGED });

      const loose = await entry();
      expect(await refusal(close('admin', loose))).toMatchObject({
        status: 409,
        code: STAY_ERROR.TRANSITION_NOT_ALLOWED,
      });
      const ended = await holder((await caseRecord()).id, {
        status: 'RESTORED',
        endedAt: NOW,
      });
      expect(await refusal(close('admin', ended))).toMatchObject({
        status: 409,
        code: STAY_ERROR.TRANSITION_NOT_ALLOWED,
      });
      expect((await reload(e.id)).status).toBe('ACTIVE');
    });

    it('is one transaction: a failing audit line leaves the entry ACTIVE', async () => {
      const record = await caseRecord();
      const e = await holder(record.id);
      const broken = new StayReconcileService(db(), {
        log: () => Promise.reject(new Error('audit down')),
      } as unknown as AuditService);

      await expect(
        broken.reconcile(actor('admin'), null, e.id, {
          expectedUpdatedAt: e.updatedAt,
          reason: REASON,
        }),
      ).rejects.toThrow('audit down');

      expect(await reload(e.id)).toEqual(e);
      expect(await changesOf(e.id)).toHaveLength(0);
    });
  });

  /** The scratch client as the services take it. */
  function db() {
    return scratch.db as never;
  }
});
