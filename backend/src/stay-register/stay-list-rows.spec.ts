import {
  CapDoToiPham,
  IncidentStatus,
  StayAlertLevel,
  StayEntryStatus,
  StayLimitationMode,
  StayRecordKind,
  StayRegisterKind,
  StaySource,
} from '@prisma/client';
import type { DataScope } from '../auth/services/unit-scope.service';
import type { StayListItem } from './stay-entry-query.service';
import {
  describeStayRows,
  type LinkedIncident,
  type RecordState,
} from './stay-list-rows';
import type { StayChainEntry } from './stay-entry-chain';
import { NO_UNDO_OFFERS, type UndoOffers } from './stay-undo-verdict';

/**
 * What each row of a register list says beside its cells: the limitation alert of BR-10 (AC-05) and what the person
 * may do with that row, by the same rules as the commands.
 */
const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
/** 11/12/2026 09:00 in Vietnam, the reference day of the approved scripts. */
const NOW = new Date('2026-12-11T02:00:00.000Z');
const THRESHOLDS = { greenMonths: 12, yellowMonths: 6, redMonths: 3 };

function row(over: Partial<StayListItem> = {}): StayListItem {
  return {
    id: 'e1',
    register: StayRegisterKind.SUSPENSION,
    recordKind: StayRecordKind.INCIDENT,
    status: StayEntryStatus.ACTIVE,
    source: StaySource.MANUAL,
    everLinked: false,
    incidentId: null,
    previousEntryId: null,
    archivedAt: null,
    assignedTeamId: 't1',
    custodyOfficerId: null,
    limitationEndsOn: day('2027-02-14'),
    limitationMode: StayLimitationMode.BY_OCCURRENCE,
    ...over,
  } as StayListItem;
}

/** What a person who is not the administrator, with nothing to take back, is not offered (SPEC 2, 7.2). */
const NO_LIFECYCLE = {
  undoRestore: false,
  undoExpiry: false,
  unmerge: false,
  reconcile: false,
  purge: false,
};

const everything = [
  'edit:SuspensionEntry',
  'delete:SuspensionEntry',
  'restore:SuspensionEntry',
  'edit:Incident',
];

const YEARS = {
  IT_NGHIEM_TRONG: 5,
  NGHIEM_TRONG: 10,
  RAT_NGHIEM_TRONG: 15,
  DAC_BIET_NGHIEM_TRONG: 20,
};

/** What the reads of one page answer; an incident not named is suspended and held by team t1. */
interface Stored {
  incidents?: Record<string, Partial<LinkedIncident> | null>;
  links?: { mergedIntoId: string | null; previousEntryId: string | null }[];
  /** The other entries of the chains the rows stand in. */
  chain?: StayChainEntry[];
  /** The person is an administrator. */
  admin?: boolean;
  /** The records the rows point at, deleted ones included; a record not named is in the status of the register. */
  records?: {
    incidents?: Record<string, Partial<RecordState>>;
    cases?: Record<string, Partial<RecordState>>;
  };
  /** What the rows still have to take back. */
  offers?: Partial<Record<keyof UndoOffers, string[]>>;
}

function reader(
  held: string[] = everything,
  thresholds = THRESHOLDS,
  stored: Stored = {},
) {
  return {
    holds: jest.fn((subject: string, action: string) =>
      Promise.resolve(held.includes(`${action}:${subject}`)),
    ),
    settings: jest.fn(() =>
      Promise.resolve({
        alertThresholds: thresholds,
        limitationYears: YEARS,
        reviewPeriodMonths: 1,
      }),
    ),
    incidents: jest.fn((ids: string[]) =>
      Promise.resolve(
        ids
          .filter((id) => stored.incidents?.[id] !== null)
          .map((id) => ({
            id,
            status: IncidentStatus.TAM_DINH_CHI,
            assignedTeamId: 't1',
            investigatorId: null,
            ...stored.incidents?.[id],
          })),
      ),
    ),
    entryLinks: jest.fn(() => Promise.resolve(stored.links ?? [])),
    chainLinks: jest.fn((continuedIds: string[], previousIds: string[]) =>
      Promise.resolve(
        (stored.chain ?? []).filter(
          (entry) =>
            previousIds.includes(entry.id) ||
            continuedIds.includes(entry.previousEntryId ?? ''),
        ),
      ),
    ),
    isAdmin: jest.fn(() => Promise.resolve(stored.admin === true)),
    recordStates: jest.fn((incidentIds: string[], caseIds: string[]) =>
      Promise.resolve({
        incidents: incidentIds.map((id) => ({
          id,
          status: IncidentStatus.TAM_DINH_CHI as string,
          deleted: false,
          ...stored.records?.incidents?.[id],
        })),
        cases: caseIds.map((id) => ({
          id,
          status: 'TAM_DINH_CHI',
          deleted: false,
          assignedTeamId: 't1',
          investigatorId: null,
          ...stored.records?.cases?.[id],
        })),
      }),
    ),
    undoOffers: jest.fn(() =>
      Promise.resolve<UndoOffers>({
        restore: new Set(stored.offers?.restore),
        expiry: new Set(stored.offers?.expiry),
        unmerge: new Set(stored.offers?.unmerge),
      }),
    ),
  };
}

/** A person who changes the entries of team t1 and their own. */
const scope: DataScope = {
  teamIds: ['t1'],
  userIds: ['u1'],
  writableTeamIds: ['t1'],
  writableUserIds: ['u1'],
};

