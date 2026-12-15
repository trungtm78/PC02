import { randomUUID } from 'node:crypto';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { StayEntryQueryService } from './stay-entry-query.service';

/**
 * The link between a suspension entry and the discontinuation entry that continues it (SPEC BR-33, AC-43, S-04),
 * ON REAL POSTGRESQL: each end is given to a reader of the OTHER register and to nobody else (BR-18), and a missing
 * link is `null`, which is also what a reader who may not read the other register is told.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

run('Links between a suspension entry and its continuation', () => {
  jest.setTimeout(120_000);
  let scratch: ScratchDatabase;
  let queries: StayEntryQueryService;
  const tag = `lnk-${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  let suspended = { id: '', code: '', register: 'SUSPENSION' as const };
  let discontinued = { id: '', code: '', register: 'DISCONTINUATION' as const };
  let lone = { id: '' };

  const entryOf = (entryId: string) =>
    scratch.db.stayEntry.findUniqueOrThrow({
      where: { id: entryId },
      select: { id: true, register: true, previousEntryId: true },
    });
  const links = async (who: string, entryId: string) =>
    queries.linksOf({ id: id[who] }, await entryOf(entryId));

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
    const { db } = scratch;
    id.team = (
      await db.team.create({ data: { code: `${tag}-T`, name: `${tag} team` } })
    ).id;
    const person = async (key: string, subjects: string[]) => {
      const role = await db.role.create({ data: { name: `${tag}-${key}` } });
      for (const subject of subjects) {
        const permission = await db.permission.upsert({
          where: { action_subject: { action: 'read', subject } },
          update: {},
          create: { action: 'read', subject },
        });
        await db.rolePermission.create({
          data: { roleId: role.id, permissionId: permission.id },
        });
      }
      id[key] = (
        await db.user.create({
          data: {
            username: `${tag}-${key}`,
            passwordHash: 'x',
            roleId: role.id,
          },
        })
      ).id;
      await db.userTeam.create({
        data: { userId: id[key], teamId: id.team },
      });
    };
    await person('both', ['SuspensionEntry', 'DiscontinuationEntry', 'Case']);
    await person('suspensionOnly', ['SuspensionEntry', 'Case']);
    await person('discontinuationOnly', ['DiscontinuationEntry', 'Case']);
    await person('nothing', ['Case']);

    const base = {
      recordKind: 'CASE' as const,
      source: 'MANUAL' as const,
      assignedTeamId: id.team,
      content: `${tag} content`,
    };
    const first = await db.stayEntry.create({
      data: {
        ...base,
        code: `${tag}-TDC`,
        register: 'SUSPENSION',
        status: 'MOVED_TO_DISCONTINUATION',
      },
    });
    const second = await db.stayEntry.create({
      data: {
        ...base,
        code: `${tag}-DC`,
        register: 'DISCONTINUATION',
        previousEntryId: first.id,
      },
    });
    const third = await db.stayEntry.create({
      data: { ...base, code: `${tag}-ALONE`, register: 'SUSPENSION' },
    });
    suspended = { id: first.id, code: first.code, register: 'SUSPENSION' };
    discontinued = {
      id: second.id,
      code: second.code,
      register: 'DISCONTINUATION',
    };
    lone = { id: third.id };
    queries = new StayEntryQueryService(db as never);
  });

  afterAll(async () => {
    const { db } = scratch;
    try {
      await db.stayEntry.deleteMany({
        where: { code: { startsWith: tag }, register: 'DISCONTINUATION' },
      });
      await db.stayEntry.deleteMany({ where: { code: { startsWith: tag } } });
      await db.userTeam.deleteMany({ where: { teamId: id.team } });
      await db.user.deleteMany({ where: { username: { startsWith: tag } } });
      await db.rolePermission.deleteMany({
        where: { role: { name: { startsWith: tag } } },
      });
      await db.role.deleteMany({ where: { name: { startsWith: tag } } });
      await db.team.deleteMany({ where: { code: { startsWith: tag } } });
    } finally {
      await scratch.close();
    }
  });

  it('names the continuation on the suspension entry and the origin on the discontinuation entry', async () => {
    expect(await links('both', suspended.id)).toEqual({
      previous: null,
      continuedBy: discontinued,
    });
    expect(await links('both', discontinued.id)).toEqual({
      previous: suspended,
      continuedBy: null,
    });
  });

  it('gives an entry that was never continued no link at all', async () => {
    expect(await links('both', lone.id)).toEqual({
      previous: null,
      continuedBy: null,
    });
  });

  it('gives the end in the other register only to a reader of that register', async () => {
    // Reads the suspension register only: the discontinuation entry that continues it is not told of.
    expect(await links('suspensionOnly', suspended.id)).toEqual({
      previous: null,
      continuedBy: null,
    });
    // Reads the discontinuation register only: the suspension entry it came from is not told of.
    expect(await links('discontinuationOnly', discontinued.id)).toEqual({
      previous: null,
      continuedBy: null,
    });
    // Reads the other register: told.
    expect(await links('discontinuationOnly', suspended.id)).toEqual({
      previous: null,
      continuedBy: discontinued,
    });
    expect(await links('suspensionOnly', discontinued.id)).toEqual({
      previous: suspended,
      continuedBy: null,
    });
  });

  it('gives nothing to a person who reads neither register', async () => {
    expect(await links('nothing', suspended.id)).toEqual({
      previous: null,
      continuedBy: null,
    });
  });
});
