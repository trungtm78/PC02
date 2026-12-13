import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { seedStayDirectories } from '../../prisma/seed-directory-types';
import {
  STAY_DIRECTORY_DATA,
  STAY_DIRECTORY_TYPES,
} from './stay-directory-types';

/**
 * The three directory types of the register, ON REAL POSTGRESQL (SPEC 7.1, AC-06): the seed is idempotent and never
 * overwrites what an administrator changed, and the migration that fills them on a server whose deploy does not run the
 * full directory seed puts the very same rows.
 *
 * The rows are the real ones of the three types (their codes are fixed: the register's screens read them by type), so
 * the suite never deletes them. It changes one row to see the seed leave it alone and puts it back.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

const MIGRATION = join(
  __dirname,
  '..',
  '..',
  'prisma',
  'migrations',
  '20261213120000_stay_register_directories',
  'migration.sql',
);

run('stay register directories (PostgreSQL)', () => {
  let scratch: ScratchDatabase;

  const rowsOfTypes = () =>
    scratch.db.directory.findMany({
      where: { type: { in: [...STAY_DIRECTORY_TYPES] } },
      orderBy: [{ type: 'asc' }, { order: 'asc' }],
      select: {
        type: true,
        code: true,
        name: true,
        order: true,
        isActive: true,
        metadata: true,
      },
    });

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
  });

  afterAll(async () => {
    await scratch.close();
  });

  it('a seed makes every row of the three types, and a second seed makes no duplicate', async () => {
    await seedStayDirectories(scratch.db);
    const first = await rowsOfTypes();
    expect(first).toHaveLength(STAY_DIRECTORY_DATA.length);
    await seedStayDirectories(scratch.db);
    expect(await rowsOfTypes()).toEqual(first);
  });

  it('the rows carry the codes, names, orders and kinds of the SPEC', async () => {
    await seedStayDirectories(scratch.db);
    const rows = await rowsOfTypes();
    for (const wanted of STAY_DIRECTORY_DATA) {
      const found = rows.find(
        (r) => r.type === wanted.type && r.code === wanted.code,
      );
      expect(found).toMatchObject({
        name: wanted.name,
        order: wanted.order,
        isActive: true,
        metadata: wanted.metadata ?? null,
      });
    }
  });

  it('a label an administrator changed and an item they switched off are left as they are by the seed', async () => {
    await seedStayDirectories(scratch.db);
    const where = { type_code: { type: 'STAY_FILE_STATUS', code: 'MAT' } };
    const before = await scratch.db.directory.findUniqueOrThrow({ where });
    try {
      await scratch.db.directory.update({
        where,
        data: { name: 'Thất lạc', order: 9, isActive: false },
      });
      await seedStayDirectories(scratch.db);
      expect(
        await scratch.db.directory.findUniqueOrThrow({ where }),
      ).toMatchObject({
        name: 'Thất lạc',
        order: 9,
        isActive: false,
      });
    } finally {
      await scratch.db.directory.update({
        where,
        data: {
          name: before.name,
          order: before.order,
          isActive: before.isActive,
        },
      });
    }
  });

  it('an item an administrator added is not touched by the seed and is read with the others', async () => {
    const created = await scratch.db.directory.create({
      data: {
        type: 'STAY_FILE_STATUS',
        code: `TEST_${Date.now()}`,
        name: 'Đang mượn',
        order: 50,
      },
    });
    try {
      await seedStayDirectories(scratch.db);
      const names = (await rowsOfTypes())
        .filter((r) => r.type === 'STAY_FILE_STATUS')
        .map((r) => r.name);
      expect(names).toContain('Đang mượn');
    } finally {
      await scratch.db.directory.delete({ where: { id: created.id } });
    }
  });

  /**
   * The migration text with the type codes moved to a tag of the suite's own, so that it runs on real PostgreSQL
   * without touching the real rows of the three types (which other suites and the screens read).
   */
  const taggedMigration = (tag: string) =>
    readFileSync(MIGRATION, 'utf8').replace(/'(STAY_[A-Z_]+)'/g, `'${tag}-$1'`);

  const rowsOfTag = async (tag: string) =>
    (
      await scratch.pg.query(
        `SELECT "type", "code", "name", "order", "isActive", "metadata"
           FROM "directories" WHERE "type" LIKE $1`,
        [`${tag}-%`],
      )
    ).rows as Array<{
      type: string;
      code: string;
      name: string;
      order: number;
      isActive: boolean;
      metadata: unknown;
    }>;

  it('the migration makes the very rows of the seed on a database that has none, and a second run adds nothing', async () => {
    const tag = `T${randomUUID().slice(0, 8)}`;
    const sql = taggedMigration(tag);
    try {
      await scratch.pg.query(sql);
      await scratch.pg.query(sql);
      const rows = await rowsOfTag(tag);
      const key = (r: { type: string; code: string }) => `${r.type}|${r.code}`;
      expect(rows.map(key).sort()).toEqual(
        STAY_DIRECTORY_DATA.map((d) =>
          key({ type: `${tag}-${d.type}`, code: d.code }),
        ).sort(),
      );
      for (const wanted of STAY_DIRECTORY_DATA) {
        expect(
          rows.find((r) => key(r) === `${tag}-${wanted.type}|${wanted.code}`),
        ).toMatchObject({
          name: wanted.name,
          order: wanted.order,
          isActive: true,
          metadata: wanted.metadata ?? null,
        });
      }
    } finally {
      await scratch.pg.query(`DELETE FROM "directories" WHERE "type" LIKE $1`, [
        `${tag}-%`,
      ]);
    }
  });

  it('a second run of the migration overwrites nothing an administrator changed', async () => {
    const tag = `T${randomUUID().slice(0, 8)}`;
    const sql = taggedMigration(tag);
    try {
      await scratch.pg.query(sql);
      await scratch.pg.query(
        `UPDATE "directories" SET "name" = 'Thất lạc', "isActive" = FALSE WHERE "type" = $1 AND "code" = 'MAT'`,
        [`${tag}-STAY_FILE_STATUS`],
      );
      await scratch.pg.query(sql);
      const mat = (await rowsOfTag(tag)).find((r) => r.code === 'MAT');
      expect(mat).toMatchObject({ name: 'Thất lạc', isActive: false });
    } finally {
      await scratch.pg.query(`DELETE FROM "directories" WHERE "type" LIKE $1`, [
        `${tag}-%`,
      ]);
    }
  });
});
