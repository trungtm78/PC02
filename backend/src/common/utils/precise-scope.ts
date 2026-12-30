/**
 * How far a person reaches over the records of ONE subject, for ONE kind of operation, when permissions by team are
 * enforced. Plain data: the authz engine computes it (`authz/engine/scope.ts` `RecordScope`), the record filters
 * consume it, and neither imports the other.
 *
 * The four parts stay apart on purpose. "The team's records OR its members' records" is what `tree` means (today's
 * behaviour). If `own` or `exactTeamIds` were folded into that, a member of A handling a record assigned to B would
 * make it visible to all of A, and unassigned records would leak to people limited to their own.
 */
export interface PreciseScope {
  /** Every record. */
  all: boolean;
  /** Records the person owns (the owner field equals the person). */
  own: boolean;
  /** Records assigned to exactly these teams. */
  exactTeamIds: string[];
  /** Petitions entered for exactly these teams (reach TEAM_CREATED); empty for every other subject. */
  createdTeamIds: string[];
  /**
   * Records of these people that some unit holds, never their unassigned ones: the people of a unit whose data was
   * lent to the person (data access grant on a unit that reaches its whole tree). Absent when there are none.
   */
  heldUserIds?: string[];
  /** "As today": records assigned to these teams, records owned by these people, and unassigned ones if said so. */
  tree: {
    teamIds: string[];
    userIds: string[];
    includeUnassigned: boolean;
  } | null;
}

/**
 * The kinds of record that carry a team and an owner of their own. `WardAssignment` is a ward or commune police unit's
 * request for an investigator to be assigned, decided by PC02: its team is the ward unit's, its owner the person who
 * entered it. `SuspensionEntry` and `DiscontinuationEntry` are the entries of the two stay registers (one table,
 * `stay_entries`, told apart by its `register` column): their team is the custody team, their owner the custody officer.
 * Each subject is one resource of the permission catalogue (gate: `permission-resources.gate.spec.ts`).
 */
export const RECORD_SUBJECTS = [
  'Case',
  'Incident',
  'Petition',
  'WardAssignment',
  'SuspensionEntry',
  'DiscontinuationEntry',
] as const;
export type RecordSubject = (typeof RECORD_SUBJECTS)[number];

/**
 * Operations of a subject that reach records as far as THEIR OWN permission does (`review:WardAssignment`), not as
 * far as editing does. Reviewing a ward unit's request is a decision of PC02 over records it does not edit: a reviewer
 * holds `review` over every ward unit and no `edit` at all, and a ward officer holds `edit` over its own unit's
 * requests and no `review`. Deriving the reach of a review from `edit` would give the first nothing and the second the
 * power to decide on their own request. The actions of the stay registers (restoring the record, recording a review,
 * adjusting the limitation period, importing, exporting in full) are granted on their own in the same way, and so is
 * deleting an entry: the template "Sổ: cán bộ" deletes only the entries the officer keeps while editing the team's.
 */
const REGISTER_ACTIONS = [
  'restore',
  'recordReview',
  'adjustLimitation',
  'import',
  'exportFull',
  'delete',
] as const;
export const SCOPED_ACTIONS = {
  // Reporting the processing result of a petition the unit does not edit (SPEC BR-07).
  Petition: ['reportResult'],
  WardAssignment: ['review', 'matchSubjects'],
  SuspensionEntry: REGISTER_ACTIONS,
  DiscontinuationEntry: REGISTER_ACTIONS,
} as const satisfies Partial<Record<RecordSubject, readonly string[]>>;
export type ScopedAction =
  (typeof SCOPED_ACTIONS)[keyof typeof SCOPED_ACTIONS][number];

/**
 * Subjects whose records are reached by their TEAM, never by who entered them: being a member of a team does not
 * carry into it the records that member entered for another unit. A ward unit's request belongs to the ward unit;
 * somebody who sits in wards W and V and enters a request for V must not hand it to everybody of W ("as today" of the
 * other subjects reaches the records of the team's people). An entry of a stay register belongs to its custody team
 * the same way (SPEC BR-18: the team of an entry is its custody team). "Own records only" (OWN) remains a grant of its
 * own.
 */
