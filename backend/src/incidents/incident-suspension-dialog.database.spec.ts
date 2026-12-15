import { randomUUID } from 'node:crypto';
import {
  CapDoToiPham,
  IncidentStatus,
  StayEntryStatus,
  type Prisma,
} from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import type { DataScope } from '../auth/services/unit-scope.service';
import {
  dropOwnDeadlineRules,
  openScratchDatabase,
  ownActiveDeadlineRules,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { DeadlineRulesService } from '../deadline-rules/deadline-rules.service';
import { RecordDeadlineWriter } from '../processing-flow/records/record-deadline-writer.service';
import { STAY_DIRECTORY_TYPE } from '../stay-register/stay-directory-types';
import { STAY_ERROR } from '../stay-register/stay-register.codes';
import { StayRegisterService } from '../stay-register/stay-register.service';
import type { UpdateStatusDto } from './dto/update-status.dto';
import { IncidentsService } from './incidents.service';

/**
 * The cells of the suspension dialog S-10 on `PATCH /incidents/:id/status` (L1 step 2, SPEC section 10: the route takes
 * extra optional cells): the custody unit and officer, the file status, the class of the offence and its day.
 *
 * - The unit CHOSEN (other than the team holding the incident) must be one the person reaches by TEAM for changing an
 *   entry of the suspension register (the rule of the register's own commands, AC-106): never through "own" reach.
 * - The class and the offence day are the incident's cells (one value, BR-34): written on the incident with the status,
 *   checked as an edit of the incident checks them, and the entry and its limitation follow them.
 * - A body without these cells is the legacy body: unchanged.
 * - A suspension racing another one answers with the register's words (record changed, already in the register), not
 *   with the generic refusal of the transition table.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

const S = IncidentStatus;
const BODY = {
  status: S.TAM_DINH_CHI,
  decisionNumber: '150/QĐ-TĐC',
  decisionDate: '2026-03-10',
  lyDoTamDinhChiVuViec: ['CHUA_CO_KET_QUA_GIAM_DINH'],
  legalBasisClause: 'điểm a khoản 1 Điều 148 BLTTHS',
} as const;

run(
  'PATCH /incidents/:id/status to Tạm đình chỉ with the cells of S-10, on PostgreSQL',
  () => {
    jest.setTimeout(60_000);
    let scratch: ScratchDatabase;
    let incidents: IncidentsService;
    let flagBefore: { enabled: boolean } | null;
    const tag = `isd-${randomUUID().slice(0, 8)}`;
    const id: Record<string, string> = {};
    let n = 0;

    const make = async (
      over: Partial<Prisma.IncidentUncheckedCreateInput> = {},
    ) => {
      n += 1;
      const row = await scratch.db.incident.create({
        data: {
          code: `${tag}-${n}`,
          name: `${tag} incident ${n}`,
          status: S.DANG_XAC_MINH,
          deadline: new Date('2026-05-01T00:00:00.000Z'),
          ngayTiepNhanNguonTin: new Date('2026-02-02T00:00:00.000Z'),
          investigatorId: id.investigator,
          assignedTeamId: id.A,
          ...over,
        },
      });
      return row;
    };
    const stored = (incidentId: string) =>
      scratch.db.incident.findUniqueOrThrow({ where: { id: incidentId } });
    const entriesOf = (incidentId: string) =>
      scratch.db.stayEntry.findMany({
        where: { incidentId },
        orderBy: { createdAt: 'asc' },
      });

    /** Writes team A, reads A and B: the scope of an officer of team A (lists of a scope not enforced). */
    const teamA = (): DataScope => ({
      teamIds: [id.A, id.B],
      userIds: [],
      writableTeamIds: [id.A],
      writableUserIds: [],
    });
    /** Reaches only what is their own (as investigator), by no team. */
    const ownOnly = (): DataScope => ({
      teamIds: [],
      userIds: [id.officer],
      writableTeamIds: [],
      writableUserIds: [id.officer],
    });

    const suspend = (
      incidentId: string,
      extra: Partial<UpdateStatusDto>,
      scope: DataScope | null = teamA(),
    ) =>
      incidents.updateStatus(
        incidentId,
        {
          ...BODY,
          lyDoTamDinhChiVuViec: [...BODY.lyDoTamDinhChiVuViec],
          ...extra,
        } as UpdateStatusDto,
        id.officer,
        { ipAddress: '10.0.0.8', userAgent: 'jest' },
        scope,
      );

    /** A refusal with nothing written: the incident as it was, no entry. Gives back the code of the register. */
    const refused = async (
      incidentId: string,
      extra: Partial<UpdateStatusDto>,
      scope: DataScope | null = teamA(),
    ) => {
      const before = await stored(incidentId);
      const entriesBefore = await entriesOf(incidentId);
      const error = await suspend(incidentId, extra, scope).then(
        () => {
          throw new Error('expected the suspension to be refused');
        },
        (e: unknown) => e as { code?: string; getResponse(): unknown },
      );
      expect(await stored(incidentId)).toEqual(before);
      expect(await entriesOf(incidentId)).toEqual(entriesBefore);
      return error;
    };

    beforeAll(async () => {
      scratch = await openScratchDatabase(url!);
      const { db } = scratch;
      const role = await db.role.create({ data: { name: `${tag}-officer` } });
      const user = async (name: string) =>
        (
          await db.user.create({
            data: {
              username: `${tag}-${name}`,
              passwordHash: 'x',
              roleId: role.id,
            },
          })
        ).id;
      id.officer = await user('officer');
      id.investigator = await user('investigator');
      id.keeper = await user('keeper');
      id.A = (
        await db.team.create({
          data: { code: `${tag}-A`, name: `${tag} Tổ A` },
        })
      ).id;
      id.B = (
        await db.team.create({
          data: { code: `${tag}-B`, name: `${tag} Tổ B` },
        })
      ).id;
      await db.userTeam.create({ data: { userId: id.keeper, teamId: id.B } });
      // A refusal names the entry that holds a record's place only to a person who may READ it (BR-18): the officer of
      // this suite reads the registers and the records, within the team that holds them.
      await db.userTeam.create({ data: { userId: id.officer, teamId: id.A } });
      for (const [action, subject] of [
        ['read', 'SuspensionEntry'],
        ['read', 'DiscontinuationEntry'],
        ['read', 'Case'],
        ['read', 'Incident'],
      ])
        await db.rolePermission.create({
          data: {
            roleId: role.id,
            permissionId: (
              await db.permission.upsert({
                where: { action_subject: { action, subject } },
                update: {},
                create: { action, subject },
              })
            ).id,
          },
        });
      id.fileStatus = (
        await db.directory.create({
          data: {
            type: STAY_DIRECTORY_TYPE.FILE_STATUS,
            code: `${tag}-KD`,
            name: `${tag} Kiểm diện`,
            metadata: { recordKinds: ['INCIDENT', 'CASE'] },
          },
        })
      ).id;
      id.caseOnlyFileStatus = (
        await db.directory.create({
          data: {
            type: STAY_DIRECTORY_TYPE.FILE_STATUS,
            code: `${tag}-VA`,
            name: `${tag} Chỉ Vụ án`,
            metadata: { recordKinds: ['CASE'] },
          },
        })
      ).id;
      await ownActiveDeadlineRules(scratch, tag, { THOI_HAN_PHUC_HOI: 30 });
      flagBefore = await db.featureFlag.findUnique({
        where: { key: 'stay-register' },
      });
      await db.featureFlag.upsert({
        where: { key: 'stay-register' },
        create: {
          key: 'stay-register',
          label: 'stay-register',
          enabled: false,
        },
        update: { enabled: false },
      });
      const audit = new AuditService(db as never);
      const deadlineRules = new DeadlineRulesService(
        db as never,
        audit,
        {} as never,
      );
      incidents = new IncidentsService(
        db as never,
        audit,
        {} as never,
        deadlineRules,
        {} as never,
        { emit: () => false } as never,
        {} as never,
        {} as never,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        new StayRegisterService(
          audit,
          deadlineRules,
          new RecordDeadlineWriter(db as never, {} as never),
          db as never,
        ),
      );
    });

    afterAll(async () => {
      const { db } = scratch;
      try {
        const mine = (
          await db.incident.findMany({
            where: { code: { startsWith: tag } },
            select: { id: true },
          })
        ).map((m) => m.id);
        const ownEntries = (
          await db.stayEntry.findMany({
            where: { incidentId: { in: mine } },
            select: { id: true },
          })
        ).map((e) => e.id);
        await db.auditLog.deleteMany({
          where: {
            OR: [
              { userId: { in: [id.officer, id.investigator, id.keeper] } },
              { subjectId: { in: [...mine, ...ownEntries] } },
            ],
          },
        });
        await db.stayEntry.deleteMany({ where: { id: { in: ownEntries } } });
        await db.incidentStatusHistory.deleteMany({
          where: { incidentId: { in: mine } },
        });
        await db.incident.deleteMany({ where: { id: { in: mine } } });
        await db.directory.deleteMany({ where: { code: { startsWith: tag } } });
        await dropOwnDeadlineRules(scratch, tag);
        if (flagBefore) {
          await db.featureFlag.update({
            where: { key: 'stay-register' },
            data: { enabled: flagBefore.enabled },
          });
        } else {
          await db.featureFlag.deleteMany({ where: { key: 'stay-register' } });
        }
        await db.userTeam.deleteMany({
          where: { team: { code: { startsWith: tag } } },
        });
        await db.rolePermission.deleteMany({
          where: { role: { name: { startsWith: tag } } },
        });
        await db.team.deleteMany({ where: { code: { startsWith: tag } } });
        await db.user.deleteMany({ where: { username: { startsWith: tag } } });
        await db.role.deleteMany({ where: { name: { startsWith: tag } } });
      } finally {
        await scratch.close();
      }
    });

    describe('the legacy body, without the cells of the dialog', () => {
      it('keeps the custody of the incident, no file status, and leaves its class and offence day untouched', async () => {
        const incident = await make({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
          ngayXayRa: new Date('2026-01-20T00:00:00.000Z'),
        });
        await suspend(incident.id, {});
        const [entry] = await entriesOf(incident.id);
        expect(entry).toMatchObject({
          assignedTeamId: id.A,
          custodyOfficerId: id.investigator,
          fileStatusId: null,
          severity: CapDoToiPham.NGHIEM_TRONG,
          occurredOn: new Date('2026-01-20T00:00:00.000Z'),
        });
        const after = await stored(incident.id);
        expect(after.capDoToiPham).toBe(CapDoToiPham.NGHIEM_TRONG);
        expect(after.ngayXayRa).toEqual(new Date('2026-01-20T00:00:00.000Z'));
      });
    });

    describe('the cells of the dialog', () => {
      it('writes the chosen officer and file status on the entry, and the class and the day on the incident and the entry, with one limitation', async () => {
        const incident = await make({
          capDoToiPham: CapDoToiPham.IT_NGHIEM_TRONG,
          ngayXayRa: null,
        });
        await suspend(incident.id, {
          custodyOfficerId: id.keeper,
          fileStatusId: id.fileStatus,
          capDoToiPham: CapDoToiPham.RAT_NGHIEM_TRONG,
          ngayXayRa: '2018-03-08',
        });
        const [entry] = await entriesOf(incident.id);
        const after = await stored(incident.id);
        expect(entry).toMatchObject({
          status: StayEntryStatus.ACTIVE,
          assignedTeamId: id.A,
          custodyOfficerId: id.keeper,
          fileStatusId: id.fileStatus,
          severity: CapDoToiPham.RAT_NGHIEM_TRONG,
          occurredOn: new Date('2018-03-08T00:00:00.000Z'),
        });
        expect(after.capDoToiPham).toBe(CapDoToiPham.RAT_NGHIEM_TRONG);
        expect(after.ngayXayRa).toEqual(new Date('2018-03-08T00:00:00.000Z'));
        // One value (BR-34): the limitation computed from the new class and day, the same on both.
        expect(entry.limitationEndsOn).not.toBeNull();
        expect(after.ngayHetThoiHieuVV).toEqual(entry.limitationEndsOn);
        expect(entry.limitationEndsOn!.getUTCFullYear()).toBeGreaterThan(2018);
      });

      it('a class and a day sent empty (null) empty the incident and the entry, and leave no limitation', async () => {
        const incident = await make({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
          ngayXayRa: new Date('2026-01-20T00:00:00.000Z'),
        });
        await suspend(incident.id, {
          capDoToiPham: null,
          ngayXayRa: null,
        } as Partial<UpdateStatusDto>);
        const [entry] = await entriesOf(incident.id);
        const after = await stored(incident.id);
        expect(after.capDoToiPham).toBeNull();
        expect(after.ngayXayRa).toBeNull();
        expect(entry.severity).toBeNull();
        expect(entry.occurredOn).toBeNull();
        expect(entry.limitationEndsOn).toBeNull();
        expect(after.ngayHetThoiHieuVV).toBeNull();
      });

      it('the unit the incident is held by is not "chosen": accepted even for a person who reaches only their own', async () => {
        const incident = await make({ investigatorId: id.officer });
        await suspend(incident.id, { assignedTeamId: id.A }, ownOnly());
        const [entry] = await entriesOf(incident.id);
        expect(entry.assignedTeamId).toBe(id.A);
      });

      it("another unit within the person's reach by team is accepted", async () => {
        const incident = await make();
        const scope: DataScope = { ...teamA(), writableTeamIds: [id.A, id.B] };
        await suspend(incident.id, { assignedTeamId: id.B }, scope);
        const [entry] = await entriesOf(incident.id);
        expect(entry.assignedTeamId).toBe(id.B);
      });

      it("a unit out of the person's reach is refused (CUSTODY_OUT_OF_REACH on the unit), nothing written", async () => {
        const incident = await make();
        const error = await refused(incident.id, { assignedTeamId: id.B });
        expect(error.code).toBe(STAY_ERROR.CUSTODY_OUT_OF_REACH);
        expect(error.getResponse()).toMatchObject({
          details: [{ field: 'assignedTeamId' }],
        });
      });

      it('"own" reach never gives a unit: a person reaching only their own entries cannot carry one into another team', async () => {
        const incident = await make({ investigatorId: id.officer });
        const error = await refused(
          incident.id,
          { assignedTeamId: id.B, custodyOfficerId: id.officer },
          ownOnly(),
        );
        expect(error.code).toBe(STAY_ERROR.CUSTODY_OUT_OF_REACH);
      });

      it("an officer chosen that takes the entry out of the person's reach is refused on the officer", async () => {
        // The incident has no team: only its officer could keep it in an "own" reach.
        const incident = await make({
          investigatorId: id.officer,
          assignedTeamId: null,
        });
        const error = await refused(
          incident.id,
          { custodyOfficerId: id.keeper },
          ownOnly(),
        );
        expect(error.code).toBe(STAY_ERROR.CUSTODY_OUT_OF_REACH);
        expect(error.getResponse()).toMatchObject({
          details: [{ field: 'custodyOfficerId' }],
        });
      });

      it('a file status that is not one, or not one of incidents, is refused', async () => {
        const incident = await make();
        for (const fileStatusId of ['no-such-status', id.caseOnlyFileStatus]) {
          const error = await refused(incident.id, { fileStatusId });
          expect(error.code).toBe(STAY_ERROR.DIRECTORY_ENTRY_UNKNOWN);
        }
      });

      it.each([
        // Without a receipt day to compare with, the day is held against today.
        [
          'in the future',
          '2099-01-01',
          { ngayTiepNhanNguonTin: null },
          STAY_ERROR.OCCURRED_IN_FUTURE,
        ],
        [
          'after the receipt',
          '2026-02-03',
          {},
          STAY_ERROR.OCCURRED_AFTER_RECEIPT,
        ],
        [
          'after the detection date',
          '2026-01-25',
          { toDate: new Date('2026-01-24T00:00:00.000Z') },
          STAY_ERROR.OCCURRED_AFTER_DETECTED,
        ],
      ])(
        'an offence day %s is refused as an edit of the incident refuses it, nothing written',
        async (_, day, over, code) => {
          const incident = await make(over);
          const error = await refused(incident.id, { ngayXayRa: day });
          expect(error.code).toBe(code);
        },
      );
    });

    describe('the audit of the incident cells the dialog changed', () => {
      const statusAudit = async (incidentId: string) => {
        const rows = await scratch.db.auditLog.findMany({
          where: { subjectId: incidentId, action: 'INCIDENT_STATUS_CHANGED' },
        });
        expect(rows).toHaveLength(1);
        return rows[0].metadata as Record<string, unknown>;
      };

      it('names the class and the offence day before and after, as an edit of the incident would', async () => {
        const incident = await make({
          capDoToiPham: CapDoToiPham.IT_NGHIEM_TRONG,
          ngayXayRa: null,
        });
        await suspend(incident.id, {
          capDoToiPham: CapDoToiPham.RAT_NGHIEM_TRONG,
          ngayXayRa: '2018-03-08',
        });
        expect(await statusAudit(incident.id)).toMatchObject({
          from: S.DANG_XAC_MINH,
          to: S.TAM_DINH_CHI,
          recordChanges: {
            capDoToiPham: {
              before: CapDoToiPham.IT_NGHIEM_TRONG,
              after: CapDoToiPham.RAT_NGHIEM_TRONG,
            },
            ngayXayRa: { before: null, after: '2018-03-08' },
          },
        });
      });

      it('a cell emptied is audited with its old value; one sent unchanged, or not sent, is not audited', async () => {
        const incident = await make({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
          ngayXayRa: new Date('2026-01-20T00:00:00.000Z'),
        });
        await suspend(incident.id, {
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
          ngayXayRa: null,
        } as Partial<UpdateStatusDto>);
        const metadata = await statusAudit(incident.id);
        expect(metadata.recordChanges).toEqual({
          ngayXayRa: { before: '2026-01-20', after: null },
        });

        const untouched = await make({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
        });
        await suspend(untouched.id, {});
        expect(await statusAudit(untouched.id)).not.toHaveProperty(
          'recordChanges',
        );
      });
    });

    describe('what the dialog offers for the custody (GET /incidents/:id/suspension-choices)', () => {
      const mineOf = (units: { id: string }[]) =>
        units.map((u) => u.id).filter((unit) => unit === id.A || unit === id.B);

      it('the team holding the incident, and only the units the person reaches by team for the register', async () => {
        const incident = await make();
        expect(
          mineOf(
            (await incidents.suspensionChoices(incident.id, teamA())).units,
          ),
        ).toEqual([id.A]);
        const both: DataScope = { ...teamA(), writableTeamIds: [id.A, id.B] };
        expect(
          mineOf(
            (await incidents.suspensionChoices(incident.id, both)).units,
          ).sort(),
        ).toEqual([id.A, id.B].sort());
      });

      it('"own" reach offers no other unit: only the incident\'s own, the default', async () => {
        const incident = await make({ investigatorId: id.officer });
        const { units } = await incidents.suspensionChoices(
          incident.id,
          ownOnly(),
        );
        expect(units.map((u) => u.id)).toEqual([id.A]);
      });

      it('offers the investigator and the officers of the units offered, no one of a unit not offered', async () => {
        const incident = await make();
        const narrow = (
          await incidents.suspensionChoices(incident.id, teamA())
        ).officers.map((o) => o.id);
        expect(narrow).toContain(id.investigator);
        expect(narrow).not.toContain(id.keeper);
        const both: DataScope = { ...teamA(), writableTeamIds: [id.A, id.B] };
        const wide = (
          await incidents.suspensionChoices(incident.id, both)
        ).officers.map((o) => o.id);
        expect(wide).toEqual(
          expect.arrayContaining([id.investigator, id.keeper]),
        );
      });

      it('an incident the person may not write is refused, as its status door refuses it', async () => {
        const incident = await make({
          assignedTeamId: id.B,
          investigatorId: id.investigator,
        });
        await expect(
          incidents.suspensionChoices(incident.id, teamA()),
        ).rejects.toMatchObject({
          status: 403,
        });
        await expect(
          incidents.suspensionChoices('no-such-incident', teamA()),
        ).rejects.toMatchObject({
          status: 404,
        });
      });
    });

    describe('a suspension racing another one answers with the words of the register (AC-25)', () => {
      it('the incident suspended meanwhile, the stamp the person read: "record changed", not the transition refusal', async () => {
        const incident = await make();
        await suspend(incident.id, {
          expectedUpdatedAt: incident.updatedAt.toISOString(),
        });
        const error = await refused(incident.id, {
          decisionNumber: '151/QĐ-TĐC',
          expectedUpdatedAt: incident.updatedAt.toISOString(),
        });
        expect(error.code).toBe(STAY_ERROR.RECORD_CHANGED);
      });

      it('the incident already in the register, no stamp sent: "already in the register", naming the entry', async () => {
        const incident = await make();
        await suspend(incident.id, {});
        const [active] = await entriesOf(incident.id);
        const error = await refused(incident.id, {
          decisionNumber: '999/QĐ-TĐC',
        });
        expect(error.code).toBe(STAY_ERROR.RECORD_ALREADY_IN_REGISTER);
        expect(error.getResponse()).toMatchObject({
          details: [{ entryId: active.id, code: active.code }],
        });
      });

      it('a status that cannot be suspended, with no entry and the stamp it has: still the legacy refusal', async () => {
        const incident = await make({ status: S.TIEP_NHAN });
        const error = await refused(incident.id, {
          expectedUpdatedAt: incident.updatedAt.toISOString(),
        });
        expect(error.code).toBeUndefined();
        expect((error as unknown as { message: string }).message).toBe(
          'Không thể chuyển từ trạng thái TIEP_NHAN sang TAM_DINH_CHI',
        );
      });
    });
  },
);
