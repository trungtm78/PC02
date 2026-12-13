import type { DataScope } from '../../auth/services/unit-scope.service';
import {
  NOTHING,
  RECORD_SUBJECTS,
  SCOPED_ACTIONS,
  TEAM_BOUND_SUBJECTS,
  type PreciseScope,
  type PreciseScopes,
} from './precise-scope';
import {
  actionConditions,
  ownerFieldOf,
  recordInActionScope,
  recordInScope,
  recordReadable,
  scopeConditions,
  scopeIsEmpty,
  userInScope,
} from './scope-filter.util';

/**
 * The two register subjects, SuspensionEntry ("Sổ TĐC") and DiscontinuationEntry ("Sổ ĐC"): an entry of a register
 * belongs to its custody team ("Đơn vị lưu giữ", `assignedTeamId`) and is owned by its custody officer ("Cán bộ quản
 * lý hồ sơ", `custodyOfficerId`). Expected values come from SPEC BR-18, BR-28, G-07 and AC-96, not from the code:
 *   OWN        the entries whose custody officer is the person;
 *   TEAM       the entries of exactly the person's team, not of the teams under it;
 *   TEAM_OWN   both of the above;
 *   TEAM_TREE  the entries of the team and of the teams under it;
 *   ALL        every entry, and ONLY this reach sees an entry that has no custody team (BR-28, G-07).
 */

const ME = 'me';
const REGISTERS = ['SuspensionEntry', 'DiscontinuationEntry'] as const;
type Register = (typeof REGISTERS)[number];

// Team A has the team A1 under it; B is another team. `mate` is a member of A, `junior` of A1.
const ALL: PreciseScope = { ...NOTHING, all: true };
const OWN: PreciseScope = { ...NOTHING, own: true };
const TEAM: PreciseScope = { ...NOTHING, exactTeamIds: ['A'] };
const TEAM_OWN: PreciseScope = { ...NOTHING, own: true, exactTeamIds: ['A'] };
// Exactly what the engine gives a TEAM_TREE grant of A: the teams, their people, and "unassigned" as for the old subjects.
const TEAM_TREE: PreciseScope = {
  ...NOTHING,
  tree: {
    teamIds: ['A', 'A1'],
    userIds: [ME, 'mate', 'junior'],
    includeUnassigned: true,
  },
};

const both = (read: PreciseScope, write: PreciseScope = read) => ({
  read,
  write,
});
type Subjects = PreciseScopes['subjects'];
/** An enforced scope: the given subjects as given, every other subject nothing at all. */
const precise = (
  given: Partial<Subjects>,
  extra: Partial<DataScope> = {},
): DataScope => ({
  teamIds: ['A', 'A1'],
  userIds: [ME, 'mate', 'junior'],
  writableTeamIds: ['A', 'A1'],
  writableUserIds: [ME, 'mate', 'junior'],
  precise: {
    userId: ME,
    subjects: Object.fromEntries(
      RECORD_SUBJECTS.map((s) => [s, given[s] ?? both(NOTHING)]),
    ) as Subjects,
  },
  ...extra,
});
const legacy = (over: Partial<DataScope> = {}): DataScope => ({
  teamIds: ['A'],
  userIds: [ME, 'mate'],
  writableTeamIds: ['A'],
  writableUserIds: [ME, 'mate'],
  ...over,
});

type Entry = { assignedTeamId: string | null; ownerId: string | null };
const ENTRIES: Record<string, Entry> = {
  IN_A: { assignedTeamId: 'A', ownerId: 'mate' },
  MINE_IN_A: { assignedTeamId: 'A', ownerId: ME },
  NO_OFFICER_IN_A: { assignedTeamId: 'A', ownerId: null },
  IN_A1: { assignedTeamId: 'A1', ownerId: 'junior' },
  IN_B: { assignedTeamId: 'B', ownerId: 'stranger' },
  MINE_IN_B: { assignedTeamId: 'B', ownerId: ME },
  MATES_IN_B: { assignedTeamId: 'B', ownerId: 'mate' },
  NO_TEAM: { assignedTeamId: null, ownerId: 'stranger' },
  MINE_NO_TEAM: { assignedTeamId: null, ownerId: ME },
  MATES_NO_TEAM: { assignedTeamId: null, ownerId: 'mate' },
  NOBODYS: { assignedTeamId: null, ownerId: null },
};

