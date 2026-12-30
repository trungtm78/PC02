import * as fs from 'fs';
import * as path from 'path';
import 'reflect-metadata';
import { Controller, Get } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import {
  ANY_PERMISSIONS_KEY,
  PERMISSIONS_KEY,
  RequireAnyPermissions,
  RequirePermissions,
} from '../auth/decorators/permissions.decorator';
import { SEED_PERMISSIONS } from '../../prisma/seed-permissions';
import {
  RECORD_SUBJECTS,
  SCOPED_ACTIONS,
  type RecordSubject,
} from '../common/utils/precise-scope';
import { ownerFieldOf } from '../common/utils/scope-filter.util';
import {
  allowedDepths,
  BASIC_CAPABILITIES,
  depthRank,
  isSensitivePermission,
  pairsOf,
  PERMISSION_DEPTHS,
  PERMISSION_RESOURCES,
  RESOURCE_GROUPS,
  resourceByKey,
  resourceOfPermission,
  scopeSubjectOf,
  reachIncludes,
  type PermissionDepth,
  type PermissionResource,
} from '../../prisma/permission-resources';

// Loading every controller pulls in the 2FA chain (otplib, qrcode: ESM only). The mock shapes MUST be exactly those of
// `app.bootstrap.spec.ts` / `two-fa.service.spec.ts`: suites that share a worker share its module registry, and an
// empty mock here leaked into the 2FA suite and failed it at random (seen 14/11/2026).
jest.mock('otplib', () => ({
  generateSecret: jest.fn().mockReturnValue('JBSWY3DPEHPK3PXP'),
  generateURI: jest
    .fn()
    .mockReturnValue(
      'otpauth://totp/PC02:user@test.com?secret=JBSWY3DPEHPK3PXP&issuer=PC02',
    ),
  verify: jest.fn().mockResolvedValue({ valid: true }),
  generate: jest.fn().mockResolvedValue('123456'),
}));
jest.mock('qrcode', () => ({
  toDataURL: jest.fn().mockResolvedValue('data:image/png;base64,fake'),
}));

/**
 * GATE: the catalogue a person sets team permissions from is the same set the guards check.
 *
 * A pair the guards check but the catalogue lacks could never be granted to a team: the screen behind it would
 * vanish for every non-admin the day permissions by team are enforced, and no test would be red. A pair in the
 * catalogue that is not seeded would be a tick box that does nothing.
 */
type Rule = { action: string; subject: string };
type ControllerClass = { name: string; prototype: object };
const SRC = path.resolve(__dirname, '..');

function controllerFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return controllerFiles(p);
    return e.name.endsWith('.controller.ts') ? [p] : [];
  });
}

/** Every pair a controller class asks for, on the class and on each route, in "all of" and "any of" form. */
function pairsAskedBy(cls: ControllerClass): string[] {
  const read = (target: object): Rule[] => [
    ...((Reflect.getMetadata(PERMISSIONS_KEY, target) ?? []) as Rule[]),
    ...((Reflect.getMetadata(ANY_PERMISSIONS_KEY, target) ?? []) as Rule[]),
  ];
  const rules = read(cls);
  for (
    let p: object | null = cls.prototype;
    p && p !== Object.prototype;
    p = Object.getPrototypeOf(p) as object | null
  ) {
    for (const name of Object.getOwnPropertyNames(p)) {
      const d = Object.getOwnPropertyDescriptor(p, name);
      if (name === 'constructor' || !d || typeof d.value !== 'function')
        continue;
      if (Reflect.getMetadata(METHOD_METADATA, d.value as object) === undefined)
        continue;
      rules.push(...read(d.value as object));
    }
  }
  return rules.map((r) => `${r.action}:${r.subject}`);
}

function everyRoutePair(): { pairs: Set<string>; classes: number } {
  const pairs = new Set<string>();
  let classes = 0;
  for (const file of controllerFiles(SRC)) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require(file) as Record<string, unknown>;
    for (const value of Object.values(mod)) {
      if (
        typeof value !== 'function' ||
        Reflect.getMetadata(PATH_METADATA, value) === undefined
      )
        continue;
      classes += 1;
      for (const pair of pairsAskedBy(value as ControllerClass))
        pairs.add(pair);
    }
  }
  return { pairs, classes };
}

