import type { INestApplication } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import request from 'supertest';
import type { App } from 'supertest/types';
import { CaseChildAccessService } from '../../case-child-access/case-child-access.service';
import { CaseSourceCreationService } from '../../case-child-access/case-source-creation.service';
import { CasesController } from '../../cases/cases.controller';
import { CasesJourneyService } from '../../cases/cases-journey.service';
import { CasesService } from '../../cases/cases.service';
import { CaseEvidenceGovernanceService } from '../../cases/evidence-governance/evidence-governance.service';
import { CaseFieldSchemaService } from '../../cases/governance/case-field-schema.service';
import { CaseGovernanceService } from '../../cases/governance/case-governance.service';
import { DeadlineRulesService } from '../../deadline-rules/deadline-rules.service';
import { DocumentNumbersService } from '../../document-numbers/document-numbers.service';
import { DynamicExportService } from '../../document-templates/dynamic-export.service';
import { IncidentsController } from '../../incidents/incidents.controller';
import { IncidentsJourneyService } from '../../incidents/incidents-journey.service';
import { IncidentsService } from '../../incidents/incidents.service';
import { SettingsService } from '../../settings/settings.service';
import { ConversionUndoController } from './conversion-undo.controller';
import { ConversionUndoService } from './conversion-undo.service';
import { PetitionsController } from '../petitions.controller';
import { PetitionsJourneyService } from '../petitions-journey.service';
import { PetitionsService } from '../petitions.service';
import {
  PetitionUnitsFixture,
  type Who,
} from '../testing/petition-units.fixture';

