import type { DataScope } from '../../auth/services/unit-scope.service';
import { AuthzScopeService } from '../../authz/authz-scope.service';
import { AuthzService, type AuthzSnapshot } from '../../authz/authz.service';
import { setEnforcement } from '../../authz/enforcement';
import type {
  OrgTeam,
  Reach,
  TeamConfigInput,
  UserInput,
} from '../../authz/engine/types';
import { wardReadConditions } from '../../ward-assignments/ward-locks';
import {
  NOTHING,
  RECORD_SUBJECTS,
  type PreciseScope,
  type PreciseScopes,
} from './precise-scope';
import {
  assertCreatorInScope,
  assertParentInScope,
  assertPetitionParentInScope,
  assertSourceInScope,
  buildPetitionScopeFilter,
  buildScopeFilter,
  creatorFilter,
  isNoAccessFilter,
  recordInScope,
  recordReadable,
  scopeConditions,
  scopeIsEmpty,
  scopeTeamIds,
  teamInScope,
  userInScope,
} from './scope-filter.util';

/**
 * REGRESSION CONTRACT (owner's order 16/11/2026): adding a record subject must not change, by one character, what the
 * scope helpers answer for petitions, incidents and cases.
 *
 * The snapshot of this file was recorded on the code BEFORE the fourth subject existed (main at 88dfaaaf). Every
 * helper is asked about every scope of a matrix (admin, an officer of PC02, a ward officer, a dispatcher, a person who
 * reaches nothing, and the precise scopes of permissions by team: own, exactly the team, as today, everything, mixed
 * read and write, a dispatcher under enforcement), every operation, the three subjects and a set of records. A
 * different answer anywhere fails this test: what the snapshot holds is the behaviour production runs today.
 *
 * Do not update the snapshot to make this pass. A change that is MEANT to alter one of these answers needs the
 * owner's decision first, and then a new snapshot recorded in a commit of its own that says which answer changed.
 */

const OLD_SUBJECTS = ['Case', 'Incident', 'Petition'] as const;
type OldSubject = (typeof OLD_SUBJECTS)[number];
const OPS = ['read', 'write', 'assign'] as const;
const ME = 'me';

const ALL: PreciseScope = { ...NOTHING, all: true };
const OWN: PreciseScope = { ...NOTHING, own: true };
const TEAM_A: PreciseScope = { ...NOTHING, exactTeamIds: ['A'] };
const TREE_A: PreciseScope = {
  ...NOTHING,
  tree: {
    teamIds: ['A', 'A1'],
    userIds: [ME, 'mate', 'junior'],
    includeUnassigned: true,
  },
};
const TREE_W: PreciseScope = {
  ...NOTHING,
  tree: { teamIds: ['W'], userIds: [ME, 'wardy'], includeUnassigned: false },
};
const MIXED: PreciseScope = {
  ...NOTHING,
  own: true,
  exactTeamIds: ['B'],
  tree: { teamIds: ['A'], userIds: [ME, 'mate'], includeUnassigned: true },
};

/**
 * Precise subjects for the three old subjects; any subject added later is given nothing at all. Built from
 * RECORD_SUBJECTS so that this file compiles and asks the same questions before and after a subject is added.
 */
function subjects(
  map: Partial<Record<OldSubject, { read: PreciseScope; write: PreciseScope }>>,
): PreciseScopes['subjects'] {
  return Object.fromEntries(
    RECORD_SUBJECTS.map((s) => [
      s,
      (map as Record<string, { read: PreciseScope; write: PreciseScope }>)[
        s
      ] ?? { read: NOTHING, write: NOTHING },
    ]),
  ) as PreciseScopes['subjects'];
}
const both = (read: PreciseScope, write: PreciseScope = read) => ({
  read,
  write,
});
const everyOld = (read: PreciseScope, write: PreciseScope = read) => ({
  Case: both(read, write),
  Incident: both(read, write),
  Petition: both(read, write),
});

/** Lists that say "everything": a helper that reads them while a precise scope is present would show here. */
const WIDE = {
  teamIds: ['A', 'A1', 'B', 'W'],
  userIds: [ME, 'mate', 'junior', 'stranger', 'wardy'],
  writableTeamIds: ['A', 'A1', 'B', 'W'],
  writableUserIds: [ME, 'mate', 'junior', 'stranger', 'wardy'],
};
const precise = (
  map: Parameters<typeof subjects>[0],
  extra: Partial<DataScope> = {},
): DataScope => ({
  ...WIDE,
  precise: { userId: ME, subjects: subjects(map) },
  ...extra,
});

