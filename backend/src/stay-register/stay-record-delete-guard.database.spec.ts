import { randomUUID } from 'node:crypto';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import {
  activeEntriesOfRecords,
  assertNoActiveStayEntry,
} from './stay-record-delete-guard';
import { STAY_ERROR } from './stay-register.codes';

/**
 * The soft-delete of a record that has an entry in force in a register is refused with a lead to the entry (BR-36,
 * AC-103, E-04), ON REAL POSTGRESQL. Expected values come from the SPEC:
 *   a record with an entry "Đang hiệu lực" is not deleted, whatever its own status says; the answer is `409` with the
 *   code and, when the person may read that entry, its id and code to open; an entry that has ended, or none, does not
 *   stand in the way; a person who may not read the register is told that the record is in a register but not which
 *   entry (BR-18); the batch asks the same of many records at once.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

async function refusal(promise: Promise<unknown>) {
  const error = await promise.then(
    () => {
      throw new Error('expected the delete to be refused');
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

run(
  'the guard of the soft-delete of a record in a register, on PostgreSQL',
  () => {
    jest.setTimeout(120_000);
    let scratch: ScratchDatabase;
    const tag = `grd-${randomUUID().slice(0, 8)}`;
    const id: Record<string, string> = {};
    let n = 0;

    const incident = (
      status: 'TIEP_NHAN' | 'TAM_DINH_CHI' = 'TAM_DINH_CHI',
    ) => {
      n += 1;
      return scratch.db.incident.create({
        data: {
          code: `${tag}-I${n}`,
          name: `${tag} incident ${n}`,
          description: `${tag} what happened ${n}`,
          status,
          assignedTeamId: id.A,
          crimeChinhId: id.crime,
          ngayTiepNhanNguonTin: new Date('2026-02-01T00:00:00.000Z'),
        },
      });
    };
    const caseRecord = () => {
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
        },
      });
    };
    const entry = (
      over: Record<string, unknown> & { recordKind: 'INCIDENT' | 'CASE' },
    ) => {
      n += 1;
      return scratch.db.stayEntry.create({
        data: {
          code: `${tag}-E${n}`,
          register: 'SUSPENSION',
          source: 'FROM_CASE',
          everLinked: true,
          content: `${tag} content ${n}`,
          decisionNumber: `${n}/${tag}/QĐ`,
          decisionDate: new Date('2026-03-10T00:00:00.000Z'),
          assignedTeamId: id.A,
          ...over,
        } as never,
      });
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
      const reader = await db.role.create({ data: { name: `${tag}-reader` } });
      for (const [action, subject] of [
        ['read', 'SuspensionEntry'],
        ['read', 'DiscontinuationEntry'],
        ['read', 'Incident'],
        ['read', 'Case'],
      ] as const)
        await db.rolePermission.create({
          data: {
            roleId: reader.id,
            permissionId: await permissionId(action, subject),
          },
        });
      const blind = await db.role.create({ data: { name: `${tag}-blind` } });
      id.officer = (
        await db.user.create({
          data: {
            username: `${tag}-officer`,
            passwordHash: 'x',
            roleId: reader.id,
          },
        })
      ).id;
      id.blind = (
        await db.user.create({
          data: {
            username: `${tag}-blind`,
            passwordHash: 'x',
            roleId: blind.id,
          },
        })
      ).id;
      id.A = (
        await db.team.create({
          data: { code: `${tag}-A`, name: `${tag} Tổ A` },
        })
      ).id;
      await db.userTeam.createMany({
        data: ['officer', 'blind'].map((who) => ({
          userId: id[who],
          teamId: id.A,
        })),
      });
      id.crime = (
        await db.crime.create({
          data: {
            code: `${tag}-C`,
            name: `${tag} crime`,
            articleNo: 996,
            chapter: 'XIV',
          },
        })
      ).id;
    });

    afterAll(async () => {
      const { db } = scratch;
      try {
        await db.stayEntry.deleteMany({ where: { code: { startsWith: tag } } });
        await db.incident.deleteMany({ where: { code: { startsWith: tag } } });
        await db.case.deleteMany({ where: { name: { startsWith: tag } } });
        await db.crime.deleteMany({ where: { code: { startsWith: tag } } });
        await db.userTeam.deleteMany({
          where: { user: { username: { startsWith: tag } } },
        });
        await db.team.deleteMany({ where: { code: { startsWith: tag } } });
        await db.user.deleteMany({ where: { username: { startsWith: tag } } });
        await db.role.deleteMany({ where: { name: { startsWith: tag } } });
      } finally {
        await scratch.close();
      }
    });

    const guard = (
      kind: 'INCIDENT' | 'CASE',
      recordId: string,
      who = 'officer',
    ) => assertNoActiveStayEntry(scratch.db as never, kind, recordId, id[who]);

    it('lets a record with no entry go to its own rules', async () => {
      const free = await incident('TIEP_NHAN');
      await expect(guard('INCIDENT', free.id)).resolves.toBeUndefined();
    });

    it('refuses an incident with an entry in force, naming the entry to open', async () => {
      const record = await incident();
      const held = await entry({
        recordKind: 'INCIDENT',
        incidentId: record.id,
      });
      expect(await refusal(guard('INCIDENT', record.id))).toEqual({
        status: 409,
        code: STAY_ERROR.RECORD_HAS_ACTIVE_ENTRY,
        details: [{ entryId: held.id, code: held.code }],
      });
    });

    it('refuses it whatever the status of the record says (the entry and the record have diverged)', async () => {
      const record = await incident('TIEP_NHAN');
      await entry({ recordKind: 'INCIDENT', incidentId: record.id });
      expect((await refusal(guard('INCIDENT', record.id))).code).toBe(
        STAY_ERROR.RECORD_HAS_ACTIVE_ENTRY,
      );
    });

    it('refuses a case with an entry in force in either register', async () => {
      const suspended = await caseRecord();
      const held = await entry({ recordKind: 'CASE', caseId: suspended.id });
      expect((await refusal(guard('CASE', suspended.id))).details).toEqual([
        { entryId: held.id, code: held.code },
      ]);
      const discontinued = await caseRecord();
      const dc = await entry({
        recordKind: 'CASE',
        caseId: discontinued.id,
        register: 'DISCONTINUATION',
      });
      expect((await refusal(guard('CASE', discontinued.id))).details).toEqual([
        { entryId: dc.id, code: dc.code },
      ]);
    });

    it('is not stopped by an entry that has ended: the record keeps its own rules', async () => {
      const record = await incident('TIEP_NHAN');
      await entry({
        recordKind: 'INCIDENT',
        incidentId: record.id,
        status: 'RESTORED',
        endedAt: new Date(),
      });
      await expect(guard('INCIDENT', record.id)).resolves.toBeUndefined();
    });

    it('tells a person who may not read the register that the record is in one, but not which entry (BR-18)', async () => {
      const record = await incident();
      await entry({ recordKind: 'INCIDENT', incidentId: record.id });
      expect(await refusal(guard('INCIDENT', record.id, 'blind'))).toEqual({
        status: 409,
        code: STAY_ERROR.RECORD_HAS_ACTIVE_ENTRY,
        details: [],
      });
    });

    it('answers a batch in one go: the entry for who may read it, null for who may not, nothing for a free record', async () => {
      const free = await incident('TIEP_NHAN');
      const held = await incident();
      const e = await entry({ recordKind: 'INCIDENT', incidentId: held.id });
      const ids = [free.id, held.id];
      const asReader = await activeEntriesOfRecords(
        scratch.db as never,
        scratch.db as never,
        'INCIDENT',
        ids,
        id.officer,
      );
      expect([...asReader.entries()]).toEqual([
        [held.id, { entryId: e.id, code: e.code }],
      ]);
      const asBlind = await activeEntriesOfRecords(
        scratch.db as never,
        scratch.db as never,
        'INCIDENT',
        ids,
        id.blind,
      );
      expect([...asBlind.entries()]).toEqual([[held.id, null]]);
      expect(
        (
          await activeEntriesOfRecords(
            scratch.db as never,
            scratch.db as never,
            'INCIDENT',
            [],
            id.officer,
          )
        ).size,
      ).toBe(0);
    });
  },
);