/** The entries each reach sees, by name (SPEC BR-18, BR-28, AC-96). */
const SEES: Record<string, string[]> = {
  OWN: ['MINE_IN_A', 'MINE_IN_B'],
  TEAM: ['IN_A', 'MINE_IN_A', 'NO_OFFICER_IN_A'],
  TEAM_OWN: ['IN_A', 'MINE_IN_A', 'NO_OFFICER_IN_A', 'MINE_IN_B'],
  TEAM_TREE: ['IN_A', 'MINE_IN_A', 'NO_OFFICER_IN_A', 'IN_A1'],
  ALL: Object.keys(ENTRIES),
};
const REACHES: Record<string, PreciseScope> = {
  OWN,
  TEAM,
  TEAM_OWN,
  TEAM_TREE,
  ALL,
};

/** The conditions each reach gives, on the register's own columns. */
const CONDITIONS: Record<string, Record<string, unknown>[] | null> = {
  OWN: [{ custodyOfficerId: ME, assignedTeamId: { not: null } }],
  TEAM: [{ assignedTeamId: { in: ['A'] } }],
  TEAM_OWN: [
    { custodyOfficerId: ME, assignedTeamId: { not: null } },
    { assignedTeamId: { in: ['A'] } },
  ],
  TEAM_TREE: [{ assignedTeamId: { in: ['A', 'A1'] } }],
  ALL: null,
};

/** Whether a record matches Prisma-like conditions (OR of ANDed equalities, `in`, `not: null`). */
function matches(
  conditions: Record<string, unknown>[] | null,
  entry: Entry,
): boolean {
  if (conditions === null) return true;
  const value = (field: string) =>
    field === 'assignedTeamId'
      ? entry.assignedTeamId
      : field === 'custodyOfficerId'
        ? entry.ownerId
        : undefined;
  return conditions.some((c) =>
    Object.entries(c).every(([field, want]) => {
      const have = value(field);
      if (want !== null && typeof want === 'object') {
        if ('in' in want) return (want as { in: unknown[] }).in.includes(have);
        if ('not' in want) return have !== (want as { not: unknown }).not;
      }
      return have === want;
    }),
  );
}

describe('register subjects: two record subjects of their own, owned by the custody officer', () => {
  it('are record subjects, owned by custodyOfficerId, and reached by their team only', () => {
    for (const subject of REGISTERS) {
      expect(RECORD_SUBJECTS).toContain(subject);
      expect(ownerFieldOf(subject)).toBe('custodyOfficerId');
      expect(TEAM_BOUND_SUBJECTS.has(subject)).toBe(true);
    }
  });

  it('carry the six scoped actions of the catalogue', () => {
    for (const subject of REGISTERS) {
      expect([...SCOPED_ACTIONS[subject]].sort()).toEqual([
        'adjustLimitation',
        'delete',
        'exportFull',
        'import',
        'recordReview',
        'restore',
      ]);
    }
  });
});