const SCOPES: Record<string, DataScope | null> = {
  admin: null,
  pc02Officer: {
    teamIds: ['A', 'A1'],
    userIds: [ME, 'mate', 'junior'],
    writableTeamIds: ['A'],
    writableUserIds: [ME, 'mate'],
  },
  wardOfficer: {
    teamIds: ['W'],
    userIds: [ME, 'wardy'],
    writableTeamIds: ['W'],
    writableUserIds: [ME, 'wardy'],
    isWardOfficer: true,
    wardTeamId: 'W',
  },
  dispatcher: {
    teamIds: ['A'],
    userIds: [ME],
    writableTeamIds: ['A'],
    writableUserIds: [ME],
    canDispatch: true,
  },
  nobody: {
    teamIds: [],
    userIds: [],
    writableTeamIds: [],
    writableUserIds: [],
  },
  missingWriteLists: { teamIds: ['A'], userIds: [ME] } as unknown as DataScope,
  preciseNothing: precise({}),
  preciseOwn: precise(everyOld(OWN)),
  preciseTeam: precise(everyOld(TEAM_A)),
  preciseTree: precise(everyOld(TREE_A)),
  preciseWard: precise(everyOld(TREE_W), {
    isWardOfficer: true,
    wardTeamId: 'W',
  }),
  preciseAll: precise(everyOld(ALL)),
  preciseMixed: precise({
    Case: both(MIXED, OWN),
    Incident: both(TREE_A, NOTHING),
    Petition: both(TEAM_A, ALL),
  }),
  preciseDispatcher: precise(everyOld(OWN), { canDispatch: true }),
};

const TEAMS = ['A', 'A1', 'B', 'W', null] as const;
const OWNERS = [ME, 'mate', 'stranger', 'wardy', null] as const;
const RECORDS = TEAMS.flatMap((assignedTeamId) =>
  OWNERS.map((ownerId) => ({ assignedTeamId, ownerId })),
);
/** The records of the grids have one unit at most: the one they are assigned to. */
const petitionLike = (r: {
  assignedTeamId: string | null;
  ownerId: string | null;
}) => ({ ...r, processingTeamId: null, createdTeamId: null });
/** The same record as a row: every owner column holds its owner. */
const rowOf = (r: Parameters<typeof petitionLike>[0]) => ({
  ...petitionLike(r),
  investigatorId: r.ownerId,
  enteredById: r.ownerId,
});
const label = (r: { assignedTeamId: string | null; ownerId: string | null }) =>
  `${r.assignedTeamId ?? '-'}/${r.ownerId ?? '-'}`;

/** What a throwing check answers: passed, or the exception's class and message. */
function outcome(check: () => void): string {
  try {
    check();
    return 'pass';
  } catch (e) {
    return `${(e as Error).constructor.name}: ${(e as Error).message}`;
  }
}

