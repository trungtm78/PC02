import * as bcrypt from 'bcrypt';
import * as ExcelJS from 'exceljs';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ensurePermissions,
  openScratchDatabase,
  type EnsuredPermissions,
  type ScratchDatabase,
} from '../../common/testing/scratch-database';
import { SEED_PERMISSIONS } from '../../../prisma/seed-permissions';
import { runUnitAccounts, parseArgs } from './cap-tai-khoan-don-vi';
import {
  LINK_BATCH_KIND,
  PROCESSING_TEMPLATE_CODE,
  PROCESSING_UNITS,
} from './unit-accounts';

/**
 * Issuing the accounts of the 17 processing units, on a REAL PostgreSQL. Expected values come from SPEC L7, BR-18..BR-20,
 * BR-27 and AC-40..AC-45, AC-57, AC-58, AC-62. The 17 units have fixed ids: this suite needs a scratch database in which
 * they do not exist (it creates them and removes them), and says so instead of touching somebody else's.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

const FAIL = 'unit_accounts_spec_fail()';

/** The template the units use in production since 22/12/2026: an administrator took petition changes out by hand. */
const HAND_MADE = {
  'read:Petition': 'TEAM_OWN',
  'read:Incident': 'TEAM_OWN',
  'write:Incident': 'TEAM_OWN',
  'edit:Incident': 'TEAM_OWN',
  'read:Case': 'TEAM_OWN',
  'edit:Case': 'TEAM_OWN',
  'read:Report': 'ALL',
} as const;

/** Entering ward requests for a ward unit, one's own only: the fourth thing a unit enters (owner, 31/12/2026). */
const WARD_INTAKE = {
  'read:WardAssignment': 'OWN',
  'write:WardAssignment': 'OWN',
  'edit:WardAssignment': 'OWN',
  'delete:WardAssignment': 'OWN',
  'intake:WardAssignment': 'OWN',
} as const;

