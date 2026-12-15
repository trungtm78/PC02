import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'node:crypto';
import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import {
  CapDoToiPham,
  IncidentStatus,
  type Prisma,
  type StayEntry,
} from '@prisma/client';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AuditService } from '../audit/audit.service';
import { StayAlertDispatchService } from './stay-alerts/stay-alert.dispatch';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { DataScopeInterceptor } from '../auth/interceptors/data-scope.interceptor';
import {
  UnitScopeService,
  type DataScope,
} from '../auth/services/unit-scope.service';
import { CaseChildAccessService } from '../case-child-access/case-child-access.service';
import { CaseGovernanceService } from '../cases/governance/case-governance.service';
import { CasesService } from '../cases/cases.service';
import { dangKyBoLocLoi } from '../common/filters/dang-ky-bo-loc-loi';
import {
  dropOwnDeadlineRules,
  openScratchDatabase,
  ownActiveDeadlineRules,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { RecordingStayAlerts } from '../common/testing/recording-stay-alerts';
import { DeadlineRulesService } from '../deadline-rules/deadline-rules.service';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { IncidentsService } from '../incidents/incidents.service';
import { PrismaService } from '../prisma/prisma.service';
import { RecordDeadlineWriter } from '../processing-flow/records/record-deadline-writer.service';
import { TeamsService } from '../teams/teams.service';
import type { LimitationYears } from './limitation';
import { StayEntryCommandService } from './stay-entry-command.service';
import { StayEntryQueryService } from './stay-entry-query.service';
import { previousManualLimitationFor } from './stay-previous-manual-limitation';
import {
  recomputeAutoLimitations,
  StayLimitationService,
  type LimitationCommand,
} from './stay-limitation.service';
import { StayLifecycleService } from './stay-lifecycle.service';
import { StayRegisterController } from './stay-register.controller';
import { STAY_ERROR } from './stay-register.codes';
import { StayRegisterService } from './stay-register.service';
import { readStaySettings } from './stay-settings';

/**
 * The limitation date of an entry and the ONE value it shares with its record (SPEC BR-08, BR-21, BR-34; AC-30, AC-45,
 * AC-93, AC-123), ON REAL POSTGRESQL.
 *
 * Expected values come from the SPEC, worked out by hand here, never from running the code:
 *   end date = the day of the offence + the years of the classification (the settings table), keeping day and month;
 *   without the day of the offence, the day of receipt, "tạm tính" (PROVISIONAL); without the classification, no date;
 *   an ACTIVE entry linked to a record shares classification, day of the offence, day of receipt and end date with it:
 *   an edit on either side writes both, and the end date on the record's legacy column always equals the entry's;
 *   an entry not linked keeps its own values; an entry that has ended keeps the values it ended with;
 *   a later suspension is computed by the rule, never inheriting a date set by hand the time before, which the opening
 *   names back (date, reason) for the dialog to suggest;
 *   a date set by hand, or "Không áp dụng", needs `adjustLimitation` and a reason, is never computed over until
 *   "Tính lại theo quy tắc" (BR-09, AC-47, AC-48); an entry whose limitation has run out is not restored, until a date
 *   set by hand gives it time again (BR-32, AC-91).
 *
 * The years are read from the settings (the one reader, `readStaySettings`), since another suite may have changed them;
 * the arithmetic on them is the test's own. Every decision date of this suite is in 1972 (no other suite issues codes of
 * that year), and the rows it makes are tagged; it removes just those.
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

const S = IncidentStatus;
const TAG_PREFIX = 'stay-lim-';
const OWN_YEAR = 1972;
/** The clock of the door's commands: 10:00 on 31 Dec 1972 in Việt Nam. */
const NOW = new Date('1972-12-31T03:00:00.000Z');
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
/** The calendar day of a stored date, as `YYYY-MM-DD` (a date-only column comes back as midnight UTC). */
const iso = (value: Date | null | undefined) =>
  value ? value.toISOString().slice(0, 10) : null;
/** `YYYY-MM-DD` plus whole years, for a day that exists in every year (never 29/02 here). */
const plusYears = (date: string, years: number) =>
  `${Number(date.slice(0, 4)) + years}${date.slice(4)}`;

run(
  'StayLimitationService: the limitation and the value shared with the record, on PostgreSQL',
  () => {
    jest.setTimeout(120_000);
    let scratch: ScratchDatabase;
    let door: StayRegisterService;
    let limitation: StayLimitationService;
    let commands: StayEntryCommandService;
    let incidents: IncidentsService;
    let cases: CasesService;
    let years: LimitationYears;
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

    /** An incident of this suite in Đã phân công, held by the suite's team, received on 01/02/1971. */
    const makeIncident = async (
      over: Partial<Prisma.IncidentUncheckedCreateInput> = {},
    ) => {
      n += 1;
      const row = await scratch.db.incident.create({
        data: {
          code: `${tag}-${n}`,
          name: `${tag} incident ${n}`,
          description: `${tag} what happened ${n}`,
          status: S.DA_PHAN_CONG,
          investigatorId: id.officer,
          assignedTeamId: id.team,
          crimeChinhId: id.crime,
          ngayTiepNhanNguonTin: day('1971-02-01'),
          ...over,
        },
      });
      return row.id;
    };

    const suspend = (incidentId: string, decisionDate = '1972-03-10') =>
      scratch.db.$transaction((tx: Prisma.TransactionClient) =>
        door.suspendIncident(
          tx,
          {
            incidentId,
            decisionNumber: `${tag}-${incidentId.slice(-6)}/QĐ`,
            decisionDate: day(decisionDate),
            reasonCodes: ['CHUA_CO_KET_QUA_GIAM_DINH'],
            legalBasisClause: 'Điểm a khoản 1 Điều 148',
            legalBasisContent: 'Chưa có kết quả giám định',
          },
          actor(),
          NOW,
        ),
      );

    const incidentOf = (incidentId: string) =>
      scratch.db.incident.findUniqueOrThrow({ where: { id: incidentId } });
    const entryOf = (entryId: string) =>
      scratch.db.stayEntry.findUniqueOrThrow({ where: { id: entryId } });
    const changesOf = (entryId: string) =>
      scratch.db.stayEntryChange.findMany({
        where: { entryId },
        orderBy: { changedAt: 'asc' },
      });

    /** Edits the incident through `PUT /incidents/:id`, with the stamp the form sends. */
    const editIncident = async (
      incidentId: string,
      dto: Record<string, unknown>,
    ) =>
      incidents.update(
        incidentId,
        {
          ...dto,
          expectedUpdatedAt: (
            await incidentOf(incidentId)
          ).updatedAt.toISOString(),
        } as never,
        id.officer,
        { ipAddress: '10.0.0.8', userAgent: 'jest' },
      );

    /** Edits an entry at the register (the form of the register), with the stamp the form sends. */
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

    /** The entry ends (as a restoration ends it) and the incident goes back to Đã phân công. */
    const endEntry = async (
      entry: StayEntry,
      over: Partial<Prisma.StayEntryUncheckedUpdateInput> = {},
    ) => {
      await scratch.db.stayEntry.update({
        where: { id: entry.id },
        data: { status: 'RESTORED', endedAt: NOW, ...over },
      });
      await scratch.db.incident.update({
        where: { id: entry.incidentId! },
        data: { status: S.DA_PHAN_CONG },
      });
    };

    /** The two places of the shared value: the entry's end date and the record's legacy column. */
    const bothEnds = async (entryId: string) => {
      const entry = await entryOf(entryId);
      const incident = await incidentOf(entry.incidentId!);
      return {
        entry: iso(entry.limitationEndsOn),
        record: iso(incident.ngayHetThoiHieuVV),
      };
    };

    beforeAll(async () => {
      scratch = await openScratchDatabase(url!);
      const { db, pg } = scratch;
      const migrationSql = fs.readFileSync(MIGRATION, 'utf-8');
      expect(migrationSql).toContain(CONSTRAINT_MARKER);
      await pg.query(
        migrationSql.slice(migrationSql.indexOf(CONSTRAINT_MARKER)),
      );

      // The read policy of the register asks the right to read it and the records linked to its entries; the edit of a
      // case asks the database whether the actor may edit cases.
      const role = await db.role.create({ data: { name: `${tag}-officer` } });
      for (const [action, subject] of [
        ['read', 'SuspensionEntry'],
        ['read', 'Incident'],
        ['read', 'Case'],
        ['edit', 'Case'],
        ['write', 'Case'],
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
            articleNo: 997,
            chapter: 'XIV',
          },
        })
      ).id;
      // A restoration writes the deadline of the versioned rule (BR-30): the suite takes its turn on the shared rule and
      // adds its own active version (nobody else's is touched).
      await ownActiveDeadlineRules(scratch, tag, { THOI_HAN_PHUC_HOI: 30 });

      years = (await readStaySettings(db)).limitationYears;
      const audit = new AuditService(db as never);
      const deadlineRules = new DeadlineRulesService(
        db as never,
        audit,
        {} as never,
      );
      door = new StayRegisterService(
        audit,
        deadlineRules,
        new RecordDeadlineWriter(db as never, {} as never),
      );
      limitation = new StayLimitationService(audit);
      commands = new StayEntryCommandService(db as never, audit, limitation);
      const settings = {
        getKyThongKe: () =>
          Promise.resolve({
            ky: 'TAT_CA',
            truong: 'NGAY_TIEP_NHAN',
            tuNgay: null,
            denNgay: null,
          }),
      };
      incidents = new IncidentsService(
        db as never,
        audit,
        settings as never,
        deadlineRules,
        {} as never,
        { emit: () => false } as never,
        {} as never,
        new CaseChildAccessService(
          db as never,
          new CaseGovernanceService(db as never),
        ),
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        door,
        limitation,
      );
      cases = new CasesService(
        db as never,
        audit,
        settings as never,
        {} as never,
        { emit: () => false } as never,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        limitation,
      );
    });

    afterAll(async () => {
      if (!scratch) return;
      const { db, pg } = scratch;
      try {
        const mineIncidents = (
          await db.incident.findMany({
            where: { code: { startsWith: tag } },
            select: { id: true },
          })
        ).map((m) => m.id);
        const mineCases = (
          await db.case.findMany({
            where: { name: { startsWith: tag } },
            select: { id: true },
          })
        ).map((m) => m.id);
        const entries = (
          await db.stayEntry.findMany({
            where: {
              OR: [
                { incidentId: { in: mineIncidents } },
                { caseId: { in: mineCases } },
                { createdById: id.officer },
                { code: { startsWith: tag } },
              ],
            },
            select: { id: true },
          })
        ).map((e) => e.id);
        await db.auditLog.deleteMany({
          where: {
            OR: [
              { user: { username: { startsWith: tag } } },
              {
                subjectId: { in: [...mineIncidents, ...mineCases, ...entries] },
              },
            ],
          },
        });
        await db.stayEntry.deleteMany({ where: { id: { in: entries } } });
        await db.incidentStatusHistory.deleteMany({
          where: { incidentId: { in: mineIncidents } },
        });
        await db.caseStatusHistory.deleteMany({
          where: { caseId: { in: mineCases } },
        });
        await db.incident.deleteMany({ where: { id: { in: mineIncidents } } });
        await db.case.deleteMany({ where: { id: { in: mineCases } } });
        await db.caseFieldDefinitionVersion.deleteMany({
          where: { code: { startsWith: tag } },
        });
        await dropOwnDeadlineRules(scratch, tag);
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

    describe('opening an entry computes the limitation, and the record carries the same date (BR-08, AC-30)', () => {
      it('from the day of the offence: + the years of the classification, BY_OCCURRENCE, the same day on the incident', async () => {
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
          ngayXayRa: day('1970-03-08'),
        });
        const { entry } = await suspend(incidentId);
        const expected = plusYears('1970-03-08', years.NGHIEM_TRONG);
        expect(entry).toMatchObject({
          severity: 'NGHIEM_TRONG',
          limitationMode: 'BY_OCCURRENCE',
        });
        expect(iso(entry.occurredOn)).toBe('1970-03-08');
        expect(await bothEnds(entry.id)).toEqual({
          entry: expected,
          record: expected,
        });
      });

      it('without the day of the offence: from the day of receipt, PROVISIONAL (AC-45)', async () => {
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.IT_NGHIEM_TRONG,
        });
        const { entry } = await suspend(incidentId);
        const expected = plusYears('1971-02-01', years.IT_NGHIEM_TRONG);
        expect(entry.limitationMode).toBe('PROVISIONAL');
        expect(await bothEnds(entry.id)).toEqual({
          entry: expected,
          record: expected,
        });
      });

      it('without the classification: no date, and the date typed on the record before is not kept beside it (one value)', async () => {
        const incidentId = await makeIncident({
          ngayXayRa: day('1970-03-08'),
          ngayHetThoiHieuVV: day('1990-01-01'),
        });
        const { entry } = await suspend(incidentId);
        expect(entry.limitationEndsOn).toBeNull();
        expect(await bothEnds(entry.id)).toEqual({ entry: null, record: null });
      });
    });

    describe('the record is edited: the ACTIVE linked entry follows in the same transaction (BR-34, AC-93, AC-45)', () => {
      it('adding the day of the offence recomputes from it and the entry is no longer provisional', async () => {
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
        });
        const { entry } = await suspend(incidentId);
        expect(entry.limitationMode).toBe('PROVISIONAL');

        await editIncident(incidentId, { ngayXayRa: '1970-05-20' });

        const after = await entryOf(entry.id);
        const expected = plusYears('1970-05-20', years.NGHIEM_TRONG);
        expect(iso(after.occurredOn)).toBe('1970-05-20');
        expect(after.limitationMode).toBe('BY_OCCURRENCE');
        expect(await bothEnds(entry.id)).toEqual({
          entry: expected,
          record: expected,
        });
        // The history of the entry names the cells that followed the record.
        const fields = (await changesOf(entry.id))
          .filter((c) => c.kind === 'UPDATE')
          .map((c) => c.field)
          .sort();
        expect(fields).toEqual(
          ['limitationEndsOn', 'limitationMode', 'occurredOn'].sort(),
        );
        const audit = await scratch.db.auditLog.findFirst({
          where: { subjectId: entry.id, action: 'STAY_ENTRY_UPDATED' },
        });
        expect(audit?.metadata).toMatchObject({
          code: entry.code,
          origin: 'RECORD',
        });
      });

      it('changing the classification on the record changes it on the entry, and the date with it', async () => {
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
          ngayXayRa: day('1970-03-08'),
        });
        const { entry } = await suspend(incidentId);
        await editIncident(incidentId, {
          capDoToiPham: CapDoToiPham.RAT_NGHIEM_TRONG,
        });
        const expected = plusYears('1970-03-08', years.RAT_NGHIEM_TRONG);
        expect((await entryOf(entry.id)).severity).toBe('RAT_NGHIEM_TRONG');
        expect(await bothEnds(entry.id)).toEqual({
          entry: expected,
          record: expected,
        });
      });

      it('a day of receipt that the linked entry could not be saved with is refused, the record unchanged (BR-27)', async () => {
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
          ngayXayRa: day('1970-03-08'),
        });
        const { entry } = await suspend(incidentId, '1972-03-10');
        const before = await entryOf(entry.id);

        // After the suspension decision of 10/03/1972.
        await expect(
          editIncident(incidentId, { ngayTiepNhanNguonTin: '1972-04-01' }),
        ).rejects.toMatchObject({
          code: STAY_ERROR.DECISION_DATE_BEFORE_RECEIPT,
        });
        // Before the day of the offence of 08/03/1970.
        await expect(
          editIncident(incidentId, { ngayTiepNhanNguonTin: '1970-01-01' }),
        ).rejects.toMatchObject({ code: STAY_ERROR.OCCURRED_AFTER_RECEIPT });

        expect(iso((await incidentOf(incidentId)).ngayTiepNhanNguonTin)).toBe(
          '1971-02-01',
        );
        expect(await entryOf(entry.id)).toEqual(before);
      });

      it('changing the day of receipt on the record changes it on the entry', async () => {
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
        });
        const { entry } = await suspend(incidentId);
        await editIncident(incidentId, { ngayTiepNhanNguonTin: '1971-04-04' });
        const expected = plusYears('1971-04-04', years.NGHIEM_TRONG);
        expect(iso((await entryOf(entry.id)).receivedOn)).toBe('1971-04-04');
        expect(await bothEnds(entry.id)).toEqual({
          entry: expected,
          record: expected,
        });
      });

      it("a date typed into the record's limitation column does not part the two places: the entry's value stays on both", async () => {
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
          ngayXayRa: day('1970-03-08'),
        });
        const { entry } = await suspend(incidentId);
        await editIncident(incidentId, { ngayHetThoiHieuVV: '2001-01-01' });
        const expected = plusYears('1970-03-08', years.NGHIEM_TRONG);
        expect(await bothEnds(entry.id)).toEqual({
          entry: expected,
          record: expected,
        });
      });

      it('a date set by hand (MANUAL) is not recomputed: the classification follows, the date stays, on both places', async () => {
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
          ngayXayRa: day('1970-03-08'),
        });
        const { entry } = await suspend(incidentId);
        await scratch.db.stayEntry.update({
          where: { id: entry.id },
          data: {
            limitationMode: 'MANUAL',
            limitationEndsOn: day('1995-06-15'),
            limitationAdjustReason: `${tag} exception of the law`,
          },
        });
        await editIncident(incidentId, {
          capDoToiPham: CapDoToiPham.DAC_BIET_NGHIEM_TRONG,
        });
        const after = await entryOf(entry.id);
        expect(after).toMatchObject({
          severity: 'DAC_BIET_NGHIEM_TRONG',
          limitationMode: 'MANUAL',
        });
        expect(await bothEnds(entry.id)).toEqual({
          entry: '1995-06-15',
          record: '1995-06-15',
        });
      });

      it('a record edit that touches none of the shared values writes nothing on the entry', async () => {
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
          ngayXayRa: day('1970-03-08'),
        });
        const { entry } = await suspend(incidentId);
        await editIncident(incidentId, { name: `${tag} renamed` });
        const after = await entryOf(entry.id);
        expect(after.updatedAt).toEqual(entry.updatedAt);
        expect(
          (await changesOf(entry.id)).filter((c) => c.kind === 'UPDATE'),
        ).toHaveLength(0);
      });
    });

    describe('the entry is edited at the register: the record follows (BR-34, AC-93)', () => {
      it('the classification and the day of the offence go to the record, and both places carry the new date', async () => {
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
          ngayXayRa: day('1970-03-08'),
        });
        const { entry } = await suspend(incidentId);
        await editEntry(entry.id, {
          severity: CapDoToiPham.IT_NGHIEM_TRONG,
          occurredOn: '1970-07-07',
        });
        const incident = await incidentOf(incidentId);
        expect(incident.capDoToiPham).toBe('IT_NGHIEM_TRONG');
        expect(iso(incident.ngayXayRa)).toBe('1970-07-07');
        const expected = plusYears('1970-07-07', years.IT_NGHIEM_TRONG);
        expect(await bothEnds(entry.id)).toEqual({
          entry: expected,
          record: expected,
        });
        const fields = (await changesOf(entry.id))
          .filter((c) => c.kind === 'UPDATE')
          .map((c) => c.field)
          .sort();
        expect(fields).toEqual(
          ['limitationEndsOn', 'occurredOn', 'severity'].sort(),
        );
      });

      it('the day of receipt goes to the record too', async () => {
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
        });
        const { entry } = await suspend(incidentId);
        await editEntry(entry.id, { receivedOn: '1971-06-06' });
        const incident = await incidentOf(incidentId);
        expect(iso(incident.ngayTiepNhanNguonTin)).toBe('1971-06-06');
        const expected = plusYears('1971-06-06', years.NGHIEM_TRONG);
        expect(await bothEnds(entry.id)).toEqual({
          entry: expected,
          record: expected,
        });
      });

      it('an edit of a cell that is not shared leaves the record alone', async () => {
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
          ngayXayRa: day('1970-03-08'),
        });
        const { entry } = await suspend(incidentId);
        const before = await incidentOf(incidentId);
        await editEntry(entry.id, { note: `${tag} a note` });
        expect((await incidentOf(incidentId)).updatedAt).toEqual(
          before.updatedAt,
        );
      });
    });

    describe('an entry not linked keeps its own value (BR-34)', () => {
      it('typed by hand: computed from its own cells at creation and recomputed at each edit', async () => {
        n += 1;
        const { entry } = await commands.create(
          actor(),
          scope(),
          {
            register: 'SUSPENSION',
            recordKind: 'INCIDENT',
            crimeId: id.crime,
            content: `${tag} by hand ${n}`,
            decisionNumber: `${n}/${tag}/QĐ`,
            decisionDate: day('1972-04-04'),
            assignedTeamId: id.team,
            severity: CapDoToiPham.NGHIEM_TRONG,
            receivedOn: '1971-03-03',
          },
          NOW,
        );
        expect(entry.limitationMode).toBe('PROVISIONAL');
        expect(iso(entry.limitationEndsOn)).toBe(
          plusYears('1971-03-03', years.NGHIEM_TRONG),
        );

        const edited = await editEntry(entry.id, { occurredOn: '1970-09-09' });
        expect(edited.limitationMode).toBe('BY_OCCURRENCE');
        expect(iso(edited.limitationEndsOn)).toBe(
          plusYears('1970-09-09', years.NGHIEM_TRONG),
        );
        expect(edited.incidentId).toBeNull();
      });
    });

    describe('an entry that has ended keeps the values it ended with (AC-123)', () => {
      it('editing the record after the end changes nothing on the ended entry', async () => {
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
          ngayXayRa: day('1970-03-08'),
        });
        const { entry } = await suspend(incidentId);
        await endEntry(entry);
        const ended = await entryOf(entry.id);

        await editIncident(incidentId, {
          capDoToiPham: CapDoToiPham.DAC_BIET_NGHIEM_TRONG,
          ngayXayRa: '1969-01-01',
        });

        expect(await entryOf(entry.id)).toEqual(ended);
      });

      it('the next suspension is computed by the rule, and names the date set by hand the time before for the dialog to suggest', async () => {
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
          ngayXayRa: day('1970-03-08'),
        });
        const first = await suspend(incidentId, '1972-01-10');
        await endEntry(first.entry, {
          limitationMode: 'MANUAL',
          limitationEndsOn: day('1999-09-09'),
          limitationAdjustReason: `${tag} exception of the law`,
        });

        const answer = await incidents.updateStatus(
          incidentId,
          {
            status: S.TAM_DINH_CHI,
            decisionNumber: `${tag}-second/QĐ`,
            decisionDate: '1972-06-10',
            lyDoTamDinhChiVuViec: ['CHUA_CO_KET_QUA_GIAM_DINH'],
          } as never,
          id.officer,
        );

        const expected = plusYears('1970-03-08', years.NGHIEM_TRONG);
        const stayEntry = (answer as { stayEntry: { id: string } }).stayEntry;
        expect(stayEntry).toMatchObject({
          previousManualLimitation: {
            entryId: first.entry.id,
            endsOn: '1999-09-09',
            mode: 'MANUAL',
            reason: `${tag} exception of the law`,
          },
        });
        const second = await entryOf(stayEntry.id);
        expect(second.limitationMode).toBe('BY_OCCURRENCE');
        expect(await bothEnds(second.id)).toEqual({
          entry: expected,
          record: expected,
        });
        // The first entry is not touched by the second opening.
        expect(iso((await entryOf(first.entry.id)).limitationEndsOn)).toBe(
          '1999-09-09',
        );
      });

      it('a first suspension, or one after an entry computed by the rule, names no earlier date', async () => {
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
          ngayXayRa: day('1970-03-08'),
        });
        const open = async () =>
          (await incidents.updateStatus(
            incidentId,
            {
              status: S.TAM_DINH_CHI,
              decisionNumber: `${tag}-${n}/QĐ`,
              decisionDate: '1972-02-02',
              lyDoTamDinhChiVuViec: ['CHUA_CO_KET_QUA_GIAM_DINH'],
            } as never,
            id.officer,
          )) as unknown as {
            stayEntry: { id: string; previousManualLimitation: unknown };
          };
        const firstAnswer = await open();
        expect(firstAnswer.stayEntry.previousManualLimitation).toBeNull();
        await endEntry(await entryOf(firstAnswer.stayEntry.id));
        const secondAnswer = await open();
        expect(secondAnswer.stayEntry.previousManualLimitation).toBeNull();
      });
    });

    describe('the dialog that suspends a record again is told of the limitation set by hand the time before, and fills nothing (AC-123, BR-34)', () => {
      const reader = () => ({ id: id.officer });
      const hintOf = (incidentId: string, who = reader()) =>
        previousManualLimitationFor(
          scratch.db as unknown as PrismaService,
          who,
          'SUSPENSION',
          { incidentId, caseId: null },
        );
      const REASON = `${tag} the prosecutor extended it`;

      it('names the date, the mode and the reason of the entry before, writes nothing, and the next suspension is computed by the rule', async () => {
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
          ngayXayRa: day('1970-03-08'),
        });
        const first = await suspend(incidentId, '1972-01-10');
        await endEntry(first.entry, {
          limitationMode: 'MANUAL',
          limitationEndsOn: day('1999-09-09'),
          limitationAdjustReason: REASON,
        });
        const before = await entryOf(first.entry.id);
        const history = (await changesOf(first.entry.id)).length;

        expect(await hintOf(incidentId)).toEqual({
          entryId: first.entry.id,
          code: first.entry.code,
          endsOn: '1999-09-09',
          mode: 'MANUAL',
          reason: REASON,
        });
        // Reading it wrote nothing.
        expect(await entryOf(first.entry.id)).toEqual(before);
        expect((await changesOf(first.entry.id)).length).toBe(history);

        const answer = (await incidents.updateStatus(
          incidentId,
          {
            status: S.TAM_DINH_CHI,
            decisionNumber: `${tag}-again/QĐ`,
            decisionDate: '1972-06-10',
            lyDoTamDinhChiVuViec: ['CHUA_CO_KET_QUA_GIAM_DINH'],
          } as never,
          id.officer,
        )) as unknown as { stayEntry: { id: string } };
        const second = await entryOf(answer.stayEntry.id);
        const byRule = plusYears('1970-03-08', years.NGHIEM_TRONG);
        expect([second.limitationMode, iso(second.limitationEndsOn)]).toEqual([
          'BY_OCCURRENCE',
          byRule,
        ]);
        // The first entry kept what it ended with, whatever the record says now.
        expect(await entryOf(first.entry.id)).toEqual(before);
        // And now that the latest entry is the one computed by the rule, there is nothing left to suggest.
        expect(await hintOf(incidentId)).toBeNull();
      });

      it('says "not applicable" for an entry that had no limitation, with no date', async () => {
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
          ngayXayRa: day('1970-03-08'),
        });
        const first = await suspend(incidentId);
        await endEntry(first.entry, {
          limitationMode: 'NOT_APPLICABLE',
          limitationEndsOn: null,
          limitationAdjustReason: REASON,
        });
        expect(await hintOf(incidentId)).toMatchObject({
          endsOn: null,
          mode: 'NOT_APPLICABLE',
          reason: REASON,
        });
      });

      it('says nothing for a first suspension, for an entry computed by the rule, and in the other register', async () => {
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
          ngayXayRa: day('1970-03-08'),
        });
        expect(await hintOf(incidentId)).toBeNull();
        const first = await suspend(incidentId);
        await endEntry(first.entry);
        expect(await hintOf(incidentId)).toBeNull();
        await scratch.db.stayEntry.update({
          where: { id: first.entry.id },
          data: { limitationMode: 'MANUAL', limitationAdjustReason: REASON },
        });
        expect(await hintOf(incidentId)).not.toBeNull();
        expect(
          await previousManualLimitationFor(
            scratch.db as unknown as PrismaService,
            reader(),
            'DISCONTINUATION',
            { incidentId, caseId: null },
          ),
        ).toBeNull();
      });

      it('names only the entry just before: an older one set by hand is not offered once a later one was computed by the rule', async () => {
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
          ngayXayRa: day('1970-03-08'),
        });
        const first = await suspend(incidentId, '1972-01-10');
        await endEntry(first.entry, {
          limitationMode: 'MANUAL',
          limitationEndsOn: day('1999-09-09'),
          limitationAdjustReason: REASON,
        });
        const second = await suspend(incidentId, '1972-08-10');
        await endEntry(second.entry);
        expect(await hintOf(incidentId)).toBeNull();
      });

      it('is told to who reads that entry only: not to a person without the right to read the register, nor to one outside its team', async () => {
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
          ngayXayRa: day('1970-03-08'),
        });
        const first = await suspend(incidentId);
        await endEntry(first.entry, {
          limitationMode: 'MANUAL',
          limitationEndsOn: day('1999-09-09'),
          limitationAdjustReason: REASON,
        });
        const db = scratch.db;
        const bareRole = await db.role.create({
          data: { name: `${tag}-no-register-right` },
        });
        const bare = await db.user.create({
          data: {
            username: `${tag}-bare`,
            passwordHash: 'x',
            roleId: bareRole.id,
          },
        });
        await db.userTeam.create({
          data: { userId: bare.id, teamId: id.team },
        });
        expect(await hintOf(incidentId, { id: bare.id })).toBeNull();

        const otherTeam = await db.team.create({
          data: { code: `${tag}-other`, name: `${tag} other` },
        });
        const reads = (
          await db.rolePermission.findMany({
            where: {
              roleId: (
                await db.user.findUniqueOrThrow({ where: { id: id.officer } })
              ).roleId,
            },
          })
        ).map((row) => ({
          roleId: bareRole.id,
          permissionId: row.permissionId,
        }));
        await db.rolePermission.createMany({ data: reads });
        await db.userTeam.deleteMany({ where: { userId: bare.id } });
        await db.userTeam.create({
          data: { userId: bare.id, teamId: otherTeam.id },
        });
        expect(await hintOf(incidentId, { id: bare.id })).toBeNull();
        // The same rights in the entry's own team read it.
        await db.userTeam.deleteMany({ where: { userId: bare.id } });
        await db.userTeam.create({
          data: { userId: bare.id, teamId: id.team },
        });
        expect(await hintOf(incidentId, { id: bare.id })).toMatchObject({
          endsOn: '1999-09-09',
        });
      });

      it('is not told when the field policy of the case hides its limitation (BR-18), and is to who reads the restricted cells', async () => {
        const db = scratch.db;
        const definition = await db.caseFieldDefinitionVersion.create({
          data: {
            code: `${tag}-hide-limitation`,
            status: 'PUBLISHED',
            publishedAt: new Date(),
            authorId: id.officer,
            contentHash: `${tag}-hide-limitation`,
            definition: {
              fields: [],
              fieldPolicies: [
                { key: 'capDoToiPham', sensitivity: 'RESTRICTED' },
              ],
            },
          },
        });
        n += 1;
        const caseRow = await db.case.create({
          data: {
            name: `${tag} masked case ${n}`,
            assignedTeamId: id.team,
            caseProvenance: 'DIRECT_DISCOVERY',
            fieldDefinitionVersionId: definition.id,
          },
        });
        await db.stayEntry.create({
          data: {
            code: `${tag}-masked-${n}`,
            register: 'SUSPENSION',
            recordKind: 'CASE',
            source: 'FROM_CASE',
            caseId: caseRow.id,
            everLinked: true,
            status: 'RESTORED',
            endedAt: NOW,
            assignedTeamId: id.team,
            limitationMode: 'MANUAL',
            limitationEndsOn: day('2041-04-04'),
            limitationAdjustReason: REASON,
          },
        });
        const askCase = (who: { id: string }) =>
          previousManualLimitationFor(
            scratch.db as unknown as PrismaService,
            who,
            'SUSPENSION',
            { incidentId: null, caseId: caseRow.id },
          );
        expect(await askCase(reader())).toBeNull();

        const sensitiveRole = await db.role.create({
          data: { name: `${tag}-sensitive` },
        });
        const permission = async (action: string, subject: string) =>
          (
            await db.permission.upsert({
              where: { action_subject: { action, subject } },
              update: {},
              create: { action, subject },
            })
          ).id;
        for (const [action, subject] of [
          ['read', 'SuspensionEntry'],
          ['read', 'Incident'],
          ['read', 'Case'],
          ['read_sensitive', 'CaseGovernance'],
        ] as const)
          await db.rolePermission.create({
            data: {
              roleId: sensitiveRole.id,
              permissionId: await permission(action, subject),
            },
          });
        const sensitive = await db.user.create({
          data: {
            username: `${tag}-sensitive`,
            passwordHash: 'x',
            roleId: sensitiveRole.id,
          },
        });
        await db.userTeam.create({
          data: { userId: sensitive.id, teamId: id.team },
        });
        expect(await askCase({ id: sensitive.id })).toMatchObject({
          endsOn: '2041-04-04',
          mode: 'MANUAL',
          reason: REASON,
        });
      });
    });

    describe('a confirmation that the limitation has run out does not outlive that limitation (BR-12)', () => {
      /** An offence of 2020: run out by now for the least serious class, still running for the gravest. */
      const OCCURRED = '2020-01-01';
      const NO_MARK = {
        expiryConfirmed: false,
        expiryDecisionNumber: null,
        expiryDecisionDate: null,
        expiryResult: null,
        expiryReason: null,
      };
      const markedWith = (number: string) => ({
        expiryConfirmed: true,
        expiryDecisionNumber: number,
        expiryDecisionDate: '1972-06-01',
        expiryResult: 'EXPIRED_VERIFIED',
        expiryReason: 'Khoản 2 Điều 27',
      });

      /** A suspended case whose limitation has run out, its expiry recorded through the door. */
      const confirmed = async () => {
        n += 1;
        const number = `${tag}-HTH-${n}/QĐ`;
        const passed = day(plusYears(OCCURRED, years.IT_NGHIEM_TRONG));
        const caseRow = await scratch.db.case.create({
          data: {
            name: `${tag} case ${n}`,
            assignedTeamId: id.team,
            createdById: id.officer,
            investigatorId: id.officer,
            caseProvenance: 'DIRECT_DISCOVERY',
            status: 'TAM_DINH_CHI',
            capDoToiPham: CapDoToiPham.IT_NGHIEM_TRONG,
            ngayXayRa: day(OCCURRED),
            ngayHetThoiHieu: passed,
          },
        });
        const entry = await scratch.db.stayEntry.create({
          data: {
            code: `${tag}-case-${n}`,
            register: 'SUSPENSION',
            recordKind: 'CASE',
            caseId: caseRow.id,
            source: 'FROM_CASE',
            crimeId: id.crime,
            content: `${tag} case content ${n}`,
            decisionNumber: `${n}/${tag}/QĐ`,
            decisionDate: day('1972-05-05'),
            severity: CapDoToiPham.IT_NGHIEM_TRONG,
            occurredOn: day(OCCURRED),
            limitationEndsOn: passed,
            limitationMode: 'BY_OCCURRENCE',
            assignedTeamId: id.team,
            everLinked: true,
          },
        });
        await scratch.db.$transaction((tx: Prisma.TransactionClient) =>
          door.recordExpiryForCase(
            tx,
            {
              caseId: caseRow.id,
              decision: {
                number,
                date: day('1972-06-01'),
                result: 'EXPIRED_VERIFIED',
                reason: 'Khoản 2 Điều 27',
              },
            },
            actor(),
            // The real clock: the limitation of an offence of 2020 has run out today, not on the 1972 clock of the rest
            // of this file (BR-12: the door records an expiry only for a limitation that has run out).
            new Date(),
          ),
        );
        return {
          caseId: caseRow.id,
          entryId: entry.id,
          code: entry.code,
          number,
        };
      };

      const markOf = async (entryId: string) => {
        const entry = await entryOf(entryId);
        return {
          expiryConfirmed: entry.expiryConfirmed,
          expiryDecisionNumber: entry.expiryDecisionNumber,
          expiryDecisionDate: iso(entry.expiryDecisionDate),
          expiryResult: entry.expiryResult,
          expiryReason: entry.expiryReason,
        };
      };
      const expiryRows = async (entryId: string) =>
        (await changesOf(entryId)).filter((change) =>
          change.kind.endsWith('_EXPIRY'),
        );
      const kindsOf = async (entryId: string) =>
        (await expiryRows(entryId)).map((change) => change.kind);
      const adjust = (entryId: string, command: LimitationCommand) =>
        scratch.db.$transaction(async (tx: Prisma.TransactionClient) =>
          limitation.adjust(
            tx,
            await tx.stayEntry.findUniqueOrThrow({ where: { id: entryId } }),
            command,
            actor(),
          ),
        );
      const byHand = (entryId: string, endsOn: string) =>
        adjust(entryId, {
          kind: 'MANUAL',
          endsOn,
          reason: 'Xác định lại tội danh',
          expectedUpdatedAt: new Date(),
        });

      it('a date set by hand to a day still running takes the mark off, the old decision readable in the history', async () => {
        const { entryId, code, number } = await confirmed();
        const returned = await byHand(entryId, '2099-01-01');

        expect(await markOf(entryId)).toEqual(NO_MARK);
        // What is handed back is the entry as it now is, its stamp included.
        expect(returned).toEqual(await entryOf(entryId));
        const rows = await expiryRows(entryId);
        expect(rows.map((row) => row.kind)).toEqual([
          'CONFIRM_EXPIRY',
          'CLEAR_EXPIRY',
        ]);
        expect(rows[1]).toMatchObject({
          changedById: id.officer,
          oldValue: markedWith(number),
          newValue: NO_MARK,
        });
        // Metadata only (BR-24).
        expect(
          (
            await scratch.db.auditLog.findMany({
              where: {
                subjectId: entryId,
                action: 'STAY_ENTRY_EXPIRY_CLEARED',
              },
            })
          ).map((line) => [line.subject, line.userId, line.metadata]),
        ).toEqual([
          ['SuspensionEntry', id.officer, { code, register: 'SUSPENSION' }],
        ]);
      });

      it('a date set by hand that has passed leaves the mark', async () => {
        const { entryId, number } = await confirmed();
        await byHand(entryId, '2024-06-30');
        expect(await markOf(entryId)).toEqual(markedWith(number));
        expect(await kindsOf(entryId)).toEqual(['CONFIRM_EXPIRY']);
      });

      it('"Không áp dụng thời hiệu" takes the mark off', async () => {
        const { entryId } = await confirmed();
        await adjust(entryId, {
          kind: 'NOT_APPLICABLE',
          reason: 'Tội không áp dụng thời hiệu',
          expectedUpdatedAt: new Date(),
        });
        expect(await markOf(entryId)).toEqual(NO_MARK);
        expect(await kindsOf(entryId)).toEqual([
          'CONFIRM_EXPIRY',
          'CLEAR_EXPIRY',
        ]);
      });

      it('the classification corrected on the case moves the date ahead: the mark goes', async () => {
        const { caseId, entryId } = await confirmed();
        await scratch.db.$transaction(async (tx: Prisma.TransactionClient) => {
          await tx.case.update({
            where: { id: caseId },
            data: { capDoToiPham: CapDoToiPham.DAC_BIET_NGHIEM_TRONG },
          });
          await limitation.syncFromParent(
            tx,
            { kind: 'CASE', id: caseId },
            actor(),
          );
        });
        expect(iso((await entryOf(entryId)).limitationEndsOn)).toBe(
          plusYears(OCCURRED, years.DAC_BIET_NGHIEM_TRONG),
        );
        expect(await markOf(entryId)).toEqual(NO_MARK);
        expect(await kindsOf(entryId)).toEqual([
          'CONFIRM_EXPIRY',
          'CLEAR_EXPIRY',
        ]);
      });

      it('the classification corrected at the register does the same; an edit that leaves the date keeps the mark', async () => {
        const { entryId, number } = await confirmed();
        const edit = async (fields: Record<string, unknown>) =>
          commands.update(
            actor(),
            scope(),
            entryId,
            {
              ...fields,
              expectedUpdatedAt: (await entryOf(entryId)).updatedAt,
            },
            new Date(),
          );

        await edit({ note: 'ghi chú' });
        expect(await markOf(entryId)).toEqual(markedWith(number));

        const returned = await edit({
          severity: CapDoToiPham.DAC_BIET_NGHIEM_TRONG,
        });
        expect(await markOf(entryId)).toEqual(NO_MARK);
        expect(returned).toEqual(await entryOf(entryId));
        expect(await kindsOf(entryId)).toEqual([
          'CONFIRM_EXPIRY',
          'CLEAR_EXPIRY',
        ]);
      });

      it('the recomputation after a change of the year counts takes the mark off, and without anyone to sign the history the decision stays on the entry', async () => {
        const { entryId, number } = await confirmed();
        // As after a change of the year counts: the stored date is no longer the rule's.
        await scratch.db.stayEntry.update({
          where: { id: entryId },
          data: { severity: CapDoToiPham.DAC_BIET_NGHIEM_TRONG },
        });
        const audit = new AuditService(scratch.db as never);
        /** The recomputation moves every computed entry of the database: looked at, then taken back. */
        const recomputed = async (actorId: string | null) => {
          let seen: unknown;
          await expect(
            scratch.db.$transaction(
              async (tx: Prisma.TransactionClient) => {
                await recomputeAutoLimitations(tx, audit, actorId);
                const entry = await tx.stayEntry.findUniqueOrThrow({
                  where: { id: entryId },
                });
                seen = {
                  confirmed: entry.expiryConfirmed,
                  number: entry.expiryDecisionNumber,
                  cleared: await tx.stayEntryChange.count({
                    where: { entryId, kind: 'CLEAR_EXPIRY' },
                  }),
                };
                throw new Error('taken back');
              },
              { timeout: 60_000 },
            ),
          ).rejects.toThrow('taken back');
          return seen;
        };

        expect(await recomputed(id.officer)).toEqual({
          confirmed: false,
          number: null,
          cleared: 1,
        });
        expect(await recomputed(null)).toEqual({
          confirmed: false,
          number,
          cleared: 0,
        });
      });
    });

    describe('a case (Vụ án): the same one value with its ACTIVE entry', () => {
      it('editing the classification of the case recomputes the entry and writes the date on the case', async () => {
        n += 1;
        const caseRow = await scratch.db.case.create({
          data: {
            name: `${tag} case ${n}`,
            assignedTeamId: id.team,
            createdById: id.officer,
            investigatorId: id.officer,
            caseProvenance: 'DIRECT_DISCOVERY',
            status: 'TAM_DINH_CHI',
            ngayXayRa: day('1970-03-08'),
          },
        });
        const entry = await scratch.db.stayEntry.create({
          data: {
            code: `${tag}-case-${n}`,
            register: 'SUSPENSION',
            recordKind: 'CASE',
            caseId: caseRow.id,
            source: 'FROM_CASE',
            occurredOn: day('1970-03-08'),
            assignedTeamId: id.team,
            everLinked: true,
          },
        });

        await cases.update(
          caseRow.id,
          {
            capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
            expectedUpdatedAt: caseRow.updatedAt.toISOString(),
          } as never,
          id.officer,
          { ipAddress: '10.0.0.8', userAgent: 'jest' },
        );

        const expected = plusYears('1970-03-08', years.NGHIEM_TRONG);
        const after = await entryOf(entry.id);
        expect(after.severity).toBe('NGHIEM_TRONG');
        expect(after.limitationMode).toBe('BY_OCCURRENCE');
        expect(iso(after.limitationEndsOn)).toBe(expected);
        const stored = await scratch.db.case.findUniqueOrThrow({
          where: { id: caseRow.id },
        });
        expect(iso(stored.ngayHetThoiHieu)).toBe(expected);
      });

      it('editing the entry at the register writes the classification, the days and the date on the case', async () => {
        n += 1;
        const caseRow = await scratch.db.case.create({
          data: {
            name: `${tag} case ${n}`,
            assignedTeamId: id.team,
            createdById: id.officer,
            investigatorId: id.officer,
            caseProvenance: 'DIRECT_DISCOVERY',
            status: 'TAM_DINH_CHI',
          },
        });
        const entry = await scratch.db.stayEntry.create({
          data: {
            code: `${tag}-case-${n}`,
            register: 'SUSPENSION',
            recordKind: 'CASE',
            caseId: caseRow.id,
            source: 'FROM_CASE',
            crimeId: id.crime,
            content: `${tag} case content ${n}`,
            decisionNumber: `${n}/${tag}/QĐ`,
            decisionDate: day('1972-05-05'),
            assignedTeamId: id.team,
            everLinked: true,
          },
        });

        await editEntry(entry.id, {
          severity: CapDoToiPham.RAT_NGHIEM_TRONG,
          occurredOn: '1970-10-10',
          receivedOn: '1971-01-15',
        });

        const expected = plusYears('1970-10-10', years.RAT_NGHIEM_TRONG);
        const stored = await scratch.db.case.findUniqueOrThrow({
          where: { id: caseRow.id },
        });
        expect(stored.capDoToiPham).toBe('RAT_NGHIEM_TRONG');
        expect(iso(stored.ngayXayRa)).toBe('1970-10-10');
        expect(iso(stored.receiveDate)).toBe('1971-01-15');
        expect(iso(stored.ngayHetThoiHieu)).toBe(expected);
        expect(iso((await entryOf(entry.id)).limitationEndsOn)).toBe(expected);
      });
    });

    describe('an entry loaded from the legacy data cannot be computed: the date typed on the record stays (BR-28)', () => {
      const TYPED = '1995-05-05';

      /**
       * A suspended incident without classification, a date typed on it, and its ACTIVE LEGACY entry. The entry may lack
       * the day of receipt the record has (a loaded entry need not copy every cell): a save that changes nothing shared
       * must not fill it in either.
       */
      const legacyIncident = async (entryReceivedOn: Date | null = null) => {
        const incidentId = await makeIncident({
          status: S.TAM_DINH_CHI,
          ngayHetThoiHieuVV: day(TYPED),
        });
        n += 1;
        const entry = await scratch.db.stayEntry.create({
          data: {
            code: `${tag}-legacy-${n}`,
            register: 'SUSPENSION',
            recordKind: 'INCIDENT',
            incidentId,
            source: 'LEGACY',
            receivedOn: entryReceivedOn,
            assignedTeamId: id.team,
            everLinked: true,
          },
        });
        return { incidentId, entry };
      };

      /** The legacy case twin: a suspended case without classification, a typed date, an ACTIVE LEGACY entry. */
      const legacyCase = async () => {
        n += 1;
        const caseRow = await scratch.db.case.create({
          data: {
            name: `${tag} case ${n}`,
            assignedTeamId: id.team,
            createdById: id.officer,
            investigatorId: id.officer,
            caseProvenance: 'DIRECT_DISCOVERY',
            status: 'TAM_DINH_CHI',
            ngayHetThoiHieu: day(TYPED),
          },
        });
        const entry = await scratch.db.stayEntry.create({
          data: {
            code: `${tag}-legacy-case-${n}`,
            register: 'SUSPENSION',
            recordKind: 'CASE',
            caseId: caseRow.id,
            source: 'LEGACY',
            assignedTeamId: id.team,
            everLinked: true,
          },
        });
        return { caseRow, entry };
      };

      it('saving the whole incident form, every shared key sent with its value unchanged, keeps the typed date and the entry', async () => {
        const { incidentId, entry } = await legacyIncident();
        // The keys `buildIncidentPayload` always sends, with the values the form shows.
        await editIncident(incidentId, {
          name: `${tag} renamed ${n}`,
          capDoToiPham: null,
          ngayXayRa: null,
          ngayTiepNhanNguonTin: '1971-02-01',
          ngayHetThoiHieuVV: TYPED,
        });
        expect(iso((await incidentOf(incidentId)).ngayHetThoiHieuVV)).toBe(
          TYPED,
        );
        expect((await entryOf(entry.id)).updatedAt).toEqual(entry.updatedAt);
      });

      it('a real change of a shared value the entry still cannot compute with moves the entry, not the typed date', async () => {
        const { incidentId, entry } = await legacyIncident();
        await editIncident(incidentId, { ngayXayRa: '1970-04-04' });
        const after = await entryOf(entry.id);
        expect(iso(after.occurredOn)).toBe('1970-04-04');
        expect(after.limitationEndsOn).toBeNull();
        expect(iso((await incidentOf(incidentId)).ngayHetThoiHieuVV)).toBe(
          TYPED,
        );
      });

      it("once the classification is added on the record, the entry computes and both places carry the rule's date", async () => {
        const { incidentId, entry } = await legacyIncident();
        await editIncident(incidentId, {
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
        });
        const expected = plusYears('1971-02-01', years.NGHIEM_TRONG);
        expect(await bothEnds(entry.id)).toEqual({
          entry: expected,
          record: expected,
        });
      });

      it('a register edit of the day of the offence the entry still cannot compute with writes the day, not the date', async () => {
        const { incidentId, entry } = await legacyIncident();
        await editEntry(entry.id, { occurredOn: '1970-06-06' });
        const incident = await incidentOf(incidentId);
        expect(iso(incident.ngayXayRa)).toBe('1970-06-06');
        expect(iso(incident.ngayHetThoiHieuVV)).toBe(TYPED);
      });

      it('a register edit of another cell of a computed entry does not rewrite the date on the record', async () => {
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
          ngayXayRa: day('1970-03-08'),
        });
        const { entry } = await suspend(incidentId);
        // A date the record came to hold without the register (a legacy run, a fix by hand in the database).
        await scratch.db.incident.update({
          where: { id: incidentId },
          data: { ngayHetThoiHieuVV: day(TYPED) },
        });
        await editEntry(entry.id, { note: `${tag} a note ${n}` });
        expect(iso((await incidentOf(incidentId)).ngayHetThoiHieuVV)).toBe(
          TYPED,
        );
      });

      it('a register edit of a cell that is not shared keeps the typed date', async () => {
        const { incidentId, entry } = await legacyIncident();
        await editEntry(entry.id, { note: `${tag} a note ${n}` });
        expect(iso((await incidentOf(incidentId)).ngayHetThoiHieuVV)).toBe(
          TYPED,
        );
      });

      it('a register edit that adds the classification writes it on the record with one audit line there, and the date', async () => {
        const { incidentId, entry } = await legacyIncident(day('1971-02-01'));
        await editEntry(entry.id, { severity: CapDoToiPham.IT_NGHIEM_TRONG });
        const expected = plusYears('1971-02-01', years.IT_NGHIEM_TRONG);
        const incident = await incidentOf(incidentId);
        expect(incident.capDoToiPham).toBe('IT_NGHIEM_TRONG');
        expect(iso(incident.ngayHetThoiHieuVV)).toBe(expected);
        const lines = await scratch.db.auditLog.findMany({
          where: { subjectId: incidentId, action: 'INCIDENT_UPDATED' },
        });
        expect(lines.map((line) => line.metadata)).toEqual([
          { fields: ['capDoToiPham'], origin: 'REGISTER', entryId: entry.id },
        ]);
      });

      it('a case: saving the form unchanged and a register edit of another cell both keep the typed date', async () => {
        const { caseRow, entry } = await legacyCase();
        await cases.update(
          caseRow.id,
          {
            capDoToiPham: null,
            ngayXayRa: null,
            receiveDate: null,
            ngayHetThoiHieu: TYPED,
            expectedUpdatedAt: caseRow.updatedAt.toISOString(),
          } as never,
          id.officer,
          { ipAddress: '10.0.0.8', userAgent: 'jest' },
        );
        await editEntry(entry.id, { note: `${tag} a note ${n}` });
        const stored = await scratch.db.case.findUniqueOrThrow({
          where: { id: caseRow.id },
        });
        expect(iso(stored.ngayHetThoiHieu)).toBe(TYPED);
        expect((await entryOf(entry.id)).limitationEndsOn).toBeNull();
      });

      it('a new suspension replaces the typed date by the rule (AC-30) and names it back for the dialog to suggest', async () => {
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
          ngayXayRa: day('1970-03-08'),
          ngayHetThoiHieuVV: day(TYPED),
        });
        const answer = (await incidents.updateStatus(
          incidentId,
          {
            status: S.TAM_DINH_CHI,
            decisionNumber: `${tag}-typed/QĐ`,
            decisionDate: '1972-07-07',
            lyDoTamDinhChiVuViec: ['CHUA_CO_KET_QUA_GIAM_DINH'],
          } as never,
          id.officer,
        )) as unknown as {
          stayEntry: { id: string; previousRecordLimitation: unknown };
        };
        expect(answer.stayEntry.previousRecordLimitation).toEqual({
          date: TYPED,
        });
        const expected = plusYears('1970-03-08', years.NGHIEM_TRONG);
        expect(await bothEnds(answer.stayEntry.id)).toEqual({
          entry: expected,
          record: expected,
        });
      });
    });

    describe("a date that loses its basis goes with the entry; a date of the record's own stays (BR-34, BR-28)", () => {
      const TYPED = '1996-06-06';
      /** A suspended incident whose entry is computed by the rule: classification + day of the offence. */
      const computed = async () => {
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
          ngayXayRa: day('1970-03-08'),
        });
        const { entry } = await suspend(incidentId);
        return { incidentId, entry };
      };
      /** The record comes to hold a date of its own (typed before the register, or a fix by hand). */
      const typeOnRecord = (incidentId: string, value: Date) =>
        scratch.db.incident.update({
          where: { id: incidentId },
          data: { ngayHetThoiHieuVV: value },
        });

      it('removing the classification on the record clears the rule date on both places', async () => {
        const { incidentId, entry } = await computed();
        await editIncident(incidentId, { capDoToiPham: null });
        expect(await bothEnds(entry.id)).toEqual({ entry: null, record: null });
      });

      it('removing the classification at the register clears it and the rule date on the record', async () => {
        const { incidentId, entry } = await computed();
        await editEntry(entry.id, { severity: null });
        const incident = await incidentOf(incidentId);
        expect(incident.capDoToiPham).toBeNull();
        expect(await bothEnds(entry.id)).toEqual({ entry: null, record: null });
      });

      it("a date of the record that is not the entry's previous value is kept, on either side", async () => {
        const first = await computed();
        await typeOnRecord(first.incidentId, day(TYPED));
        await editIncident(first.incidentId, { capDoToiPham: null });
        expect(await bothEnds(first.entry.id)).toEqual({
          entry: null,
          record: TYPED,
        });

        const second = await computed();
        await typeOnRecord(second.incidentId, day(TYPED));
        await editEntry(second.entry.id, { severity: null });
        expect(await bothEnds(second.entry.id)).toEqual({
          entry: null,
          record: TYPED,
        });
      });

      it('the day boundary: a record date stored at 17:00 UTC the day before is the same day in Việt Nam', async () => {
        const { incidentId, entry } = await computed();
        const expected = plusYears('1970-03-08', years.NGHIEM_TRONG);
        // 00:00 of the entry's day in Việt Nam, as a timestamp column may hold it.
        const sameDayVn = new Date(
          new Date(`${expected}T00:00:00.000Z`).getTime() - 7 * 3_600_000,
        );
        await typeOnRecord(incidentId, sameDayVn);
        // The form sends the day it shows: not a change of a shared value, the entry is not touched.
        await editIncident(incidentId, { ngayHetThoiHieuVV: expected });
        expect((await entryOf(entry.id)).updatedAt).toEqual(entry.updatedAt);

        // Held at 17:00 UTC again, it is still the entry's value: removing the classification clears it.
        await typeOnRecord(incidentId, sameDayVn);
        await editEntry(entry.id, { severity: null });
        expect(await bothEnds(entry.id)).toEqual({ entry: null, record: null });
      });
    });

    describe('the edit at the register locks the record the entry is linked to', () => {
      it('an entry linked to another record between the lock and the read is refused as changed (409)', async () => {
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
        });
        const { entry } = await suspend(incidentId);
        // The link the lock read is not the entry's any more (as if it was linked elsewhere meanwhile).
        const moved = new StayLimitationService(
          new AuditService(scratch.db as never),
        );
        jest
          .spyOn(moved, 'lockRecordOf')
          .mockResolvedValue({ incidentId: 'another-incident', caseId: null });
        const racing = new StayEntryCommandService(
          scratch.db as never,
          new AuditService(scratch.db as never),
          moved,
        );
        const error = await racing
          .update(
            actor(),
            scope(),
            entry.id,
            { note: 'x', expectedUpdatedAt: entry.updatedAt },
            NOW,
          )
          .then(
            () => null,
            (e: { getStatus(): number; getResponse(): { code: string } }) => e,
          );
        expect(error?.getStatus()).toBe(409);
        expect(error?.getResponse().code).toBe('STAY_ENTRY_CHANGED');
        expect((await entryOf(entry.id)).note).toBeNull();
      });
    });

    // ── Set by hand, "Không áp dụng", "Tính lại theo quy tắc" (Task 32: BR-09, BR-32, AC-47, AC-48, AC-91) ──────────

    /** What a refused command carried to the client: the status, the code and the details. */
    const refusal = (promise: Promise<unknown>) =>
      promise.then(
        () => null,
        (e: {
          getStatus(): number;
          getResponse(): { code: string; details: unknown[] };
        }) => ({
          status: e.getStatus(),
          code: e.getResponse().code,
          details: e.getResponse().details,
        }),
      );

    /** One of the three commands, with the stamp the screen read last. */
    type WithoutStamp<C> = C extends unknown
      ? Omit<C, 'expectedUpdatedAt'>
      : never;
    type CommandBody = WithoutStamp<LimitationCommand>;
    const adjust = async (
      entryId: string,
      command: CommandBody,
      who = actor(),
      reach: DataScope = scope(),
    ) =>
      commands.adjustLimitation(who, reach, entryId, {
        ...command,
        expectedUpdatedAt: (await entryOf(entryId)).updatedAt,
      } as LimitationCommand);

    /** The history rows of the limitation of an entry, as the History tab reads them. */
    const limitationRows = async (entryId: string) =>
      (await changesOf(entryId))
        .filter((c) => c.field?.startsWith('limitation'))
        .map((c) => ({
          field: c.field,
          oldValue: c.oldValue,
          newValue: c.newValue,
          reason: c.reason,
          by: c.changedById,
        }));

    const REASON = `${tag} extended by the procuracy, letter 12`;

    describe('"Sửa tay": a date set by hand, with a reason (BR-09, AC-47)', () => {
      it('without a reason, or without a date, is refused naming the cell, and nothing is written', async () => {
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
          ngayXayRa: day('1970-03-08'),
        });
        const { entry } = await suspend(incidentId);
        for (const [command, field] of [
          [{ kind: 'MANUAL', endsOn: '1990-03-08', reason: '   ' }, 'reason'],
          [{ kind: 'MANUAL', endsOn: '1990-03-08' }, 'reason'],
          [{ kind: 'MANUAL', endsOn: null, reason: REASON }, 'endsOn'],
        ] as const) {
          expect(await refusal(adjust(entry.id, command))).toEqual({
            status: 400,
            code: 'STAY_REQUIRED_FIELD_MISSING',
            details: [{ field }],
          });
        }
        expect((await entryOf(entry.id)).updatedAt).toEqual(entry.updatedAt);
        expect(await limitationRows(entry.id)).toEqual([]);
      });

      it('writes the date on the entry and the record, MANUAL with its reason, and a history row old → new, by whom', async () => {
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
          ngayXayRa: day('1970-03-08'),
        });
        const { entry } = await suspend(incidentId);
        const computed = plusYears('1970-03-08', years.NGHIEM_TRONG);

        const saved = await adjust(entry.id, {
          kind: 'MANUAL',
          endsOn: '1990-03-08',
          reason: `  ${REASON}  `,
        });

        expect(saved).toMatchObject({
          limitationMode: 'MANUAL',
          limitationAdjustReason: REASON,
        });
        expect(await bothEnds(entry.id)).toEqual({
          entry: '1990-03-08',
          record: '1990-03-08',
        });
        expect(await limitationRows(entry.id)).toEqual([
          {
            field: 'limitationEndsOn',
            oldValue: computed,
            newValue: '1990-03-08',
            reason: REASON,
            by: id.officer,
          },
          {
            field: 'limitationMode',
            oldValue: 'BY_OCCURRENCE',
            newValue: 'MANUAL',
            reason: REASON,
            by: id.officer,
          },
          {
            field: 'limitationAdjustReason',
            oldValue: null,
            newValue: REASON,
            reason: REASON,
            by: id.officer,
          },
        ]);
        const audit = await scratch.db.auditLog.findMany({
          where: {
            subjectId: entry.id,
            action: 'STAY_ENTRY_LIMITATION_ADJUSTED',
          },
        });
        expect(audit).toHaveLength(1);
        expect(audit[0]).toMatchObject({
          userId: id.officer,
          subject: 'SuspensionEntry',
          metadata: {
            code: entry.code,
            command: 'MANUAL',
            fields: [
              'limitationEndsOn',
              'limitationMode',
              'limitationAdjustReason',
            ],
          },
        });
        // Metadata only (BR-24): the reason, which may name the case, is not in the audit line.
        expect(JSON.stringify(audit[0].metadata)).not.toContain(REASON);
      });

      it('is not computed over: a new classification, on the record or at the register, leaves the date (AC-47)', async () => {
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
          ngayXayRa: day('1970-03-08'),
        });
        const { entry } = await suspend(incidentId);
        await adjust(entry.id, {
          kind: 'MANUAL',
          endsOn: '1990-03-08',
          reason: REASON,
        });

        await editIncident(incidentId, {
          capDoToiPham: CapDoToiPham.RAT_NGHIEM_TRONG,
        });
        await editEntry(entry.id, { occurredOn: '1970-01-01' });

        expect(await entryOf(entry.id)).toMatchObject({
          severity: 'RAT_NGHIEM_TRONG',
          limitationMode: 'MANUAL',
          limitationAdjustReason: REASON,
        });
        expect(await bothEnds(entry.id)).toEqual({
          entry: '1990-03-08',
          record: '1990-03-08',
        });
      });

      it('a second date set by hand keeps one row per cell that moved, with the new reason', async () => {
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
          ngayXayRa: day('1970-03-08'),
        });
        const { entry } = await suspend(incidentId);
        await adjust(entry.id, {
          kind: 'MANUAL',
          endsOn: '1990-03-08',
          reason: REASON,
        });
        await adjust(entry.id, {
          kind: 'MANUAL',
          endsOn: '1991-04-09',
          reason: `${tag} second letter`,
        });
        const rows = await limitationRows(entry.id);
        expect(rows.slice(3)).toEqual([
          {
            field: 'limitationEndsOn',
            oldValue: '1990-03-08',
            newValue: '1991-04-09',
            reason: `${tag} second letter`,
            by: id.officer,
          },
          {
            field: 'limitationAdjustReason',
            oldValue: REASON,
            newValue: `${tag} second letter`,
            reason: `${tag} second letter`,
            by: id.officer,
          },
        ]);
      });
    });

    describe('"Không áp dụng thời hiệu" (BR-09, AC-48)', () => {
      it('needs a reason; then no date on either place, NOT_APPLICABLE, and a new classification does not compute one', async () => {
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
          ngayXayRa: day('1970-03-08'),
        });
        const { entry } = await suspend(incidentId);
        const computed = plusYears('1970-03-08', years.NGHIEM_TRONG);
        expect(
          await refusal(adjust(entry.id, { kind: 'NOT_APPLICABLE' })),
        ).toEqual({
          status: 400,
          code: 'STAY_REQUIRED_FIELD_MISSING',
          details: [{ field: 'reason' }],
        });

        await adjust(entry.id, { kind: 'NOT_APPLICABLE', reason: REASON });
        expect(await entryOf(entry.id)).toMatchObject({
          limitationMode: 'NOT_APPLICABLE',
          limitationAdjustReason: REASON,
        });
        expect(await bothEnds(entry.id)).toEqual({ entry: null, record: null });
        // The three rows are written in one transaction and share `changedAt`, so the database returns them in any
        // order (seen red on CI 16/12/2026): the oracle is the set of rows, compared sorted by cell.
        const byField = (a: unknown[], b: unknown[]) =>
          String(a[0]).localeCompare(String(b[0]));
        expect(
          (await limitationRows(entry.id))
            .map((r) => [r.field, r.oldValue, r.newValue])
            .sort(byField),
        ).toEqual(
          [
            ['limitationEndsOn', computed, null],
            ['limitationMode', 'BY_OCCURRENCE', 'NOT_APPLICABLE'],
            ['limitationAdjustReason', null, REASON],
          ].sort(byField),
        );

        await editIncident(incidentId, {
          capDoToiPham: CapDoToiPham.IT_NGHIEM_TRONG,
        });
        expect((await entryOf(entry.id)).limitationMode).toBe('NOT_APPLICABLE');
        expect(await bothEnds(entry.id)).toEqual({ entry: null, record: null });
      });
    });

    describe('"Tính lại theo quy tắc" (BR-09, AC-47)', () => {
      it("after a date set by hand: the rule's date of the values as they are now, on both places, the reason gone", async () => {
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
          ngayXayRa: day('1970-03-08'),
        });
        const { entry } = await suspend(incidentId);
        await adjust(entry.id, {
          kind: 'MANUAL',
          endsOn: '1990-03-08',
          reason: REASON,
        });
        await editIncident(incidentId, {
          capDoToiPham: CapDoToiPham.RAT_NGHIEM_TRONG,
        });

        await adjust(entry.id, { kind: 'RECOMPUTE' });

        const expected = plusYears('1970-03-08', years.RAT_NGHIEM_TRONG);
        expect(await entryOf(entry.id)).toMatchObject({
          limitationMode: 'BY_OCCURRENCE',
          limitationAdjustReason: null,
        });
        expect(await bothEnds(entry.id)).toEqual({
          entry: expected,
          record: expected,
        });
        expect(
          (await limitationRows(entry.id))
            .slice(3)
            .map((r) => [r.field, r.oldValue, r.newValue, r.reason]),
        ).toEqual([
          ['limitationEndsOn', '1990-03-08', expected, null],
          ['limitationMode', 'MANUAL', 'BY_OCCURRENCE', null],
          ['limitationAdjustReason', REASON, null, null],
        ]);
        // From now on the rule computes again: the next classification moves the date.
        await editIncident(incidentId, {
          capDoToiPham: CapDoToiPham.IT_NGHIEM_TRONG,
        });
        const next = plusYears('1970-03-08', years.IT_NGHIEM_TRONG);
        expect(await bothEnds(entry.id)).toEqual({ entry: next, record: next });
      });

      it('after "Không áp dụng": the date comes back; an entry already computed by the rule is not written at all', async () => {
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
        });
        const { entry } = await suspend(incidentId);
        const provisional = plusYears('1971-02-01', years.NGHIEM_TRONG);

        const untouched = await adjust(entry.id, { kind: 'RECOMPUTE' });
        expect(untouched.updatedAt).toEqual(entry.updatedAt);
        expect(await limitationRows(entry.id)).toEqual([]);

        await adjust(entry.id, { kind: 'NOT_APPLICABLE', reason: REASON });
        await adjust(entry.id, { kind: 'RECOMPUTE' });
        expect((await entryOf(entry.id)).limitationMode).toBe('PROVISIONAL');
        expect(await bothEnds(entry.id)).toEqual({
          entry: provisional,
          record: provisional,
        });
      });
    });

    describe('the bell of the entry follows its new date (L9.1, Task 81)', () => {
      const withBell = (
        seen: { ids: readonly string[]; endsOn: Date | null }[],
      ) =>
        new StayEntryCommandService(
          scratch.db as never,
          new AuditService(scratch.db as never),
          limitation,
          undefined,
          {
            runAfterCommand: async (ids: readonly string[]) => {
              seen.push({
                ids,
                endsOn: (await entryOf(ids[0])).limitationEndsOn,
              });
            },
          } as unknown as StayAlertDispatchService,
        );

      it('a command that moved the limitation asks for one run on that entry, once it is committed', async () => {
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
          ngayXayRa: day('1970-03-08'),
        });
        const { entry } = await suspend(incidentId);
        const seen: { ids: readonly string[]; endsOn: Date | null }[] = [];
        await withBell(seen).adjustLimitation(actor(), scope(), entry.id, {
          kind: 'MANUAL',
          endsOn: '1990-03-08',
          reason: REASON,
          expectedUpdatedAt: entry.updatedAt,
        });
        // The run found the new date already stored.
        expect(seen).toEqual([{ ids: [entry.id], endsOn: day('1990-03-08') }]);
      });

      it('a refused command asks for no run', async () => {
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
          ngayXayRa: day('1970-03-08'),
        });
        const { entry } = await suspend(incidentId);
        await editEntry(entry.id, { note: `${tag} moved on` });
        const seen: { ids: readonly string[]; endsOn: Date | null }[] = [];
        await expect(
          withBell(seen).adjustLimitation(actor(), scope(), entry.id, {
            kind: 'MANUAL',
            endsOn: '1990-03-08',
            reason: REASON,
            expectedUpdatedAt: entry.updatedAt,
          }),
        ).rejects.toBeDefined();
        expect(seen).toEqual([]);
      });
    });

    describe('every command that opens an entry or moves a date asks for its bells once committed (L9.1)', () => {
      /** The services of the suite, with the sender of the bells recording what each command asks for. */
      const ringing = () => {
        const db = scratch.db as never;
        const alerts = new RecordingStayAlerts(scratch.db);
        const audit = new AuditService(db);
        const deadlineRules = new DeadlineRulesService(db, audit, {} as never);
        const settings = {
          getKyThongKe: () =>
            Promise.resolve({
              ky: 'TAT_CA',
              truong: 'NGAY_TIEP_NHAN',
              tuNgay: null,
              denNgay: null,
            }),
        };
        const register = new StayEntryCommandService(
          db,
          audit,
          limitation,
          undefined,
          alerts,
        );
        const incidentService = new IncidentsService(
          db,
          audit,
          settings as never,
          deadlineRules,
          {} as never,
          { emit: () => false } as never,
          {} as never,
          new CaseChildAccessService(db, new CaseGovernanceService(db)),
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          door,
          limitation,
          alerts,
        );
        const caseService = new CasesService(
          db,
          audit,
          settings as never,
          {} as never,
          { emit: () => false } as never,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          limitation,
          door,
          alerts,
        );
        return { alerts, register, incidentService, caseService };
      };
      const meta = { ipAddress: '10.0.0.8', userAgent: 'jest' };
      const endsOfSevere = () => plusYears('1970-03-08', years.NGHIEM_TRONG);

      it('an entry typed by hand, then edited at the register', async () => {
        const { alerts, register } = ringing();
        n += 1;
        const { entry } = await register.create(
          actor(),
          scope(),
          {
            register: 'SUSPENSION',
            recordKind: 'INCIDENT',
            crimeId: id.crime,
            content: `${tag} typed ${n}`,
            decisionNumber: `${n}/${tag}/TAY`,
            decisionDate: '1972-03-10',
            assignedTeamId: id.team,
            severity: CapDoToiPham.NGHIEM_TRONG,
            occurredOn: '1970-03-08',
          },
          NOW,
        );
        expect(alerts.asked).toEqual([
          { ids: [entry.id], committedEndsOn: [endsOfSevere()] },
        ]);

        await register.update(
          actor(),
          scope(),
          entry.id,
          { occurredOn: '1970-09-09', expectedUpdatedAt: entry.updatedAt },
          NOW,
        );
        expect(alerts.asked.slice(1)).toEqual([
          {
            ids: [entry.id],
            committedEndsOn: [plusYears('1970-09-09', years.NGHIEM_TRONG)],
          },
        ]);
      });

      it('an incident suspended by the status dialog, then its offence day edited', async () => {
        const { alerts, incidentService } = ringing();
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
          ngayXayRa: day('1970-03-08'),
        });
        const answered = await incidentService.updateStatus(
          incidentId,
          {
            status: S.TAM_DINH_CHI,
            expectedUpdatedAt: (
              await incidentOf(incidentId)
            ).updatedAt.toISOString(),
            decisionNumber: `${tag}-ST-${incidentId.slice(-6)}/QĐ`,
            decisionDate: '1972-03-10',
            lyDoTamDinhChiVuViec: ['CHUA_CO_KET_QUA_GIAM_DINH'],
            canCu: 'Điểm a khoản 1 Điều 148',
          } as never,
          id.officer,
          meta,
        );
        const entryId = (answered as { stayEntry: { id: string } }).stayEntry
          .id;
        expect(alerts.asked).toEqual([
          { ids: [entryId], committedEndsOn: [endsOfSevere()] },
        ]);

        await incidentService.update(
          incidentId,
          {
            ngayXayRa: '1970-09-09',
            expectedUpdatedAt: (
              await incidentOf(incidentId)
            ).updatedAt.toISOString(),
          } as never,
          id.officer,
          meta,
        );
        expect(alerts.asked.slice(1)).toEqual([
          {
            ids: [entryId],
            committedEndsOn: [plusYears('1970-09-09', years.NGHIEM_TRONG)],
          },
        ]);
      });

      it('a case suspended by its edit, then its classification edited', async () => {
        const { alerts, caseService } = ringing();
        n += 1;
        const caseRow = await scratch.db.case.create({
          data: {
            name: `${tag} case ${n}`,
            assignedTeamId: id.team,
            createdById: id.officer,
            investigatorId: id.officer,
            caseProvenance: 'DIRECT_DISCOVERY',
            status: 'DANG_DIEU_TRA',
            capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
            ngayXayRa: day('1970-03-08'),
          },
        });
        const edit = async (fields: Record<string, unknown>) =>
          caseService.update(
            caseRow.id,
            {
              ...fields,
              expectedUpdatedAt: (
                await scratch.db.case.findUniqueOrThrow({
                  where: { id: caseRow.id },
                })
              ).updatedAt.toISOString(),
            } as never,
            id.officer,
            meta,
          );

        await edit({
          status: 'TAM_DINH_CHI',
          soQuyetDinhTamDinhChi: `${n}/${tag}/QĐ`,
          ngayTamDinhChi: '1972-03-10',
          lyDoTamDinhChiVuAn: ['CHUA_CO_KET_QUA_GIAM_DINH'],
        });
        const { id: entryId } = await scratch.db.stayEntry.findFirstOrThrow({
          where: { caseId: caseRow.id },
          select: { id: true },
        });
        expect(alerts.asked).toEqual([
          { ids: [entryId], committedEndsOn: [endsOfSevere()] },
        ]);

        await edit({ capDoToiPham: CapDoToiPham.RAT_NGHIEM_TRONG });
        expect(alerts.asked.slice(1)).toEqual([
          {
            ids: [entryId],
            committedEndsOn: [plusYears('1970-03-08', years.RAT_NGHIEM_TRONG)],
          },
        ]);
      });

      it('a record with no suspension entry in force asks for no run', async () => {
        const { alerts, incidentService } = ringing();
        const incidentId = await makeIncident();
        await incidentService.update(
          incidentId,
          {
            ngayXayRa: '1970-09-09',
            expectedUpdatedAt: (
              await incidentOf(incidentId)
            ).updatedAt.toISOString(),
          } as never,
          id.officer,
          meta,
        );
        expect(alerts.asked).toEqual([]);
      });
    });

    describe('the three commands refuse what they may not touch', () => {
      it('a stamp older than the entry is a conflict (409, BR-20), nothing written', async () => {
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
          ngayXayRa: day('1970-03-08'),
        });
        const { entry } = await suspend(incidentId);
        await editEntry(entry.id, { note: `${tag} moved on` });
        const refused = await refusal(
          commands.adjustLimitation(actor(), scope(), entry.id, {
            kind: 'MANUAL',
            endsOn: '1990-03-08',
            reason: REASON,
            expectedUpdatedAt: entry.updatedAt,
          }),
        );
        expect(refused).toMatchObject({
          status: 409,
          code: 'STAY_ENTRY_CHANGED',
        });
        expect((await entryOf(entry.id)).limitationMode).toBe('BY_OCCURRENCE');
      });

      it('an entry that has ended keeps the values it ended with (409)', async () => {
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
          ngayXayRa: day('1970-03-08'),
        });
        const { entry } = await suspend(incidentId);
        await endEntry(entry);
        for (const command of [
          { kind: 'MANUAL', endsOn: '1990-03-08', reason: REASON },
          { kind: 'NOT_APPLICABLE', reason: REASON },
          { kind: 'RECOMPUTE' },
        ] as const) {
          expect(await refusal(adjust(entry.id, command))).toEqual({
            status: 409,
            code: 'STAY_LIMITATION_ENTRY_ENDED',
            details: [{ status: 'RESTORED' }],
          });
        }
        expect(await limitationRows(entry.id)).toEqual([]);
      });

      it('an entry outside the reach of adjusting is "not found" (AC-74)', async () => {
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
          ngayXayRa: day('1970-03-08'),
        });
        const { entry } = await suspend(incidentId);
        const elsewhere: DataScope = {
          teamIds: [id.team],
          userIds: [],
          writableTeamIds: [],
          writableUserIds: [],
        };
        expect(
          await refusal(
            adjust(
              entry.id,
              { kind: 'NOT_APPLICABLE', reason: REASON },
              actor(),
              elsewhere,
            ),
          ),
        ).toMatchObject({ status: 404, code: 'STAY_ENTRY_NOT_FOUND' });
        expect((await entryOf(entry.id)).limitationMode).toBe('BY_OCCURRENCE');
      });

      it('an entry not linked to a record keeps the date as its own: no record is written', async () => {
        n += 1;
        const entry = await scratch.db.stayEntry.create({
          data: {
            code: `${tag}-own-${n}`,
            register: 'SUSPENSION',
            recordKind: 'INCIDENT',
            source: 'MANUAL',
            severity: CapDoToiPham.NGHIEM_TRONG,
            occurredOn: day('1970-03-08'),
            limitationEndsOn: day(plusYears('1970-03-08', years.NGHIEM_TRONG)),
            assignedTeamId: id.team,
            createdById: id.officer,
          },
        });
        await adjust(entry.id, {
          kind: 'MANUAL',
          endsOn: '1993-03-03',
          reason: REASON,
        });
        expect(iso((await entryOf(entry.id)).limitationEndsOn)).toBe(
          '1993-03-03',
        );
      });
    });

    describe('an entry whose limitation has run out is not restored, until a date set by hand gives it time (BR-32, AC-91)', () => {
      /** An incident whose offence was long ago enough that the rule's date is before the clock (31/12/1972). */
      const expiredIncident = () =>
        makeIncident({
          capDoToiPham: CapDoToiPham.IT_NGHIEM_TRONG,
          ngayXayRa: day(`${1971 - years.IT_NGHIEM_TRONG}-01-15`),
        });

      const restore = (incidentId: string) =>
        scratch.db.$transaction((tx: Prisma.TransactionClient) =>
          door.restoreIncident(
            tx,
            {
              incidentId,
              restoreDecisionNumber: `${tag}-PH/QĐ`,
              restoreDecisionDate: day('1972-06-01'),
              restoreBasis: 'Điều 149 BLTTHS 2015',
            },
            actor(),
            NOW,
          ),
        );

      it('expired → restoring is refused and nothing moves → a date set by hand → restoring goes through', async () => {
        const incidentId = await expiredIncident();
        const { entry } = await suspend(incidentId);
        expect(iso(entry.limitationEndsOn)).toBe('1971-01-15');

        expect(await refusal(restore(incidentId))).toEqual({
          status: 409,
          code: 'STAY_RESTORE_LIMITATION_EXPIRED',
          details: [{ limitationEndsOn: '1971-01-15' }],
        });
        expect((await incidentOf(incidentId)).status).toBe(S.TAM_DINH_CHI);
        expect(await entryOf(entry.id)).toMatchObject({
          status: 'ACTIVE',
          updatedAt: entry.updatedAt,
        });

        await adjust(entry.id, {
          kind: 'MANUAL',
          endsOn: '1975-01-15',
          reason: REASON,
        });
        const { entry: restored } = await restore(incidentId);
        expect(restored.status).toBe('RESTORED');
        expect((await incidentOf(incidentId)).status).toBe(S.DA_PHAN_CONG);
      });

      it('the last day of the limitation still restores; the day after does not (the day in Việt Nam)', async () => {
        const lastDay = await expiredIncident();
        const first = await suspend(lastDay);
        await adjust(first.entry.id, {
          kind: 'MANUAL',
          endsOn: '1972-12-31',
          reason: REASON,
        });
        expect((await restore(lastDay)).entry.status).toBe('RESTORED');

        const dayAfter = await expiredIncident();
        const second = await suspend(dayAfter);
        await adjust(second.entry.id, {
          kind: 'MANUAL',
          endsOn: '1972-12-30',
          reason: REASON,
        });
        expect(await refusal(restore(dayAfter))).toMatchObject({
          code: 'STAY_RESTORE_LIMITATION_EXPIRED',
        });
      });

      /**
       * An incident in Tạm đình chỉ from before the register (no entry), restored by the legacy route `PATCH
       * /incidents/:id/status` to Phục hồi nguồn tin (BR-31), which opens a legacy entry first. The clock is the real
       * one there: every limitation of this suite's years has long run out.
       */
      const legacySuspended = (
        over: Partial<Prisma.IncidentUncheckedCreateInput>,
      ) =>
        makeIncident({
          status: S.TAM_DINH_CHI,
          soQuyetDinhTamDinhChiVV: `${tag}-legacy/QĐ`,
          ngayTamDinhChiVV: day('1972-03-10'),
          ...over,
        });
      const restoreByLegacyRoute = (incidentId: string) =>
        incidents.updateStatus(
          incidentId,
          {
            status: S.PHUC_HOI_NGUON_TIN,
            decisionNumber: `${tag}-PH/QĐ`,
            decisionDate: '1972-06-01',
          } as never,
          id.officer,
        );

      it('the legacy route: an incident without an entry whose classification and day of the offence have run out is refused, and nothing is written', async () => {
        const incidentId = await legacySuspended({
          capDoToiPham: CapDoToiPham.IT_NGHIEM_TRONG,
          ngayXayRa: day(`${1971 - years.IT_NGHIEM_TRONG}-01-15`),
        });
        const before = await incidentOf(incidentId);

        expect(await refusal(restoreByLegacyRoute(incidentId))).toEqual({
          status: 409,
          code: 'STAY_RESTORE_LIMITATION_EXPIRED',
          details: [{ limitationEndsOn: '1971-01-15' }],
        });
        // The entry opened for the restoration went with the refusal; the incident is as it was (BR-28: no date pushed).
        expect(await incidentOf(incidentId)).toEqual(before);
        expect(
          await scratch.db.stayEntry.count({ where: { incidentId } }),
        ).toBe(0);
        expect(
          await scratch.db.incidentStatusHistory.count({
            where: { incidentId },
          }),
        ).toBe(0);
      });

      it('the legacy route: without a classification nothing is computed, a past date typed on the incident does not block, and it stays as typed', async () => {
        const incidentId = await legacySuspended({
          ngayXayRa: day('1966-01-15'),
          ngayHetThoiHieuVV: day('1980-01-01'),
        });

        await restoreByLegacyRoute(incidentId);

        const after = await incidentOf(incidentId);
        expect(after.status).toBe(S.DA_PHAN_CONG);
        expect(iso(after.ngayHetThoiHieuVV)).toBe('1980-01-01');
        const [entry] = await scratch.db.stayEntry.findMany({
          where: { incidentId },
        });
        expect(entry).toMatchObject({
          source: 'LEGACY',
          status: 'RESTORED',
          limitationEndsOn: null,
        });
      });

      it('"Không áp dụng thời hiệu" has no end, so it is restored', async () => {
        const incidentId = await expiredIncident();
        const { entry } = await suspend(incidentId);
        await adjust(entry.id, { kind: 'NOT_APPLICABLE', reason: REASON });
        expect((await restore(incidentId)).entry.status).toBe('RESTORED');
      });

      it('a case (Vụ án): closing its entry by restoration is refused the same way, and goes through after the date is set', async () => {
        n += 1;
        const caseRow = await scratch.db.case.create({
          data: {
            name: `${tag} case ${n}`,
            assignedTeamId: id.team,
            createdById: id.officer,
            investigatorId: id.officer,
            caseProvenance: 'DIRECT_DISCOVERY',
            status: 'TAM_DINH_CHI',
          },
        });
        const entry = await scratch.db.stayEntry.create({
          data: {
            code: `${tag}-case-${n}`,
            register: 'SUSPENSION',
            recordKind: 'CASE',
            caseId: caseRow.id,
            source: 'FROM_CASE',
            decisionDate: day('1972-03-10'),
            limitationEndsOn: day('1972-01-01'),
            assignedTeamId: id.team,
            everLinked: true,
          },
        });
        const close = () =>
          scratch.db.$transaction((tx: Prisma.TransactionClient) =>
            door.closeForCase(
              tx,
              {
                register: 'SUSPENSION',
                caseId: caseRow.id,
                outcome: 'RESTORED',
                decision: {
                  number: `${tag}-PH/QĐ`,
                  date: day('1972-06-01'),
                  basis: 'Điều 237 BLTTHS 2015',
                },
              },
              actor(),
              NOW,
            ),
          );

        expect(await refusal(close())).toEqual({
          status: 409,
          code: 'STAY_RESTORE_LIMITATION_EXPIRED',
          details: [{ limitationEndsOn: '1972-01-01' }],
        });
        expect((await entryOf(entry.id)).status).toBe('ACTIVE');

        await adjust(entry.id, {
          kind: 'MANUAL',
          endsOn: '1980-01-01',
          reason: REASON,
        });
        expect((await close()).entry.status).toBe('RESTORED');
        const stored = await scratch.db.case.findUniqueOrThrow({
          where: { id: caseRow.id },
        });
        expect(iso(stored.ngayHetThoiHieu)).toBe('1980-01-01');
      });
    });

    describe('the HTTP door: the right "adjustLimitation" of the register of the entry (AC-47, AC-74)', () => {
      let app: INestApplication;
      const person: Record<string, string> = {};

      const as = (who: string) => {
        const server = app.getHttpServer() as App;
        return {
          post: (path: string) =>
            request(server).post(path).set('x-user', person[who]),
        };
      };
      const route = (entryId: string, command: string) =>
        `/stay-register/entries/${entryId}/limitation/${command}`;

      beforeAll(async () => {
        const db = scratch.db;
        const grant = async (action: string, subject: string) =>
          (
            await db.permission.upsert({
              where: { action_subject: { action, subject } },
              update: {},
              create: { action, subject },
            })
          ).id;
        const base: [string, string][] = [
          ['read', 'SuspensionEntry'],
          ['edit', 'SuspensionEntry'],
          ['read', 'Incident'],
          ['read', 'Case'],
        ];
        const people: Record<string, [string, string][]> = {
          adjuster: [...base, ['adjustLimitation', 'SuspensionEntry']],
          officerOnly: base,
          otherRegister: [
            ...base,
            ['adjustLimitation', 'DiscontinuationEntry'],
          ],
        };
        for (const [who, grants] of Object.entries(people)) {
          const role = await db.role.create({
            data: { name: `${tag}-${who}` },
          });
          for (const [action, subject] of grants)
            await db.rolePermission.create({
              data: {
                roleId: role.id,
                permissionId: await grant(action, subject),
              },
            });
          person[who] = (
            await db.user.create({
              data: {
                username: `${tag}-${who}`,
                passwordHash: 'x',
                roleId: role.id,
                isActive: true,
              },
            })
          ).id;
          await db.userTeam.create({
            data: { userId: person[who], teamId: id.team },
          });
        }

        const prisma = db as unknown as PrismaService;
        const module = await Test.createTestingModule({
          controllers: [StayRegisterController],
          providers: [
            StayEntryCommandService,
            StayEntryQueryService,
            StayLimitationService,
            StayLifecycleService,
            AuditService,
            { provide: PrismaService, useValue: prisma },
            // The bell of the entry is not what this door is about: a stub that answers, not the mocker's empty object.
            {
              provide: StayAlertDispatchService,
              useValue: { runAfterCommand: () => Promise.resolve() },
            },
            {
              provide: FeatureFlagsService,
              useValue: { isEnabled: () => Promise.resolve(true) },
            },
            {
              provide: UnitScopeService,
              useValue: new UnitScopeService(
                prisma,
                new TeamsService(
                  prisma,
                  undefined as never,
                  undefined as never,
                ),
              ),
            },
            { provide: APP_INTERCEPTOR, useClass: DataScopeInterceptor },
          ],
        })
          // The controller's other services (the reviews) are not what this door is about.
          .useMocker(() => ({}))
          .overrideGuard(JwtAuthGuard)
          .useValue({
            canActivate: async (context: {
              switchToHttp(): {
                getRequest(): {
                  headers: Record<string, string>;
                  user?: unknown;
                };
              };
            }) => {
              const req = context.switchToHttp().getRequest();
              const user = await db.user.findUniqueOrThrow({
                where: { id: req.headers['x-user'] },
                include: { role: true },
              });
              req.user = {
                id: user.id,
                role: user.role.name,
                roleId: user.roleId,
                canDispatch: false,
              };
              return true;
            },
          })
          .compile();
        app = module.createNestApplication();
        app.useGlobalPipes(
          new ValidationPipe({
            whitelist: true,
            forbidNonWhitelisted: true,
            transform: true,
          }),
        );
        dangKyBoLocLoi(app);
        await app.init();
      });

      afterAll(async () => {
        await app?.close();
      });

      it('without the right, or with it on the other register only, the three commands are refused (403) and write nothing', async () => {
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
          ngayXayRa: day('1970-03-08'),
        });
        const { entry } = await suspend(incidentId);
        const body = {
          expectedUpdatedAt: entry.updatedAt.toISOString(),
          endsOn: '1990-03-08',
          reason: REASON,
        };
        for (const who of ['officerOnly', 'otherRegister']) {
          await as(who).post(route(entry.id, 'manual')).send(body).expect(403);
          await as(who)
            .post(route(entry.id, 'not-applicable'))
            .send({ expectedUpdatedAt: body.expectedUpdatedAt, reason: REASON })
            .expect(403);
          await as(who)
            .post(route(entry.id, 'recompute'))
            .send({ expectedUpdatedAt: body.expectedUpdatedAt })
            .expect(403);
        }
        expect((await entryOf(entry.id)).updatedAt).toEqual(entry.updatedAt);
        expect(await limitationRows(entry.id)).toEqual([]);
        expect(await bothEnds(entry.id)).toEqual({
          entry: plusYears('1970-03-08', years.NGHIEM_TRONG),
          record: plusYears('1970-03-08', years.NGHIEM_TRONG),
        });
      });

      it('with the right: the reason is asked (400 naming it), then the three commands answer the entry as saved', async () => {
        const incidentId = await makeIncident({
          capDoToiPham: CapDoToiPham.NGHIEM_TRONG,
          ngayXayRa: day('1970-03-08'),
        });
        const { entry } = await suspend(incidentId);
        const stamp = async () =>
          (await entryOf(entry.id)).updatedAt.toISOString();

        const missing = await as('adjuster')
          .post(route(entry.id, 'manual'))
          .send({ expectedUpdatedAt: await stamp(), endsOn: '1990-03-08' })
          .expect(400);
        expect(missing.body).toMatchObject({
          error: {
            code: 'STAY_REQUIRED_FIELD_MISSING',
            details: [{ field: 'reason' }],
          },
        });
        // A date that is not a calendar day never reaches the service.
        await as('adjuster')
          .post(route(entry.id, 'manual'))
          .send({
            expectedUpdatedAt: await stamp(),
            endsOn: '1990-02-30',
            reason: REASON,
          })
          .expect(400);

        const manual = await as('adjuster')
          .post(route(entry.id, 'manual'))
          .send({
            expectedUpdatedAt: await stamp(),
            endsOn: '1990-03-08',
            reason: REASON,
          })
          .expect(200);
        expect(manual.body).toMatchObject({
          id: entry.id,
          limitationMode: 'MANUAL',
        });
        await as('adjuster')
          .post(route(entry.id, 'not-applicable'))
          .send({ expectedUpdatedAt: await stamp(), reason: REASON })
          .expect(200);
        expect((await entryOf(entry.id)).limitationMode).toBe('NOT_APPLICABLE');
        const recomputed = await as('adjuster')
          .post(route(entry.id, 'recompute'))
          .send({ expectedUpdatedAt: await stamp() })
          .expect(200);
        expect(recomputed.body).toMatchObject({
          limitationMode: 'BY_OCCURRENCE',
          limitationAdjustReason: null,
        });
        expect(
          (await limitationRows(entry.id)).every(
            (r) => r.by === person.adjuster,
          ),
        ).toBe(true);
      });
    });
  },
);
