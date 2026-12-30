import { ServiceUnavailableException } from '@nestjs/common';
import type { DataScope } from '../auth/services/unit-scope.service';
import type { PreciseScope } from '../common/utils/precise-scope';
import { setEnforcement, type Enforcement } from './enforcement';
import { mayBeToldAbout, readersOf } from './record-readers';

const NONE: PreciseScope = {
  all: false,
  own: false,
  exactTeamIds: [],
  createdTeamIds: [],
  tree: null,
};
/** A scope that reaches petitions as given, and nothing else. */
const scopeFor = (userId: string, petitions: PreciseScope): DataScope =>
  ({
    teamIds: [],
    userIds: [userId],
    writableTeamIds: [],
    writableUserIds: [userId],
    precise: {
      userId,
      subjects: {
        Case: { read: NONE, write: NONE },
        Incident: { read: NONE, write: NONE },
        Petition: { read: petitions, write: NONE },
      },
    },
  }) as unknown as DataScope;

function enforce(
  people: Record<string, { keys: string[]; scope: DataScope | null }>,
  failing: string[] = [],
): void {
  const of = (userId: string) => {
    if (failing.includes(userId))
      throw new ServiceUnavailableException({ code: 'AUTHZ_UNAVAILABLE' });
    return people[userId];
  };
  setEnforcement({
    scopeOf: (userId) => of(userId)?.scope,
    keysOf: (userId) => of(userId)?.keys,
    unconditionalKeysOf: (userId) => of(userId)?.keys,
    keysOrNone: (userId) => of(userId)?.keys ?? [],
    holdersOf: () => [],
  } satisfies Enforcement);
}

// A petition of team T, entered by `author`.
const RECORD = {
  assignedTeamId: 'T',
  processingTeamId: null,
  createdTeamId: null,
  ownerId: 'author',
};

describe('readersOf: who may be told about a record', () => {
  afterEach(() => setEnforcement(null));

  it('nothing registered, or registered and not enforcing: everybody given, in the order given', () => {
    expect(readersOf(['a', 'b', 'c'], 'Petition', RECORD)).toEqual([
      'a',
      'b',
      'c',
    ]);
    setEnforcement({
      scopeOf: () => undefined,
      keysOf: () => undefined,
      unconditionalKeysOf: () => undefined,
      keysOrNone: () => undefined,
      holdersOf: () => undefined,
    });
    expect(readersOf(['a', 'b', 'c'], 'Petition', RECORD)).toEqual([
      'a',
      'b',
      'c',
    ]);
  });

  it('enforced: only those who may open that record themselves', () => {
    enforce({
      // Sees their own petitions only: this one is theirs.
      author: {
        keys: ['read:Petition'],
        scope: scopeFor('author', { ...NONE, own: true }),
      },
      // Sees their own petitions only: this one is a colleague's.
      colleague: {
        keys: ['read:Petition'],
        scope: scopeFor('colleague', { ...NONE, own: true }),
      },
      // Sees exactly team T.
      lead: {
        keys: ['read:Petition'],
        scope: scopeFor('lead', { ...NONE, exactTeamIds: ['T'] }),
      },
      // Sees exactly another team.
      elsewhere: {
        keys: ['read:Petition'],
        scope: scopeFor('elsewhere', { ...NONE, exactTeamIds: ['U'] }),
      },
      // Reaches team T on paper but does not hold the permission to read petitions at all.
      muted: {
        keys: ['read:Case'],
        scope: scopeFor('muted', { ...NONE, exactTeamIds: ['T'] }),
      },
      // An administrator: unrestricted.
      admin: { keys: ['read:Petition'], scope: null },
    });
    expect(
      readersOf(
        [
          'author',
          'colleague',
          'lead',
          'elsewhere',
          'muted',
          'admin',
          'stranger',
        ],
        'Petition',
        RECORD,
      ),
    ).toEqual(['author', 'lead', 'admin']);
  });

  it('the subject decides: reaching petitions says nothing about a case', () => {
    enforce({
      lead: {
        keys: ['read:Petition', 'read:Case'],
        scope: scopeFor('lead', { ...NONE, exactTeamIds: ['T'] }),
      },
    });
    expect(readersOf(['lead'], 'Petition', RECORD)).toEqual(['lead']);
    expect(readersOf(['lead'], 'Case', RECORD)).toEqual([]);
  });

  it('when it cannot be told whether anything is enforced, nobody is told (the next run tells them)', () => {
    enforce(
      {
        lead: {
          keys: ['read:Petition'],
          scope: scopeFor('lead', { ...NONE, exactTeamIds: ['T'] }),
        },
      },
      ['lead'],
    );
    expect(readersOf(['lead'], 'Petition', RECORD)).toEqual([]);
  });
});