const describeOne = async (
  over: Partial<StayListItem> = {},
  held?: string[],
  as: DataScope | null = scope,
  stored: Stored = {},
) => {
  const [described] = await describeStayRows(
    [row(over)],
    over.register ?? StayRegisterKind.SUSPENSION,
    as,
    reader(held, THRESHOLDS, stored),
    NOW,
  );
  return described;
};

describe('describeStayRows: the row says whether its review is overdue (BR-13, AC-54)', () => {
  const flag = async (over: Record<string, unknown>) =>
    (
      await describeOne({
        reviews: [],
        decisionDate: day('2026-01-01'),
        createdAt: day('2026-01-01'),
        ...over,
      } as Partial<StayListItem>)
    ).reviewOverdue;
  const reviewed = (on: string) => ({ reviews: [{ reviewedOn: day(on) }] });

  // The reference day is 11/12/2026 and the period one month.
  it.each([
    ['the latest review a month and a day old', reviewed('2026-11-10'), true],
    ['the latest review exactly a month old', reviewed('2026-11-11'), false],
    [
      'never reviewed, decided a month and a day ago',
      { decisionDate: day('2026-11-10') },
      true,
    ],
    [
      'never reviewed, decided a month ago',
      { decisionDate: day('2026-11-11') },
      false,
    ],
    [
      'never reviewed, no decision day, made a month and a day ago',
      { decisionDate: null, createdAt: day('2026-11-10') },
      true,
    ],
    ['an entry that has ended', { status: StayEntryStatus.RESTORED }, false],
    [
      'the discontinuation register',
      { register: StayRegisterKind.DISCONTINUATION },
      false,
    ],
  ])('%s', async (_name, over, overdue) => {
    await expect(flag(over)).resolves.toBe(overdue);
  });
});

describe('describeStayRows: the discontinuation register says words, not a level (AC-97, BR-29)', () => {
  const discontinued = (over: Partial<StayListItem> = {}) =>
    describeOne({
      register: StayRegisterKind.DISCONTINUATION,
      recordKind: StayRecordKind.CASE,
      ...over,
    });

  it('has no alert level, whatever the date', async () => {
    for (const limitationEndsOn of [day('2027-02-14'), day('2026-01-01')])
      expect((await discontinued({ limitationEndsOn })).alert).toBeNull();
  });

  it('says the limitation is running up to the last day included, and has run out the day after', async () => {
    // 11/12/2026 in Vietnam.
    expect(
      (await discontinued({ limitationEndsOn: day('2026-12-11') }))
        .limitationState,
    ).toBe('RUNNING');
    expect(
      (await discontinued({ limitationEndsOn: day('2026-12-10') }))
        .limitationState,
    ).toBe('EXPIRED');
  });

  it('says nothing of an entry without a date, of "Không áp dụng thời hiệu" and of one that has ended', async () => {
    for (const over of [
      { limitationEndsOn: null },
      { limitationMode: StayLimitationMode.NOT_APPLICABLE },
      { status: StayEntryStatus.RESTORED },
    ])
      expect((await discontinued(over)).limitationState).toBeNull();
  });

  it('is for this register only: a suspension entry has its alert and no such words', async () => {
    const described = await describeOne({
      limitationEndsOn: day('2026-12-10'),
    });
    expect(described.limitationState).toBeNull();
    expect(described.alert).not.toBeNull();
  });
});

describe('describeStayRows: the limitation alert (AC-05, BR-10)', () => {
  it('says the level and the time left of an entry in force', async () => {
    expect((await describeOne()).alert).toEqual({
      level: StayAlertLevel.RED,
      timeLeft: { kind: 'REMAINING', months: 2, days: 3 },
    });
  });

  it('counts the days overdue once the limitation has run out', async () => {
    const described = await describeOne({
      limitationEndsOn: day('2026-11-29'),
    });
    expect(described.alert).toEqual({
      level: StayAlertLevel.EXPIRED,
      timeLeft: { kind: 'OVERDUE', days: 12 },
    });
  });

  it('judges today by the Vietnamese day, not the UTC one', async () => {
    // 10/12 17:00 UTC is already 11/12 in Vietnam.
    const [described] = await describeStayRows(
      [row({ limitationEndsOn: day('2026-12-10') })],
      StayRegisterKind.SUSPENSION,
      null,
      reader(),
      new Date('2026-12-10T17:00:00.000Z'),
    );
    expect(described.alert?.level).toBe(StayAlertLevel.EXPIRED);
  });

  it('follows the thresholds of the settings, read once for the whole page', async () => {
    const asked = reader(everything, {
      greenMonths: 24,
      yellowMonths: 12,
      redMonths: 1,
    });
    const described = await describeStayRows(
      [row(), row({ id: 'e2' })],
      StayRegisterKind.SUSPENSION,
      null,
      asked,
      NOW,
    );
    expect(described.map((r) => r.alert?.level)).toEqual([
      StayAlertLevel.YELLOW,
      StayAlertLevel.YELLOW,
    ]);
    expect(asked.settings).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['an ended entry', { status: StayEntryStatus.RESTORED }],
    [
      'an entry of the discontinuation register',
      { register: 'DISCONTINUATION' },
    ],
    ['a limitation that does not apply', { limitationMode: 'NOT_APPLICABLE' }],
    ['an entry with no date', { limitationEndsOn: null }],
  ])('has no alert for %s, and reads no settings', async (_name, over) => {
    const asked = reader();
    const [described] = await describeStayRows(
      [row(over as Partial<StayListItem>)],
      StayRegisterKind.SUSPENSION,
      null,
      asked,
      NOW,
    );
    expect(described.alert).toBeNull();
    expect(asked.settings).not.toHaveBeenCalled();
  });

  it('keeps every cell of the row', async () => {
    expect(await describeOne()).toMatchObject(row());
  });

  it('asks nothing for an empty page', async () => {
    const asked = reader();
    await expect(
      describeStayRows([], StayRegisterKind.SUSPENSION, scope, asked, NOW),
    ).resolves.toEqual([]);
    expect(asked.holds).not.toHaveBeenCalled();
    expect(asked.settings).not.toHaveBeenCalled();
  });
});

