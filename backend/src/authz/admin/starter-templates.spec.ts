import { NotFoundException } from '@nestjs/common';
import {
  PERMISSION_RESOURCES,
  pairsOf,
  scopeSubjectOf,
} from '../../../prisma/permission-resources';
import { AuthzAdminService } from './authz-admin.service';
import { entryProblems } from '../engine/validate';
import type { Reach } from '../engine/types';
import {
  processingUnitTemplate,
  STARTER_TEMPLATES,
  starterTemplates,
} from './starter-templates';

/** Every pair of the real catalogue: the widest thing an officer role could hold. */
const EVERYTHING: string[] = PERMISSION_RESOURCES.flatMap(pairsOf);
const aboutRecords = new Set<string>(
  PERMISSION_RESOURCES.filter((r) => scopeSubjectOf(r)).flatMap(pairsOf),
);
const views = new Set(
  PERMISSION_RESOURCES.flatMap((r) =>
    r.basic.view ? [r.basic.view as string] : [],
  ),
);
const problemsOf = (entries: Record<string, Reach>) =>
  entryProblems(new Map(Object.entries(entries)));
const ALL_CODES = [
  'STARTER_AS_TODAY',
  'STARTER_OWN_ONLY',
  'STARTER_VIEW_ONLY',
  'STARTER_LEADERSHIP',
  'STARTER_WARD_SUBMIT',
  'STARTER_WARD_REVIEW',
  'STARTER_WARD_INTAKE',
  'STARTER_TEAM_ONLY',
  'STARTER_PROCESSING_UNIT',
  'STARTER_STAY_OFFICER',
  'STARTER_STAY_LEADER',
];
const REGISTERS = ['SuspensionEntry', 'DiscontinuationEntry'] as const;
/** Both registers get the same grant at the same reach: the matrix of SPEC section 2 holds for each of them. */
const bothRegisters = (grants: Record<string, Reach>): Record<string, Reach> =>
  Object.fromEntries(
    REGISTERS.flatMap((subject) =>
      Object.entries(grants).map(([action, reach]) => [
        `${action}:${subject}`,
        reach,
      ]),
    ),
  );