describe('readersOf: a ward assignment is told only to those who may open it', () => {
  afterEach(() => setEnforcement(null));

  it('nothing enforced: nobody is told (no earlier rule to keep, and the lists of a role cannot tell wards apart)', () => {
    const W_RECORD = {
      assignedTeamId: 'W',
      processingTeamId: null,
      createdTeamId: null,
      ownerId: 'wardy',
    };
    expect(
      readersOf(['wardy', 'stranger'], 'WardAssignment', W_RECORD),
    ).toEqual([]);
    expect(mayBeToldAbout('wardy', 'WardAssignment')).toBe(false);
    setEnforcement({
      scopeOf: () => undefined,
      keysOf: () => undefined,
      unconditionalKeysOf: () => undefined,
      keysOrNone: () => undefined,
      holdersOf: () => undefined,
    });
    expect(
      readersOf(['wardy', 'stranger'], 'WardAssignment', W_RECORD),
    ).toEqual([]);
    expect(mayBeToldAbout('wardy', 'WardAssignment')).toBe(false);
    // The old subjects keep their rule.
    expect(readersOf(['wardy', 'stranger'], 'Petition', W_RECORD)).toEqual([
      'wardy',
      'stranger',
    ]);
    expect(mayBeToldAbout('wardy', 'Petition')).toBe(true);
  });

  const wardScope = (
    userId: string,
    ward: PreciseScope,
    extra: Partial<DataScope> = {},
  ): DataScope =>
    ({
      ...scopeFor(userId, NONE),
      ...extra,
      precise: {
        userId,
        subjects: {
          Case: { read: NONE, write: NONE },
          Incident: { read: NONE, write: NONE },
          Petition: { read: NONE, write: NONE },
          WardAssignment: { read: ward, write: NONE },
        },
      },
    }) as unknown as DataScope;

  it('a dispatcher of PC02 who does not reach the ward is not told; somebody of the ward is', () => {
    const W = {
      ...NONE,
      tree: { teamIds: ['W'], userIds: ['wardy'], includeUnassigned: false },
    };
    enforce({
      wardy: { keys: ['read:WardAssignment'], scope: wardScope('wardy', W) },
      dispatcher: {
        keys: ['read:WardAssignment'],
        scope: wardScope(
          'dispatcher',
          { ...NONE, own: true },
          { canDispatch: true },
        ),
      },
      noPermission: {
        keys: ['read:Petition'],
        scope: wardScope('noPermission', { ...NONE, all: true }),
      },
    });
    expect(
      readersOf(['wardy', 'dispatcher', 'noPermission'], 'WardAssignment', {
        assignedTeamId: 'W',
        ownerId: 'wardy',
      }),
    ).toEqual(['wardy']);
  });
});