describe('describeStayRows: what the person may do with a row', () => {
  const linked = { incidentId: 'i1', everLinked: true };

  it('offers edit and delete of an entry typed by hand, within reach', async () => {
    expect((await describeOne({ caseId: null })).can).toEqual({
      ...NO_LIFECYCLE,
      edit: true,
      delete: true,
      restore: false,
      archive: false,
      unarchive: false,
      attach: true,
    });
  });

  it('offers restore of an incident entry in force that is linked', async () => {
    expect((await describeOne(linked)).can).toEqual({
      ...NO_LIFECYCLE,
      edit: true,
      delete: false,
      restore: true,
      archive: false,
      unarchive: false,
      attach: false,
    });
  });

  it('offers nothing out of reach', async () => {
    expect(
      (await describeOne({ ...linked, assignedTeamId: 't9' })).can,
    ).toEqual({
      ...NO_LIFECYCLE,
      edit: false,
      delete: false,
      restore: false,
      archive: false,
      unarchive: false,
      attach: false,
    });
  });

  it('offers an administrator the same rules without a reach', async () => {
    expect(
      (await describeOne({ assignedTeamId: 't9' }, everything, null)).can,
    ).toMatchObject({ edit: true, delete: true });
  });

  it('offers nothing the person holds no permission for', async () => {
    expect((await describeOne(linked, [])).can).toEqual({
      ...NO_LIFECYCLE,
      edit: false,
      delete: false,
      restore: false,
      archive: false,
      unarchive: false,
      attach: false,
    });
  });

  it('asks the permissions of the register listed', async () => {
    const asked = reader();
    await describeStayRows(
      [row()],
      StayRegisterKind.DISCONTINUATION,
      scope,
      asked,
      NOW,
    );
    expect(asked.holds).toHaveBeenCalledWith('DiscontinuationEntry', 'edit');
    expect(asked.holds).not.toHaveBeenCalledWith('SuspensionEntry', 'edit');
  });

  it.each([
    ['an ended entry', { status: StayEntryStatus.EXPIRED }],
    ['a source that is not typed by hand', { source: StaySource.LEGACY }],
    ['an entry that was once linked', { everLinked: true }],
  ])('refuses the delete of %s', async (_name, over) => {
    expect((await describeOne(over)).can.delete).toBe(false);
  });

  it.each([
    ['an ended entry', { status: StayEntryStatus.RESTORED }],
    ['an archived entry', { archivedAt: day('2026-01-01') }],
    ['an entry of a case', { recordKind: StayRecordKind.CASE }],
    ['an entry linked to no incident', { incidentId: null }],
    [
      'an entry of the discontinuation register',
      { register: 'DISCONTINUATION' },
    ],
  ])('refuses the restore of %s', async (_name, over) => {
    expect(
      (await describeOne({ ...linked, ...(over as Partial<StayListItem>) })).can
        .restore,
    ).toBe(false);
  });

  it('refuses the restore without the right to change incidents', async () => {
    const held = everything.filter((key) => key !== 'edit:Incident');
    expect((await describeOne(linked, held)).can.restore).toBe(false);
  });
});

describe('describeStayRows: "Phục hồi" of an entry about a case, in either register (SPEC L5, AC-39)', () => {
  const ofCase = {
    recordKind: StayRecordKind.CASE,
    caseId: 'c1',
    everLinked: true,
  };
  const held = [...everything, 'edit:Case'];
  const discontinued = [
    'restore:DiscontinuationEntry',
    'edit:DiscontinuationEntry',
    'edit:Case',
  ];
  const restoreOf = async (
    over: Partial<StayListItem> = {},
    stored: Stored = {},
    holds = held,
  ) => {
    const described = await describeOne(
      { ...ofCase, ...over },
      holds,
      scope,
      stored,
    );
    return [described.can.restore, described.restoreBlock];
  };

  it('is offered for a suspended case the person changes', async () => {
    await expect(restoreOf()).resolves.toEqual([true, null]);
  });

  it('is offered for a discontinued case in the discontinuation register', async () => {
    await expect(
      restoreOf(
        { register: StayRegisterKind.DISCONTINUATION },
        { records: { cases: { c1: { status: 'DINH_CHI' } } } },
        discontinued,
      ),
    ).resolves.toEqual([true, null]);
  });

  it.each([
    ['without the right to change cases', {}, everything],
    [
      'for a case held by a team the person does not change',
      { records: { cases: { c1: { assignedTeamId: 't9' } } } },
      held,
    ],
    [
      'for a case that is no longer suspended',
      { records: { cases: { c1: { status: 'DANG_DIEU_TRA' } } } },
      held,
    ],
    [
      'for a case that is deleted',
      { records: { cases: { c1: { deleted: true } } } },
      held,
    ],
  ] as [string, Stored, string[]][])(
    'is not offered %s',
    async (_name, stored, holds) => {
      await expect(restoreOf({}, stored, holds)).resolves.toEqual([
        false,
        null,
      ]);
    },
  );

  it('says why when the limitation has run out, as for an incident (AC-91)', async () => {
    await expect(
      restoreOf({ limitationEndsOn: day('2026-11-29') }),
    ).resolves.toEqual([false, { reason: 'LIMITATION_EXPIRED' }]);
  });
});

