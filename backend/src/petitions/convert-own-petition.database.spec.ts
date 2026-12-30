import type { INestApplication } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import request from 'supertest';
import type { App } from 'supertest/types';
import { CaseChildAccessService } from '../case-child-access/case-child-access.service';
import { CaseSourceCreationService } from '../case-child-access/case-source-creation.service';
import { CasesController } from '../cases/cases.controller';
import { CasesJourneyService } from '../cases/cases-journey.service';
import { CasesService } from '../cases/cases.service';
import { CaseEvidenceGovernanceService } from '../cases/evidence-governance/evidence-governance.service';
import { CaseFieldSchemaService } from '../cases/governance/case-field-schema.service';
import { CaseGovernanceService } from '../cases/governance/case-governance.service';
import { DeadlineRulesService } from '../deadline-rules/deadline-rules.service';
import { DocumentNumbersService } from '../document-numbers/document-numbers.service';
import { DynamicExportService } from '../document-templates/dynamic-export.service';
import { IncidentsController } from '../incidents/incidents.controller';
import { IncidentsJourneyService } from '../incidents/incidents-journey.service';
import { IncidentsService } from '../incidents/incidents.service';
import { SettingsService } from '../settings/settings.service';
import { PetitionsController } from './petitions.controller';
import { PetitionsJourneyService } from './petitions-journey.service';
import { PetitionsService } from './petitions.service';
import {
  PetitionUnitsFixture,
  type Who,
} from './testing/petition-units.fixture';

/**
 * AC-07, AC-08 over HTTP: a processing unit (the real template) turns ITS OWN petition into a case or an incident,
 * whoever the petition is assigned to, and keeps working on what came out of it; never a petition only given to it.
 * REAL PostgreSQL, permissions by team enforced, the real case governance.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

run('a unit converts its own petition, on PostgreSQL', () => {
  jest.setTimeout(120_000);
  const f = new PetitionUnitsFixture();
  let app: INestApplication<App>;

  beforeAll(async () => {
    await f.open(url!);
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
      [PetitionsController, CasesController, IncidentsController],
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
        ...[
          PetitionsJourneyService,
          CasesJourneyService,
          IncidentsJourneyService,
          DynamicExportService,
        ].map((provide) => ({ provide, useValue: {} })),
      ],
    );
  });
  afterAll(() => f.close());

  const send = (
    who: Who,
    method: 'get' | 'put' | 'post',
    path: string,
    body?: object,
  ) => request(app.getHttpServer())[method](path).set('x-user', who).send(body);
  const caseBody = async (id: string) => ({
    caseName: `${f.tag} case`,
    crime: 'x',
    jurisdiction: 'PC02',
    expectedUpdatedAt: (await f.row(id)).updatedAt.toISOString(),
  });
  const incidentBody = { incidentName: `${f.tag} incident`, incidentType: 'x' };
  /** A petition entered for t7. */
  const own = (assignedTeamId: string | null, more: object = {}) =>
    f.petition({
      enteredById: f.user.t7b,
      createdTeamId: f.team.t7,
      assignedTeamId,
      ...more,
    });
  const idIn = (body: unknown, kind: 'case' | 'incident') =>
    (body as { data: Record<string, { id: string }> }).data[kind].id;

  it.each(['no unit', 'another unit', 'its own unit'] as const)(
    'its own petition, assigned to %s: the case and the incident are the unit’s to open and edit',
    async (assigned) => {
      const team = {
        'no unit': null,
        'another unit': f.team.t8,
        'its own unit': f.team.t7,
      }[assigned];
      const forCase = await own(team);
      const body = await caseBody(forCase);
      const made = await send(
        't7',
        'post',
        `/petitions/${forCase}/convert-case`,
        body,
      );
      expect([made.status, made.body]).toEqual([201, made.body]);
      const caseId = idIn(made.body, 'case');
      expect(
        await f.db.case.findUniqueOrThrow({ where: { id: caseId } }),
      ).toMatchObject({ assignedTeamId: f.team.t7, investigatorId: null });
      expect((await send('t7', 'get', `/cases/${caseId}`)).status).toBe(200);
      expect(
        (await send('t7', 'put', `/cases/${caseId}`, { crime: 'edited' }))
          .status,
      ).toBe(200);
      // The same request again answers the same case.
      const again = await send(
        't7',
        'post',
        `/petitions/${forCase}/convert-case`,
        body,
      );
      expect([again.status, idIn(again.body, 'case')]).toEqual([201, caseId]);
      expect(
        await f.db.case.count({ where: { linkedPetitionId: forCase } }),
      ).toBe(1);

      const forIncident = await own(team);
      const incident = await send(
        't7',
        'post',
        `/petitions/${forIncident}/convert-incident`,
        incidentBody,
      );
      expect(incident.status).toBe(201);
      const incidentId = idIn(incident.body, 'incident');
      expect((await send('t7', 'get', `/incidents/${incidentId}`)).status).toBe(
        200,
      );
      expect(
        (
          await send('t7', 'put', `/incidents/${incidentId}`, {
            description: 'edited',
          })
        ).status,
      ).toBe(200);
      expect((await send('t8', 'get', `/incidents/${incidentId}`)).status).toBe(
        403,
      );
    },
  );

  it('AC-07: a petition only given to the unit is not converted by it', async () => {
    const given = await f.petition({
      processingTeamId: f.team.t7,
      assignedTeamId: f.team.t7,
    });
    expect(
      (
        await send(
          't7',
          'post',
          `/petitions/${given}/convert-case`,
          await caseBody(given),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await send(
          't7',
          'post',
          `/petitions/${given}/convert-incident`,
          incidentBody,
        )
      ).status,
    ).toBe(403);
    expect(await f.row(given)).toMatchObject({
      linkedCaseId: null,
      linkedIncidentId: null,
    });
  });

  it('whoever could convert before gets what they got before', async () => {
    // An administrator: the team of the petition, or none; the incident of nobody.
    for (const team of [f.team.t8, null]) {
      const id = await own(team);
      const made = await send(
        'admin',
        'post',
        `/petitions/${id}/convert-case`,
        await caseBody(id),
      );
      expect(made.status).toBe(201);
      expect(
        (
          await f.db.case.findUniqueOrThrow({
            where: { id: idIn(made.body, 'case') },
          })
        ).assignedTeamId,
      ).toBe(team);
    }
    // Đội 1 (the whole tree, unassigned records included): as before too.
    for (const team of [f.team.d1, null]) {
      const id = await f.petition({ assignedTeamId: team });
      const made = await send(
        'desk',
        'post',
        `/petitions/${id}/convert-case`,
        await caseBody(id),
      );
      expect(made.status).toBe(201);
      expect(
        (
          await f.db.case.findUniqueOrThrow({
            where: { id: idIn(made.body, 'case') },
          })
        ).assignedTeamId,
      ).toBe(team);
    }
    for (const who of ['admin', 'desk'] as const) {
      const id = await f.petition();
      const made = await send(
        who,
        'post',
        `/petitions/${id}/convert-incident`,
        incidentBody,
      );
      expect(made.status).toBe(201);
      expect(
        (
          await f.db.incident.findUniqueOrThrow({
            where: { id: idIn(made.body, 'incident') },
          })
        ).assignedTeamId,
      ).toBeNull();
    }
  });
});