const DEPTHS_WITHOUT_CREATED = PERMISSION_DEPTHS.filter(
  (depth) => depth !== 'TEAM_CREATED',
);

const seeded = SEED_PERMISSIONS.map((p) => `${p.action}:${p.subject}`);
const catalogued = PERMISSION_RESOURCES.flatMap((r) =>
  pairsOf(r).map((pair) => ({ pair, resource: r.key })),
);

describe('GATE: the permission catalogue is what the guards check', () => {
  it('every seeded permission belongs to exactly one resource', () => {
    const owners = new Map<string, string[]>();
    for (const { pair, resource } of catalogued)
      owners.set(pair, [...(owners.get(pair) ?? []), resource]);
    expect(seeded.filter((p) => !owners.has(p))).toEqual([]);
    expect([...owners].filter(([, o]) => o.length > 1)).toEqual([]);
  });

  it('the catalogue offers nothing that is not seeded', () => {
    const known = new Set(seeded);
    expect(catalogued.filter((c) => !known.has(c.pair))).toEqual([]);
  });

  it('every pair a route asks for (all-of and any-of, class and method, any order) is in the catalogue', () => {
    const { pairs, classes } = everyRoutePair();
    // A scan that found nothing would be green for the wrong reason.
    expect(classes).toBeGreaterThan(60);
    expect(pairs.size).toBeGreaterThan(55);
    expect(pairs.has('manage_access:CaseGovernance')).toBe(true); // subject-first, second pair of a multi-line usage
    expect([...pairs].filter((p) => !resourceOfPermission(p))).toEqual([]);
  });

  it('negative control: the scan reads second pairs, any-of pairs and class-level pairs', () => {
    @Controller('sample')
    @RequirePermissions({ action: 'read', subject: 'ClassLevel' })
    class Sample {
      @Get('a')
      @RequirePermissions(
        { action: 'read', subject: 'Case' },
        { subject: 'Nowhere', action: 'second' },
      )
      a() {}

      @Get('b')
      @RequireAnyPermissions({ action: 'any', subject: 'Nowhere' })
      b() {}

      notARoute() {}
    }
    const asked = pairsAskedBy(Sample);
    expect(asked.sort()).toEqual([
      'any:Nowhere',
      'read:Case',
      'read:ClassLevel',
      'second:Nowhere',
    ]);
    expect(asked.filter((p) => !resourceOfPermission(p)).sort()).toEqual([
      'any:Nowhere',
      'read:ClassLevel',
      'second:Nowhere',
    ]);
  });

  it('every menu permission of the frontend is in the catalogue', () => {
    const features = path.resolve(SRC, '../../frontend/src/features');
    const quyen = new Set<string>();
    for (const feature of fs.readdirSync(features)) {
      const menu = path.join(features, feature, 'menu.ts');
      if (!fs.existsSync(menu)) continue;
      for (const list of fs
        .readFileSync(menu, 'utf8')
        .matchAll(/quyen:\s*\[([^\]]*)\]/g)) {
        for (const item of list[1].matchAll(/'([^']+)'/g)) quyen.add(item[1]);
      }
    }
    expect(quyen.size).toBeGreaterThan(15);
    expect(quyen.has('read:Petition')).toBe(true);
    expect([...quyen].filter((q) => !resourceOfPermission(q))).toEqual([]);
  });
});

