import type { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import type { DataScope } from '../auth/services/unit-scope.service';
import { CalendarService } from '../calendar/calendar.service';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import {
  actionConditions,
  buildPetitionScopeFilter,
  conditionsFilter,
  recordInActionScope,
  recordInScope,
  type ThaoTacPhamVi,
} from '../common/utils/scope-filter.util';
import { ReportsService } from '../reports/reports.service';
import { AuthzScopeService } from './authz-scope.service';
import { AuthzService, type AuthzSnapshot } from './authz.service';
import type { OrgTeam, Reach, UserInput } from './engine/types';

/**
 * DECISION TABLE (SPEC BR-03, BR-04, BR-07, BR-25): which petitions a person reaches, by the reach they hold, the
 * three units of the petition and who entered it. Every combination of the units exists as a row of a real PostgreSQL.
 * `expected` restates the SPEC and never asks the code; for each person the LIST (the `where`, run by the database)
 * and the check of ONE petition in hand must both give exactly that.
 *
 * R is the root team "PC02", which is no unit; T and U are the units under it, T has T1 under it. `me` and `mate` sit in T, `kid` in T1, `stranger` in U.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

const UNITS = [null, 'R', 'T', 'T1', 'U'] as const;
const PEOPLE = ['me', 'mate', 'kid', 'stranger'] as const;
type Unit = (typeof UNITS)[number];
type Person = (typeof PEOPLE)[number];
interface Row {
  label: string;
  assigned: Unit;
  processing: Unit;
  created: Unit;
  by: Person;
}
const ROWS: Row[] = UNITS.flatMap((assigned) =>
  UNITS.flatMap((processing) =>
    UNITS.flatMap((created) =>
      PEOPLE.map((by) => ({
        label: `${assigned ?? '-'}/${processing ?? '-'}/${created ?? '-'}/${by}`,
        assigned,
        processing,
        created,
        by,
      })),
    ),
  ),
);
const REACHES: Reach[] = [
  'OWN',
  'TEAM_CREATED',
  'TEAM',
  'TEAM_OWN',
  'TEAM_TREE',
  'ALL',
];

/** What somebody of T with `reach` gets, from the SPEC. */
function expected(reach: Reach | null, row: Row, dispatcher: boolean): boolean {
  const isUnit = (unit: Unit) => unit !== null && unit !== 'R';
  const held = isUnit(row.assigned) || isUnit(row.processing);
  if (dispatcher && held) return true;
  if (reach === null) return false;
  const mine = row.by === 'me';
  const oneOf = (teams: Unit[]) =>
    [row.assigned, row.processing, row.created].some(
      (unit) => unit !== null && teams.includes(unit),
    );
  switch (reach) {
    case 'ALL':
      // Everything a unit holds; what no unit holds stays with its author, its creating unit and administrators.
      return held || mine || row.created === 'T';
    case 'OWN':
      return mine;
    case 'TEAM_CREATED':
      return mine || row.created === 'T';
    case 'TEAM':
      return oneOf(['T']);
    case 'TEAM_OWN':
      return mine || oneOf(['T']);
    case 'TEAM_TREE':
      // Whoever of the team entered it brings nothing: BR-03 names the units and the person themselves.
      return mine || oneOf(['T', 'T1']);
  }
}

run('the units of a petition and the reach of a person, on PostgreSQL', () => {
  jest.setTimeout(120_000);
  let scratch: ScratchDatabase;
  let db: PrismaClient;
  const tag = `pus-${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  const recordId: Record<string, string> = {};

  const unitId = (unit: Unit) => (unit === null ? null : id[unit]);
  const inHand = (row: Row) => ({
    assignedTeamId: unitId(row.assigned),
    processingTeamId: unitId(row.processing),
    createdTeamId: unitId(row.created),
    ownerId: id[row.by],
  });

  const grant = (permission: string, reach: Reach) => ({
    permission,
    effect: 'GRANT' as const,
    reach,
    expiresAt: null,
  });
  /** The scope the real engine gives `me`, who holds exactly these grants. */
  function scopeOf(
    grants: Partial<Record<'read' | 'edit' | 'reportResult', Reach>>,
    canDispatch = false,
    subjects: readonly string[] = ['Petition'],
  ): DataScope {
    const person = (key: Person, team: string): UserInput => ({
      id: id[key],
      roleName: 'OFFICER',
      rolePermissions: [],
      canDispatch: key === 'me' && canDispatch,
      memberships: [{ teamId: id[team], isLeader: false }],
      overrides:
        key === 'me'
          ? subjects.flatMap((subject) =>
              Object.entries(grants).map(([action, reach]) =>
                grant(`${action}:${subject}`, reach),
              ),
            )
          : [],
      dataGrants: [],
    });
    const team = (key: string, parent: string | null): OrgTeam => ({
      id: id[key],
      parentId: parent && id[parent],
      active: true,
      wardId: null,
    });
    const users = [
      person('me', 'T'),
      person('mate', 'T'),
      person('kid', 'T1'),
      person('stranger', 'U'),
    ];
    const snapshot: AuthzSnapshot = {
      revision: tag,
      mode: 'ENFORCE',
      org: {
        teams: new Map(
          [
            team('R', null),
            team('T', 'R'),
            team('T1', 'T'),
            team('U', 'R'),
          ].map((t) => [t.id, t]),
        ),
        children: new Map([
          [id.R, [id.T, id.U]],
          [id.T, [id.T1]],
        ]),
        members: new Map([
          [id.T, [id.me, id.mate]],
          [id.T1, [id.kid]],
          [id.U, [id.stranger]],
        ]),
      },
      config: { teamConfigs: new Map(), templates: new Map() },
      users: new Map(users.map((u) => [u.id, u])),
      teamNames: new Map(),
      templateNames: new Map(),
    };
    const authz = new AuthzService({} as never);
    jest.spyOn(authz, 'cached').mockReturnValue(snapshot);
    jest.spyOn(authz, 'state').mockReturnValue('ENFORCE');
    return new AuthzScopeService(authz).scopeOf(id.me)!;
  }

  const listed = async (filter: Record<string, unknown> | null) =>
    (
      await db.petition.findMany({
        where: { AND: [{ stt: { startsWith: `${tag}:` } }, filter ?? {}] },
        select: { stt: true },
      })
    )
      .map((p) => p.stt.slice(tag.length + 1))
      .sort();
  const labels = (keep: (row: Row) => boolean) =>
    ROWS.filter(keep)
      .map((row) => row.label)
      .sort();

  /** The list and the check in hand give the same rows, and they are these. */
  async function decides(
    scope: DataScope | null,
    op: ThaoTacPhamVi,
    want: (row: Row) => boolean,
  ) {
    const rows = labels(want);
    expect(await listed(buildPetitionScopeFilter(scope, op))).toEqual(rows);
    expect(
      labels((row) => recordInScope(inHand(row), scope, op, 'Petition')),
    ).toEqual(rows);
  }

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
    db = scratch.db;
    id.role = (await db.role.create({ data: { name: `${tag}-role` } })).id;
    for (const [key, parent] of [
      ['R', null],
      ['T', 'R'],
      ['T1', 'T'],
      ['U', 'R'],
    ] as const)
      id[key] = (
        await db.team.create({
          data: {
            code: `${tag}-${key}`,
            name: `${tag} ${key}`,
            parentId: parent && id[parent],
          },
        })
      ).id;
    for (const who of PEOPLE)
      id[who] = (
        await db.user.create({
          data: {
            username: `${tag}-${who}`,
            passwordHash: 'x',
            roleId: id.role,
          },
        })
      ).id;
    await db.petition.createMany({
      data: ROWS.map((row) => ({
        stt: `${tag}:${row.label}`,
        receivedDate: new Date('2026-01-05T00:00:00Z'),
        senderName: tag,
        summary: `${tag}:${row.label}`,
        deadline: new Date('1999-03-10T00:00:00Z'),
        assignedTeamId: unitId(row.assigned),
        processingTeamId: unitId(row.processing),
        createdTeamId: unitId(row.created),
        enteredById: id[row.by],
      })),
    });
    // One incident and one case of T and of U, all overdue in the same month.
    for (const unit of ['T', 'U'] as const) {
      recordId[`incident-${unit}`] = (
        await db.incident.create({
          data: {
            code: `${tag}:i-${unit}`,
            name: `${tag}:i-${unit}`,
            deadline: new Date('1999-03-11T00:00:00Z'),
            assignedTeamId: id[unit],
          },
        })
      ).id;
      recordId[`case-${unit}`] = (
        await db.case.create({
          data: {
            name: `${tag}:c-${unit}`,
            caseProvenance: 'DIRECT_DISCOVERY',
            deadline: new Date('1999-03-12T00:00:00Z'),
            assignedTeamId: id[unit],
          },
        })
      ).id;
    }
  });

  afterAll(async () => {
    if (!scratch) return;
    await db.petition.deleteMany({ where: { stt: { startsWith: `${tag}:` } } });
    await db.incident.deleteMany({
      where: { code: { startsWith: `${tag}:` } },
    });
    await db.case.deleteMany({ where: { name: { startsWith: `${tag}:` } } });
    await db.user.deleteMany({ where: { username: { startsWith: tag } } });
    for (const key of ['T1', 'T', 'U', 'R'])
      await db.team.deleteMany({ where: { code: `${tag}-${key}` } });
    await db.role.deleteMany({ where: { name: { startsWith: tag } } });
    await scratch.close();
  });

  it('the table holds every combination of units and people, each once', async () => {
    expect(ROWS).toHaveLength(500);
    await decides(null, 'write', () => true);
  });

  describe.each(REACHES)('%s', (reach) => {
    it('reading, changing and assigning', async () => {
      const scope = scopeOf({ read: reach, edit: reach });
      for (const op of ['read', 'write', 'assign'] as const)
        await decides(scope, op, (row) => expected(reach, row, false));
    });

    it('a dispatcher also reads and assigns every petition a unit holds, and changes no more than anybody', async () => {
      const scope = scopeOf({ read: reach, edit: reach }, true);
      await decides(scope, 'read', (row) => expected(reach, row, true));
      await decides(scope, 'assign', (row) => expected(reach, row, true));
      await decides(scope, 'write', (row) => expected(reach, row, false));
    });

    it('reporting the result goes as far as its own permission, never as far as changing or dispatching', async () => {
      const scope = scopeOf(
        { read: 'TEAM_TREE', edit: 'TEAM_CREATED', reportResult: reach },
        true,
      );
      const rows = labels((row) => expected(reach, row, false));
      expect(
        await listed(
          conditionsFilter(actionConditions(scope, 'Petition', 'reportResult')),
        ),
      ).toEqual(rows);
      expect(
        labels((row) =>
          recordInActionScope(inHand(row), scope, 'Petition', 'reportResult'),
        ),
      ).toEqual(rows);
    });
  });

  it('nothing held: nothing at all, except what a dispatcher reads and assigns', async () => {
    await decides(scopeOf({}), 'read', () => false);
    await decides(scopeOf({}, true), 'read', (row) =>
      expected(null, row, true),
    );
    await decides(scopeOf({}, true), 'write', () => false);
    expect(actionConditions(scopeOf({}), 'Petition', 'reportResult')).toEqual(
      [],
    );
  });

  it('a petition nobody holds (BR-04): the person who entered it and its creating unit, whatever the reach below ALL', async () => {
    for (const reach of ['TEAM_TREE', 'TEAM_OWN'] as const) {
      const scope = scopeOf({ read: reach, edit: reach }, true);
      const seen = await listed(buildPetitionScopeFilter(scope));
      const free = seen.filter((label) => label.startsWith('-/-/'));
      const tree = reach === 'TEAM_TREE';
      expect(free).toEqual(
        [
          '-/-/-/me',
          '-/-/T/kid',
          '-/-/T/mate',
          '-/-/T/me',
          '-/-/T/stranger',
          '-/-/R/me',
          '-/-/U/me',
          '-/-/T1/me',
          ...(tree ? ['-/-/T1/kid', '-/-/T1/mate', '-/-/T1/stranger'] : []),
        ].sort(),
      );
    }
  });

  it('not enforced (BR-25): the lists also READ by the processing and the creating unit; changing is as before', async () => {
    const lists: DataScope = {
      teamIds: [id.T],
      userIds: [id.me, id.mate],
      writableTeamIds: [id.T],
      writableUserIds: [id.me],
    };
    await decides(
      lists,
      'read',
      (row) =>
        [row.assigned, row.processing, row.created].includes('T') ||
        row.assigned === null ||
        ['me', 'mate'].includes(row.by),
    );
    await decides(
      lists,
      'write',
      (row) => row.assigned === 'T' || row.assigned === null || row.by === 'me',
    );
    await decides({ ...lists, canDispatch: true }, 'read', () => true);
  });

  describe('the screens that list records of every kind (G-15)', () => {
    const three = ['Petition', 'Incident', 'Case'];
    const ofUnit = (scope: DataScope | null) => {
      const petitions = labels(
        (row) => !scope || expected('TEAM_OWN', row, false),
      ).map((label) => `petition ${label}`);
      const units = scope ? ['T'] : ['T', 'U'];
      return [
        ...petitions,
        ...units.flatMap((u) => [`incident i-${u}`, `case c-${u}`]),
      ].sort();
    };

    it('the calendar shows the deadlines of the records the person reads', async () => {
      const calendar = new CalendarService(
        db as never,
        { expandOccurrences: () => [] } as never,
      );
      for (const scope of [null, scopeOf({ read: 'TEAM_OWN' }, false, three)]) {
        const { data } = await calendar.getEvents(scope, 1999, 3);
        const seen = data
          .filter((e) => e.title.includes(`${tag}:`))
          .map(
            (e) =>
              `${e.petitionId ? 'petition' : e.incidentId ? 'incident' : 'case'} ${e.title.slice(e.title.indexOf(`${tag}:`) + tag.length + 1)}`,
          );
        expect(seen.sort()).toEqual(ofUnit(scope));
      }
    });

    it('the overdue screen lists the records the person reads', async () => {
      const reports = new ReportsService(db as never);
      for (const scope of [null, scopeOf({ read: 'TEAM_OWN' }, false, three)]) {
        const { data } = (await reports.getOverdue(scope)) as {
          data: { recordType: string; title: string }[];
        };
        const seen = data
          .filter((r) => r.title.startsWith(`${tag}:`))
          .map((r) => `${r.recordType} ${r.title.slice(tag.length + 1)}`);
        expect(seen.sort()).toEqual(ofUnit(scope));
      }
    });
  });
});