function answersFor(scope: DataScope | null): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const s = scope ?? undefined;
  out.scopeIsEmpty = scopeIsEmpty(scope);
  for (const op of OPS) {
    out[`buildScopeFilter.${op}.any`] = buildScopeFilter(scope, op);
    out[`buildScopeFilter.${op}.Case`] = buildScopeFilter(scope, op, 'Case');
    out[`buildScopeFilter.${op}.Incident`] = buildScopeFilter(
      scope,
      op,
      'Incident',
    );
    out[`buildPetitionScopeFilter.${op}`] = buildPetitionScopeFilter(scope, op);
    for (const subject of OLD_SUBJECTS)
      out[`scopeConditions.${op}.${subject}`] = scopeConditions(
        scope,
        op,
        subject,
      );
  }
  for (const op of ['read', 'write'] as const) {
    for (const opts of [
      { dispatcherSeesAll: true, whenTeamOnly: 'has-creator' as const },
      { dispatcherSeesAll: false, whenTeamOnly: 'all' as const },
    ]) {
      const f = creatorFilter(scope, op, opts);
      out[
        `creatorFilter.${op}.${opts.dispatcherSeesAll}.${opts.whenTeamOnly}`
      ] = { filter: f, none: isNoAccessFilter(f) };
    }
    for (const subject of OLD_SUBJECTS) {
      out[`scopeTeamIds.${op}.${subject}`] = scopeTeamIds(scope, op, subject);
      out[`teamInScope.${op}.${subject}`] = Object.fromEntries(
        ['A', 'A1', 'B', 'W'].map((t) => [
          t,
          teamInScope(t, scope, op, subject),
        ]),
      );
      out[`userInScope.${op}.${subject}`] = Object.fromEntries(
        [ME, 'mate', 'stranger', 'wardy'].map((u) => [
          u,
          userInScope(u, scope, op, subject),
        ]),
      );
      out[`recordInScope.${op}.${subject}`] = Object.fromEntries(
        RECORDS.map((r) => [
          label(r),
          recordInScope(petitionLike(r), scope, op, subject),
        ]),
      );
    }
    out[`assertParentInScope.${op}`] = Object.fromEntries(
      RECORDS.map((r) => [
        label(r),
        ['any', 'Case', 'Incident'].map((subject) =>
          outcome(() =>
            assertParentInScope(
              { assignedTeamId: r.assignedTeamId, investigatorId: r.ownerId },
              s,
              op,
              subject === 'any' ? undefined : (subject as 'Case' | 'Incident'),
            ),
          ),
        ),
      ]),
    );
    out[`assertParentInScope.${op}.orphan`] = outcome(() =>
      assertParentInScope(null, s, op),
    );
    out[`assertPetitionParentInScope.${op}`] = Object.fromEntries(
      RECORDS.map((r) => [
        label(r),
        outcome(() =>
          assertPetitionParentInScope(
            { ...petitionLike(r), enteredById: r.ownerId },
            s,
            op,
          ),
        ),
      ]),
    );
    out[`assertSourceInScope.${op}`] = Object.fromEntries(
      RECORDS.map((r) => [
        label(r),
        [
          outcome(() =>
            assertSourceInScope(
              {
                kind: 'Incident',
                assignedTeamId: r.assignedTeamId,
                investigatorId: r.ownerId,
              },
              s,
              op,
            ),
          ),
          outcome(() =>
            assertSourceInScope(
              {
                kind: 'Petition',
                ...petitionLike(r),
                assignedToId: r.ownerId,
                enteredById: r.ownerId,
              },
              s,
              op,
            ),
          ),
        ],
      ]),
    );
    out[`assertCreatorInScope.${op}`] = Object.fromEntries(
      [ME, 'mate', 'stranger', null].map((u) => [
        u ?? '-',
        outcome(() => assertCreatorInScope(u, s, op)),
      ]),
    );
  }
  for (const subject of OLD_SUBJECTS) {
    out[`recordReadable.${subject}`] = Object.fromEntries(
      RECORDS.map((r) => [label(r), recordReadable(subject, rowOf(r), scope)]),
    );
  }
  return out;
}

describe('REGRESSION CONTRACT: the scope helpers answer petitions, incidents and cases exactly as before', () => {
  it.each(Object.keys(SCOPES))('scope %s', (name) => {
    expect(answersFor(SCOPES[name])).toMatchSnapshot();
  });
});

// ── The scope a person gets from permissions by team, for the three old subjects ──────────────────────────────────

const OFFICER = [
  'read:Case',
  'edit:Case',
  'read:Incident',
  'edit:Incident',
  'read:Petition',
  'edit:Petition',
  'read:Directory',
];

