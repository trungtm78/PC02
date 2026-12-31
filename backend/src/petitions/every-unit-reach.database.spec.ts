import type { INestApplication } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import request from 'supertest';
import type { App } from 'supertest/types';
import { CaseChildAccessService } from '../case-child-access/case-child-access.service';
import { DynamicExportService } from '../document-templates/dynamic-export.service';
import { PetitionsJourneyService } from './petitions-journey.service';
import { PetitionsController } from './petitions.controller';
import { PetitionsService } from './petitions.service';
import {
  PetitionUnitsFixture,
  type Who,
} from './testing/petition-units.fixture';

/**
 * Reach ALL on petitions, given by a template to a person who is not an administrator (Đội 1, the advisory unit): every
 * petition a unit holds is seen and edited; one no unit holds (BR-04; the root team "PC02" is no unit) stays with
 * administrators, its author and the unit it was entered for.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

run('reach ALL over petitions, on PostgreSQL', () => {
  jest.setTimeout(120_000);
  const f = new PetitionUnitsFixture();
  let app: INestApplication<App>;
  const id: Record<string, string> = {};

  beforeAll(async () => {
    await f.open(url!);
    const permissions = await f.db.permission.findMany({
      where: {
        subject: { in: ['Petition', 'Case', 'Incident'] },
        action: { in: ['read', 'edit', 'reportResult', 'delete'] },
      },
      select: { id: true, action: true, subject: true },
    });
    const template = await f.db.permissionTemplate.create({
      data: {
        code: `${f.tag}-advisory`,
        name: `${f.tag} advisory`,
        entries: {
          create: permissions.map((p) => ({
            permissionId: p.id,
            reach: 'ALL' as const,
          })),
        },
      },
    });
    // The unit whose template only read its own petitions becomes the advisory unit.
    await f.db.teamPermissionConfig.update({
      where: { teamId: f.team.v },
      data: { memberTemplateId: template.id },
    });
    await f.refresh();

    const theirs = { enteredById: f.user.t7, createdTeamId: f.team.t7 };
    id.assigned = await f.petition({ ...theirs, assignedTeamId: f.team.t7 });
    id.processed = await f.petition({
      ...theirs,
      assignedTeamId: null,
      processingTeamId: f.team.t8,
    });
    id.free = await f.petition({ ...theirs, assignedTeamId: null });
    id.root = await f.petition({ ...theirs, assignedTeamId: f.team.root });
    id.own = await f.petition({
      enteredById: f.user.viewer,
      createdTeamId: null,
      assignedTeamId: null,
    });
    id.ofUnit = await f.petition({
      enteredById: f.user.t7,
      createdTeamId: f.team.v,
      assignedTeamId: null,
    });
    app = await f.http(
      [PetitionsController],
      [
        { provide: PetitionsService, useValue: f.petitions },
        {
          provide: CaseChildAccessService,
          useValue: {
            redactCaseLinks: (result: unknown) => Promise.resolve(result),
          },
        },
        { provide: PetitionsJourneyService, useValue: {} },
        { provide: DynamicExportService, useValue: {} },
      ],
    );
  });
  afterAll(() => f.close());

  const HELD = ['assigned', 'processed', 'own', 'ofUnit'];
  const EVERY = [...HELD, 'free', 'root'];
  const http = () => request(app.getHttpServer());

  it.each([
    ['viewer', HELD],
    ['admin', EVERY],
  ] as [Who, string[]][])(
    '%s: list, cards, export and record agree',
    async (who, reached) => {
      const scope = await f.scopeOf(who);
      const found = {
        fromDate: '1990-01-01',
        toDate: '2100-12-31',
        search: f.tag,
      };
      const query = { ...found, limit: 100 } as never;
      const list = await f.petitions.getList(query, scope);
      expect(list.data.map((p: { id: string }) => p.id).sort()).toEqual(
        reached.map((key) => id[key]).sort(),
      );
      expect(list.total).toBe(reached.length);
      expect((await f.petitions.getStats(query, scope)).total).toBe(
        reached.length,
      );
      const file = await http()
        .get('/petitions/export/danh-sach')
        .query(found)
        .set('x-user', who)
        .buffer(true)
        .parse((res, done) => {
          const parts: Buffer[] = [];
          res.on('data', (part: Buffer) => parts.push(part));
          res.on('end', () => done(null, Buffer.concat(parts)));
        });
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(file.body as never);
      const cells = JSON.stringify(book.worksheets[0].getSheetValues());
      for (const key of EVERY)
        expect([
          key,
          cells.includes(`"${(await f.row(id[key])).stt}"`),
        ]).toEqual([key, reached.includes(key)]);
      for (const key of EVERY) {
        const { status } = await http()
          .get(`/petitions/${id[key]}`)
          .set('x-user', who);
        expect([key, status]).toEqual([key, reached.includes(key) ? 200 : 403]);
      }
    },
  );

  it('edits a petition another unit holds, and not one no unit holds', async () => {
    for (const [key, status] of [
      ['assigned', 200],
      ['processed', 200],
      ['free', 403],
      ['root', 403],
    ] as const) {
      const row = await f.row(id[key]);
      const answer = await http()
        .put(`/petitions/${id[key]}`)
        .set('x-user', 'viewer')
        .send({
          summary: `${f.tag} edited`,
          expectedUpdatedAt: row.updatedAt.toISOString(),
        });
      expect([
        key,
        answer.status,
        answer.status === status ? '' : answer.text,
      ]).toEqual([key, status, '']);
      expect((await f.row(id[key])).summary === `${f.tag} edited`).toBe(
        status === 200,
      );
    }
  });
});