/**
 * BH-63 over HTTP: a petition turned into a case or an incident by mistake is put back, by the person who did it while
 * the record is new and untouched, by an administrator at any time. REAL PostgreSQL, permissions by team enforced.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

run('taking a conversion back, on PostgreSQL', () => {
  jest.setTimeout(120_000);
  const f = new PetitionUnitsFixture();
  let app: INestApplication<App>;

  beforeAll(async () => {
    // As production runs: on a database in UTC the conversion of a petition with files hid a wrong comparison of times.
    const inVietnam = new URL(url!);
    inVietnam.searchParams.set('options', '-c TimeZone=Asia/Ho_Chi_Minh');
    await f.open(inVietnam.toString());
    expect(await f.db.$queryRaw`SHOW timezone`).toEqual([
      { TimeZone: 'Asia/Ho_Chi_Minh' },
    ]);
    const db = f.db as never;
    const documentType = `CASE_SPEC_${f.tag}`;
    await f.db.documentNumberTemplate.create({
      data: {
        name: `${f.tag} codes`,
        documentType,
        createdById: f.user.admin,
        segments: [{ type: 'LITERAL', value: f.tag }, { type: 'COUNTER' }],
        counterConfig: {
          resetPeriod: 'NEVER',
          minValue: 1,
          maxValue: 999999,
          padding: 6,
        },
      },
    });
    const numbers = new DocumentNumbersService(db);
    // The real generator, on this suite's template: the counter of 'CASE' is everybody's.
    const ownNumbers = {
      commitWithTx: (
        _type: string,
        context: { userId: string },
        tx: Prisma.TransactionClient,
      ) => numbers.commitWithTx(documentType, context, tx),
    } as never;
    const governance = new CaseGovernanceService(db);
    const fields = new CaseFieldSchemaService(db, governance);
    const creation = new CaseSourceCreationService(db, governance, fields);
    const boundary = new CaseChildAccessService(db, governance);
    const settings = new SettingsService(db, f.audit);
    const rules = new DeadlineRulesService(db, f.audit, {} as never);
    const events = { emit: () => false } as never;
    const petitions = new PetitionsService(
      db,
      f.audit,
      settings,
      rules,
      ownNumbers,
      events,
      creation,
      boundary,
      new CaseEvidenceGovernanceService(db, governance, fields),
    );
    app = await f.http(
      [
        PetitionsController,
        ConversionUndoController,
        CasesController,
        IncidentsController,
      ],
      [
        { provide: PetitionsService, useValue: petitions },
        {
          provide: CasesService,
          useValue: new CasesService(
            db,
            f.audit,
            settings,
            ownNumbers,
            events,
            creation,
          ),
        },
        {
          provide: IncidentsService,
          useValue: new IncidentsService(
            db,
            f.audit,
            settings,
            rules,
            ownNumbers,
            events,
            creation,
            boundary,
          ),
        },
        { provide: CaseChildAccessService, useValue: boundary },
        {
          provide: ConversionUndoService,
          useValue: new ConversionUndoService(
            db,
            f.audit,
            settings,
            governance,
          ),
        },
        ...[
          PetitionsJourneyService,
          CasesJourneyService,
          IncidentsJourneyService,
          DynamicExportService,
        ].map((provide) => ({ provide, useValue: {} })),
      ],
    );
  });
  afterAll(async () => {
    await f.close();
  });

  const send = (
    who: Who,
    method: 'get' | 'put' | 'post' | 'delete',
    path: string,
    body?: object,
  ) => request(app.getHttpServer())[method](path).set('x-user', who).send(body);
  const reason = 'Chuyển nhầm đơn, cần làm lại';
  const undoPath = (id: string) => `/petitions/${id}/undo-conversion`;
  const undo = (who: Who, id: string) =>
    send(who, 'post', undoPath(id), { reason });
  const messageOf = (body: unknown) => JSON.stringify(body);

  type Kind = 'case' | 'incident';
  let count = 0;
  const own = (more: object = {}) =>
    f.petition({
      senderName: `${f.tag} sender ${++count}`,
      enteredById: f.user.t7,
      createdTeamId: f.team.t7,
      assignedTeamId: f.team.t7,
      status: 'DANG_XU_LY',
      ...more,
    });
  const convert = async (who: Who, id: string, kind: Kind) => {
    const made = await send(
      who,
      'post',
      `/petitions/${id}/convert-${kind}`,
      kind === 'case'
        ? {
            caseName: `${f.tag} case ${count}`,
            crime: 'x',
            jurisdiction: 'PC02',
            expectedUpdatedAt: (await f.row(id)).updatedAt.toISOString(),
          }
        : { incidentName: `${f.tag} incident ${count}`, incidentType: 'x' },
    );
    expect([made.status, made.body]).toEqual([201, made.body]);
    return (made.body as { data: Record<string, { id: string }> }).data[kind]
      .id;
  };
  const recordOf = (kind: Kind, id: string) =>
    kind === 'case'
      ? f.db.case.findUniqueOrThrow({ where: { id } })
      : f.db.incident.findUniqueOrThrow({ where: { id } });
  const age = (kind: Kind, id: string, hours: number) => {
    const data = { createdAt: new Date(Date.now() - hours * 3_600_000) };
    return kind === 'case'
      ? f.db.case.update({ where: { id }, data })
      : f.db.incident.update({ where: { id }, data });
  };
  const file = (link: object) =>
    f.db.document.create({
      data: {
        title: `${f.tag} file`,
        fileName: 'a.pdf',
        originalName: 'a.pdf',
        mimeType: 'application/pdf',
        size: 1,
        filePath: `${f.tag}/a.pdf`,
        uploadedById: f.user.t7,
        ...link,
      } as never,
    });

  describe.each(['incident', 'case'] as const)('into a %s', (kind) => {
    const link = kind === 'case' ? 'linkedCaseId' : 'linkedIncidentId';
    const parent = kind === 'case' ? 'caseId' : 'incidentId';

    it('BH-63: whoever converted by mistake puts everything back, and converts again', async () => {
      const closed = new Date('2026-02-03T00:00:00Z');
      const id = await own({
        status: 'DA_GIAI_QUYET',
        ngayGiaiQuyet: closed,
      });
      const document = await file({ petitionId: id });
      const recordId = await convert('t7', id, kind);

      const asked = await send('t7', 'get', undoPath(id));
      expect(asked.body).toMatchObject({
        data: {
          kind: kind.toUpperCase(),
          recordId,
          allowed: true,
          reasons: [],
          files: 1,
        },
      });
      const undone = await undo('t7', id);
      expect([undone.status, undone.body]).toEqual([200, undone.body]);

      expect(await f.row(id)).toMatchObject({
        linkedCaseId: null,
        linkedIncidentId: null,
        status: 'DA_GIAI_QUYET',
        ngayGiaiQuyet: closed,
      });
      expect((await recordOf(kind, recordId)).deletedAt).not.toBeNull();
      expect(
        await f.db.document.findUniqueOrThrow({ where: { id: document.id } }),
      ).toMatchObject({ petitionId: id, [parent]: null, deletedAt: null });
      expect(await f.auditOf(id, 'PETITION_CONVERSION_UNDONE')).toHaveLength(1);
      expect(
        await f.auditOf(recordId, `${kind.toUpperCase()}_DELETED`),
      ).toHaveLength(1);

      const again = await convert('t7', id, kind);
      expect(again).not.toBe(recordId);
      expect((await f.row(id))[link]).toBe(again);
    });

    it('the record taken back keeps no claim on the petition, should an administrator restore it', async () => {
      const id = await own();
      const recordId = await convert('t7', id, kind);
      expect((await undo('t7', id)).status).toBe(200);
      const record = await recordOf(kind, recordId);
      if ('caseProvenance' in record)
        // What the constraint case_provenance_fk_consistency asks of a case without a source.
        expect(record).toMatchObject({
          caseProvenance: 'OTHER_LEGAL_SOURCE',
          linkedPetitionId: null,
          linkedIncidentId: null,
        });
      else expect(record.sourcePetitionId).toBeNull();
    });

    it('somebody else of the unit is refused, an administrator is not', async () => {
      const id = await own();
      const recordId = await convert('t7', id, kind);
      const asked = await send('t7b', 'get', undoPath(id));
      expect(asked.body).toMatchObject({ data: { allowed: false } });
      const refused = await undo('t7b', id);
      expect(refused.status).toBe(403);
      expect(messageOf(refused.body)).toContain('người đã chuyển');
      expect((await recordOf(kind, recordId)).deletedAt).toBeNull();
      expect((await undo('admin', id)).status).toBe(200);
    });

    it('a unit that may not edit the petition is refused', async () => {
      const id = await own();
      await convert('t7', id, kind);
      expect((await undo('t8', id)).status).toBe(403);
      expect((await send('t8', 'get', undoPath(id))).status).toBe(403);
    });

    it('too late for the person, not for an administrator', async () => {
      const id = await own();
      const recordId = await convert('t7', id, kind);
      await age(kind, recordId, 73);
      const refused = await undo('t7', id);
      expect(refused.status).toBe(400);
      expect(messageOf(refused.body)).toContain('72 giờ');
      expect((await undo('admin', id)).status).toBe(200);
    });

    it('work done on the record is never thrown away', async () => {
      const withFile = await own();
      const first = await convert('t7', withFile, kind);
      await file({ [parent]: first });
      const refused = await undo('t7', withFile);
      expect(refused.status).toBe(400);
      expect(messageOf(refused.body)).toContain('1 tệp');

      const moved = await own();
      const second = await convert('t7', moved, kind);
      const data = { status: 'DANG_XAC_MINH' as const };
      if (kind === 'case')
        await f.db.case.update({ where: { id: second }, data });
      else await f.db.incident.update({ where: { id: second }, data });
      const late = await undo('admin', moved);
      expect(late.status).toBe(400);
      expect(messageOf(late.body)).toContain('Tiếp nhận');
      expect((await f.row(moved))[link]).toBe(second);
      expect((await recordOf(kind, second)).deletedAt).toBeNull();
    });

    it('a report on a step of its flow is work; the steps alone are not', async () => {
      const id = await own();
      const recordId = await convert('t7', id, kind);
      const recordKind = kind === 'case' ? 'CASE' : 'INCIDENT';
      const by = { createdById: f.user.desk };
      const flow = await f.db.procFlow.create({
        data: {
          recordKind,
          name: `${f.tag} flow ${kind}`,
          updatedById: f.user.desk,
          ...by,
        },
      });
      const version = await f.db.procFlowVersion.create({
        data: { flowId: flow.id, versionNo: 1, status: 'PUBLISHED', ...by },
      });
      const step = await f.db.procFlowStep.create({
        data: {
          versionId: version.id,
          stepKey: 'a',
          order: 1,
          name: 'A',
          durationValue: 3,
          durationUnit: 'DAY',
          anchor: 'RECEIVED',
          redDays: 1,
          yellowDays: 1,
          greenDays: 1,
        },
      });
      const applied = await f.db.procRecordFlow.create({
        data: {
          recordKind,
          recordId,
          flowId: flow.id,
          versionId: version.id,
          match: 'DEFAULT',
          steps: {
            create: {
              recordKind,
              recordId,
              stepId: step.id,
              stepKey: 'a',
              order: 1,
              status: 'OPEN',
            },
          },
        },
        include: { steps: true },
      });
      try {
        const allowed = async () =>
          (
            (await send('t7', 'get', undoPath(id))).body as {
              data: { allowed: boolean };
            }
          ).data.allowed;
        expect(await allowed()).toBe(true);
        await f.db.procStepReport.create({
          data: {
            recordStepId: applied.steps[0].id,
            recordKind,
            recordId,
            kind: 'PROGRESS',
            doneWork: 'x',
            authorId: f.user.t7,
          },
        });
        expect(await allowed()).toBe(false);
        const refused = await undo('t7', id);
        expect(refused.status).toBe(400);
        expect(messageOf(refused.body)).toContain('1 bước xử lý');
      } finally {
        await f.db.procStepReport.deleteMany({ where: { recordId } });
        await f.db.procRecordStep.deleteMany({ where: { recordId } });
        await f.db.procRecordFlow.deleteMany({ where: { recordId } });
        await f.db.procFlowStep.deleteMany({
          where: { versionId: version.id },
        });
        await f.db.procFlowVersion.deleteMany({ where: { flowId: flow.id } });
        await f.db.procFlow.deleteMany({ where: { id: flow.id } });
      }
    });

    it('a petition converted while the undo waits for it is not undone on rows it never locked', async () => {
      const id = await own();
      const made = await own();
      const recordId = await convert('t7', made, kind);
      await f.db.petition.update({
        where: { id: made },
        data: { [link]: null },
      });
      const source =
        kind === 'case' ? { linkedPetitionId: id } : { sourcePetitionId: id };
      if (kind === 'case')
        await f.db.case.update({ where: { id: recordId }, data: source });
      else
        await f.db.incident.update({ where: { id: recordId }, data: source });
      let waiting!: Promise<{ status: number }>;
      await f.db.$transaction(async (tx) => {
        await tx.petition.update({
          where: { id },
          data: { [link]: recordId, status: 'DA_CHUYEN_VU_VIEC' },
        });
        waiting = undo('t7', id).then((answer) => answer);
        await new Promise((resolve) => setTimeout(resolve, 500));
      });
      expect((await waiting).status).toBe(409);
      expect((await recordOf(kind, recordId)).deletedAt).toBeNull();
      expect((await f.row(id))[link]).toBe(recordId);
    });

    it('a petition whose record was deleted is set free by whoever edits it', async () => {
      const id = await own();
      const recordId = await convert('t7', id, kind);
      const data = { deletedAt: new Date() };
      if (kind === 'case')
        await f.db.case.update({ where: { id: recordId }, data });
      else await f.db.incident.update({ where: { id: recordId }, data });
      const document = await file({ petitionId: id, [parent]: recordId });
      expect((await undo('t7b', id)).status).toBe(200);
      expect(await f.row(id)).toMatchObject({
        [link]: null,
        status: 'DANG_XU_LY',
      });
      // Restored later, it must not claim the petition or its files.
      const record = await recordOf(kind, recordId);
      expect(
        'caseProvenance' in record
          ? record.linkedPetitionId
          : record.sourcePetitionId,
      ).toBeNull();
      expect(record.deletedAt).toEqual(data.deletedAt);
      expect(
        (await f.db.document.findUniqueOrThrow({ where: { id: document.id } }))[
          parent
        ],
      ).toBeNull();
    });

    it('a status given to the petition since is kept', async () => {
      const id = await own();
      await convert('t7', id, kind);
      await f.db.petition.update({
        where: { id },
        data: { status: 'DA_TRA_DON' },
      });
      expect((await undo('t7', id)).status).toBe(200);
      expect((await f.row(id)).status).toBe('DA_TRA_DON');
    });

    it('converted before the previous status was kept: the petition is being processed again', async () => {
      const id = await own({ status: 'MOI_TIEP_NHAN' });
      await convert('t7', id, kind);
      await f.db
        .$executeRaw`UPDATE audit_logs SET metadata = metadata - 'previousStatus' - 'previousNgayGiaiQuyet' WHERE "subjectId" = ${id}`;
      expect((await undo('t7', id)).status).toBe(200);
      expect(await f.row(id)).toMatchObject({
        status: 'DANG_XU_LY',
        ngayGiaiQuyet: null,
      });
    });

    it('pressed twice at once: one takes it back, the other is refused', async () => {
      const id = await own();
      await convert('t7', id, kind);
      const answers = await Promise.all([undo('t7', id), undo('t7', id)]);
      const statuses = answers.map((answer) => answer.status).sort();
      expect(statuses[0]).toBe(200);
      expect([400, 409]).toContain(statuses[1]);
      expect(await f.auditOf(id, 'PETITION_CONVERSION_UNDONE')).toHaveLength(1);
    });
  });

  it('a petition that was not converted has nothing to take back', async () => {
    const id = await own();
    expect((await undo('t7', id)).status).toBe(400);
    expect((await send('t7', 'get', undoPath(id))).status).toBe(400);
  });

  it('a record only linked to the petition, not made from it, is left alone', async () => {
    const id = await own();
    const other = await own();
    const recordId = await convert('t7', other, 'incident');
    await f.db.petition.update({
      where: { id },
      data: { linkedIncidentId: recordId },
    });
    const refused = await undo('admin', id);
    expect(refused.status).toBe(400);
    expect(messageOf(refused.body)).toContain('không phải');
    expect((await recordOf('incident', recordId)).deletedAt).toBeNull();
  });

  it('a reason is asked for', async () => {
    const id = await own();
    await convert('t7', id, 'incident');
    expect(
      (await send('t7', 'post', undoPath(id), { reason: '  ' })).status,
    ).toBe(400);
  });

  it('deleting the incident says where a wrong conversion is taken back', async () => {
    const id = await own();
    const incidentId = await convert('admin', id, 'incident');
    const incident = new IncidentsService(
      f.db as never,
      f.audit,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    await expect(
      incident.delete(incidentId, reason, f.user.admin, 'ADMIN'),
    ).rejects.toThrow('Hoàn tác chuyển đổi');
  });
});