function snapshotOf(
  users: UserInput[],
  configs: TeamConfigInput[],
  templates: Record<string, Record<string, Reach>>,
): AuthzSnapshot {
  const teams: OrgTeam[] = [
    { id: 'A', parentId: 'PC02', active: true, wardId: null },
    { id: 'A1', parentId: 'A', active: true, wardId: null },
    { id: 'B', parentId: 'PC02', active: true, wardId: null },
    { id: 'W', parentId: null, active: true, wardId: 'ward-1' },
  ];
  return {
    revision: 'r1',
    mode: 'ENFORCE',
    org: {
      teams: new Map(teams.map((t) => [t.id, t])),
      children: new Map([['A', ['A1']]]),
      members: new Map([
        ['A', ['me', 'mate', 'twoTeams']],
        ['A1', ['junior']],
        ['B', ['twoTeams', 'dispatcher']],
        ['W', ['wardy']],
      ]),
    },
    config: {
      teamConfigs: new Map(configs.map((c) => [c.teamId, c])),
      templates: new Map(
        Object.entries(templates).map(([id, entries]) => [
          id,
          { id, name: id, entries: new Map(Object.entries(entries)) },
        ]),
      ),
    },
    users: new Map(users.map((u) => [u.id, u])),
    teamNames: new Map(),
    templateNames: new Map(),
  };
}
const person = (
  id: string,
  teams: string[],
  over: Partial<UserInput> = {},
): UserInput => ({
  id,
  roleName: 'OFFICER',
  rolePermissions: OFFICER,
  canDispatch: false,
  memberships: teams.map((teamId) => ({ teamId, isLeader: false })),
  overrides: [],
  dataGrants: [],
  ...over,
});
const explicit = (
  teamId: string,
  memberTemplateId: string,
): TeamConfigInput => ({
  teamId,
  mode: 'EXPLICIT',
  memberTemplateId,
  leaderTemplateId: null,
  overrides: [],
});

const USERS = [
  person('me', ['A']),
  person('wardy', ['W']),
  person('twoTeams', ['A', 'B']),
  person('dispatcher', ['B'], { canDispatch: true }),
  person('boss', [], { roleName: 'ADMIN', rolePermissions: ['read:Case'] }),
];
const CONFIGS = [explicit('B', 'ownOnly'), explicit('W', 'asToday')];
const TEMPLATES: Record<string, Record<string, Reach>> = {
  ownOnly: {
    'read:Case': 'OWN',
    'edit:Case': 'OWN',
    'read:Petition': 'TEAM',
    'read:Incident': 'TEAM_TREE',
  },
  asToday: Object.fromEntries(
    OFFICER.map((p) => [p, p.endsWith(':Directory') ? 'ALL' : 'TEAM_TREE']),
  ),
};

describe('REGRESSION CONTRACT: the precise scope of the three old subjects is the same', () => {
  afterEach(() => setEnforcement(null));

  it.each(USERS.map((u) => u.id))('person %s', (id) => {
    const authz = new AuthzService({} as never);
    const snap = snapshotOf(USERS, CONFIGS, TEMPLATES);
    jest.spyOn(authz, 'cached').mockReturnValue(snap);
    jest.spyOn(authz, 'state').mockReturnValue('ENFORCE');
    const scope = new AuthzScopeService(authz).scopeOf(
      id,
      new Date('2026-11-16T03:00:00Z'),
    );
    if (scope === null || scope === undefined) {
      expect({ scope }).toMatchSnapshot();
      return;
    }
    const sorted = ({ createdTeamIds, ...p }: PreciseScope) => ({
      ...p,
      ...(createdTeamIds.length > 0 ? { createdTeamIds } : {}),
      exactTeamIds: [...p.exactTeamIds].sort(),
      tree: p.tree
        ? {
            ...p.tree,
            teamIds: [...p.tree.teamIds].sort(),
            userIds: [...p.tree.userIds].sort(),
          }
        : null,
    });
    const { precise: p, ...summary } = scope;
    expect({
      summary: {
        ...summary,
        teamIds: [...summary.teamIds].sort(),
        userIds: [...summary.userIds].sort(),
        writableTeamIds: [...(summary.writableTeamIds ?? [])].sort(),
        writableUserIds: [...(summary.writableUserIds ?? [])].sort(),
      },
      userId: p?.userId,
      subjects: Object.fromEntries(
        OLD_SUBJECTS.map((s) => [
          s,
          {
            read: sorted(p!.subjects[s].read),
            write: sorted(p!.subjects[s].write),
          },
        ]),
      ),
      // The answers of the helpers, computed from this scope, for the three old subjects.
      answers: answersFor(scope),
    }).toMatchSnapshot();
  });
});