describe('starter templates', () => {
  it('there are eleven, with distinct codes and names', () => {
    expect(STARTER_TEMPLATES.map((t) => t.code)).toEqual(ALL_CODES);
    expect(new Set(STARTER_TEMPLATES.map((t) => t.name)).size).toBe(11);
  });

  it('"team only": the officer role\'s permissions, records of exactly the team plus the person\'s own', () => {
    const meta = STARTER_TEMPLATES.find((t) => t.code === 'STARTER_TEAM_ONLY')!;
    expect(meta.name).toBe('Cán bộ: chỉ tổ mình');
    expect(meta.description).toMatch(/tổ mình/);
    const made = starterTemplates([
      'read:Petition',
      'edit:Petition',
      'read:Case',
      'read:Directory',
    ]);
    expect(made.STARTER_TEAM_ONLY.entries).toEqual({
      'edit:Petition': 'TEAM_OWN',
      'read:Case': 'TEAM_OWN',
      'read:Directory': 'ALL',
      'read:Petition': 'TEAM_OWN',
    });
  });

  it('the processing unit: petitions only reported on, ward requests entered on its own records, every other entry as the unit has it now', () => {
    const petitions = {
      'read:Petition': 'TEAM_OWN',
      'reportResult:Petition': 'TEAM_OWN',
      'write:Petition': 'TEAM_CREATED',
      'edit:Petition': 'TEAM_CREATED',
      'delete:Petition': 'TEAM_CREATED',
    };
    const current: Record<string, Reach> = {
      'read:Petition': 'TEAM_TREE',
      'edit:Petition': 'TEAM_TREE',
      'export_full:Petition': 'ALL',
      'read:Case': 'TEAM_OWN',
      'edit:Case': 'OWN',
      'read:Directory': 'ALL',
    };
    const made = processingUnitTemplate({
      ...current,
      'read:WardAssignment': 'ALL',
      'review:WardAssignment': 'ALL',
    });
    expect(made).toEqual({
      ...petitions,
      ...starterTemplates([]).STARTER_WARD_INTAKE.entries,
      'read:Case': 'TEAM_OWN',
      'edit:Case': 'OWN',
      'read:Directory': 'ALL',
    });
    expect(problemsOf(made)).toEqual([]);
    expect(current['edit:Petition']).toBe('TEAM_TREE');
    // The template of the "create the starter templates" button: the same rule over "team only".
    const starters = starterTemplates(EVERYTHING);
    expect(starters.STARTER_PROCESSING_UNIT.entries).toEqual(
      processingUnitTemplate(starters.STARTER_TEAM_ONLY.entries),
    );
  });

  it('the leadership template sees every kind of record at ALL, holds the steps of the flows, and holds nothing that writes', () => {
    const entries = starterTemplates(['read:Petition']).STARTER_LEADERSHIP
      .entries;
    expect(entries).toEqual({
      'read:Petition': 'ALL',
      'read:Incident': 'ALL',
      'read:Case': 'ALL',
      'read:ProcessingStep': 'ALL',
      'read:WardAssignment': 'ALL',
      ...bothRegisters({ read: 'ALL', recordReview: 'ALL', exportFull: 'ALL' }),
    });
    // Seeing, rating a register entry and exporting it: never a permission that adds, changes, deletes, restores or imports.
    for (const permission of Object.keys(entries))
      expect(['read', 'recordReview', 'exportFull']).toContain(
        permission.split(':')[0],
      );
    // The same whatever the officer role holds: it is not built from it.
    expect(starterTemplates([]).STARTER_LEADERSHIP.entries).toEqual(entries);
  });

  it('the ward template: a ward unit submits and keeps its own requests (its team, its people), and decides nothing', () => {
    const entries = starterTemplates([]).STARTER_WARD_SUBMIT.entries;
    expect(entries).toEqual({
      'read:WardAssignment': 'TEAM_TREE',
      'write:WardAssignment': 'TEAM_TREE',
      'edit:WardAssignment': 'TEAM_TREE',
      'delete:WardAssignment': 'TEAM_TREE',
    });
    expect(problemsOf(entries)).toEqual([]);
  });

  it('the PC02 review template: sees and decides every request, sees matches in other units, and edits no request', () => {
    const entries = starterTemplates([]).STARTER_WARD_REVIEW.entries;
    expect(entries).toEqual({
      'read:WardAssignment': 'ALL',
      'review:WardAssignment': 'ALL',
      'matchSubjects:WardAssignment': 'ALL',
    });
    expect(entries['edit:WardAssignment']).toBeUndefined();
    expect(problemsOf(entries)).toEqual([]);
  });

  it('the shared desk template: its own records only, with the marker, and nothing that decides', () => {
    const entries = starterTemplates([]).STARTER_WARD_INTAKE.entries;
    expect(entries).toEqual({
      'read:WardAssignment': 'OWN',
      'write:WardAssignment': 'OWN',
      'edit:WardAssignment': 'OWN',
      'delete:WardAssignment': 'OWN',
      'intake:WardAssignment': 'OWN',
    });
    expect(entries['review:WardAssignment']).toBeUndefined();
    expect(problemsOf(entries)).toEqual([]);
  });

  it('"Sổ: cán bộ" (SPEC section 2, officer column): see, add, change, restore and review across the team tree; delete only what is theirs; no import, no limitation adjustment, no full export', () => {
    const meta = STARTER_TEMPLATES.find(
      (t) => t.code === 'STARTER_STAY_OFFICER',
    )!;
    expect(meta.name).toBe('Sổ: cán bộ');
    const entries = starterTemplates([]).STARTER_STAY_OFFICER.entries;
    expect(entries).toEqual(
      bothRegisters({
        read: 'TEAM_TREE',
        write: 'TEAM_TREE',
        edit: 'TEAM_TREE',
        delete: 'OWN',
        restore: 'TEAM_TREE',
        recordReview: 'TEAM_TREE',
      }),
    );
    for (const withheld of ['import', 'adjustLimitation', 'exportFull']) {
      for (const subject of REGISTERS)
        expect(entries[`${withheld}:${subject}`]).toBeUndefined();
    }
    expect(problemsOf(entries)).toEqual([]);
  });

  it('"Sổ: tổ trưởng" (SPEC section 2, team leader column): every permission of both registers across the team tree', () => {
    const meta = STARTER_TEMPLATES.find(
      (t) => t.code === 'STARTER_STAY_LEADER',
    )!;
    expect(meta.name).toBe('Sổ: tổ trưởng');
    const entries = starterTemplates([]).STARTER_STAY_LEADER.entries;
    expect(entries).toEqual(
      bothRegisters({
        read: 'TEAM_TREE',
        write: 'TEAM_TREE',
        edit: 'TEAM_TREE',
        delete: 'TEAM_TREE',
        import: 'TEAM_TREE',
        restore: 'TEAM_TREE',
        recordReview: 'TEAM_TREE',
        adjustLimitation: 'TEAM_TREE',
        exportFull: 'TEAM_TREE',
      }),
    );
    // The two together are the 18 pairs of the two register resources: nothing is left out, nothing is made up.
    const catalogue = PERMISSION_RESOURCES.filter(
      (r) =>
        r.key === 'suspensionEntries' || r.key === 'discontinuationEntries',
    ).flatMap(pairsOf);
    expect(Object.keys(entries).sort()).toEqual([...catalogue].sort());
    expect(catalogue).toHaveLength(18);
    expect(problemsOf(entries)).toEqual([]);
  });

  it('the officer template is a subset of the leader template, and the leader holds strictly more', () => {
    const made = starterTemplates([]);
    const leader = new Set(Object.keys(made.STARTER_STAY_LEADER.entries));
    for (const permission of Object.keys(made.STARTER_STAY_OFFICER.entries))
      expect(leader.has(permission)).toBe(true);
    expect(leader.size).toBeGreaterThan(
      Object.keys(made.STARTER_STAY_OFFICER.entries).length,
    );
  });

  it('the catalogue has both kinds of permission, or the assertions below would prove nothing', () => {
    expect(aboutRecords.size).toBeGreaterThan(5);
    expect(EVERYTHING.length - aboutRecords.size).toBeGreaterThan(5);
    expect(views.size).toBeGreaterThan(5);
  });

  describe.each([
    ['a role that holds everything in the catalogue', EVERYTHING],
    [
      'a role that holds a few things',
      ['read:Petition', 'edit:Petition', 'read:Case', 'read:Directory'],
    ],
  ])('from %s', (_name, held) => {
    const made = starterTemplates(held);

    it('every template is valid as it stands (it can be saved without a correction)', () => {
      for (const doc of Object.values(made))
        expect(problemsOf(doc.entries)).toEqual([]);
    });

    it('"as today": exactly what the role holds; records reach the team tree, the rest is simply held', () => {
      const entries = made.STARTER_AS_TODAY.entries;
      expect(Object.keys(entries).sort()).toEqual([...new Set(held)].sort());
      for (const [permission, reach] of Object.entries(entries)) {
        expect(reach).toBe(aboutRecords.has(permission) ? 'TEAM_TREE' : 'ALL');
      }
    });

    it('"own only": the same permissions, records limited to the person\'s own', () => {
      const entries = made.STARTER_OWN_ONLY.entries;
      expect(Object.keys(entries).sort()).toEqual(
        Object.keys(made.STARTER_AS_TODAY.entries).sort(),
      );
      for (const [permission, reach] of Object.entries(entries)) {
        expect(reach).toBe(aboutRecords.has(permission) ? 'OWN' : 'ALL');
      }
    });

    it('"team only": the same permissions as "as today", records at TEAM_OWN, the rest simply held', () => {
      const entries = made.STARTER_TEAM_ONLY.entries;
      expect(Object.keys(entries).sort()).toEqual(
        Object.keys(made.STARTER_AS_TODAY.entries).sort(),
      );
      for (const [permission, reach] of Object.entries(entries)) {
        expect(reach).toBe(aboutRecords.has(permission) ? 'TEAM_OWN' : 'ALL');
      }
    });

    it('"view only": the view permission of each resource the role may open, and nothing that changes anything', () => {
      const keys = Object.keys(made.STARTER_VIEW_ONLY.entries);
      expect(keys.sort()).toEqual(
        [...new Set(held)].filter((p) => views.has(p)).sort(),
      );
      expect(keys.length).toBeGreaterThan(0);
    });
  });

  it('a permission the catalogue does not know is left out (it could be neither shown nor validated)', () => {
    const made = starterTemplates(['read:Petition', 'frobnicate:Nothing']);
    expect(Object.keys(made.STARTER_AS_TODAY.entries)).toEqual([
      'read:Petition',
    ]);
  });

  it('a role that holds nothing gives empty templates, not an error', () => {
    // The three built from the role are empty; the leadership and ward templates are not built from it (tested above).
    const {
      STARTER_LEADERSHIP,
      STARTER_WARD_SUBMIT,
      STARTER_WARD_REVIEW,
      STARTER_WARD_INTAKE,
      STARTER_PROCESSING_UNIT,
      STARTER_STAY_OFFICER,
      STARTER_STAY_LEADER,
      ...fromTheRole
    } = starterTemplates([]);
    for (const doc of Object.values(fromTheRole))
      expect(doc.entries).toEqual({});
    for (const doc of [
      STARTER_LEADERSHIP,
      STARTER_WARD_SUBMIT,
      STARTER_WARD_REVIEW,
      STARTER_WARD_INTAKE,
      STARTER_PROCESSING_UNIT,
      STARTER_STAY_OFFICER,
      STARTER_STAY_LEADER,
    ]) {
      expect(Object.keys(doc.entries).length).toBeGreaterThan(0);
    }
  });
});