export const TEAM_BOUND_SUBJECTS: ReadonlySet<RecordSubject> =
  new Set<RecordSubject>([
    'WardAssignment',
    'SuspensionEntry',
    'DiscontinuationEntry',
  ]);

/**
 * Subjects whose records WITHOUT a team are reached by the reach ALL alone (SPEC BR-28, G-07): an entry of a stay
 * register loaded from a record that had no team waits under "no custody team" for somebody who sees everything. The
 * "unassigned records" of the old subjects (a TEAM_TREE reach brings them) and the person's own records (OWN) do not
 * bring such an entry: its custody officer reaches it once it has a custody team.
 */
export const TEAM_REQUIRED_SUBJECTS: ReadonlySet<RecordSubject> =
  new Set<RecordSubject>(['SuspensionEntry', 'DiscontinuationEntry']);

/** A precise scope with its reach through people removed: what a team-bound subject is reached by. */
export function teamBound(scope: PreciseScope): PreciseScope {
  return scope.tree
    ? { ...scope, tree: { ...scope.tree, userIds: [] } }
    : scope;
}

/** The reach of one subject: for seeing, for changing, and for each scoped action it has (absent = nothing). */
export interface SubjectScopes {
  read: PreciseScope;
  write: PreciseScope;
  actions?: Partial<Record<ScopedAction, PreciseScope>>;
}

/** Present on a `DataScope` only when permissions by team are enforced. */
export interface PreciseScopes {
  /** The person the scopes were computed for: "own records" are theirs. */
  userId: string;
  subjects: Record<RecordSubject, SubjectScopes>;
  /**
   * The person holds `intake:WardAssignment` (the shared desk at PC02): they enter a ward request for ANY ward unit and
   * read only the requests they entered that were never submitted. Read by the ward module alone (`ward-locks.ts`);
   * absent for everybody else, so no other scope changes shape.
   */
  wardIntake?: true;
}

export const NOTHING: PreciseScope = {
  all: false,
  own: false,
  exactTeamIds: [],
  createdTeamIds: [],
  tree: null,
};

/** The Prisma conditions (to be OR-ed) a precise scope allows; `null` = no restriction; `[]` = nothing at all. */
export function preciseConditions(
  scope: PreciseScope,
  userId: string,
  ownerField: string,
): Record<string, unknown>[] | null {
  if (scope.all) return null;
  const conditions: Record<string, unknown>[] = [];
  if (scope.own) conditions.push({ [ownerField]: userId });
  if (scope.exactTeamIds.length > 0)
    conditions.push({ assignedTeamId: { in: scope.exactTeamIds } });
  if (scope.tree) {
    if (scope.tree.userIds.length > 0)
      conditions.push({ [ownerField]: { in: scope.tree.userIds } });
    if (scope.tree.teamIds.length > 0)
      conditions.push({ assignedTeamId: { in: scope.tree.teamIds } });
    if (scope.tree.includeUnassigned) conditions.push({ assignedTeamId: null });
  }
  if (scope.heldUserIds?.length)
    conditions.push({
      [ownerField]: { in: scope.heldUserIds },
      assignedTeamId: { not: null },
    });
  return conditions;
}

/** Whether one record is within a precise scope. The same rule as `preciseConditions`, for a record in hand. */
export function preciseAllows(
  scope: PreciseScope,
  userId: string,
  record: { assignedTeamId?: string | null; ownerId?: string | null },
): boolean {
  if (scope.all) return true;
  if (scope.own && !!record.ownerId && record.ownerId === userId) return true;
  if (
    record.assignedTeamId &&
    scope.exactTeamIds.includes(record.assignedTeamId)
  )
    return true;
  if (scope.tree) {
    if (record.ownerId && scope.tree.userIds.includes(record.ownerId))
      return true;
    if (
      record.assignedTeamId &&
      scope.tree.teamIds.includes(record.assignedTeamId)
    )
      return true;
    if (!record.assignedTeamId && scope.tree.includeUnassigned) return true;
  }
  return (
    !!record.assignedTeamId &&
    !!record.ownerId &&
    !!scope.heldUserIds?.includes(record.ownerId)
  );
}