describe('describeStayRows: archive and unarchive are offered where the command takes them (AC-69)', () => {
  const offered = async (
    over: Partial<StayListItem>,
    held?: string[],
    as: DataScope | null = scope,
  ) => {
    const { archive, unarchive } = (await describeOne(over, held, as)).can;
    return { archive, unarchive };
  };

  it.each([
    StayEntryStatus.RESTORED,
    StayEntryStatus.EXPIRED,
    StayEntryStatus.MOVED_TO_DISCONTINUATION,
    StayEntryStatus.MERGED,
    StayEntryStatus.RECONCILED,
  ])('offers the archive of an entry that ended %s', async (status) => {
    expect(await offered({ status })).toEqual({
      archive: true,
      unarchive: false,
    });
  });

  it('offers nothing of the archive for an entry still in force: it is a deadline to follow', async () => {
    expect(await offered({ status: StayEntryStatus.ACTIVE })).toEqual({
      archive: false,
      unarchive: false,
    });
  });

  it('offers taking an archived entry out of it, and no second archive', async () => {
    expect(
      await offered({
        status: StayEntryStatus.RESTORED,
        archivedAt: day('2026-01-01'),
      }),
    ).toEqual({ archive: false, unarchive: true });
  });

  it('asks the right to edit the register and the reach of changing, as the command does', async () => {
    const ended = { status: StayEntryStatus.RESTORED };
    const withoutEdit = everything.filter(
      (key) => key !== 'edit:SuspensionEntry',
    );
    expect(await offered(ended, withoutEdit)).toEqual({
      archive: false,
      unarchive: false,
    });
    expect(await offered({ ...ended, assignedTeamId: 't9' })).toEqual({
      archive: false,
      unarchive: false,
    });
    expect(
      await offered({ ...ended, assignedTeamId: 't9' }, everything, null),
    ).toEqual({ archive: true, unarchive: false });
  });
});

describe('describeStayRows: restore asks what the command asks of the incident and the limitation', () => {
  const linked = { incidentId: 'i1', everLinked: true };
  const canRestore = async (
    over: Partial<StayListItem>,
    stored: Stored = {},
    as: DataScope | null = scope,
  ) =>
    (await describeOne({ ...linked, ...over }, everything, as, stored)).can
      .restore;

  it('refuses it when the incident is held by a team the person does not change, whoever holds the entry', async () => {
    const stored = { incidents: { i1: { assignedTeamId: 't9' } } };
    await expect(canRestore({}, stored)).resolves.toBe(false);
    // Without a reach (an administrator) the incident of any team.
    await expect(canRestore({}, stored, null)).resolves.toBe(true);
  });

  it('keeps it when the person reaches the incident as its investigator', async () => {
    await expect(
      canRestore(
        {},
        { incidents: { i1: { assignedTeamId: 't9', investigatorId: 'u1' } } },
      ),
    ).resolves.toBe(true);
  });

  it.each([
    ['that is deleted or gone', null],
    ['that is no longer suspended', { status: IncidentStatus.DANG_XAC_MINH }],
  ])('refuses it for an incident %s', async (_name, incident) => {
    await expect(canRestore({}, { incidents: { i1: incident } })).resolves.toBe(
      false,
    );
  });

  it('says why where the button is replaced by words: run out, or the incident no longer suspended (SPEC L5)', async () => {
    const blockOf = async (
      over: Partial<StayListItem>,
      stored: Stored = {},
      held = everything,
    ) =>
      (await describeOne({ ...linked, ...over }, held, scope, stored))
        .restoreBlock;
    const ranOut = { limitationEndsOn: day('2026-11-29') };
    const moved = {
      incidents: { i1: { status: IncidentStatus.DANG_XAC_MINH } },
    };

    await expect(blockOf({})).resolves.toBeNull();
    await expect(blockOf(ranOut)).resolves.toEqual({
      reason: 'LIMITATION_EXPIRED',
    });
    await expect(blockOf(ranOut, moved)).resolves.toEqual({
      reason: 'RECORD_NOT_SUSPENDED',
      recordStatus: IncidentStatus.DANG_XAC_MINH,
    });
    // No words where there would be no button anyway: no right to restore, an incident not theirs to change.
    await expect(blockOf(ranOut, {}, ['edit:Incident'])).resolves.toBeNull();
    await expect(
      blockOf(ranOut, { incidents: { i1: { assignedTeamId: 't9' } } }),
    ).resolves.toBeNull();
  });

  it('refuses it for a decision dated after today, and says so; the day itself restores', async () => {
    const at = async (decisionDate: string) => {
      const described = await describeOne({
        ...linked,
        decisionDate: day(decisionDate),
      });
      return [described.can.restore, described.restoreBlock];
    };
    await expect(at('2026-12-11')).resolves.toEqual([true, null]);
    await expect(at('2026-12-12')).resolves.toEqual([
      false,
      { reason: 'DECISION_DATE_IN_FUTURE' },
    ]);
  });

  it('refuses it once the limitation has run out (AC-91)', async () => {
    await expect(
      canRestore({ limitationEndsOn: day('2026-11-29') }),
    ).resolves.toBe(false);
    // The last day itself is still in time.
    await expect(
      canRestore({ limitationEndsOn: day('2026-12-11') }),
    ).resolves.toBe(true);
  });

  it('keeps it where the limitation does not apply', async () => {
    await expect(
      canRestore({
        limitationEndsOn: day('2000-01-01'),
        limitationMode: StayLimitationMode.NOT_APPLICABLE,
      }),
    ).resolves.toBe(true);
  });

  it.each([
    ['run out', '2000-01-01', false],
    ['not run out', '2025-01-01', true],
    ['no day to count from', null, true],
  ])(
    'judges an entry that holds no date by the date of the rule: %s',
    async (_name, occurredOn, offered) => {
      await expect(
        canRestore({
          limitationEndsOn: null,
          severity: CapDoToiPham.IT_NGHIEM_TRONG,
          occurredOn: occurredOn === null ? null : day(occurredOn),
          receivedOn: null,
        }),
      ).resolves.toBe(offered);
    },
  );

  it('reads the incidents of the page once, only those a restore may be offered for', async () => {
    const asked = reader();
    await describeStayRows(
      [
        row({ ...linked }),
        row({ ...linked, id: 'e2', incidentId: 'i2' }),
        row({
          ...linked,
          id: 'e3',
          incidentId: 'i3',
          status: StayEntryStatus.RESTORED,
        }),
        row({ id: 'e4' }),
      ],
      StayRegisterKind.SUSPENSION,
      scope,
      asked,
      NOW,
    );
    expect(asked.incidents.mock.calls).toEqual([[['i1', 'i2']]]);
  });

  it('reads no incident when no restore is possible on the page', async () => {
    const asked = reader();
    await describeStayRows(
      [row()],
      StayRegisterKind.SUSPENSION,
      scope,
      asked,
      NOW,
    );
    expect(asked.incidents).not.toHaveBeenCalled();
  });
});