describe('AuthzAdminService.createStarterTemplates', () => {
  /** The service with a database that has the officer role and the given templates, and `commit` observed. */
  function build(
    options: {
      role?: { action: string; subject: string }[] | null;
      existingCodes?: string[];
    } = {},
  ) {
    const role =
      options.role === null
        ? null
        : {
            permissions: (
              options.role ?? [
                { action: 'read', subject: 'Petition' },
                { action: 'edit', subject: 'Petition' },
              ]
            ).map((permission) => ({ permission })),
          };
    const prisma = {
      role: { findUnique: jest.fn().mockResolvedValue(role) },
      permissionTemplate: {
        findMany: jest
          .fn()
          .mockResolvedValue(
            (options.existingCodes ?? []).map((code) => ({ code })),
          ),
      },
    };
    const service = new AuthzAdminService(
      prisma as never,
      {} as never,
      {} as never,
    );
    const commit = jest
      .spyOn(service, 'commit')
      .mockResolvedValue({ changed: true, changeSetId: 'set-1', items: [] });
    return { service, prisma, commit };
  }

  it('creates every missing one in ONE change, from the officer role of the database, judged like any save', async () => {
    const { service, prisma, commit } = build();
    const result = await service.createStarterTemplates('admin-1', {
      ipAddress: '10.0.0.1',
    });
    expect(prisma.role.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { name: 'OFFICER' } }),
    );
    expect(commit).toHaveBeenCalledTimes(1);
    const [actorId, kind, wanted, options] = commit.mock.calls[0];
    expect(actorId).toBe('admin-1');
    expect(kind).toBe('STARTER_TEMPLATES_CREATED');
    expect(options).toMatchObject({
      reason: expect.any(String) as unknown,
      meta: { ipAddress: '10.0.0.1' },
    });
    expect(wanted.map((w) => (w.after as { code: string }).code)).toEqual(
      ALL_CODES,
    );
    expect(
      (wanted[1].after as { entries: Record<string, string> }).entries,
    ).toEqual({ 'edit:Petition': 'OWN', 'read:Petition': 'OWN' });
    expect(
      (wanted[2].after as { entries: Record<string, string> }).entries,
    ).toEqual({ 'read:Petition': 'TEAM_TREE' });
    expect(
      (wanted[7].after as { entries: Record<string, string> }).entries,
    ).toEqual({ 'edit:Petition': 'TEAM_OWN', 'read:Petition': 'TEAM_OWN' });
    expect(result.created.map((c) => c.code)).toEqual(ALL_CODES);
    expect(new Set(result.created.map((c) => c.id)).size).toBe(11);
    expect(result.existing).toEqual([]);
  });

  it('a caller may give the reason the history shows (a scripted change says what it is for)', async () => {
    const { service, commit } = build();
    await service.createStarterTemplates(
      'admin-1',
      undefined,
      'Sơ đồ PC02 26/11/2026',
    );
    expect(commit.mock.calls[0][3]).toMatchObject({
      reason: 'Sơ đồ PC02 26/11/2026',
    });
  });

  it('one that exists already (also renamed or archived: the code is what counts) is left alone', async () => {
    const { service, commit } = build({ existingCodes: ['STARTER_OWN_ONLY'] });
    const result = await service.createStarterTemplates('admin-1');
    expect(
      commit.mock.calls[0][2].map((w) => (w.after as { code: string }).code),
    ).toEqual(ALL_CODES.filter((c) => c !== 'STARTER_OWN_ONLY'));
    expect(result.existing).toEqual(['STARTER_OWN_ONLY']);
  });

  it('all eleven exist: nothing is written and it says so', async () => {
    const { service, commit } = build({ existingCodes: ALL_CODES });
    await expect(
      service.createStarterTemplates('admin-1'),
    ).resolves.toMatchObject({
      changed: false,
      created: [],
      changeSetId: null,
    });
    expect(commit).not.toHaveBeenCalled();
  });

  it('a database without the officer role is told apart from "nothing to do"', async () => {
    const { service, commit } = build({ role: null });
    await expect(service.createStarterTemplates('admin-1')).rejects.toThrow(
      NotFoundException,
    );
    expect(commit).not.toHaveBeenCalled();
  });
});
