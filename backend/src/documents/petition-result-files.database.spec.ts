import type { INestApplication } from '@nestjs/common';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import type { App } from 'supertest/types';
import { CaseEvidenceGovernanceService } from '../cases/evidence-governance/evidence-governance.service';
import { CaseFieldSchemaService } from '../cases/governance/case-field-schema.service';
import { CaseGovernanceService } from '../cases/governance/case-governance.service';
import {
  PetitionUnitsFixture,
  type Who,
} from '../petitions/testing/petition-units.fixture';
import { DocumentsController } from './documents.controller';
import { DocumentsService } from './documents.service';
import { RESULT_FILE_TYPE } from './petition-result-files';

/** The upload route writes where multer is told to; here into a directory of the suite's own. */
let root = '';
jest.mock('./document-immutable-storage', () => {
  const { diskStorage } = jest.requireActual<typeof import('multer')>('multer');
  const { randomUUID } = jest.requireActual<typeof import('crypto')>('crypto');
  return {
    immutableDocumentStorage: () =>
      diskStorage({
        destination: (_req, _file, cb) => cb(null, root),
        filename: (_req, _file, cb) => cb(null, `${randomUUID()}.txt`),
      }),
  };
});

/**
 * SPEC BR-13, AC-21 over HTTP with the real permission guard: the people of t7 hold NO permission over documents, only
 * the right to report on the petitions of their unit. REAL PostgreSQL, permissions by team enforced.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

run('files that come with a processing result, on PostgreSQL', () => {
  jest.setTimeout(120_000);
  const f = new PetitionUnitsFixture();
  let app: INestApplication<App>;
  let documents: DocumentsService;
  let petitionId = '';

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'pc02-result-files-'));
    await f.open(url!);
    const prisma = f.db as never;
    const governance = new CaseGovernanceService(prisma);
    documents = new DocumentsService(
      prisma,
      f.audit,
      { isValid: () => Promise.resolve(true) } as never,
      governance,
      new CaseEvidenceGovernanceService(
        prisma,
        governance,
        new CaseFieldSchemaService(prisma, governance),
      ),
    );
    Object.defineProperty(documents, 'uploadDir', { value: root });
    app = await f.http(
      [DocumentsController],
      [{ provide: DocumentsService, useValue: documents }],
    );
  });
  beforeEach(async () => {
    petitionId = await f.petition({ processingTeamId: f.team.t7 });
  });
  afterAll(async () => {
    await f.close();
    if (root.startsWith(join(tmpdir(), 'pc02-result-files-')))
      await rm(root, { recursive: true, force: true });
  });

  const upload = (
    who: Who,
    fields: Record<string, string> = {},
    name = 'minutes.txt',
  ) => {
    const all: Record<string, string> = {
      title: `${f.tag} file`,
      petitionId,
      documentType: RESULT_FILE_TYPE,
      ...fields,
    };
    const call = request(app.getHttpServer())
      .post('/documents')
      .set('x-user', who);
    for (const [key, value] of Object.entries(all)) void call.field(key, value);
    return call.attach('file', Buffer.from('content of the file'), {
      filename: name,
      contentType: 'text/plain',
    });
  };
  const idOf = (body: unknown) => (body as { data: { id: string } }).data.id;
  const listed = async (who: Who, query = `?petitionId=${petitionId}`) => {
    const answer = await request(app.getHttpServer())
      .get(`/documents${query}`)
      .set('x-user', who);
    return {
      status: answer.status,
      rows: ((answer.body as { data?: unknown[] }).data ?? []) as {
        id: string;
        originalName: string;
        quyenXoa?: boolean;
        caseId: string | null;
        case: unknown;
      }[],
    };
  };
  const remove = (who: Who, id: string) =>
    request(app.getHttpServer()).delete(`/documents/${id}`).set('x-user', who);
  const download = (who: Who, id: string) =>
    request(app.getHttpServer())
      .get(`/documents/${id}/download`)
      .set('x-user', who)
      .buffer(true);
  /** A file of the petition that is already there. */
  const file = async (who: Who, data: Record<string, unknown> = {}) => {
    const fileName = `${f.tag}-${Math.random().toString(36).slice(2)}.txt`;
    await writeFile(join(root, fileName), 'stored');
    return (
      await f.db.document.create({
        data: {
          title: 'stored',
          fileName,
          originalName: 'stored.txt',
          mimeType: 'text/plain',
          size: 6,
          filePath: join(root, fileName),
          documentType: RESULT_FILE_TYPE,
          petitionId,
          uploadedById: f.user[who],
          ...data,
        } as never,
      })
    ).id;
  };

  it('adds a result file, sees it under its Vietnamese name, downloads it and removes it', async () => {
    const added = await upload('t7', {}, 'Biên bản làm việc.txt');
    expect(added.status).toBe(201);
    const id = idOf(added.body);
    const { rows } = await listed('t7');
    expect(rows).toEqual([
      expect.objectContaining({
        id,
        originalName: 'Biên bản làm việc.txt',
        quyenXoa: true,
      }),
    ]);
    const bytes = await download('t7', id);
    expect([bytes.status, bytes.text]).toEqual([200, 'content of the file']);
    expect(bytes.headers['content-disposition']).toContain(
      `filename*=UTF-8''${encodeURIComponent('Biên bản làm việc.txt')}`,
    );
    expect((await remove('t7', id)).status).toBe(200);
    expect((await listed('t7')).rows).toEqual([]);
  });

  it('cannot add another type, nor to a petition of another unit, nor a file without a petition', async () => {
    expect((await upload('t7', { documentType: 'VAN_BAN' })).status).toBe(403);
    expect((await upload('t8')).status).toBe(403);
    expect((await upload('viewer')).status).toBe(403);
    expect(await f.db.document.count({ where: { petitionId } })).toBe(0);
    const loose = await request(app.getHttpServer())
      .post('/documents')
      .set('x-user', 't7')
      .field('title', 'loose')
      .field('documentType', RESULT_FILE_TYPE)
      .attach('file', Buffer.from('x'), {
        filename: 'x.txt',
        contentType: 'text/plain',
      });
    expect(loose.status).toBe(403);
  });

  it('removes only own result files; the flag of each file says so', async () => {
    const own = await file('t7');
    const colleague = await file('t7b');
    const desk = await file('desk');
    const otherType = await file('t7', { documentType: 'VAN_BAN' });
    const flags = Object.fromEntries(
      (await listed('t7')).rows.map((r) => [r.id, r.quyenXoa]),
    );
    expect(flags).toEqual({
      [own]: true,
      [colleague]: false,
      [desk]: false,
      [otherType]: false,
    });
    for (const id of [colleague, desk, otherType])
      expect((await remove('t7', id)).status).toBe(403);
    expect((await remove('t7', own)).status).toBe(200);
    expect(
      await f.db.document.count({ where: { petitionId, deletedAt: null } }),
    ).toBe(3);
  });

  it('neither adds nor removes a file once the petition has moved to another unit, also when it moves meanwhile', async () => {
    const own = await file('t7');
    /** Starts the call while the petition is being moved away from t7, and lets the move finish first. */
    const during = async (call: () => request.Test) => {
      let answer!: Promise<number>;
      await f.db.$transaction(async (tx) => {
        await tx.petition.update({
          where: { id: petitionId },
          data: { processingTeamId: f.team.t8 },
        });
        answer = call().then((r) => r.status);
        await new Promise((resolve) => setTimeout(resolve, 500));
      });
      const status = await answer;
      await f.db.petition.update({
        where: { id: petitionId },
        data: { processingTeamId: f.team.t7 },
      });
      return status;
    };
    expect([403, 409]).toContain(await during(() => upload('t7')));
    expect([403, 409]).toContain(await during(() => remove('t7', own)));
    const files = await f.db.document.findMany({ where: { petitionId } });
    expect(files.map((d) => [d.id, d.deletedAt])).toEqual([[own, null]]);
  });

  it('adding and removing a file wait for a single delete of the petition, never against it', async () => {
    const own = await file('t7');
    for (const [call, status] of [
      [() => upload('t7').then((r) => r.status), 201],
      [() => remove('t7', own).then((r) => r.status), 200],
    ] as const)
      expect(await f.besideASingleDelete('t7', petitionId, call)).toEqual({
        single: 'fulfilled',
        call: { status: 'fulfilled', value: status },
      });
  });

  it('whoever may edit the petition keeps the rights of their document permissions', async () => {
    const id = await file('t7');
    expect((await listed('desk')).rows).toEqual([
      expect.objectContaining({ id, quyenXoa: true }),
    ]);
    expect((await upload('desk', { documentType: 'VAN_BAN' })).status).toBe(
      201,
    );
    expect((await remove('desk', id)).status).toBe(200);
  });

  it('opens no other store: no general list, no file of another petition, none of a case', async () => {
    expect((await listed('t7', '')).status).toBe(403);
    const foreign = await f.petition();
    const theirs = await file('desk', { petitionId: foreign });
    expect((await listed('t7', `?petitionId=${foreign}`)).rows).toEqual([]);
    expect((await download('t7', theirs)).status).toBe(403);
    const caseRow = await f.db.case.create({
      data: {
        name: `${f.tag} case`,
        caseCode: `${f.tag}-case`,
        caseProvenance: 'DIRECT_DISCOVERY',
      } as never,
    });
    const ofCase = await file('t7', { petitionId: null, caseId: caseRow.id });
    const ofBoth = await file('t7', { caseId: caseRow.id });
    expect((await download('t7', ofCase)).status).toBe(403);
    expect((await remove('t7', ofCase)).status).toBe(403);
    // A petition turned into a case: its files stay readable with the petition, without saying which case, and are
    // no longer the unit's to remove.
    expect((await listed('t7')).rows).toEqual([
      expect.objectContaining({
        id: ofBoth,
        quyenXoa: false,
        caseId: null,
        case: null,
      }),
    ]);
    expect((await remove('t7', ofBoth)).status).toBe(403);
    await f.db.document.deleteMany({ where: { caseId: caseRow.id } });
    await f.db.case.delete({ where: { id: caseRow.id } });
  });
});