describe('describeStayRows: delete asks what the command asks of the links between entries', () => {
  const canDelete = async (
    over: Partial<StayListItem> = {},
    stored: Stored = {},
  ) => (await describeOne(over, everything, scope, stored)).can.delete;

  it.each([
    ['another entry was merged into it', { mergedIntoId: 'e1' }],
    ['another entry continues it', { previousEntryId: 'e1' }],
  ])('refuses it when %s', async (_name, link) => {
    await expect(
      canDelete(
        {},
        {
          links: [{ mergedIntoId: null, previousEntryId: null, ...link }],
        },
      ),
    ).resolves.toBe(false);
  });

  it('refuses it for an entry that continues another', async () => {
    await expect(canDelete({ previousEntryId: 'e0' })).resolves.toBe(false);
  });

  it('reads the links of the page once, only for the rows otherwise deletable', async () => {
    const asked = reader(everything, THRESHOLDS, {
      links: [{ mergedIntoId: 'e2', previousEntryId: null }],
    });
    const described = await describeStayRows(
      [row(), row({ id: 'e2' }), row({ id: 'e3', everLinked: true })],
      StayRegisterKind.SUSPENSION,
      scope,
      asked,
      NOW,
    );
    expect(described.map((r) => r.can.delete)).toEqual([true, false, false]);
    expect(asked.entryLinks.mock.calls).toEqual([[['e1', 'e2']]]);
  });
});

describe('describeStayRows: "Ghi nhận hết thời hiệu" is offered only where the command takes it (BR-12, AC-41)', () => {
  const unlinked = { incidentId: null, caseId: null };
  const verdictOf = async (
    over: Partial<StayListItem>,
    held: string[] = everything,
  ) => {
    const described = await describeOne({ ...unlinked, ...over }, held);
    return {
      can: described.canRecogniseExpiry,
      reason: described.expiryNeedsReason,
    };
  };

  it('offers it once the last day is past, without asking for a reason', async () => {
    await expect(
      verdictOf({ limitationEndsOn: day('2026-11-29') }),
    ).resolves.toEqual({ can: true, reason: false });
  });

  it('does not offer it while the limitation is running', async () => {
    await expect(verdictOf({})).resolves.toEqual({
      can: false,
      reason: false,
    });
  });

  it('offers it, with a reason required, where no date can be computed', async () => {
    await expect(
      verdictOf({
        limitationEndsOn: null,
        severity: null,
        occurredOn: null,
        receivedOn: null,
      } as Partial<StayListItem>),
    ).resolves.toEqual({ can: true, reason: true });
  });

  it('does not offer it where the limitation does not apply', async () => {
    await expect(
      verdictOf({
        limitationMode: StayLimitationMode.NOT_APPLICABLE,
        limitationEndsOn: null,
      }),
    ).resolves.toEqual({ can: false, reason: false });
  });

  it.each([
    ['already confirmed', { expiryConfirmed: true }],
    ['ended', { status: StayEntryStatus.RESTORED }],
    ['archived', { archivedAt: day('2026-12-01') }],
  ])('does not offer it for an entry that is %s', async (_name, over) => {
    await expect(
      verdictOf({ limitationEndsOn: day('2026-11-29'), ...over }),
    ).resolves.toEqual({ can: false, reason: false });
  });

  it('does not offer it in the discontinuation register', async () => {
    await expect(
      verdictOf({
        register: StayRegisterKind.DISCONTINUATION,
        limitationEndsOn: day('2026-11-29'),
      }),
    ).resolves.toEqual({ can: false, reason: false });
  });

  it('does not offer it without the right to restore, or without the right to change the record it is linked to', async () => {
    const ranOut = { limitationEndsOn: day('2026-11-29') };
    await expect(
      verdictOf(ranOut, ['edit:SuspensionEntry', 'edit:Incident']),
    ).resolves.toEqual({ can: false, reason: false });
    await expect(
      verdictOf({ ...ranOut, incidentId: 'i1', everLinked: true }, [
        'edit:SuspensionEntry',
        'restore:SuspensionEntry',
      ]),
    ).resolves.toEqual({ can: false, reason: false });
    await expect(
      verdictOf({ ...ranOut, caseId: 'c1', recordKind: StayRecordKind.CASE }, [
        'restore:SuspensionEntry',
        'edit:Incident',
      ]),
    ).resolves.toEqual({ can: false, reason: false });
    await expect(
      verdictOf({ ...ranOut, caseId: 'c1', recordKind: StayRecordKind.CASE }, [
        'restore:SuspensionEntry',
        'edit:Case',
      ]),
    ).resolves.toEqual({ can: true, reason: false });
  });

  it('keeps the verdict beside `can`, not in it', async () => {
    const described = await describeOne({
      ...unlinked,
      limitationEndsOn: day('2026-11-29'),
    });
    expect(Object.keys(described.can).sort()).toEqual([
      'archive',
      'attach',
      'delete',
      'edit',
      'purge',
      'reconcile',
      'restore',
      'unarchive',
      'undoExpiry',
      'undoRestore',
      'unmerge',
    ]);
  });
});