/**
 * The three units of a petition: the one it is assigned to, the one that processes it, the one it was entered for.
 * REQUIRED in every check of a petition in hand, so that the compiler finds a caller that loaded too little: a missing
 * column would read as "no unit" and quietly refuse, or quietly show, the petition.
 */
export interface PetitionUnits {
  assignedTeamId: string | null;
  processingTeamId: string | null;
  createdTeamId: string | null;
}

/** The columns of a petition its scope is measured on. Callers spread this instead of naming the columns. */
export const PETITION_SCOPE_SELECT = {
  assignedTeamId: true,
  processingTeamId: true,
  createdTeamId: true,
  enteredById: true,
} as const;

/** A petition somebody has: assigned to a unit or processed by one (SPEC BR-04). */
const HELD_PETITION = {
  OR: [{ assignedTeamId: { not: null } }, { processingTeamId: { not: null } }],
};
const isHeld = (petition: PetitionUnits): boolean =>
  !!petition.assignedTeamId || !!petition.processingTeamId;

/**
 * The people and the teams through which a precise scope reaches petitions. A petition is "of a team" when any of its
 * three units is that team; TEAM_CREATED looks at the unit it was entered for alone. The unassigned records of a
 * TEAM_TREE reach bring no petition, and its people bring only petitions a unit holds: a petition nobody has been
 * given is for administrators, the person who entered it and its creating unit (SPEC BR-03, BR-04).
 */
function petitionReach(scope: PreciseScope, userId: string) {
  const people = scope.tree?.userIds ?? [];
  const teams = [
    ...new Set([...scope.exactTeamIds, ...(scope.tree?.teamIds ?? [])]),
  ];
  return {
    own: scope.own || people.includes(userId),
    colleagues: [...new Set([...people, ...(scope.heldUserIds ?? [])])].filter(
      (id) => id !== userId,
    ),
    teams,
    creators: [...new Set([...teams, ...scope.createdTeamIds])],
  };
}

/** `preciseConditions` for petitions. `dispatcher`: also every petition a unit holds (reading and assigning). */
export function petitionConditions(
  scope: PreciseScope,
  userId: string,
  dispatcher = false,
): Record<string, unknown>[] | null {
  if (scope.all) return null;
  const { own, colleagues, teams, creators } = petitionReach(scope, userId);
  const conditions: Record<string, unknown>[] = [];
  if (own) conditions.push({ enteredById: userId });
  if (dispatcher) conditions.push(...HELD_PETITION.OR);
  else {
    if (colleagues.length > 0)
      conditions.push({ enteredById: { in: colleagues }, ...HELD_PETITION });
    if (teams.length > 0)
      conditions.push(
        { assignedTeamId: { in: teams } },
        { processingTeamId: { in: teams } },
      );
  }
  if (creators.length > 0) conditions.push({ createdTeamId: { in: creators } });
  return conditions;
}

/** Whether one petition is within a precise scope. The same rule as `petitionConditions`, for a petition in hand. */
export function petitionAllows(
  scope: PreciseScope,
  userId: string,
  petition: PetitionUnits & { ownerId: string | null },
  dispatcher = false,
): boolean {
  if (scope.all) return true;
  const { own, colleagues, teams, creators } = petitionReach(scope, userId);
  const { assignedTeamId, processingTeamId, createdTeamId, ownerId } = petition;
  if (own && ownerId === userId) return true;
  if (createdTeamId && creators.includes(createdTeamId)) return true;
  if (!isHeld(petition)) return false;
  return (
    dispatcher ||
    (!!ownerId && colleagues.includes(ownerId)) ||
    (!!assignedTeamId && teams.includes(assignedTeamId)) ||
    (!!processingTeamId && teams.includes(processingTeamId))
  );
}

/**
 * Whether a record known only by who created it (no team, no parent record) is within a precise scope: the person's
 * own, or a person's of the teams they reach "as today". "Exactly the team" says nothing about such a record.
 */
export function preciseAllowsCreator(
  scope: PreciseScope,
  userId: string,
  createdById: string,
): boolean {
  if (scope.all) return true;
  if (
    createdById === userId &&
    (scope.own || scope.exactTeamIds.length > 0 || scope.tree !== null)
  )
    return true;
  return scope.tree?.userIds.includes(createdById) ?? false;
}
