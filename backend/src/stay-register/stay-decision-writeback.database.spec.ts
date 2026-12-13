import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'node:crypto';
import {
  IncidentStatus,
  type Prisma,
  type StayEntry,
  type StayRegisterKind,
} from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import type { DataScope } from '../auth/services/unit-scope.service';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { DeadlineRulesService } from '../deadline-rules/deadline-rules.service';
import { RecordDeadlineWriter } from '../processing-flow/records/record-deadline-writer.service';
import { StayEntryCommandService } from './stay-entry-command.service';
import { StayLimitationService } from './stay-limitation.service';
import { isCaseUnderGovernance } from './stay-entry.rules';
import { STAY_ERROR } from './stay-register.codes';
import { StayRegisterService } from './stay-register.service';

/**
 * The register writes the suspension and discontinuation columns of a record (SPEC BR-21, AC-30), ON REAL POSTGRESQL:
 * not only when the entry is opened, also when it is EDITED at the register. `PUT /incidents/:id` ignores those columns
 * (BR-40, AC-115), so an edit of the entry is the only way left to correct them.
 *
 * The record's columns hold the decision of its CURRENT entry of that register: the one opened last among those that
 * still stand (not merged away, not closed by reconciliation). An older entry is history and writes nothing on the
 * record (BR-34, AC-123).
 *
 * Every decision date of this suite is in 1967 (no other suite issues codes of that year); the rows it makes are tagged
 * and it removes just those.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

// In CI a missing database is a failure, not a suite silently skipped.
if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

const MIGRATION = path.join(
  __dirname,
  '../../prisma/migrations/20261211100000_stay_register/migration.sql',
);
const CONSTRAINT_MARKER = '-- Rules Prisma cannot express';

const NOT_ADOPTED = {
  governanceRuleVersionId: null,
  fieldDefinitionVersionId: null,
  governanceRevision: 0,
};
const TAG_PREFIX = 'stay-wb-';
const OWN_YEAR = 1967;
const NOW = new Date('1967-12-31T03:00:00.000Z');
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const iso = (value: Date | null | undefined) =>
  value ? value.toISOString().slice(0, 10) : null;

run(
  'An edit at the register writes the decision back to the record (BR-21), on PostgreSQL',
  () => {
    jest.setTimeout(120_000);
    let scratch: ScratchDatabase;
    let door: StayRegisterService;
    let commands: StayEntryCommandService;
    const tag = `${TAG_PREFIX}${randomUUID().slice(0, 8)}`;
    const id: Record<string, string> = {};
    let n = 0;

    const actor = () => ({
      id: id.officer,
      ipAddress: '10.0.0.8',
      userAgent: 'jest',
    });
    const scope = (): DataScope => ({
      teamIds: [id.team],
      userIds: [],
      writableTeamIds: [id.team],
      writableUserIds: [],
    });

    const makeIncident = async () => {
      n += 1;
      const row = await scratch.db.incident.create({
        data: {
          code: `${tag}-${n}`,
          name: `${tag} incident ${n}`,
          description: `${tag} what happened ${n}`,
          status: IncidentStatus.DA_PHAN_CONG,
          investigatorId: id.officer,
          assignedTeamId: id.team,
          crimeChinhId: id.crime,
          ngayTiepNhanNguonTin: day('1966-02-01'),
        },
      });
      return row.id;
    };

    const suspend = async (
      incidentId: string,
      number: string,
      date: string,
    ) => {
      const opened = await scratch.db.$transaction(
        (tx: Prisma.TransactionClient) =>
          door.suspendIncident(
            tx,
            {
              incidentId,
              decisionNumber: number,
              decisionDate: day(date),
              reasonCodes: ['CHUA_CO_KET_QUA_GIAM_DINH'],
              legalBasisClause: 'Điểm a khoản 1 Điều 148',
              legalBasisContent: 'Chưa có kết quả giám định',
            },
            actor(),
            NOW,
          ),
      );
      return opened.entry;
    };

    const makeCase = async () => {
      n += 1;
      return scratch.db.case.create({
        data: {
          name: `${tag} case ${n}`,
          status: 'DANG_DIEU_TRA',
          caseProvenance: 'DIRECT_DISCOVERY',
          assignedTeamId: id.team,
          createdById: id.officer,
          investigatorId: id.officer,
          crimeChinhId: id.crime,
        },
      });
    };

    /** Opens an entry of a case through the door, as the execution of a legal action does. */
    const openCaseEntry = async (
      caseId: string,
      register: StayRegisterKind,
      number: string,
      date: string,
    ) => {
      const record = await scratch.db.case.findUniqueOrThrow({
        where: { id: caseId },
      });
      const opened = await scratch.db.$transaction(
        (tx: Prisma.TransactionClient) =>
          door.openForCase(
            tx,
            {
              register,
              caseRecord: record,
              decision: {
                number,
                date: day(date),
                reasonCodes:
                  register === 'SUSPENSION' ? ['CHUA_XAC_DINH_BI_CAN'] : [],
                legalBasisClause: 'Điểm a khoản 1 Điều 229',
              },
            },
            actor(),
            NOW,
          ),
      );
      return opened.entry;
    };

    const incidentOf = (incidentId: string) =>
      scratch.db.incident.findUniqueOrThrow({ where: { id: incidentId } });
    const caseOf = (caseId: string) =>
      scratch.db.case.findUniqueOrThrow({ where: { id: caseId } });
    const entryOf = (entryId: string) =>
      scratch.db.stayEntry.findUniqueOrThrow({ where: { id: entryId } });

    const editEntry = async (
      entryId: string,
      fields: Record<string, unknown>,
    ) =>
      commands.update(
        actor(),
        scope(),
        entryId,
        {
          ...fields,
          expectedUpdatedAt: (await entryOf(entryId)).updatedAt,
        },
        NOW,
      );

    /** The entry ends in `status` and the incident goes back to work, so that it can be suspended again. */
    const endIncidentEntry = async (
      entry: StayEntry,
      status: 'EXPIRED' | 'RECONCILED' | 'RESTORED',
    ) => {
      await scratch.db.stayEntry.update({
        where: { id: entry.id },
        data: { status, endedAt: NOW },
      });
      await scratch.db.incident.update({
        where: { id: entry.incidentId! },
        data: { status: IncidentStatus.DA_PHAN_CONG },
      });
    };

    const incidentColumns = async (incidentId: string) => {
      const row = await incidentOf(incidentId);
      return {
        number: row.soQuyetDinhTamDinhChiVV,
        date: iso(row.ngayTamDinhChiVV),
        reasons: row.lyDoTamDinhChiVuViec,
        basis: row.canCuTamDinhChi,
      };
    };

    const recordAudits = (recordId: string) =>
      scratch.db.auditLog.findMany({
        where: {
          subjectId: recordId,
          action: { in: ['INCIDENT_UPDATED', 'CASE_UPDATED'] },
        },
      });

    beforeAll(async () => {
      scratch = await openScratchDatabase(url!);
      const { db, pg } = scratch;
      const migrationSql = fs.readFileSync(MIGRATION, 'utf-8');
      expect(migrationSql).toContain(CONSTRAINT_MARKER);
      await pg.query(
        migrationSql.slice(migrationSql.indexOf(CONSTRAINT_MARKER)),
      );

      const role = await db.role.create({ data: { name: `${tag}-officer` } });
      for (const [action, subject] of [
        ['read', 'SuspensionEntry'],
        ['read', 'DiscontinuationEntry'],
        ['read', 'Incident'],
        ['read', 'Case'],
      ] as const) {
        const permission = await db.permission.upsert({
          where: { action_subject: { action, subject } },
          update: {},
          create: { action, subject },
        });
        await db.rolePermission.create({
          data: { roleId: role.id, permissionId: permission.id },
        });
      }
      id.officer = (
        await db.user.create({
          data: {
            username: `${tag}-officer`,
            passwordHash: 'x',
            roleId: role.id,
          },
        })
      ).id;
      id.team = (
        await db.team.create({ data: { code: `${tag}-T`, name: `${tag} Tổ` } })
      ).id;
      await db.userTeam.create({
        data: { userId: id.officer, teamId: id.team },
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

      const audit = new AuditService(db as never);
      door = new StayRegisterService(
        audit,
        new DeadlineRulesService(db as never, audit, {} as never),
        new RecordDeadlineWriter(db as never, {} as never),
      );
      commands = new StayEntryCommandService(
        db as never,
        audit,
        new StayLimitationService(audit),
      );
    });

    afterAll(async () => {
      if (!scratch) return;
      const { db, pg } = scratch;
      try {
        const incidentIds = (
          await db.incident.findMany({
            where: { code: { startsWith: tag } },
            select: { id: true },
          })
        ).map((row) => row.id);
        const caseIds = (
          await db.case.findMany({
            where: { name: { startsWith: tag } },
            select: { id: true },
          })
        ).map((row) => row.id);
        const entryIds = (
          await db.stayEntry.findMany({
            where: {
              OR: [
                { incidentId: { in: incidentIds } },
                { caseId: { in: caseIds } },
                { createdById: id.officer },
              ],
            },
            select: { id: true },
          })
        ).map((row) => row.id);
        await db.auditLog.deleteMany({
          where: {
            OR: [
              { user: { username: { startsWith: tag } } },
              { subjectId: { in: [...incidentIds, ...caseIds, ...entryIds] } },
            ],
          },
        });
        await db.stayEntry.deleteMany({ where: { id: { in: entryIds } } });
        await db.incidentStatusHistory.deleteMany({
          where: { incidentId: { in: incidentIds } },
        });
        await db.caseStatusHistory.deleteMany({
          where: { caseId: { in: caseIds } },
        });
        await db.incident.deleteMany({ where: { id: { in: incidentIds } } });
        await db.case.deleteMany({ where: { id: { in: caseIds } } });
        await db.crime.deleteMany({ where: { code: { startsWith: tag } } });
        await db.userTeam.deleteMany({
          where: { user: { username: { startsWith: tag } } },
        });
        await db.team.deleteMany({ where: { code: { startsWith: tag } } });
        await db.user.deleteMany({ where: { username: { startsWith: tag } } });
        await db.rolePermission.deleteMany({
          where: { role: { name: { startsWith: tag } } },
        });
        await db.role.deleteMany({ where: { name: { startsWith: tag } } });
        await pg.query(`DELETE FROM stay_code_counters WHERE year = $1`, [
          OWN_YEAR,
        ]);
      } finally {
        await scratch.close();
      }
    });

    describe('an incident (Vụ việc)', () => {
      it('writes the number, date, reasons and basis of the edited entry on the incident, with one audit line there', async () => {
        const incidentId = await makeIncident();
        const entry = await suspend(incidentId, `${tag}-a/QĐ`, '1967-03-10');

        await editEntry(entry.id, {
          decisionNumber: `${tag}-a2/QĐ`,
          decisionDate: '1967-03-12',
          reasonCodes: ['BAT_KHA_KHANG', 'CAN_CU_KHAC'],
          legalBasisClause: 'Điểm b khoản 1 Điều 148',
          legalBasisContent: 'Bất khả kháng',
        });

        expect(await incidentColumns(incidentId)).toEqual({
          number: `${tag}-a2/QĐ`,
          date: '1967-03-12',
          reasons: ['BAT_KHA_KHANG', 'CAN_CU_KHAC'],
          basis: 'Điểm b khoản 1 Điều 148: Bất khả kháng',
        });
        const audits = await recordAudits(incidentId);
        expect(audits).toHaveLength(1);
        expect(audits[0].metadata).toEqual({
          fields: [
            'soQuyetDinhTamDinhChiVV',
            'ngayTamDinhChiVV',
            'lyDoTamDinhChiVuViec',
            'canCuTamDinhChi',
          ],
          origin: 'REGISTER',
          entryId: entry.id,
        });
        // The status and the counter are not the edit's.
        const after = await incidentOf(incidentId);
        expect(after.status).toBe(IncidentStatus.TAM_DINH_CHI);
        expect(after.soLanTamDinhChiVV).toBe(1);
      });

      it('writes only the column of the cell changed, and empties it when the cell is emptied', async () => {
        const incidentId = await makeIncident();
        const entry = await suspend(incidentId, `${tag}-b/QĐ`, '1967-03-10');

        await editEntry(entry.id, { legalBasisContent: null });
        expect(await incidentColumns(incidentId)).toEqual({
          number: `${tag}-b/QĐ`,
          date: '1967-03-10',
          reasons: ['CHUA_CO_KET_QUA_GIAM_DINH'],
          basis: 'Điểm a khoản 1 Điều 148',
        });
        expect((await recordAudits(incidentId))[0].metadata).toMatchObject({
          fields: ['canCuTamDinhChi'],
        });

        await editEntry(entry.id, { legalBasisClause: null, reasonCodes: [] });
        expect(await incidentColumns(incidentId)).toMatchObject({
          reasons: [],
          basis: null,
        });
      });

      it('writes nothing on the incident for a cell no column mirrors', async () => {
        const incidentId = await makeIncident();
        const entry = await suspend(incidentId, `${tag}-c/QĐ`, '1967-03-10');
        const before = await incidentOf(incidentId);

        await editEntry(entry.id, { note: 'ghi chú' });

        expect((await incidentOf(incidentId)).updatedAt).toEqual(
          before.updatedAt,
        );
        expect(await recordAudits(incidentId)).toHaveLength(0);
      });

      it('an older entry of an incident suspended again writes nothing on it; the newer one does (BR-34)', async () => {
        const incidentId = await makeIncident();
        const first = await suspend(incidentId, `${tag}-d1/QĐ`, '1967-03-10');
        await endIncidentEntry(first, 'EXPIRED');
        const second = await suspend(incidentId, `${tag}-d2/QĐ`, '1967-06-10');

        await editEntry(first.id, {
          decisionNumber: `${tag}-d1x/QĐ`,
          legalBasisClause: 'Điểm c',
          reasonCodes: ['CAN_CU_KHAC'],
        });

        expect((await entryOf(first.id)).decisionNumber).toBe(`${tag}-d1x/QĐ`);
        expect(await incidentColumns(incidentId)).toEqual({
          number: `${tag}-d2/QĐ`,
          date: '1967-06-10',
          reasons: ['CHUA_CO_KET_QUA_GIAM_DINH'],
          basis: 'Điểm a khoản 1 Điều 148: Chưa có kết quả giám định',
        });
        expect(await recordAudits(incidentId)).toHaveLength(0);

        await editEntry(second.id, { decisionNumber: `${tag}-d2x/QĐ` });
        expect((await incidentColumns(incidentId)).number).toBe(
          `${tag}-d2x/QĐ`,
        );
      });

      it('an ended entry that is still the current one writes its decision back, and nothing of its limitation', async () => {
        const incidentId = await makeIncident();
        const entry = await suspend(incidentId, `${tag}-e/QĐ`, '1967-03-10');
        await endIncidentEntry(entry, 'EXPIRED');
        const before = await incidentOf(incidentId);

        await editEntry(entry.id, {
          decisionNumber: `${tag}-e2/QĐ`,
          occurredOn: '1966-01-05',
        });

        const after = await incidentOf(incidentId);
        expect(after.soQuyetDinhTamDinhChiVV).toBe(`${tag}-e2/QĐ`);
        // Shared with the record only while the entry is in force (BR-34, AC-123).
        expect(after.ngayXayRa).toEqual(before.ngayXayRa);
        expect(after.ngayHetThoiHieuVV).toEqual(before.ngayHetThoiHieuVV);
      });

      it('an entry closed by reconciliation writes nothing; the one before it is the current one again', async () => {
        const incidentId = await makeIncident();
        const first = await suspend(incidentId, `${tag}-f1/QĐ`, '1967-03-10');
        await endIncidentEntry(first, 'EXPIRED');
        const wrong = await suspend(incidentId, `${tag}-f2/QĐ`, '1967-06-10');
        await endIncidentEntry(wrong, 'RECONCILED');

        await editEntry(wrong.id, { decisionNumber: `${tag}-f2x/QĐ` });
        expect((await incidentColumns(incidentId)).number).toBe(`${tag}-f2/QĐ`);

        await editEntry(first.id, { decisionNumber: `${tag}-f1x/QĐ` });
        expect((await incidentColumns(incidentId)).number).toBe(
          `${tag}-f1x/QĐ`,
        );
      });
    });

    describe('a case (Vụ án)', () => {
      it('suspension register: number, date, reasons and basis go to the case', async () => {
        const record = await makeCase();
        const entry = await openCaseEntry(
          record.id,
          'SUSPENSION',
          `${tag}-g/QĐ`,
          '1967-04-01',
        );

        await editEntry(entry.id, {
          decisionNumber: `${tag}-g2/QĐ`,
          decisionDate: '1967-04-03',
          reasonCodes: ['CHUA_CO_KET_QUA_GIAM_DINH'],
          legalBasisContent: 'Trưng cầu giám định',
        });

        const after = await caseOf(record.id);
        expect({
          number: after.soQuyetDinhTamDinhChi,
          date: iso(after.ngayTamDinhChi),
          reasons: after.lyDoTamDinhChiVuAn,
          basis: after.canCuTamDinhChiVuAn,
        }).toEqual({
          number: `${tag}-g2/QĐ`,
          date: '1967-04-03',
          reasons: ['CHUA_CO_KET_QUA_GIAM_DINH'],
          basis: 'Điểm a khoản 1 Điều 229: Trưng cầu giám định',
        });
        expect((await recordAudits(record.id))[0]).toMatchObject({
          action: 'CASE_UPDATED',
          subject: 'Case',
        });
      });

      it('discontinuation register: number and date go to the discontinuation columns, the suspension ones stay', async () => {
        const record = await makeCase();
        const entry = await openCaseEntry(
          record.id,
          'DISCONTINUATION',
          `${tag}-h/QĐ`,
          '1967-05-01',
        );

        await editEntry(entry.id, {
          decisionNumber: `${tag}-h2/QĐ`,
          decisionDate: '1967-05-04',
          legalBasisClause: 'Điểm b',
        });

        const after = await caseOf(record.id);
        expect(after.soQDDinhChiVuAn).toBe(`${tag}-h2/QĐ`);
        expect(iso(after.ngayDinhChiVuAn)).toBe('1967-05-04');
        expect(after.soQuyetDinhTamDinhChi).toBeNull();
        expect(after.canCuTamDinhChiVuAn).toBeNull();
        expect((await recordAudits(record.id))[0].metadata).toMatchObject({
          fields: ['soQDDinhChiVuAn', 'ngayDinhChiVuAn'],
        });

        // The basis of a discontinuation has no column on the case: nothing is written.
        await editEntry(entry.id, { legalBasisContent: 'Không có sự việc' });
        expect(await recordAudits(record.id)).toHaveLength(1);
      });

      it('under legal governance: the number, date, reasons and basis are changed by a legal action only (BR-20)', async () => {
        const record = await makeCase();
        const entry = await openCaseEntry(
          record.id,
          'SUSPENSION',
          `${tag}-j/QĐ`,
          '1967-04-01',
        );
        await scratch.db.case.update({
          where: { id: record.id },
          data: { governanceRevision: 1 },
        });
        const before = await caseOf(record.id);

        await expect(
          editEntry(entry.id, {
            decisionNumber: `${tag}-j2/QĐ`,
            decisionDate: '1967-04-03',
            reasonCodes: [],
            legalBasisClause: 'Điểm b',
            legalBasisContent: 'khác',
            note: 'ghi chú',
          }),
        ).rejects.toMatchObject({
          code: STAY_ERROR.DECISION_GOVERNED_BY_CASE,
          response: {
            details: [
              { field: 'decisionNumber' },
              { field: 'decisionDate' },
              { field: 'reasonCodes' },
              { field: 'legalBasisClause' },
              { field: 'legalBasisContent' },
            ],
          },
        });
        expect((await entryOf(entry.id)).decisionNumber).toBe(`${tag}-j/QĐ`);
        expect((await entryOf(entry.id)).note).toBeNull();
        expect((await caseOf(record.id)).updatedAt).toEqual(before.updatedAt);

        // The other cells stay the register's: sent unchanged, the locked ones are no change.
        const saved = await editEntry(entry.id, {
          decisionNumber: `${tag}-j/QĐ`,
          note: 'ghi chú',
          severity: 'NGHIEM_TRONG',
        });
        expect(saved.note).toBe('ghi chú');
        expect((await caseOf(record.id)).capDoToiPham).toBe('NGHIEM_TRONG');
      });

      it.each([
        ['a governance rule version', { governanceRuleVersionId: 'v' }],
        ['a field definition version', { fieldDefinitionVersionId: 'v' }],
      ])('a case with %s is under governance too', (_, adoption) => {
        expect(isCaseUnderGovernance({ ...NOT_ADOPTED, ...adoption })).toBe(
          true,
        );
        expect(isCaseUnderGovernance(NOT_ADOPTED)).toBe(false);
      });

      it('an older entry of a case suspended again writes nothing on it (BR-34)', async () => {
        const record = await makeCase();
        const first = await openCaseEntry(
          record.id,
          'SUSPENSION',
          `${tag}-i1/QĐ`,
          '1967-04-01',
        );
        await scratch.db.stayEntry.update({
          where: { id: first.id },
          data: { status: 'EXPIRED', endedAt: NOW },
        });
        await openCaseEntry(
          record.id,
          'SUSPENSION',
          `${tag}-i2/QĐ`,
          '1967-08-01',
        );

        await editEntry(first.id, { decisionNumber: `${tag}-i1x/QĐ` });

        expect((await caseOf(record.id)).soQuyetDinhTamDinhChi).toBe(
          `${tag}-i2/QĐ`,
        );
      });
    });
  },
);