describe('describeStayRows: "Gắn hồ sơ gốc" is offered where the command takes it (AC-18)', () => {
  /** A row as the database gives it: the key of the record it is not linked to is null, not absent. */
  const attach = async (
    over: Partial<StayListItem>,
    held?: string[],
    as: DataScope | null = scope,
  ) =>
    (await describeOne({ incidentId: null, caseId: null, ...over }, held, as))
      .can.attach;

  it('is offered for an entry in force that has no record, within reach', async () => {
    expect(await attach({})).toBe(true);
    expect(
      await attach({ recordKind: StayRecordKind.CASE }, [
        ...everything,
        'edit:Case',
      ]),
    ).toBe(true);
  });

  it.each([
    ['an entry linked to an incident', { incidentId: 'i1' }],
    ['an entry linked to a case', { caseId: 'c1' }],
    ['an ended entry', { status: StayEntryStatus.RESTORED }],
    ['an archived entry', { archivedAt: day('2026-01-01') }],
    ['an entry out of the reach of changing', { assignedTeamId: 't9' }],
  ])('is not offered for %s', async (_name, over) => {
    expect(await attach(over as Partial<StayListItem>)).toBe(false);
  });

  it('asks the right to edit the register AND the kind of record the entry is about', async () => {
    expect(
      await attach(
        {},
        everything.filter((key) => key !== 'edit:SuspensionEntry'),
      ),
    ).toBe(false);
    expect(
      await attach(
        {},
        everything.filter((key) => key !== 'edit:Incident'),
      ),
    ).toBe(false);
    expect(await attach({ recordKind: StayRecordKind.CASE }, everything)).toBe(
      false,
    );
  });

  it('is not offered in the discontinuation register for an incident (BR-01): it takes cases only', async () => {
    expect(
      await attach({
        register: 'DISCONTINUATION',
        recordKind: StayRecordKind.INCIDENT,
      }),
    ).toBe(false);
  });
});

describe('describeStayRows: the entry and its record have diverged (AC-67, AC-103)', () => {
  const diverges = async (
    over: Partial<StayListItem>,
    records: Stored['records'] = {},
  ) =>
    (await describeOne(over, everything, scope, { records }))
      .divergesFromRecord;
  const linked = { incidentId: 'inc-1' } as Partial<StayListItem>;

  it('is false while the record is in the status of the register', async () => {
    expect(await diverges(linked)).toBe(false);
  });

  it('is true when the incident is no longer suspended', async () => {
    expect(
      await diverges(linked, {
        incidents: { 'inc-1': { status: IncidentStatus.TIEP_NHAN } },
      }),
    ).toBe(true);
  });

  it('is true when the record is deleted, whatever its status', async () => {
    expect(
      await diverges(linked, { incidents: { 'inc-1': { deleted: true } } }),
    ).toBe(true);
  });

  it('is judged by the status of the register the entry belongs to for a case', async () => {
    const suspendedCase = {
      recordKind: StayRecordKind.CASE,
      caseId: 'case-1',
    } as Partial<StayListItem>;
    expect(await diverges(suspendedCase)).toBe(false);
    expect(
      await diverges(suspendedCase, {
        cases: { 'case-1': { status: 'DANG_DIEU_TRA' } },
      }),
    ).toBe(true);
    const discontinued = {
      ...suspendedCase,
      register: StayRegisterKind.DISCONTINUATION,
    };
    expect(
      await diverges(discontinued, {
        cases: { 'case-1': { status: 'DINH_CHI' } },
      }),
    ).toBe(false);
    expect(
      await diverges(discontinued, {
        cases: { 'case-1': { status: 'TAM_DINH_CHI' } },
      }),
    ).toBe(true);
  });

  it('is false for an entry that is not in force, and for one with no record', async () => {
    const gone = { incidents: { 'inc-1': { deleted: true } } };
    expect(
      await diverges({ ...linked, status: StayEntryStatus.RESTORED }, gone),
    ).toBe(false);
    expect(await diverges({})).toBe(false);
  });

  it('asks nothing of the records for a page with nothing in force that is linked', async () => {
    const asked = reader(everything);
    await describeStayRows(
      [row({ status: StayEntryStatus.RESTORED, incidentId: 'inc-1' })],
      StayRegisterKind.SUSPENSION,
      scope,
      asked,
      NOW,
    );
    expect(asked.recordStates).not.toHaveBeenCalled();
  });
});