// ── Every reach, for the four record subjects that exist today: Case, Incident, Petition, WardAssignment ─────────────
//
// The tests above pin what the helpers answer for a given scope. These pin where the scope COMES FROM and what it does
// to each record subject, one reach at a time: a person is given exactly one reach (OWN, TEAM_CREATED, TEAM, TEAM_OWN, TEAM_TREE or
// ALL) over reading AND changing every one of the four subjects; the real engine turns that into a scope; the
// conditions the scope generates and the records of a fixed grid it lets through are compared with values written down
// from the specification of the reach, never from the code's output.
//
//   OWN        records the person owns, wherever they are, unassigned ones included;
//   TEAM       records assigned to exactly the team that gives the reach (not the team under it, not unassigned ones);
//   TEAM_OWN   exactly OWN and TEAM together;
//   TEAM_TREE  the team and the teams under it, the records of the people of those teams, and unassigned records
//              ("as today");
//   ALL        every record, no condition at all.
// A petition has two more units (SPEC BR-03, BR-04): "assigned to the team" there means assigned to it, processed by it
// or entered for it, TEAM_CREATED is OWN and "entered for the team", and a petition no unit holds is reached by nobody
// but the person who entered it and its creating unit (`authz/petition-units-scope.database.spec.ts` has that matrix).
// A WardAssignment is team-bound: it is reached by its team, never through the people of the team, and a request is
// never unassigned. Its TEAM_TREE therefore reaches the teams and nothing else.
//
// A subject added to the permission engine later changes nothing here: this block asks about the four subjects by name
// and never about the list of subjects.

const REACHES: readonly Reach[] = [
  'OWN',
  'TEAM_CREATED',
  'TEAM',
  'TEAM_OWN',
  'TEAM_TREE',
  'ALL',
];
const MATRIX_SUBJECTS = [
  'Case',
  'Incident',
  'Petition',
  'WardAssignment',
] as const;
type MatrixSubject = (typeof MATRIX_SUBJECTS)[number];
/** The person who holds each reach: all of them sit in team T. */
const HOLDER: Record<Reach, string> = {
  OWN: 'own',
  TEAM_CREATED: 'created',
  TEAM: 'team',
  TEAM_OWN: 'teamOwn',
  TEAM_TREE: 'tree',
  ALL: 'all',
};
const HOLDERS = REACHES.map((r) => HOLDER[r]);
/** The column that says who owns a record of each subject. */
const OWNER_COLUMN: Record<MatrixSubject, 'investigatorId' | 'enteredById'> = {
  Case: 'investigatorId',
  Incident: 'investigatorId',
  Petition: 'enteredById',
  WardAssignment: 'enteredById',
};
const isTeamBound = (subject: MatrixSubject): boolean =>
  subject === 'WardAssignment';

/** Teams: T has T1 under it; U is another team. People: the five holders and `mate` sit in T, `kid` in T1, `stranger` in U. */
function matrixSnapshot(): AuthzSnapshot {
  const teams: OrgTeam[] = [
    // The root team: no unit, so no petition is reached through it.
    { id: 'PC02', parentId: null, active: true, wardId: null },
    { id: 'T', parentId: 'PC02', active: true, wardId: null },
    { id: 'T1', parentId: 'T', active: true, wardId: null },
    { id: 'U', parentId: 'PC02', active: true, wardId: null },
  ];
  // The role holds nothing and no team is configured: what a person has is exactly the personal grants below.
  const bare = (
    id: string,
    team: string,
    overrides: UserInput['overrides'] = [],
  ) => person(id, [team], { rolePermissions: [], overrides });
  const grantsOf = (reach: Reach): UserInput['overrides'] =>
    MATRIX_SUBJECTS.flatMap((subject) =>
      (['read', 'edit'] as const).map((action) => ({
        permission: `${action}:${subject}`,
        effect: 'GRANT' as const,
        reach,
        expiresAt: null,
      })),
    );
  const users = [
    ...REACHES.map((r) => bare(HOLDER[r], 'T', grantsOf(r))),
    bare('mate', 'T'),
    bare('kid', 'T1'),
    bare('stranger', 'U'),
  ];
  return {
    revision: 'matrix',
    mode: 'ENFORCE',
    org: {
      teams: new Map(teams.map((t) => [t.id, t])),
      children: new Map([['T', ['T1']]]),
      members: new Map([
        ['T', [...HOLDERS, 'mate']],
        ['T1', ['kid']],
        ['U', ['stranger']],
      ]),
    },
    config: { teamConfigs: new Map(), templates: new Map() },
    users: new Map(users.map((u) => [u.id, u])),
    teamNames: new Map(),
    templateNames: new Map(),
  };
}