describe('the catalogue is well formed', () => {
  it('keys are unique, groups are known, and every basic capability is one of the four', () => {
    const keys = PERMISSION_RESOURCES.map((r) => r.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const r of PERMISSION_RESOURCES) {
      expect(RESOURCE_GROUPS).toContain(r.group);
      for (const capability of Object.keys(r.basic))
        expect(BASIC_CAPABILITIES).toContain(capability);
      expect(pairsOf(r).length).toBeGreaterThan(0);
    }
  });

  it('a pair is not both a basic capability and an extra of its resource, and sensitive pairs are its own', () => {
    for (const r of PERMISSION_RESOURCES) {
      const basic = new Set(Object.values(r.basic));
      expect(Object.values(r.extras ?? {}).filter((p) => basic.has(p))).toEqual(
        [],
      );
      expect(
        (r.sensitive ?? []).filter((p) => !pairsOf(r).includes(p)),
      ).toEqual([]);
    }
  });

  it('a child resource points at a resource that exists and ends at one with records of its own', () => {
    for (const r of PERMISSION_RESOURCES) {
      if (r.recordScope?.kind !== 'parent') continue;
      expect(resourceByKey(r.recordScope.resource)).toBeDefined();
      expect(scopeSubjectOf(r)).toBeDefined();
    }
    expect(
      scopeSubjectOf(resourceByKey('documents') as PermissionResource),
    ).toBe('Case');
    expect(
      scopeSubjectOf(resourceByKey('petitions') as PermissionResource),
    ).toBe('Petition');
    expect(
      scopeSubjectOf(resourceByKey('users') as PermissionResource),
    ).toBeUndefined();
  });

  it('a parent chain that loops ends instead of hanging', () => {
    const loop: PermissionResource = {
      key: 'documents',
      group: 'business',
      basic: {},
      recordScope: { kind: 'parent', resource: 'documents' },
    };
    expect(scopeSubjectOf(loop)).toBeUndefined();
    const orphan: PermissionResource = {
      key: 'x',
      group: 'business',
      basic: {},
      recordScope: { kind: 'parent', resource: 'nowhere' },
    };
    expect(scopeSubjectOf(orphan)).toBeUndefined();
  });

  it('record resources can be granted at every depth; the others are all or nothing', () => {
    expect(allowedDepths('read:Petition')).toEqual(PERMISSION_DEPTHS);
    // Only a petition remembers the unit it was entered for.
    expect(allowedDepths('edit:Document')).toEqual(DEPTHS_WITHOUT_CREATED);
    expect(DEPTHS_WITHOUT_CREATED).toHaveLength(PERMISSION_DEPTHS.length - 1);
    expect(allowedDepths('write:User')).toEqual(['NONE', 'ALL']);
    expect(allowedDepths('made:Up')).toEqual(['NONE', 'ALL']);
  });

  it('GATE: every record subject of the scope filters is one resource of the catalogue, with the same owner field', () => {
    const own = PERMISSION_RESOURCES.flatMap((r) =>
      r.recordScope?.kind === 'own' ? [r.recordScope] : [],
    );
    expect([...own.map((s) => s.subject)].sort()).toEqual(
      [...RECORD_SUBJECTS].sort(),
    );
    for (const s of own)
      expect(s.ownerField).toBe(ownerFieldOf(s.subject as RecordSubject));
  });

  it('the stay registers: two business resources, four basic pairs and five extras each, owned by the custody officer', () => {
    const extraActions = {
      importEntries: 'import',
      restoreEntry: 'restore',
      recordReview: 'recordReview',
      adjustLimitation: 'adjustLimitation',
      exportFull: 'exportFull',
    };
    for (const [key, subject] of [
      ['suspensionEntries', 'SuspensionEntry'],
      ['discontinuationEntries', 'DiscontinuationEntry'],
    ] as const) {
      const resource = resourceByKey(key) as PermissionResource;
      expect(resource.group).toBe('business');
      expect(resource.basic).toEqual({
        view: `read:${subject}`,
        create: `write:${subject}`,
        edit: `edit:${subject}`,
        delete: `delete:${subject}`,
      });
      expect(resource.extras).toEqual(
        Object.fromEntries(
          Object.entries(extraActions).map(([k, action]) => [
            k,
            `${action}:${subject}`,
          ]),
        ),
      );
      expect(resource.recordScope).toEqual({
        kind: 'own',
        subject,
        ownerField: 'custodyOfficerId',
      });
      expect(pairsOf(resource)).toHaveLength(9);
      for (const pair of pairsOf(resource))
        expect(allowedDepths(pair)).toEqual(DEPTHS_WITHOUT_CREATED);
    }
  });

  it('GATE: every scoped action of a subject is a pair of the catalogue that can be limited to records', () => {
    const declared = Object.entries(SCOPED_ACTIONS).flatMap(
      ([subject, actions]) => (actions ?? []).map((a) => `${a}:${subject}`),
    );
    expect(declared.length).toBeGreaterThan(0);
    for (const pair of declared) {
      expect(resourceOfPermission(pair)).toBeDefined();
      expect(allowedDepths(pair)).toEqual(
        pair.endsWith(':Petition') ? PERMISSION_DEPTHS : DEPTHS_WITHOUT_CREATED,
      );
    }
  });

  it('the ward assignment: its own record subject, every pair at every depth, cross-unit matching marked sensitive', () => {
    const ward = resourceByKey('wardAssignments') as PermissionResource;
    expect(scopeSubjectOf(ward)).toBe('WardAssignment');
    for (const pair of pairsOf(ward))
      expect(allowedDepths(pair)).toEqual(DEPTHS_WITHOUT_CREATED);
    expect(isSensitivePermission('matchSubjects:WardAssignment')).toBe(true);
    expect(isSensitivePermission('review:WardAssignment')).toBe(false);
  });

  it('GATE: every resource and every extra of the real catalogue has a label on the screen', () => {
    // Read from the locale file itself: the frontend's own gate checks a hand-written copy of the catalogue, which a
    // resource added here does not reach.
    const locale = fs.readFileSync(
      path.resolve(SRC, '../../frontend/src/locales/permissions.vi.ts'),
      'utf8',
    );
    const labels = (table: string): Map<string, string> => {
      const start = locale.indexOf(`\n  ${table}: {`);
      expect(start).toBeGreaterThan(-1);
      const body = locale.slice(start, locale.indexOf('\n  }', start));
      return new Map(
        [...body.matchAll(/^\s+(\w+):\s*'([^']*)'/gm)].map((m) => [m[1], m[2]]),
      );
    };
    const resources = labels('resources');
    const extras = labels('extras');
    expect(resources.size).toBeGreaterThan(15);
    expect(
      PERMISSION_RESOURCES.map((r) => r.key).filter((k) => !resources.get(k)),
    ).toEqual([]);
    expect(
      PERMISSION_RESOURCES.flatMap((r) => Object.keys(r.extras ?? {})).filter(
        (k) => !extras.get(k),
      ),
    ).toEqual([]);
  });

  it('depths are ordered from none to all', () => {
    expect(PERMISSION_DEPTHS.map(depthRank)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    // "Exactly the team + one's own" reaches all of OWN and of TEAM, and the whole team reaches all of it.
    expect([...PERMISSION_DEPTHS]).toEqual([
      'NONE',
      'OWN',
      'TEAM_CREATED',
      'TEAM',
      'TEAM_OWN',
      'TEAM_TREE',
      'ALL',
    ]);
  });

  it('one depth lies within another by what it reaches, not by its rank', () => {
    const within = (narrower: PermissionDepth) =>
      PERMISSION_DEPTHS.filter((wider) => reachIncludes(wider, narrower));
    expect(within('OWN')).toEqual([
      'OWN',
      'TEAM_CREATED',
      'TEAM_OWN',
      'TEAM_TREE',
      'ALL',
    ]);
    expect(within('TEAM_CREATED')).toEqual([
      'TEAM_CREATED',
      'TEAM_OWN',
      'TEAM_TREE',
      'ALL',
    ]);
    expect(within('TEAM')).toEqual(['TEAM', 'TEAM_OWN', 'TEAM_TREE', 'ALL']);
    expect(within('TEAM_OWN')).toEqual(['TEAM_OWN', 'TEAM_TREE', 'ALL']);
    expect(within('ALL')).toEqual(['ALL']);
  });

  it('knows which grants need a reason', () => {
    expect(isSensitivePermission('export_full:Petition')).toBe(true);
    expect(isSensitivePermission('write:Role')).toBe(true);
    expect(isSensitivePermission('read:Petition')).toBe(false);
    expect(isSensitivePermission('made:Up')).toBe(false);
  });
});