describe('describeStayRows: "Đóng do đối soát" and "Xoá kèm dữ liệu" are the administrator\'s alone (SPEC 2)', () => {
  const can = async (
    over: Partial<StayListItem>,
    stored: Stored = {},
    held: string[] = everything,
  ) => (await describeOne(over, held, scope, stored)).can;
  const linked = { incidentId: 'inc-1' } as Partial<StayListItem>;

  it('offers "Đóng do đối soát" to the administrator for an entry in force linked to a record', async () => {
    expect((await can(linked, { admin: true })).reconcile).toBe(true);
  });

  it('does not offer it to anyone else, not even a person who edits the register', async () => {
    expect((await can(linked, { admin: false })).reconcile).toBe(false);
  });

  it.each([
    ['an entry linked to no record', { caseId: null }],
    [
      'an entry that has ended',
      { incidentId: 'inc-1', status: StayEntryStatus.RESTORED },
    ],
    ['an archived entry', { incidentId: 'inc-1', archivedAt: new Date() }],
  ] as [string, Partial<StayListItem>][])(
    'does not offer it for %s',
    async (_what, over) => {
      expect((await can(over, { admin: true })).reconcile).toBe(false);
    },
  );

  it('needs the right to edit the register', async () => {
    expect(
      (
        await can(
          linked,
          { admin: true },
          everything.filter((key) => key !== 'edit:SuspensionEntry'),
        )
      ).reconcile,
    ).toBe(false);
  });

  it('offers "Xoá kèm dữ liệu" to the administrator for an entry never linked, in any status', async () => {
    expect((await can({}, { admin: true })).purge).toBe(true);
    expect(
      (await can({ status: StayEntryStatus.EXPIRED }, { admin: true })).purge,
    ).toBe(true);
  });

  it('never for an entry that was linked once (BR-19), nor to a person who is not the administrator', async () => {
    expect((await can({ everLinked: true }, { admin: true })).purge).toBe(
      false,
    );
    expect((await can({}, { admin: false })).purge).toBe(false);
  });

  it('not while another entry points at it (the links are restricted, L11)', async () => {
    expect(
      (
        await can(
          {},
          {
            admin: true,
            links: [{ mergedIntoId: 'e1', previousEntryId: null }],
          },
        )
      ).purge,
    ).toBe(false);
  });
});

describe('describeStayRows: what a person may take back (AC-68, AC-102)', () => {
  const ended = (status: StayEntryStatus, over: Partial<StayListItem> = {}) =>
    ({ status, incidentId: 'inc-1', ...over }) as Partial<StayListItem>;
  const can = async (
    over: Partial<StayListItem>,
    offers: Stored['offers'],
    held: string[] = everything,
    as: DataScope | null = scope,
  ) => (await describeOne(over, held, as, { offers })).can;

  it('offers "Huỷ phục hồi" where the rows say there is a restoration to take back, to who restores and changes the incident', async () => {
    const restored = ended(StayEntryStatus.RESTORED);
    expect((await can(restored, { restore: ['e1'] })).undoRestore).toBe(true);
    expect((await can(restored, {})).undoRestore).toBe(false);
    expect(
      (
        await can(
          restored,
          { restore: ['e1'] },
          everything.filter((k) => k !== 'restore:SuspensionEntry'),
        )
      ).undoRestore,
    ).toBe(false);
    expect(
      (
        await can(
          restored,
          { restore: ['e1'] },
          everything.filter((k) => k !== 'edit:Incident'),
        )
      ).undoRestore,
    ).toBe(false);
  });

  it('keeps "Huỷ phục hồi" from a person who may not change the incident the entry is linked to', async () => {
    const elsewhere = ended(StayEntryStatus.RESTORED);
    const none: DataScope = {
      teamIds: [],
      userIds: [],
      writableTeamIds: [],
      writableUserIds: [],
    };
    const fake = reader(everything, THRESHOLDS, {
      incidents: { 'inc-1': { assignedTeamId: 't9' } },
      offers: { restore: ['e1'] },
    });
    const [described] = await describeStayRows(
      [row(elsewhere)],
      StayRegisterKind.SUSPENSION,
      scope,
      fake,
      NOW,
    );
    expect(described.can.undoRestore).toBe(false);
    expect(
      (await can(elsewhere, { restore: ['e1'] }, everything, none)).undoRestore,
    ).toBe(false);
  });

  it('offers "Huỷ ghi nhận hết thời hiệu" for an incident entry and, with no need of an incident, for an entry linked to none', async () => {
    expect(
      (await can(ended(StayEntryStatus.EXPIRED), { expiry: ['e1'] }))
        .undoExpiry,
    ).toBe(true);
    const unlinked = {
      status: StayEntryStatus.EXPIRED,
      incidentId: null,
    } as Partial<StayListItem>;
    expect(
      (
        await can(
          unlinked,
          { expiry: ['e1'] },
          everything.filter((k) => k !== 'edit:Incident'),
        )
      ).undoExpiry,
    ).toBe(true);
    expect(
      (
        await can(
          ended(StayEntryStatus.EXPIRED),
          { expiry: ['e1'] },
          everything.filter((k) => k !== 'edit:Incident'),
        )
      ).undoExpiry,
    ).toBe(false);
  });

  it('offers "Bỏ gộp" to who edits the register and the kind of record, where the merge can still be taken back', async () => {
    const merged = { status: StayEntryStatus.MERGED } as Partial<StayListItem>;
    expect((await can(merged, { unmerge: ['e1'] })).unmerge).toBe(true);
    expect((await can(merged, {})).unmerge).toBe(false);
    expect(
      (
        await can(
          merged,
          { unmerge: ['e1'] },
          everything.filter((k) => k !== 'edit:SuspensionEntry'),
        )
      ).unmerge,
    ).toBe(false);
    expect(
      (
        await can(
          merged,
          { unmerge: ['e1'] },
          everything.filter((k) => k !== 'edit:Incident'),
        )
      ).unmerge,
    ).toBe(false);
  });

  it('asks nothing of the rows when the person has no right to any of it', async () => {
    const asked = reader(['read:SuspensionEntry']);
    await describeStayRows(
      [row({ status: StayEntryStatus.RESTORED })],
      StayRegisterKind.SUSPENSION,
      scope,
      asked,
      NOW,
    );
    expect(asked.undoOffers).not.toHaveBeenCalled();
    expect(NO_UNDO_OFFERS.restore.size).toBe(0);
  });
});

