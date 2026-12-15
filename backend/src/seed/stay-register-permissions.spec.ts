import * as fs from 'fs';
import * as path from 'path';
import { SEED_PERMISSIONS } from '../../prisma/seed-permissions';
import { seedQuyen } from '../../prisma/seed-quyen';

const SUBJECTS = ['SuspensionEntry', 'DiscontinuationEntry'] as const;
const ACTIONS = [
  'read',
  'write',
  'edit',
  'delete',
  'import',
  'restore',
  'recordReview',
  'adjustLimitation',
  'exportFull',
] as const;
const PAIRS = SUBJECTS.flatMap((subject) =>
  ACTIONS.map((action) => `${action}:${subject}`),
);

interface Row {
  id: string;
  action: string;
  subject: string;
}

/** A stateful stand-in for the three tables `seedQuyen` touches; an OFFICER already holds one unrelated grant. */
function fakeDatabase() {
  const permissions = new Map<string, Row>();
  const grants = new Set<string>(['officer:old-read-case']);
  permissions.set('read:Case', {
    id: 'old-read-case',
    action: 'read',
    subject: 'Case',
  });
  let writes = 0;
  type PermissionKey = { action_subject: { action: string; subject: string } };
  type GrantKey = {
    roleId_permissionId: { roleId: string; permissionId: string };
  };
  const permissionKey = ({
    action,
    subject,
  }: {
    action: string;
    subject: string;
  }) => `${action}:${subject}`;
  const client = {
    permission: {
      findUnique: ({ where }: { where: PermissionKey }) =>
        Promise.resolve(
          permissions.get(permissionKey(where.action_subject)) ?? null,
        ),
      upsert: ({
        where,
        create,
      }: {
        where: PermissionKey;
        create: { action: string; subject: string };
      }) => {
        const key = permissionKey(where.action_subject);
        if (!permissions.has(key)) {
          writes += 1;
          permissions.set(key, {
            id: `id-${key}`,
            action: create.action,
            subject: create.subject,
          });
        }
        return Promise.resolve(permissions.get(key));
      },
      findMany: ({ where }: { where: { subject: { not: string } } }) =>
        Promise.resolve(
          [...permissions.values()].filter(
            (p) => p.subject !== where.subject.not,
          ),
        ),
    },
    role: { findUnique: () => Promise.resolve({ id: 'admin' }) },
    rolePermission: {
      findUnique: ({ where }: { where: GrantKey }) =>
        Promise.resolve(
          grants.has(
            `${where.roleId_permissionId.roleId}:${where.roleId_permissionId.permissionId}`,
          )
            ? {}
            : null,
        ),
      create: ({
        data,
      }: {
        data: { roleId: string; permissionId: string };
      }) => {
        writes += 1;
        grants.add(`${data.roleId}:${data.permissionId}`);
        return Promise.resolve({});
      },
    },
  };
  return { client, permissions, grants, writes: () => writes };
}

describe('stay register permissions in the seed', () => {
  it('declares exactly the 18 pairs of the two registers: four basic and five extra pairs each', () => {
    const declared = SEED_PERMISSIONS.filter((p) =>
      (SUBJECTS as readonly string[]).includes(p.subject),
    ).map((p) => `${p.action}:${p.subject}`);
    expect(declared.sort()).toEqual([...PAIRS].sort());
    expect(declared).toHaveLength(18);
  });

  it('gives every declared pair a description for the permission list', () => {
    const rows = SEED_PERMISSIONS.filter((p) =>
      (SUBJECTS as readonly string[]).includes(p.subject),
    );
    expect(rows).toHaveLength(18);
    for (const p of rows)
      expect(
        (p as { description?: string }).description?.length ?? 0,
      ).toBeGreaterThan(0);
  });

  it('grants the 18 pairs to ADMIN, and a second run changes nothing', async () => {
    const db = fakeDatabase();
    await seedQuyen(db.client as never);
    const adminHas = (pair: string) =>
      db.grants.has(`admin:${db.permissions.get(pair)?.id}`);
    expect(PAIRS.filter((pair) => !adminHas(pair))).toEqual([]);

    const grantsAfterFirst = [...db.grants].sort();
    const permissionsAfterFirst = [...db.permissions.keys()].sort();
    const writesAfterFirst = db.writes();
    await seedQuyen(db.client as never);
    expect([...db.grants].sort()).toEqual(grantsAfterFirst);
    expect([...db.permissions.keys()].sort()).toEqual(permissionsAfterFirst);
    expect(db.writes()).toBe(writesAfterFirst);
  });

  it('gives no other role any of the 18 pairs: the narrow seed grants only ADMIN, and the full seed files never name the subjects', async () => {
    const db = fakeDatabase();
    await seedQuyen(db.client as never);
    const ids = new Set(PAIRS.map((pair) => db.permissions.get(pair)?.id));
    expect(
      [...db.grants].filter(
        (g) => !g.startsWith('admin:') && ids.has(g.split(':')[1]),
      ),
    ).toEqual([]);

    // `seed.ts` and the other seed files give OFFICER and the other roles explicit lists of subjects. Naming either
    // register subject in any of them would hand the pairs to a role.
    const prismaDir = path.resolve(__dirname, '../../prisma');
    const files = fs
      .readdirSync(prismaDir)
      .filter(
        (f) =>
          /^seed.*\.ts$/.test(f) &&
          !f.endsWith('.spec.ts') &&
          f !== 'seed-permissions.ts',
      );
    expect(files).toContain('seed.ts');
    const naming = files.filter((f) =>
      SUBJECTS.some((s) =>
        fs.readFileSync(path.join(prismaDir, f), 'utf8').includes(s),
      ),
    );
    expect(naming).toEqual([]);
  });
});