function matrixScope(holder: string): DataScope {
  const authz = new AuthzService({} as never);
  jest.spyOn(authz, 'cached').mockReturnValue(matrixSnapshot());
  jest.spyOn(authz, 'state').mockReturnValue('ENFORCE');
  const scope = new AuthzScopeService(authz).scopeOf(
    holder,
    new Date('2026-12-11T03:00:00Z'),
  );
  if (!scope) throw new Error(`no scope for ${holder}`);
  return scope;
}

interface GridRecord {
  label: string;
  assignedTeamId: string | null;
  ownerId: string;
}
const gridRecord = (
  assignedTeamId: string | null,
  ownerId: string,
): GridRecord => ({
  label: `${assignedTeamId ?? 'none'}-by-${ownerId}`,
  assignedTeamId,
  ownerId,
});
/** Records that have a team: the grid of a WardAssignment (a request always belongs to a ward unit). */
const ASSIGNED_GRID: GridRecord[] = [
  gridRecord('T', 'mate'),
  gridRecord('T1', 'kid'),
  gridRecord('U', 'stranger'),
  gridRecord('U', 'mate'),
  ...HOLDERS.map((h) => gridRecord('U', h)),
];
/** Plus the unassigned records the other three subjects can have. */
const UNASSIGNED_GRID: GridRecord[] = [
  ...HOLDERS.map((h) => gridRecord(null, h)),
  gridRecord(null, 'mate'),
  gridRecord(null, 'stranger'),
];
const gridOf = (subject: MatrixSubject): GridRecord[] =>
  isTeamBound(subject) ? ASSIGNED_GRID : [...ASSIGNED_GRID, ...UNASSIGNED_GRID];

/** The labels of the grid a person holding `reach` sees, from the specification of the reach (see the header above). */
function expectedLabels(
  reach: Reach,
  holder: string,
  subject: MatrixSubject,
): string[] {
  const bound = isTeamBound(subject);
  const mine = [`U-by-${holder}`, ...(bound ? [] : [`none-by-${holder}`])];
  switch (reach) {
    case 'OWN':
      return mine;
    case 'TEAM':
      return ['T-by-mate'];
    case 'TEAM_OWN':
      return ['T-by-mate', ...mine];
    case 'TEAM_CREATED':
      // Petitions only, and no petition of the grid was entered for a unit: what is left is the person's own.
      return subject === 'Petition' ? mine : [];
    case 'TEAM_TREE':
      // Team-bound: the teams T and T1 only. Otherwise also what any person of T or T1 owns, and everything unassigned.
      return bound
        ? ['T-by-mate', 'T1-by-kid']
        : subject === 'Petition'
          ? ['T-by-mate', 'T1-by-kid', ...mine]
          : [
              'T-by-mate',
              'T1-by-kid',
              'U-by-mate',
              ...HOLDERS.map((h) => `U-by-${h}`),
              ...HOLDERS.map((h) => `none-by-${h}`),
              'none-by-mate',
              'none-by-stranger',
            ];
    case 'ALL':
      // A petition no unit holds stays with its author (BR-04): ALL does not open it.
      return subject === 'Petition'
        ? [...ASSIGNED_GRID.map((r) => r.label), `none-by-${holder}`]
        : gridOf(subject).map((r) => r.label);
  }
}

/** The same for petitions: three units, and of the people only the person themselves (SPEC BR-03). */
function expectedPetitionConditions(
  reach: Reach,
  holder: string,
): Record<string, unknown>[] | null {
  const mine = { enteredById: holder };
  const ofTeams = (ids: string[]) => [
    { assignedTeamId: { in: ids } },
    { processingTeamId: { in: ids } },
    { createdTeamId: { in: ids } },
  ];
  switch (reach) {
    case 'OWN':
      return [mine];
    case 'TEAM_CREATED':
      return [mine, { createdTeamId: { in: ['T'] } }];
    case 'TEAM':
      return ofTeams(['T']);
    case 'TEAM_OWN':
      return [mine, ...ofTeams(['T'])];
    case 'TEAM_TREE':
      return [mine, ...ofTeams(['T', 'T1'])];
    case 'ALL': {
      const aUnit = { not: null, notIn: ['PC02'] };
      return [
        mine,
        { assignedTeamId: aUnit },
        { processingTeamId: aUnit },
        { createdTeamId: { in: ['T'] } },
      ];
    }
  }
}

