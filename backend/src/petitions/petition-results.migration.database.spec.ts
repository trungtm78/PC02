import { randomUUID } from 'node:crypto';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { installTriggerSection } from '../common/testing/install-trigger-section';

/**
 * What migration 20261231000000_unit_processing_and_results promises, on a REAL PostgreSQL (SPEC BR-01, BR-08, BR-12;
 * AC-15, AC-19, AC-39, AC-64). The functions and the trigger are the migration's own text.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

run('migration of the petition results', () => {
  jest.setTimeout(60_000);
  let scratch: ScratchDatabase;
  const tag = `mig-${randomUUID().slice(0, 8)}`;
  const id = {} as Record<
    'root' | 'unitA' | 'unitB' | 'inA' | 'inRoot' | 'inBoth' | 'role',
    string
  >;

  const petition = (
    name: string,
    enteredById: string,
    ketQuaXuLyKhac: string | null,
  ) =>
    scratch.db.petition.create({
      data: {
        stt: `${tag}-${name}`,
        receivedDate: new Date('2026-01-05T00:00:00Z'),
        senderName: name,
        enteredById,
        ketQuaXuLyKhac,
      },
    });
  const entries = (petitionId: string) =>
    scratch.db.petitionResultEntry.findMany({
      where: { petitionId },
      orderBy: { seq: 'asc' },
    });
  /** Only rows of this suite count: the function works on the whole table, and other suites write to it too. */
  const reconcile = (since = '-infinity') =>
    scratch.pg.query('SELECT * FROM pc02_reconcile_petition_results($1)', [
      since,
    ]);

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
    await installTriggerSection(
      scratch.pg,
      '20261231000000_unit_processing_and_results',
      'pc02_petition_result_append_only',
    );
    const { db } = scratch;
    id.role = (await db.role.create({ data: { name: `${tag}-role` } })).id;
    const team = async (name: string, parentId?: string) =>
      (
        await db.team.create({
          data: { name: `${tag} ${name}`, code: `${tag}-${name}`, parentId },
        })
      ).id;
    id.root = await team('root');
    id.unitA = await team('A', id.root);
    id.unitB = await team('B', id.root);
    const user = async (name: string, teams: string[]) =>
      (
        await db.user.create({
          data: {
            username: `${tag}-${name}`,
            workId: `${tag}-${name}`,
            passwordHash: 'x',
            firstName: name,
            roleId: id.role,
            userTeams: { create: teams.map((teamId) => ({ teamId })) },
          } as never,
        })
      ).id;
    id.inA = await user('in-a', [id.unitA, id.root]);
    id.inRoot = await user('in-root', [id.root]);
    id.inBoth = await user('in-both', [id.unitA, id.unitB]);
  });

  afterAll(async () => {
    // The trigger under test refuses to delete entries: only a session that skips triggers can clean up.
    await scratch.pg.query("SET session_replication_role = 'replica'");
    await scratch.pg.query(
      'DELETE FROM petition_result_entries WHERE "petitionId" IN (SELECT id FROM petitions WHERE stt LIKE $1)',
      [`${tag}-%`],
    );
    await scratch.pg.query("SET session_replication_role = 'origin'");
    const { db } = scratch;
    await db.petition.deleteMany({ where: { stt: { startsWith: `${tag}-` } } });
    await db.user.deleteMany({ where: { username: { startsWith: tag } } });
    await db.team.deleteMany({ where: { id: { in: [id.unitA, id.unitB] } } });
    await db.team.deleteMany({ where: { id: id.root } });
    await db.role.deleteMany({ where: { id: id.role } });
    await scratch.close();
  });

  it('turns an existing result into one entry without time or author, once', async () => {
    const withResult = await petition('old', id.inA, '  Đã phân công\n');
    const blank = await petition('blank', id.inA, ' \n ');
    const none = await petition('none', id.inA, null);
    await reconcile();
    await reconcile();
    expect(await entries(withResult.id)).toEqual([
      expect.objectContaining({
        seq: 1,
        content: '  Đã phân công\n',
        source: 'LEGACY',
        reportedAt: null,
        enteredById: null,
        enteredTeamId: null,
      }),
    ]);
    expect(await entries(blank.id)).toEqual([]);
    expect(await entries(none.id)).toEqual([]);
  });

  it('adds what the old code wrote after the migration, after the entries already there', async () => {
    const p = await petition('late', id.inA, 'first');
    await reconcile();
    await scratch.db.petition.update({
      where: { id: p.id },
      data: { ketQuaXuLyKhac: 'written by the old code' },
    });
    await reconcile();
    expect((await entries(p.id)).map((e) => [e.seq, e.content])).toEqual([
      [1, 'first'],
      [2, 'written by the old code'],
    ]);
  });

  it('gives the creating unit only when the author belongs to exactly one unit; the root is none', async () => {
    const one = await petition('one-unit', id.inA, null);
    const root = await petition('root-only', id.inRoot, null);
    const two = await petition('two-units', id.inBoth, null);
    await reconcile();
    const unitOf = async (petitionId: string) =>
      (
        await scratch.db.petition.findUniqueOrThrow({
          where: { id: petitionId },
        })
      ).createdTeamId;
    expect(await unitOf(one.id)).toBe(id.unitA);
    expect(await unitOf(root.id)).toBeNull();
    expect(await unitOf(two.id)).toBeNull();
  });

  it('leaves petitions older than `since`, and `updatedAt`, alone', async () => {
    const p = await petition('since', id.inA, 'x');
    await reconcile('2999-01-01');
    const after = await scratch.db.petition.findUniqueOrThrow({
      where: { id: p.id },
    });
    expect(after.createdTeamId).toBeNull();
    await reconcile();
    const filled = await scratch.db.petition.findUniqueOrThrow({
      where: { id: p.id },
    });
    expect(filled.createdTeamId).toBe(id.unitA);
    expect(filled.updatedAt).toEqual(p.updatedAt);
  });

  it('refuses to change or delete an entry, and lets only the author and the unit be emptied', async () => {
    const p = await petition('final', id.inA, null);
    const entry = await scratch.db.petitionResultEntry.create({
      data: {
        petitionId: p.id,
        seq: 1,
        content: 'final',
        source: 'POPUP',
        reportedAt: new Date('2026-12-31T01:00:00Z'),
        enteredById: id.inA,
        enteredTeamId: id.unitA,
      },
    });
    const where = { id: entry.id };
    const refused = /PETITION_RESULT_APPEND_ONLY/;
    await expect(
      scratch.db.petitionResultEntry.update({
        where,
        data: { content: 'changed' },
      }),
    ).rejects.toThrow(refused);
    await expect(
      scratch.db.petitionResultEntry.update({
        where,
        data: { reportedAt: null },
      }),
    ).rejects.toThrow(refused);
    await expect(
      scratch.db.petitionResultEntry.update({
        where,
        data: { enteredById: id.inRoot },
      }),
    ).rejects.toThrow(refused);
    await expect(
      scratch.db.petitionResultEntry.update({
        where,
        data: { enteredById: null, content: 'changed' },
      }),
    ).rejects.toThrow(refused);
    await expect(
      scratch.db.petitionResultEntry.delete({ where }),
    ).rejects.toThrow(refused);
    await scratch.db.petitionResultEntry.update({
      where,
      data: { enteredById: null, enteredTeamId: null },
    });
    expect(
      await scratch.db.petitionResultEntry.findUniqueOrThrow({ where }),
    ).toMatchObject({
      content: 'final',
      enteredById: null,
      enteredTeamId: null,
    });
  });
});
