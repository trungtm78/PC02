import type { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../../common/testing/scratch-database';
import {
  moveTeamPeopleAndRecords,
  undoTeamRecordMove,
} from './team-record-move';

/**
 * Moving the records of a unit and undoing it, for the three units of a petition (SPEC BR-26, AC-11), on a real
 * PostgreSQL: every column that names the source goes to the target, the others stay; the undo puts back exactly the
 * columns the move changed; the results keep the unit that reported them.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

run('moving the petitions of a unit, on PostgreSQL', () => {
  jest.setTimeout(60_000);
  let scratch: ScratchDatabase;
  let db: PrismaClient;
  const tag = `trm-${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  type Units = readonly [string | null, string | null, string | null];
  /** assigned / processing / created */
  const PETITIONS: Record<string, Units> = {
    all: ['A', 'A', 'A'],
    processed: ['C', 'A', 'C'],
    created: ['C', 'C', 'A'],
    createdOnly: [null, null, 'A'],
    mixed: ['A', 'B', 'C'],
    other: ['C', 'C', 'C'],
    deleted: ['A', 'A', 'A'],
  };
  const unitsNow = async (): Promise<Record<string, Units>> => {
    const name = (teamId: string | null) =>
      teamId && (['A', 'B', 'C'].find((k) => id[k] === teamId) ?? '?');
    const rows = await db.petition.findMany({
      where: { stt: { startsWith: `${tag}:` } },
    });
    return Object.fromEntries(
      rows.map((p) => [
        p.stt.slice(tag.length + 1),
        [p.assignedTeamId, p.processingTeamId, p.createdTeamId].map(name),
      ]),
    ) as unknown as Record<string, Units>;
  };
  const move = () =>
    db.$transaction((tx) =>
      moveTeamPeopleAndRecords(tx, {
        sourceTeamId: id.A,
        targetTeamId: id.B,
        reason: tag,
        actorId: id.actor,
      }),
    );

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
    db = scratch.db;
    id.role = (await db.role.create({ data: { name: `${tag}-role` } })).id;
    id.actor = (
      await db.user.create({
        data: { username: tag, passwordHash: 'x', roleId: id.role },
      })
    ).id;
    for (const key of ['A', 'B', 'C'])
      id[key] = (
        await db.team.create({
          data: { code: `${tag}-${key}`, name: `${tag} ${key}` },
        })
      ).id;
  });
  beforeEach(async () => {
    const at = (key: string | null) => key && id[key];
    for (const [label, [a, p, c]] of Object.entries(PETITIONS))
      await db.petition.create({
        data: {
          stt: `${tag}:${label}`,
          receivedDate: new Date('2026-01-05T00:00:00Z'),
          senderName: tag,
          assignedTeamId: at(a),
          processingTeamId: at(p),
          createdTeamId: at(c),
          deletedAt: label === 'deleted' ? new Date() : null,
        },
      });
  });
  afterEach(async () => {
    await db.teamRecordMove.deleteMany({ where: { sourceTeamId: id.A } });
    await db.petition.deleteMany({ where: { stt: { startsWith: `${tag}:` } } });
  });
  afterAll(async () => {
    if (!scratch) return;
    await db.team.deleteMany({ where: { code: { startsWith: tag } } });
    await db.user.deleteMany({ where: { username: tag } });
    await db.role.deleteMany({ where: { name: `${tag}-role` } });
    await scratch.close();
  });

  it('carries every column that names the source, counts each petition once, and puts all of it back', async () => {
    const before = await unitsNow();
    const { moveId, summary } = await move();
    expect(summary.moved.petitions).toBe(5);
    expect(await unitsNow()).toEqual({
      all: ['B', 'B', 'B'],
      processed: ['C', 'B', 'C'],
      created: ['C', 'C', 'B'],
      createdOnly: [null, null, 'B'],
      // Already processed by the target: the undo must not take that away.
      mixed: ['B', 'B', 'C'],
      other: ['C', 'C', 'C'],
      deleted: ['A', 'A', 'A'],
    });
    const undone = await undoTeamRecordMove(db, moveId, id.actor);
    expect(undone.restored.petitions).toBe(5);
    expect(undone.skipped).toEqual({});
    expect(await unitsNow()).toEqual(before);
  });

  it('a petition somebody changed since stays where it is, whole, and is listed', async () => {
    const { moveId } = await move();
    const changed = await db.petition.update({
      where: { stt: `${tag}:all` },
      data: { processingTeamId: id.C },
    });
    const undone = await undoTeamRecordMove(db, moveId, id.actor);
    expect(undone.restored.petitions).toBe(4);
    expect(undone.skipped).toEqual({
      petitions: { count: 1, ids: [changed.id] },
    });
    expect((await unitsNow()).all).toEqual(['B', 'C', 'B']);
  });
});