/** The conditions (to be OR-ed) a person holding `reach` is given for `subject`; `null` = no restriction. */
function expectedConditions(
  reach: Reach,
  holder: string,
  subject: MatrixSubject,
): Record<string, unknown>[] | null {
  const owner = OWNER_COLUMN[subject];
  if (subject === 'Petition') return expectedPetitionConditions(reach, holder);
  switch (reach) {
    case 'TEAM_CREATED':
      return [];
    case 'OWN':
      return [{ [owner]: holder }];
    case 'TEAM':
      return [{ assignedTeamId: { in: ['T'] } }];
    case 'TEAM_OWN':
      return [{ [owner]: holder }, { assignedTeamId: { in: ['T'] } }];
    case 'TEAM_TREE':
      // The people of T and T1 in the order the organisation lists them. A team-bound subject drops the people. The
      // "unassigned" condition is asked of a subject whose records may have no unit; a ward request always has one, and
      // its column takes no null, so the condition is not asked of it (it used to be, and the database refused the list).
      return [
        ...(isTeamBound(subject)
          ? []
          : [{ [owner]: { in: [...HOLDERS, 'mate', 'kid'] } }]),
        { assignedTeamId: { in: ['T', 'T1'] } },
        ...(subject === 'WardAssignment' ? [] : [{ assignedTeamId: null }]),
      ];
    case 'ALL':
      return null;
  }
}

/** The filter each module runs to list the records of a subject, from the helper that module uses. */
function listFilter(
  subject: MatrixSubject,
  scope: DataScope,
  op: 'read' | 'write',
): Record<string, unknown> | null {
  if (subject === 'Petition') return buildPetitionScopeFilter(scope, op);
  if (subject === 'WardAssignment') {
    // Reading: the real ward read rule. Changing has no list of its own: the conditions of the write reach.
    const conditions =
      op === 'read'
        ? wardReadConditions(scope)
        : scopeConditions(scope, op, 'WardAssignment');
    return conditions === null ? null : { OR: conditions };
  }
  return buildScopeFilter(scope, op, subject);
}

const MATRIX_CASES = REACHES.flatMap((reach) =>
  MATRIX_SUBJECTS.flatMap((subject) =>
    (['read', 'write'] as const).map((op) => [reach, subject, op] as const),
  ),
);

describe('REGRESSION CONTRACT: every reach, for each of the four record subjects, reading and changing', () => {
  it('covers six reaches, four subjects and two operations', () => {
    expect(MATRIX_CASES).toHaveLength(48);
  });

  it.each(MATRIX_CASES)(
    '%s over %s (%s): the conditions generated and the records let through',
    (reach, subject, op) => {
      const holder = HOLDER[reach];
      const scope = matrixScope(holder);
      const conditions = expectedConditions(reach, holder, subject);

      expect(scopeConditions(scope, op, subject)).toEqual(conditions);
      expect(listFilter(subject, scope, op)).toEqual(
        conditions?.length === 0 && subject !== 'WardAssignment'
          ? { id: '__no_access__' }
          : conditions && { OR: conditions },
      );

      const seen = gridOf(subject)
        .filter((r) => recordInScope(petitionLike(r), scope, op, subject))
        .map((r) => r.label);
      expect(seen.sort()).toEqual(
        expectedLabels(reach, holder, subject).sort(),
      );

      if (op === 'read') {
        // The detail route of every kind opens exactly the records the list shows.
        const opened = gridOf(subject)
          .filter((r) => recordReadable(subject, rowOf(r), scope))
          .map((r) => r.label);
        expect(opened.sort()).toEqual(seen.sort());
      }
    },
  );

  it('a person with no reach over a subject is given no condition that matches, whatever else they hold', () => {
    for (const subject of MATRIX_SUBJECTS) {
      for (const op of ['read', 'write'] as const) {
        const scope = matrixScope('stranger');
        expect(scopeConditions(scope, op, subject)).toEqual([]);
        // The list of ward requests says "nothing" itself when there is no condition (`reach.length === 0`).
        if (subject !== 'WardAssignment')
          expect(isNoAccessFilter(listFilter(subject, scope, op))).toBe(true);
      }
    }
  });
});