describe('readersOf: an entry of a stay register is told only to those who may open it', () => {
  afterEach(() => setEnforcement(null));

  const registerScope = (
    userId: string,
    suspension: PreciseScope,
    discontinuation: PreciseScope = NONE,
  ): DataScope =>
    ({
      ...scopeFor(userId, NONE),
      precise: {
        userId,
        subjects: {
          Case: { read: NONE, write: NONE },
          Incident: { read: NONE, write: NONE },
          Petition: { read: NONE, write: NONE },
          WardAssignment: { read: NONE, write: NONE },
          SuspensionEntry: { read: suspension, write: NONE },
          DiscontinuationEntry: { read: discontinuation, write: NONE },
        },
      },
    }) as unknown as DataScope;
  const TREE_A = {
    ...NONE,
    tree: {
      teamIds: ['A', 'A1'],
      userIds: ['lead', 'officer', 'mate'],
      includeUnassigned: true,
    },
  };
  const reads = (userId: string, suspension: PreciseScope) => ({
    keys: ['read:SuspensionEntry'],
    scope: registerScope(userId, suspension),
  });

  it('nothing enforced: nobody is told (there is no earlier rule for a register)', () => {
    const entry = { assignedTeamId: 'A', ownerId: 'officer' };
    expect(readersOf(['officer', 'lead'], 'SuspensionEntry', entry)).toEqual(
      [],
    );
    expect(
      readersOf(['officer', 'lead'], 'DiscontinuationEntry', entry),
    ).toEqual([]);
    expect(mayBeToldAbout('officer', 'SuspensionEntry')).toBe(false);
  });

  it('enforced: the custody officer (OWN), the custody team and the teams above it (TEAM_TREE); not a team member elsewhere', () => {
    enforce({
      officer: reads('officer', { ...NONE, own: true }),
      lead: reads('lead', TREE_A),
      exact: reads('exact', { ...NONE, exactTeamIds: ['A'] }),
      mate: reads('mate', { ...NONE, exactTeamIds: ['B'] }),
      everything: reads('everything', { ...NONE, all: true }),
      // Reaches the register on paper but holds only the other register's permission.
      otherRegister: {
        keys: ['read:DiscontinuationEntry'],
        scope: registerScope(
          'otherRegister',
          { ...NONE, all: true },
          { ...NONE, all: true },
        ),
      },
    });
    const people = [
      'officer',
      'lead',
      'exact',
      'mate',
      'everything',
      'otherRegister',
    ];
    expect(
      readersOf(people, 'SuspensionEntry', {
        assignedTeamId: 'A1',
        ownerId: 'officer',
      }),
    ).toEqual(['officer', 'lead', 'everything']);
    expect(
      readersOf(people, 'SuspensionEntry', {
        assignedTeamId: 'A',
        ownerId: 'mate',
      }),
    ).toEqual(['lead', 'exact', 'everything']);
  });

  it('enforced: an entry without a custody team is told to those who see everything, not to its officer nor to a team', () => {
    enforce({
      officer: reads('officer', { ...NONE, own: true }),
      lead: reads('lead', TREE_A),
      everything: reads('everything', { ...NONE, all: true }),
    });
    expect(
      readersOf(['officer', 'lead', 'everything'], 'SuspensionEntry', {
        assignedTeamId: null,
        ownerId: 'officer',
      }),
    ).toEqual(['everything']);
  });

  it('enforced: the registers are apart', () => {
    enforce({
      suspensionReader: reads('suspensionReader', { ...NONE, all: true }),
      discontinuationReader: {
        keys: ['read:DiscontinuationEntry'],
        scope: registerScope('discontinuationReader', NONE, {
          ...NONE,
          all: true,
        }),
      },
    });
    const entry = { assignedTeamId: 'A', ownerId: 'x' };
    expect(
      readersOf(
        ['suspensionReader', 'discontinuationReader'],
        'SuspensionEntry',
        entry,
      ),
    ).toEqual(['suspensionReader']);
    expect(
      readersOf(
        ['suspensionReader', 'discontinuationReader'],
        'DiscontinuationEntry',
        entry,
      ),
    ).toEqual(['discontinuationReader']);
  });
});

describe('mayBeToldAbout: a notice that a record of some kind was assigned to somebody', () => {
  afterEach(() => setEnforcement(null));

  it('nothing registered, or not enforcing: as before, everybody is told', () => {
    expect(mayBeToldAbout('anybody', 'Petition')).toBe(true);
    setEnforcement({
      scopeOf: () => undefined,
      keysOf: () => undefined,
      unconditionalKeysOf: () => undefined,
      keysOrNone: () => undefined,
      holdersOf: () => undefined,
    });
    expect(mayBeToldAbout('anybody', 'Petition')).toBe(true);
  });

  it('enforced: only somebody who may read that kind of record at all', () => {
    enforce({
      reader: { keys: ['read:Petition'], scope: null },
      other: { keys: ['read:Case'], scope: null },
    });
    expect(mayBeToldAbout('reader', 'Petition')).toBe(true);
    expect(mayBeToldAbout('other', 'Petition')).toBe(false);
    expect(mayBeToldAbout('other', 'Case')).toBe(true);
  });

  it('when it cannot be told, nobody is', () => {
    enforce({ reader: { keys: ['read:Petition'], scope: null } }, ['reader']);
    expect(mayBeToldAbout('reader', 'Petition')).toBe(false);
  });
});
