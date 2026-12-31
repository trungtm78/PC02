import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AuditService } from '../../audit/audit.service';
import { PetitionsService } from '../petitions.service';
import {
  outcome,
  PetitionUnitsFixture,
  type Who,
} from '../testing/petition-units.fixture';
import { PetitionResultController } from './petition-result.controller';
import { PetitionResultService } from './petition-result.service';

/**
 * Reporting the processing result of a petition, on a REAL PostgreSQL with permissions by team enforced (SPEC BR-07 to
 * BR-12; AC-12, AC-14, AC-15, AC-16, AC-22, AC-23, AC-52, AC-59, AC-64).
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

run('processing results of a petition, on PostgreSQL', () => {
  jest.setTimeout(120_000);
  const f = new PetitionUnitsFixture();
  let results: PetitionResultService;
  let app: INestApplication<App>;
  /** A petition of Đội 1 given to t7. */
  const given = (data: Record<string, unknown> = {}) =>
    f.petition({ processingTeamId: f.team.t7, ...data });

  beforeAll(async () => {
    await f.open(url!);
    results = new PetitionResultService(f.db as never, f.audit);
    app = await f.http(
      [PetitionResultController],
      [
        { provide: AuditService, useValue: f.audit },
        { provide: PetitionResultService, useValue: results },
        { provide: PetitionsService, useValue: f.petitions },
      ],
    );
  });
  afterAll(() => f.close());

  const post = (id: string, who: Who, body: object) =>
    request(app.getHttpServer())
      .post(`/petitions/${id}/results`)
      .set('x-user', who)
      .send(body);
  const get = (id: string, who: Who, query = '') =>
    request(app.getHttpServer())
      .get(`/petitions/${id}/results${query}`)
      .set('x-user', who);
  const report = async (who: Who, id: string, content: string, key?: string) =>
    results.report(
      id,
      { content, requestKey: key },
      f.user[who],
      await f.scopeOf(who),
    );
  const codeOf = (body: unknown) => (body as { code: string }).code;

  it('AC-12: two reports are two entries, newest first, each with time, author and unit; the petition mirrors the latest', async () => {
    const id = await given();
    const before = new Date();
    const first = await post(id, 't7', { content: '  Đã mời làm việc\n' });
    expect(first.status).toBe(201);
    const second = await post(id, 't7b', { content: 'Đã xác minh\nxong' });
    const row = await f.row(id);
    expect(second.body).toEqual({
      data: {
        id: expect.any(String) as string,
        seq: 2,
        content: 'Đã xác minh\nxong',
        reportedAt: row.ketQuaBaoCaoLuc!.toISOString(),
        source: 'POPUP',
        enteredBy: { id: f.user.t7b, name: 'Nguyễn t7b' },
        enteredTeam: { id: f.team.t7, name: f.unitName.t7 },
      },
      petition: {
        id,
        ketQuaXuLyKhac: 'Đã xác minh\nxong',
        ketQuaBaoCaoLuc: row.ketQuaBaoCaoLuc!.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      },
    });
    expect(row.ketQuaXuLyKhac).toBe('Đã xác minh\nxong');
    expect(row.ketQuaBaoCaoLuc!.getTime()).toBeGreaterThanOrEqual(
      before.getTime(),
    );
    expect((await get(id, 't7')).body).toMatchObject({
      total: 2,
      nextCursor: null,
      data: [
        { seq: 2, content: 'Đã xác minh\nxong' },
        { seq: 1, content: 'Đã mời làm việc' },
      ],
    });
  });

  it('AC-14: blank is refused, 5.000 characters are taken, 5.001 are not; nothing is written on a refusal', async () => {
    const id = await given();
    for (const content of ['', ' \n\t ', undefined, '<b></b>']) {
      const answer = await post(id, 't7', { content });
      expect([answer.status, codeOf(answer.body)]).toEqual([
        400,
        'PETITION_RESULT_EMPTY',
      ]);
    }
    const long = await post(id, 't7', { content: 'x'.repeat(5001) });
    expect([long.status, codeOf(long.body)]).toEqual([
      400,
      'PETITION_RESULT_TOO_LONG',
    ]);
    expect(await f.entries(id)).toEqual([]);
    expect((await post(id, 't7', { content: 'x'.repeat(5000) })).status).toBe(
      201,
    );
  });

  it('BH-9: a result with "<" and ">" is stored and answered exactly as typed', async () => {
    const id = await given();
    const content = 'vay <5 triệu, lãi >10%\ngửi <nguoi.nhan@example.com>';
    const answer = await post(id, 't7', { content });
    expect((answer.body as { data: { content: string } }).data.content).toBe(
      content,
    );
    expect((await f.row(id)).ketQuaXuLyKhac).toBe(content);
    expect((await f.entries(id))[0].content).toBe(content);
  });

  it.each<[Who, number]>([
    ['t7', 201],
    ['desk', 201],
    ['admin', 201],
    ['t8', 403],
    ['dispatcher', 201],
  ])(
    'BR-07: %s reports on a petition of Đội 1 given to t7 -> %i',
    async (who, status) => {
      const id = await given();
      const answer = await post(id, who, { content: 'x' });
      expect(answer.status).toBe(status);
      if (status === 403)
        expect(codeOf(answer.body)).toBe('PETITION_RESULT_FORBIDDEN');
      expect(await f.entries(id)).toHaveLength(status === 201 ? 1 : 0);
    },
  );

  it('AC-22: whoever may only read sees the history and is refused by the route', async () => {
    const id = await f.petition({ processingTeamId: f.team.v });
    await report('desk', id, 'seen');
    const list = await get(id, 'viewer');
    expect([list.status, (list.body as { total: number }).total]).toEqual([
      200, 1,
    ]);
    expect((await post(id, 'viewer', { content: 'x' })).status).toBe(403);
    expect((await get(id, 't8')).status).toBe(403);
    expect(await f.entries(id)).toHaveLength(1);
  });

  it('AC-16: two people saving at once keep both entries, and the petition shows the later one', async () => {
    const id = await given();
    await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        report(i % 2 ? 't7' : 't7b', id, `result ${i}`),
      ),
    );
    const entries = await f.entries(id);
    expect(entries.map((e) => e.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    const row = await f.row(id);
    expect(row.ketQuaXuLyKhac).toBe(entries[7].content);
    expect(row.ketQuaBaoCaoLuc).toEqual(entries[7].reportedAt);
  });

  it('AC-16: the same key adds one entry, also when the two calls race, and answers the same entry', async () => {
    const id = await given();
    const key = randomUUID();
    const [a, b] = await Promise.all([
      report('t7', id, 'once', key),
      report('t7', id, 'once', key),
    ]);
    const again = await report('t7', id, 'once', key);
    expect(new Set([a.data.id, b.data.id, again.data.id]).size).toBe(1);
    expect(await f.entries(id)).toHaveLength(1);
    expect(await f.auditOf(id, 'PETITION_RESULT_ADDED')).toHaveLength(1);
  });

  it('AC-64: a result the old code wrote becomes an entry of its own before the new one', async () => {
    const id = await given();
    await report('t7', id, 'first');
    await f.db.petition.update({
      where: { id },
      data: { ketQuaXuLyKhac: 'by the old code' },
    });
    await report('t7', id, 'third');
    expect(
      (await f.entries(id)).map((e) => [e.seq, e.content, e.source]),
    ).toEqual([
      [1, 'first', 'POPUP'],
      [2, 'by the old code', 'LEGACY'],
      [3, 'third', 'POPUP'],
    ]);
    const [, old] = await f.entries(id);
    expect([old.reportedAt, old.enteredById, old.enteredTeamId]).toEqual([
      null,
      null,
      null,
    ]);
  });

  it('BR-09: somebody of two units is entered under the one that processes the petition', async () => {
    const id = await given();
    await report('both', id, 'x');
    expect((await f.entries(id))[0].enteredTeamId).toBe(f.team.t7);
  });

  it('AC-59: a deleted or unknown petition does not exist; a converted one still takes a result', async () => {
    const deleted = await given({ deletedAt: new Date() });
    for (const id of [deleted, 'nowhere']) {
      const answer = await post(id, 't7', { content: 'x' });
      expect([answer.status, codeOf(answer.body)]).toEqual([
        404,
        'PETITION_NOT_FOUND',
      ]);
      expect((await get(id, 't7')).status).toBe(404);
    }
    const converted = await given({ status: 'DA_CHUYEN_VU_VIEC' });
    expect((await post(converted, 't7', { content: 'x' })).status).toBe(201);
  });

  it('AC-23: the history comes in pages of 20, without a gap or a repeat', async () => {
    const id = await given();
    await f.db.petitionResultEntry.createMany({
      data: Array.from({ length: 45 }, (_, i) => ({
        petitionId: id,
        seq: i + 1,
        content: `r${i + 1}`,
        source: 'POPUP' as const,
        reportedAt: new Date(),
      })),
    });
    const seen: number[] = [];
    let cursor: number | null = null;
    const sizes: number[] = [];
    do {
      const answer = await get(id, 't7', cursor ? `?cursor=${cursor}` : '');
      const page = answer.body as {
        data: { seq: number }[];
        total: number;
        nextCursor: number | null;
      };
      expect(page.total).toBe(45);
      sizes.push(page.data.length);
      seen.push(...page.data.map((e) => e.seq));
      cursor = page.nextCursor;
    } while (cursor);
    expect(sizes).toEqual([20, 20, 5]);
    expect(seen).toEqual(Array.from({ length: 45 }, (_, i) => 45 - i));
    expect((await get(id, 't7', '?limit=0')).status).toBe(400);
  });

  it('AC-15: no route changes or removes an entry, not even for an administrator', async () => {
    const id = await given();
    const { data } = await report('t7', id, 'final');
    const server = app.getHttpServer();
    for (const path of [
      `/petitions/${id}/results`,
      `/petitions/${id}/results/${data.id}`,
    ])
      for (const verb of ['put', 'patch', 'delete'] as const)
        expect(
          (await request(server)[verb](path).set('x-user', 'admin')).status,
        ).toBe(404);
    await expect(
      f.db.petitionResultEntry.delete({ where: { id: data.id } }),
    ).rejects.toThrow(/PETITION_RESULT_APPEND_ONLY/);
  });

  it('AC-52: one audit row per report, with who and what, never the text', async () => {
    const id = await given();
    const { data } = await report('t7', id, 'a secret result');
    const rows = await f.auditOf(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: 'PETITION_RESULT_ADDED',
      userId: f.user.t7,
      metadata: {
        entryId: data.id,
        seq: 1,
        source: 'POPUP',
        enteredTeamId: f.team.t7,
      },
    });
    expect(JSON.stringify(rows)).not.toContain('secret');
  });

  it('rolls everything back when the audit row cannot be written', async () => {
    const id = await given();
    const broken = new PetitionResultService(
      f.db as never,
      {
        log: () => Promise.reject(new Error('no audit')),
      } as never,
    );
    await expect(
      broken.report(id, { content: 'x' }, f.user.t7, await f.scopeOf('t7')),
    ).rejects.toThrow('no audit');
    expect(await f.entries(id)).toEqual([]);
    expect((await f.row(id)).ketQuaXuLyKhac).toBeNull();
    expect(await outcome(report('t7', id, 'x'))).toEqual({ status: 200 });
  });
});