run('issuing the accounts of the processing units', () => {
  jest.setTimeout(120_000);
  let scratch: ScratchDatabase;
  let permissions: EnsuredPermissions;
  let folder = '';
  const tag = `acc-${randomUUID().slice(0, 8)}`;
  const admin = `${tag}-admin`;
  const lines: string[] = [];
  const batches: string[] = [];
  const madeRoles: string[] = [];
  let adminRole = '';
  let officerRole = '';
  let rootId = '';
  let sourceTemplate = '';

  const go = async (...argv: string[]) => {
    const result = await runUnitAccounts(parseArgs(argv), {
      db: scratch.db,
      print: (l) => void lines.push(l),
    });
    if (result.batchId) batches.push(result.batchId);
    return result;
  };
  const real = (out = folder) =>
    go(
      '--that',
      '--nguoi-thuc-hien',
      admin,
      '--ra',
      out,
      '--dia-chi',
      'http://example.test/',
    );
  const user = (username: string) =>
    scratch.db.user.findUniqueOrThrow({
      where: { username },
      include: { userTeams: true },
    });
  const makeUser = (
    username: string,
    teamId: string,
    data: Record<string, unknown> = {},
  ) =>
    scratch.db.user.create({
      data: {
        username,
        workId: `${tag}-${username}`,
        passwordHash: 'x',
        firstName: 'old',
        lastName: username,
        roleId: officerRole,
        userTeams: {
          create: { teamId, isLeader: username.endsWith('.truong') },
        },
        ...data,
      },
    });
  const rowsOf = async (file: string) => {
    const book = new ExcelJS.Workbook();
    await book.xlsx.readFile(file);
    const rows: string[][] = [];
    book.worksheets[0].eachRow((row) =>
      rows.push((row.values as unknown[]).slice(1).map((v) => String(v ?? ''))),
    );
    return rows;
  };
  /** The state before any run, so that every case starts from the same place. */
  const reset = async () => {
    const { db } = scratch;
    await db.unitToolBatch.deleteMany({
      where: { OR: [{ id: { in: batches } }, { actorId: tag }] },
    });
    await db.user.deleteMany({
      where: {
        userTeams: {
          some: { teamId: { in: PROCESSING_UNITS.map((u) => u.teamId) } },
        },
      },
    });
    await db.teamPermissionConfig.deleteMany({
      where: { teamId: { in: PROCESSING_UNITS.map((u) => u.teamId) } },
    });
    await db.permissionTemplate.deleteMany({
      where: { code: PROCESSING_TEMPLATE_CODE },
    });
    for (const u of PROCESSING_UNITS) {
      await db.teamPermissionConfig.create({
        data: {
          teamId: u.teamId,
          mode: 'EXPLICIT',
          memberTemplateId: sourceTemplate,
        },
      });
      await makeUser(`${u.slug}.truong`, u.teamId);
      await makeUser(`${u.slug}.canbo`, u.teamId);
    }
    for (const made of readdirSync(folder))
      rmSync(join(folder, made), { recursive: true });
    lines.length = 0;
  };

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
    const { db } = scratch;
    const taken = await db.team.count({
      where: { id: { in: PROCESSING_UNITS.map((u) => u.teamId) } },
    });
    if (taken > 0)
      throw new Error(
        'This suite needs a scratch database without the 17 units',
      );
    folder = mkdtempSync(join(tmpdir(), 'unit-accounts-'));
    permissions = await ensurePermissions(
      scratch,
      SEED_PERMISSIONS.map((p) => `${p.action}:${p.subject}`),
    );
    const role = async (name: string) => {
      const existing = await db.role.findUnique({ where: { name } });
      if (existing) return existing.id;
      const made = await db.role.create({ data: { name } });
      madeRoles.push(made.id);
      return made.id;
    };
    adminRole = await role('ADMIN');
    officerRole = await role('OFFICER');
    await db.rolePermission.createMany({
      data: Object.values(permissions.ids).map((permissionId) => ({
        roleId: adminRole,
        permissionId,
      })),
      skipDuplicates: true,
    });
    await db.user.create({
      data: {
        username: admin,
        workId: admin,
        passwordHash: 'x',
        firstName: 'Admin',
        roleId: adminRole,
      },
    });
    rootId = (
      await db.team.create({
        data: { name: `${tag} root`, code: `${tag}-root` },
      })
    ).id;
    for (const u of PROCESSING_UNITS)
      await db.team.create({
        data: {
          id: u.teamId,
          name: `${tag} ${u.label}`,
          code: `${tag}-${u.slug}`,
          parentId: rootId,
        },
      });
    sourceTemplate = (
      await db.permissionTemplate.create({
        data: {
          code: `${tag}-source`,
          name: `${tag} source`,
          entries: {
            create: Object.entries(HAND_MADE).map(([key, reach]) => ({
              permissionId: permissions.ids[key],
              reach,
            })),
          },
        },
      })
    ).id;
  });
  beforeEach(reset);

  afterAll(async () => {
    const { db } = scratch;
    await reset();
    const teamIds = PROCESSING_UNITS.map((u) => u.teamId);
    await db.user.deleteMany({
      where: { userTeams: { some: { teamId: { in: teamIds } } } },
    });
    await db.teamPermissionConfig.deleteMany({
      where: { teamId: { in: teamIds } },
    });
    await db.permissionTemplate.deleteMany({ where: { id: sourceTemplate } });
    await db.team.deleteMany({ where: { id: { in: teamIds } } });
    await db.team.deleteMany({ where: { id: rootId } });
    const actor = await user(admin);
    await db.permissionChangeSet.deleteMany({ where: { actorId: actor.id } });
    await db.auditLog.deleteMany({ where: { userId: actor.id } });
    await db.user.delete({ where: { id: actor.id } });
    await db.role.deleteMany({ where: { id: { in: madeRoles } } });
    await permissions.dropCreated();
    rmSync(folder, { recursive: true, force: true });
    await scratch.close();
  });

  it('names 17 units and 4 accounts each', () => {
    expect(PROCESSING_UNITS.map((u) => u.label)).toEqual([
      ...[2, 3, 4, 5, 6].map((n) => `Đội ${n}`),
      'Cơ sở 1',
      'Cơ sở 2',
      ...Array.from({ length: 10 }, (_, i) => `Tổ công tác Số ${i + 1}`),
    ]);
  });

  it('dry run: says what it would do and writes nothing', async () => {
    const before = await scratch.db.user.count();
    const result = await go();
    expect(result.refused).toBeNull();
    expect(lines.join('\n')).toContain('dùng lại 34, tạo mới 34, tổng 68');
    expect(await scratch.db.user.count()).toBe(before);
    expect(readdirSync(folder)).toEqual([]);
    expect(
      await scratch.db.permissionTemplate.count({
        where: { code: PROCESSING_TEMPLATE_CODE },
      }),
    ).toBe(0);
  });

  it('makes 4 accounts per unit, the files that open them, and prints no password', async () => {
    const result = await real();
    expect(result).toMatchObject({ refused: null });
    expect(result.created).toHaveLength(34);
    const leader = await user('doi2.truong');
    expect([leader.lastName, leader.firstName]).toEqual([
      'Tổng hợp',
      'Đội 2 (Trưởng)',
    ]);
    expect(leader.userTeams).toMatchObject([{ isLeader: true }]);
    const third = await user('tct10.canbo3');
    expect(third).toMatchObject({
      lastName: 'Tổng hợp',
      firstName: 'Tổ công tác Số 10 (3)',
      mustChangePassword: true,
      isActive: true,
    });
    expect(third.userTeams).toMatchObject([
      { teamId: 'team_ct10_pc02', isLeader: false },
    ]);

    expect(result.files).toHaveLength(18);
    const all = await rowsOf(result.files[0]);
    expect(all[0]).toEqual([
      'Đơn vị',
      'Họ tên',
      'Tên đăng nhập',
      'Mật khẩu ban đầu',
      'Địa chỉ truy cập',
      'Ghi chú',
    ]);
    expect(all).toHaveLength(69);
    for (const row of all.slice(1, 5))
      expect(
        await bcrypt.compare(row[3], (await user(row[2])).passwordHash),
      ).toBe(true);
    const own = await rowsOf(
      result.files.find((f) => f.endsWith('tai-khoan-doi4.xlsx'))!,
    );
    expect(own.slice(1).map((r) => r[2])).toEqual([
      'doi4.truong',
      'doi4.canbo',
      'doi4.canbo2',
      'doi4.canbo3',
    ]);

    const passwords = all.slice(1).map((r) => r[3]);
    expect(new Set(passwords).size).toBe(68);
    const batch = await scratch.db.unitToolBatch.findUniqueOrThrow({
      where: { id: result.batchId! },
    });
    const actor = await user(admin);
    const audit = await scratch.db.auditLog.findMany({
      where: { userId: actor.id },
    });
    const everywhere =
      lines.join('\n') + JSON.stringify(batch.items) + JSON.stringify(audit);
    expect(passwords.filter((p) => everywhere.includes(p))).toEqual([]);
    expect(
      audit.filter(
        (a) => a.action === 'UNIT_ACCOUNTS_ISSUED' && a.subjectId === batch.id,
      ),
    ).toHaveLength(1);
  });

  it('copies the template in use, replaces only its petition and ward part and keeps the overrides of a unit', async () => {
    await scratch.db.teamPermissionOverride.create({
      data: {
        teamId: 'team_ct10_pc02',
        permissionId: permissions.ids['write:Petition'],
        audience: 'ALL',
        effect: 'MUTE',
        reason: 'not allowed to add petitions',
        createdById: (await user(admin)).id,
      },
    });
    await real();
    const template = await scratch.db.permissionTemplate.findUniqueOrThrow({
      where: { code: PROCESSING_TEMPLATE_CODE },
      include: {
        entries: { include: { permission: true } },
        memberOfTeams: true,
      },
    });
    const entries = Object.fromEntries(
      template.entries.map((e) => [
        `${e.permission.action}:${e.permission.subject}`,
        e.reach,
      ]),
    );
    expect(entries).toEqual({
      ...HAND_MADE,
      ...WARD_INTAKE,
      'reportResult:Petition': 'TEAM_OWN',
      'write:Petition': 'TEAM_CREATED',
      'edit:Petition': 'TEAM_CREATED',
      'delete:Petition': 'TEAM_CREATED',
    });
    expect(template.memberOfTeams).toHaveLength(17);
    expect(
      await scratch.db.teamPermissionOverride.findMany({
        where: { teamId: 'team_ct10_pc02' },
      }),
    ).toMatchObject([
      { effect: 'MUTE', reason: 'not allowed to add petitions' },
    ]);
  });

  it('a second run creates nothing, changes no password and overwrites no file', async () => {
    const first = await real();
    const before = await user('doi3.canbo2');
    await scratch.db.user.update({
      where: { username: 'doi3.canbo' },
      data: { firstName: 'renamed by hand' },
    });
    const second = await runUnitAccounts(
      parseArgs([
        '--that',
        '--nguoi-thuc-hien',
        admin,
        '--ra',
        folder,
        '--dia-chi',
        'http://example.test/',
      ]),
      {
        db: scratch.db,
        print: (l) => void lines.push(l),
        now: () => new Date('2030-01-01T00:00:00Z'),
      },
    );
    batches.push(second.batchId!);
    expect(second.created).toEqual([]);
    expect(second.changed).toEqual(['doi3.canbo']);
    expect((await user('doi3.canbo2')).passwordHash).toBe(before.passwordHash);
    const rows = await rowsOf(second.files[0]);
    expect(
      rows
        .slice(1)
        .every((r) => r[3] === '' && r[5] === `Đã cấp ở lô ${first.batchId}`),
    ).toBe(true);
    expect(readdirSync(folder)).toHaveLength(2);
    lines.length = 0;
    await real();
    expect(lines.join('\n')).toContain('không có gì để ghi');
  });

  it('keeps the password of an account in use, leaves a locked one locked, and clears dispatcher flags', async () => {
    await scratch.db.user.update({
      where: { username: 'tct10.canbo' },
      data: { lastLoginAt: new Date() },
    });
    await scratch.db.user.update({
      where: { username: 'cs1.canbo' },
      data: { isActive: false, canDispatch: true },
    });
    await makeUser(`${tag}-old4`, 'team_doi4_pc02', { canDispatch: true });
    const result = await real();
    expect(await user('tct10.canbo')).toMatchObject({
      passwordHash: 'x',
      firstName: 'Tổ công tác Số 10 (1)',
    });
    expect(await user('cs1.canbo')).toMatchObject({
      isActive: false,
      passwordHash: 'x',
      firstName: 'old',
      canDispatch: false,
    });
    expect((await user(`${tag}-old4`)).canDispatch).toBe(false);
    const rows = await rowsOf(result.files[0]);
    const note = (username: string) =>
      rows.find((r) => r[2] === username)!.slice(3);
    expect(note('tct10.canbo')).toEqual([
      '',
      'http://example.test/',
      'Giữ mật khẩu đang dùng',
    ]);
    expect(note('cs1.canbo')).toEqual([
      '',
      'http://example.test/',
      'Tài khoản đang bị khoá, chưa mở',
    ]);
  });

  it.each([
    [
      'a username that belongs to somebody of another unit',
      async () => void (await makeUser('doi2.canbo2', 'team_doi3_pc02')),
      'không thuộc Đội 2',
    ],
    [
      'a template of that name with other content',
      async () =>
        void (await scratch.db.permissionTemplate.create({
          data: { code: PROCESSING_TEMPLATE_CODE, name: 'x' },
        })),
      'nội dung khác',
    ],
    [
      'a separate template for the leaders of a unit',
      async () =>
        void (await scratch.db.teamPermissionConfig.update({
          where: { teamId: 'team_doi2_pc02' },
          data: { leaderTemplateId: sourceTemplate },
        })),
      'mẫu quyền riêng cho trưởng đơn vị: Đội 2',
    ],
  ])('stops before writing on %s', async (_what, arrange, message) => {
    await arrange();
    const before = await scratch.db.user.count();
    const result = await real();
    expect(result.refused).toContain(message);
    expect(await scratch.db.user.count()).toBe(before);
    expect(readdirSync(folder)).toEqual([]);
  });

  describe('on a database whose template was given the ward part by hand after the first run', () => {
    /** Production on 31/12/2026: the batch and its change set hold the template without the ward part. */
    const asOnProduction = async () => {
      const { batchId } = await real();
      const { db } = scratch;
      const template = await db.permissionTemplate.findUniqueOrThrow({
        where: { code: PROCESSING_TEMPLATE_CODE },
      });
      const batch = await db.unitToolBatch.findUniqueOrThrow({
        where: { id: batchId! },
      });
      const items = batch.items as unknown as {
        changeSetId: string;
        templateEntries: Record<string, string>;
      };
      const set = await db.permissionChangeSet.findUniqueOrThrow({
        where: { id: items.changeSetId },
      });
      const changes = set.changes as unknown as {
        id: string;
        after: { entries: Record<string, string> };
      }[];
      const made = changes.find((c) => c.id === template.id)!.after.entries;
      for (const key of Object.keys(WARD_INTAKE)) {
        delete items.templateEntries[key];
        delete made[key];
      }
      await db.unitToolBatch.update({
        where: { id: batch.id },
        data: { items: items as never },
      });
      await db.permissionChangeSet.update({
        where: { id: set.id },
        data: { changes: changes as never },
      });
      return batchId!;
    };

    it('a run has nothing to change', async () => {
      await asOnProduction();
      lines.length = 0;
      expect((await go()).refused).toBeNull();
      expect(lines.join('\n')).toContain('các đơn vị đã mang mẫu này');
      expect((await real()).refused).toBeNull();
      expect(lines.join('\n')).toContain('không có gì để ghi');
    });

    it('the first run can still be undone', async () => {
      const batchId = await asOnProduction();
      const undone = await go(
        '--hoan-tac',
        batchId,
        '--nguoi-thuc-hien',
        admin,
      );
      expect(undone.refused).toBeNull();
      expect(
        await scratch.db.permissionTemplate.count({
          where: { code: PROCESSING_TEMPLATE_CODE },
        }),
      ).toBe(0);
      const configs = await scratch.db.teamPermissionConfig.findMany({
        where: { teamId: { in: PROCESSING_UNITS.map((u) => u.teamId) } },
      });
      expect(new Set(configs.map((c) => c.memberTemplateId))).toEqual(
        new Set([sourceTemplate]),
      );
    });

    it('any other change of the template since still stops the undo', async () => {
      const batchId = await asOnProduction();
      const { id: templateId } =
        await scratch.db.permissionTemplate.findUniqueOrThrow({
          where: { code: PROCESSING_TEMPLATE_CODE },
        });
      await scratch.db.permissionTemplateEntry.deleteMany({
        where: { templateId, permissionId: permissions.ids['read:Report'] },
      });
      await expect(
        go('--hoan-tac', batchId, '--nguoi-thuc-hien', admin),
      ).rejects.toThrow();
      expect((await user('doi2.canbo2')).isActive).toBe(true);
    });
  });

  it('refuses a folder inside the repository', async () => {
    const result = await real(join(__dirname));
    expect(result.refused).toContain('không được nằm trong kho mã');
    expect(
      await scratch.db.user.count({ where: { username: 'doi2.canbo2' } }),
    ).toBe(0);
  });

  it('stores nothing and leaves no file when the last step fails', async () => {
    // The batch row is written last: by then the permissions and every account are in the transaction.
    await scratch.pg.query(
      `CREATE OR REPLACE FUNCTION ${FAIL} RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'down'; END $$`,
    );
    await scratch.pg.query(
      `CREATE TRIGGER unit_accounts_spec_fail BEFORE INSERT ON unit_tool_batches FOR EACH ROW EXECUTE FUNCTION ${FAIL}`,
    );
    try {
      await expect(real()).rejects.toThrow('down');
    } finally {
      await scratch.pg.query(
        'DROP TRIGGER unit_accounts_spec_fail ON unit_tool_batches',
      );
      await scratch.pg.query(`DROP FUNCTION ${FAIL}`);
    }
    expect(
      await scratch.db.user.count({ where: { username: 'doi2.canbo2' } }),
    ).toBe(0);
    expect(readdirSync(folder)).toEqual([]);
    const configs = await scratch.db.teamPermissionConfig.findMany({
      where: { teamId: { in: PROCESSING_UNITS.map((u) => u.teamId) } },
    });
    expect(new Set(configs.map((c) => c.memberTemplateId))).toEqual(
      new Set([sourceTemplate]),
    );
  });

  it('undo locks what it created and restores names, flags and template; refused while petitions are linked', async () => {
    await makeUser(`${tag}-old5`, 'team_doi5_pc02', { canDispatch: true });
    const { batchId } = await real();
    const linked = await scratch.db.unitToolBatch.create({
      data: { kind: LINK_BATCH_KIND, actorId: tag, items: { groups: [] } },
    });
    const undo = () => go('--hoan-tac', batchId!, '--nguoi-thuc-hien', admin);
    expect((await undo()).refused).toContain('hoàn tác lô đó trước');
    await scratch.db.unitToolBatch.update({
      where: { id: linked.id },
      data: { revertedAt: new Date() },
    });
    expect((await undo()).refused).toBeNull();
    expect((await user('doi2.canbo2')).isActive).toBe(false);
    expect(await user('doi2.canbo')).toMatchObject({
      isActive: true,
      firstName: 'old',
      lastName: 'doi2.canbo',
    });
    expect((await user(`${tag}-old5`)).canDispatch).toBe(true);
    const configs = await scratch.db.teamPermissionConfig.findMany({
      where: { teamId: { in: PROCESSING_UNITS.map((u) => u.teamId) } },
    });
    expect(new Set(configs.map((c) => c.memberTemplateId))).toEqual(
      new Set([sourceTemplate]),
    );

    // Issued again afterwards: the accounts this tool had locked are its own, so they open with a new password.
    const again = await runUnitAccounts(
      parseArgs([
        '--that',
        '--nguoi-thuc-hien',
        admin,
        '--ra',
        folder,
        '--dia-chi',
        'http://example.test/',
      ]),
      {
        db: scratch.db,
        print: () => undefined,
        now: () => new Date('2031-01-01T00:00:00Z'),
      },
    );
    batches.push(again.batchId!);
    expect(again.refused).toBeNull();
    expect(await user('doi2.canbo2')).toMatchObject({
      isActive: true,
      mustChangePassword: true,
    });
  });
});