describe.each(REGISTERS)(
  '%s: every reach, reading and changing',
  (subject: Register) => {
    it.each(Object.keys(REACHES))(
      '%s sees exactly its entries, and its conditions say the same',
      (reach) => {
        for (const op of ['read', 'write'] as const) {
          const scope = precise({
            [subject]:
              op === 'read'
                ? both(REACHES[reach], NOTHING)
                : both(NOTHING, REACHES[reach]),
          });
          const seen = Object.entries(ENTRIES)
            .filter(([, entry]) => recordInScope(entry, scope, op, subject))
            .map(([name]) => name);
          expect(seen.sort()).toEqual([...SEES[reach]].sort());
          expect(scopeConditions(scope, op, subject)).toEqual(
            CONDITIONS[reach],
          );
          // The conditions and the check of a record in hand agree on every entry.
          for (const entry of Object.values(ENTRIES))
            expect(matches(scopeConditions(scope, op, subject), entry)).toBe(
              recordInScope(entry, scope, op, subject),
            );
        }
      },
    );

    it('an entry without a custody team is reached by ALL alone, never through its officer or a team member', () => {
      for (const reach of ['OWN', 'TEAM', 'TEAM_OWN', 'TEAM_TREE']) {
        const scope = precise({ [subject]: both(REACHES[reach]) });
        for (const name of [
          'NO_TEAM',
          'MINE_NO_TEAM',
          'MATES_NO_TEAM',
          'NOBODYS',
        ]) {
          expect(recordInScope(ENTRIES[name], scope, 'read', subject)).toBe(
            false,
          );
          expect(recordInScope(ENTRIES[name], scope, 'write', subject)).toBe(
            false,
          );
        }
        expect(
          JSON.stringify(scopeConditions(scope, 'read', subject)),
        ).not.toContain('"assignedTeamId":null');
      }
      expect(
        recordInScope(
          ENTRIES.MINE_NO_TEAM,
          precise({ [subject]: both(ALL) }),
          'read',
          subject,
        ),
      ).toBe(true);
    });

    it('the entries of a team member kept for another team do not come in with the team', () => {
      const scope = precise({ [subject]: both(TEAM_TREE) });
      expect(recordInScope(ENTRIES.MATES_IN_B, scope, 'read', subject)).toBe(
        false,
      );
      expect(userInScope('mate', scope, 'read', subject)).toBe(false);
      expect(
        userInScope(ME, precise({ [subject]: both(OWN) }), 'read', subject),
      ).toBe(true);
    });

    it('opening an entry reads its owner from custodyOfficerId', () => {
      const scope = precise({ [subject]: both(OWN) });
      expect(
        recordReadable(
          subject,
          {
            assignedTeamId: 'B',
            custodyOfficerId: ME,
            investigatorId: 'x',
            enteredById: 'y',
          },
          scope,
        ),
      ).toBe(true);
      expect(
        recordReadable(
          subject,
          {
            assignedTeamId: 'B',
            custodyOfficerId: 'x',
            investigatorId: ME,
            enteredById: ME,
          },
          scope,
        ),
      ).toBe(false);
    });

    it('each scoped action reaches as far as its own permission, with no entry without a team below ALL', () => {
      const actions = SCOPED_ACTIONS[subject];
      for (const action of actions) {
        const tree = precise({
          [subject]: {
            read: ALL,
            write: ALL,
            actions: { [action]: TEAM_TREE },
          },
        });
        expect(recordInActionScope(ENTRIES.IN_A1, tree, subject, action)).toBe(
          true,
        );
        expect(recordInActionScope(ENTRIES.IN_B, tree, subject, action)).toBe(
          false,
        );
        expect(
          recordInActionScope(ENTRIES.MINE_NO_TEAM, tree, subject, action),
        ).toBe(false);
        expect(actionConditions(tree, subject, action)).toEqual([
          { assignedTeamId: { in: ['A', 'A1'] } },
        ]);
        // Editing everywhere gives no action.
        const editOnly = precise({ [subject]: both(ALL) });
        expect(
          recordInActionScope(ENTRIES.IN_A, editOnly, subject, action),
        ).toBe(false);
        expect(actionConditions(editOnly, subject, action)).toEqual([]);
        const own = precise({
          [subject]: { read: ALL, write: NOTHING, actions: { [action]: OWN } },
        });
        expect(
          recordInActionScope(ENTRIES.MINE_NO_TEAM, own, subject, action),
        ).toBe(false);
        expect(actionConditions(own, subject, action)).toEqual([
          { custodyOfficerId: ME, assignedTeamId: { not: null } },
        ]);
        const all = precise({
          [subject]: { read: ALL, write: NOTHING, actions: { [action]: ALL } },
        });
        expect(recordInActionScope(ENTRIES.NOBODYS, all, subject, action)).toBe(
          true,
        );
        expect(actionConditions(all, subject, action)).toBeNull();
      }
    });

    it('not enforced: the team of the lists, never the people of the lists, never an entry without a team', () => {
      expect(scopeConditions(legacy(), 'read', subject)).toEqual([
        { assignedTeamId: { in: ['A'] } },
      ]);
      expect(scopeConditions(legacy(), 'write', subject)).toEqual([
        { assignedTeamId: { in: ['A'] } },
      ]);
      expect(recordInScope(ENTRIES.IN_A, legacy(), 'read', subject)).toBe(true);
      expect(recordInScope(ENTRIES.MATES_IN_B, legacy(), 'read', subject)).toBe(
        false,
      );
      expect(recordInScope(ENTRIES.NO_TEAM, legacy(), 'read', subject)).toBe(
        false,
      );
      expect(
        recordInScope(ENTRIES.MINE_NO_TEAM, legacy(), 'write', subject),
      ).toBe(false);
      expect(
        recordInActionScope(ENTRIES.NO_TEAM, legacy(), subject, 'restore'),
      ).toBe(false);
      expect(actionConditions(legacy(), subject, 'restore')).toEqual([
        { assignedTeamId: { in: ['A'] } },
      ]);
      expect(
        scopeConditions(
          legacy({ teamIds: [], writableTeamIds: [] }),
          'read',
          subject,
        ),
      ).toEqual([]);
    });

    it('a dispatcher gets nothing more; an administrator everything', () => {
      const scope = precise({ [subject]: both(TEAM) }, { canDispatch: true });
      expect(recordInScope(ENTRIES.IN_B, scope, 'read', subject)).toBe(false);
      expect(scopeConditions(scope, 'read', subject)).toEqual([
        { assignedTeamId: { in: ['A'] } },
      ]);
      expect(
        recordInScope(
          ENTRIES.IN_B,
          legacy({ canDispatch: true }),
          'read',
          subject,
        ),
      ).toBe(false);
      expect(recordInScope(ENTRIES.NOBODYS, null, 'write', subject)).toBe(true);
      expect(scopeConditions(null, 'read', subject)).toBeNull();
      expect(actionConditions(null, subject, 'exportFull')).toBeNull();
    });
  },
);