// An entry with no record is restored from the box of its own screen (BR-17): the row says why the box is not there.
describe('describeStayRows: why an entry with no record offers no restoration (AC-91)', () => {
  const restorers = ['restore:SuspensionEntry', 'restore:DiscontinuationEntry'];
  const noRecord = (over: Partial<StayListItem> = {}, held = restorers) =>
    describeOne({ caseId: null, ...over }, held);

  it.each([StayRegisterKind.SUSPENSION, StayRegisterKind.DISCONTINUATION])(
    'says that the limitation has run out, in the register %s',
    async (register) => {
      const described = await noRecord({
        register,
        limitationEndsOn: day('2026-12-10'),
      });
      expect(described.restoreBlock).toEqual({ reason: 'LIMITATION_EXPIRED' });
      expect(described.can.restore).toBe(false);
    },
  );

  it('says that the decision is dated after today', async () => {
    expect(
      (
        await noRecord({
          decisionDate: day('2026-12-12'),
        } as Partial<StayListItem>)
      ).restoreBlock,
    ).toEqual({ reason: 'DECISION_DATE_IN_FUTURE' });
  });

  it.each<[string, Partial<StayListItem>, string[]]>([
    ['an entry still within its limitation', {}, restorers],
    [
      'a person who may not restore',
      { limitationEndsOn: day('2026-12-10') },
      ['edit:SuspensionEntry'],
    ],
    [
      'an entry that has ended',
      {
        limitationEndsOn: day('2026-12-10'),
        status: StayEntryStatus.EXPIRED,
      },
      restorers,
    ],
  ])('says nothing for %s', async (_, over, held) => {
    const described = await noRecord(over, held);
    expect(described.restoreBlock).toBeNull();
    // The list itself offers no "Phục hồi" for an entry with no record.
    expect(described.can.restore).toBe(false);
  });
});

// The entries of a chain "tạm đình chỉ → đình chỉ" name each other: they are deleted together or not at all (AC-72).
describe('describeStayRows: "Xoá kèm dữ liệu" of an entry of a chain', () => {
  const partner = (over: Partial<StayChainEntry> = {}): StayChainEntry => ({
    id: 'e2',
    code: 'DC-1',
    register: StayRegisterKind.DISCONTINUATION,
    status: StayEntryStatus.ACTIVE,
    source: StaySource.EXCEL,
    previousEntryId: 'e1',
    everLinked: false,
    incidentId: null,
    caseId: null,
    assignedTeamId: 't1',
    custodyOfficerId: null,
    updatedAt: NOW,
    ...over,
  });
  const admins = [...everything, 'delete:DiscontinuationEntry'];
  const purge = async (
    over: Partial<StayListItem>,
    stored: Stored,
    held = admins,
  ) =>
    (await describeOne(over, held, scope, { admin: true, ...stored })).can
      .purge;
  const moved = { status: StayEntryStatus.MOVED_TO_DISCONTINUATION };

  it('is offered on the entry that is continued', async () => {
    expect(await purge(moved, { chain: [partner()] })).toBe(true);
  });

  it('is offered on the entry that continues', async () => {
    const previous = partner({
      id: 'e0',
      register: StayRegisterKind.SUSPENSION,
      previousEntryId: null,
    });
    expect(await purge({ previousEntryId: 'e0' }, { chain: [previous] })).toBe(
      true,
    );
  });

  it.each<[string, Stored, string[]]>([
    [
      'the other entry was linked to a record',
      { chain: [partner({ everLinked: true })] },
      admins,
    ],
    [
      'the other entry is linked to a record now',
      { chain: [partner({ caseId: 'c1' })] },
      admins,
    ],
    [
      'the other entry is out of the reach of the person',
      { chain: [partner({ assignedTeamId: 't9' })] },
      admins,
    ],
    [
      'the person may not delete in the register of the other entry',
      { chain: [partner()] },
      everything,
    ],
    [
      'something was merged into the other entry',
      {
        chain: [partner()],
        links: [{ mergedIntoId: 'e2', previousEntryId: null }],
      },
      admins,
    ],
  ])('is not offered when %s', async (_, stored, held) => {
    expect(await purge(moved, stored, held)).toBe(false);
  });
});