describe('the two registers are apart', () => {
  it('reaching one register says nothing about the other', () => {
    const suspensionOnly = precise({ SuspensionEntry: both(ALL) });
    expect(
      recordInScope(ENTRIES.IN_A, suspensionOnly, 'read', 'SuspensionEntry'),
    ).toBe(true);
    expect(
      recordInScope(
        ENTRIES.IN_A,
        suspensionOnly,
        'read',
        'DiscontinuationEntry',
      ),
    ).toBe(false);
    expect(
      scopeConditions(suspensionOnly, 'read', 'DiscontinuationEntry'),
    ).toEqual([]);
    const discontinuationOnly = precise({
      DiscontinuationEntry: both(TEAM_TREE),
    });
    expect(
      recordInScope(
        ENTRIES.IN_A,
        discontinuationOnly,
        'read',
        'DiscontinuationEntry',
      ),
    ).toBe(true);
    expect(
      recordInScope(
        ENTRIES.IN_A,
        discontinuationOnly,
        'read',
        'SuspensionEntry',
      ),
    ).toBe(false);
    expect(
      scopeConditions(discontinuationOnly, 'read', 'SuspensionEntry'),
    ).toEqual([]);
  });

  it('a scope that reaches only a register is not an empty scope', () => {
    expect(scopeIsEmpty(precise({ SuspensionEntry: both(OWN, NOTHING) }))).toBe(
      false,
    );
    expect(
      scopeIsEmpty(precise({ DiscontinuationEntry: both(TEAM, NOTHING) })),
    ).toBe(false);
    expect(scopeIsEmpty(precise({}))).toBe(true);
  });

  it('the old subjects keep the unassigned records of TEAM_TREE (the regression contract holds the rest)', () => {
    const scope = precise({
      Case: both(TEAM_TREE),
      SuspensionEntry: both(TEAM_TREE),
    });
    expect(scopeConditions(scope, 'read', 'Case')).toContainEqual({
      assignedTeamId: null,
    });
    expect(recordInScope(ENTRIES.NO_TEAM, scope, 'read', 'Case')).toBe(true);
    expect(
      recordInScope(ENTRIES.NO_TEAM, scope, 'read', 'SuspensionEntry'),
    ).toBe(false);
  });
});
