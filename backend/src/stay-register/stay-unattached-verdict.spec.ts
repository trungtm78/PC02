import {
  StayEntryStatus,
  StayLimitationMode,
  StayRecordKind,
  StayRegisterKind,
} from '@prisma/client';
import type { DataScope } from '../auth/services/unit-scope.service';
import {
  NOTHING,
  RECORD_SUBJECTS,
  type PreciseScope,
  type PreciseScopes,
} from '../common/utils/precise-scope';
import type { StayRowReader } from './stay-list-rows';
import {
  mayWriteRecordOf,
  unattachedVerdict,
  type UnattachedEntryCells,
} from './stay-unattached-verdict';

const entry = (
  over: Partial<UnattachedEntryCells> = {},
): UnattachedEntryCells => ({
  register: StayRegisterKind.SUSPENSION,
  recordKind: StayRecordKind.INCIDENT,
  status: StayEntryStatus.ACTIVE,
  archivedAt: null,
  incidentId: null,
  caseId: null,
  assignedTeamId: 't1',
  custodyOfficerId: null,
  limitationMode: StayLimitationMode.BY_OCCURRENCE,
  limitationEndsOn: new Date('2027-02-14T00:00:00.000Z'),
  severity: null,
  occurredOn: null,
  receivedOn: null,
  decisionDate: null,
  ...over,
});

/** 11/12/2026 09:00 in Vietnam. */
const NOW = new Date('2026-12-11T02:00:00.000Z');

const reader = (held: string[]) =>
  ({
    holds: jest.fn((subject: string, action: string) =>
      Promise.resolve(held.includes(`${action}:${subject}`)),
    ),
    settings: jest.fn(() =>
      Promise.resolve({
        limitationYears: {
          IT_NGHIEM_TRONG: 5,
          NGHIEM_TRONG: 10,
          RAT_NGHIEM_TRONG: 15,
          DAC_BIET_NGHIEM_TRONG: 20,
        },
      }),
    ),
  }) as unknown as StayRowReader;

describe('unattachedVerdict: what the restore box of an entry with no record offers (BR-17)', () => {
  it('offers the box and the creation to a person who restores the register and writes the kind of record', async () => {
    expect(
      await unattachedVerdict(
        entry(),
        null,
        reader(['restore:SuspensionEntry', 'write:Incident']),
      ),
    ).toEqual({ canRestoreUnattached: true, canCreateRecord: true });
  });

  it('offers the box without the creation to a person who may not create the kind of record', async () => {
    expect(
      await unattachedVerdict(
        entry(),
        null,
        reader(['restore:SuspensionEntry']),
      ),
    ).toEqual({ canRestoreUnattached: true, canCreateRecord: false });
  });

  it('asks the right of the kind of the entry: a case entry needs write of Case, not of Incident', async () => {
    const held = ['restore:DiscontinuationEntry', 'write:Incident'];
    expect(
      await unattachedVerdict(
        entry({
          register: StayRegisterKind.DISCONTINUATION,
          recordKind: StayRecordKind.CASE,
        }),
        null,
        reader(held),
      ),
    ).toEqual({ canRestoreUnattached: true, canCreateRecord: false });
  });

  it('offers nothing without restore of the register', async () => {
    expect(
      await unattachedVerdict(entry(), null, reader(['write:Incident'])),
    ).toEqual({ canRestoreUnattached: false, canCreateRecord: false });
  });

  it.each([
    ['an entry that has a record', { incidentId: 'i1' }],
    ['an entry linked to a case', { caseId: 'c1' }],
    ['an entry that is restored', { status: StayEntryStatus.RESTORED }],
    ['an archived entry', { archivedAt: new Date('2026-01-01') }],
  ])('offers nothing for %s', async (_, over) => {
    expect(
      await unattachedVerdict(
        entry(over),
        null,
        reader(['restore:SuspensionEntry', 'write:Incident']),
      ),
    ).toEqual({ canRestoreUnattached: false, canCreateRecord: false });
  });

  // What the restore door refuses whatever record is made or attached (BR-32, AC-91): the box is not offered.
  it.each<[string, Partial<UnattachedEntryCells>]>([
    [
      'an entry whose limitation has run out',
      { limitationEndsOn: new Date('2026-12-10T00:00:00.000Z') },
    ],
    [
      'an entry holding no date whose date by the rule has run out',
      {
        limitationEndsOn: null,
        severity: 'IT_NGHIEM_TRONG',
        occurredOn: new Date('2000-01-01T00:00:00.000Z'),
      },
    ],
    [
      'an entry whose decision is dated after today',
      { decisionDate: new Date('2026-12-12T00:00:00.000Z') },
    ],
  ])('offers nothing for %s', async (_, over) => {
    expect(
      await unattachedVerdict(
        entry(over),
        null,
        reader(['restore:SuspensionEntry', 'write:Incident']),
        NOW,
      ),
    ).toEqual({ canRestoreUnattached: false, canCreateRecord: false });
  });

  it('offers the box for an entry to which no limitation applies, whatever date it once held', async () => {
    expect(
      await unattachedVerdict(
        entry({
          limitationMode: StayLimitationMode.NOT_APPLICABLE,
          limitationEndsOn: new Date('2020-01-01T00:00:00.000Z'),
        }),
        null,
        reader(['restore:SuspensionEntry', 'write:Incident']),
        NOW,
      ),
    ).toEqual({ canRestoreUnattached: true, canCreateRecord: true });
  });

  it('offers nothing outside the reach of the person', async () => {
    const scope = {
      type: 'TEAM',
      teamIds: ['t9'],
      userId: 'u1',
    } as unknown as DataScope;
    expect(
      await unattachedVerdict(
        entry({ assignedTeamId: 't1' }),
        scope,
        reader(['restore:SuspensionEntry', 'write:Incident']),
      ),
    ).toEqual({ canRestoreUnattached: false, canCreateRecord: false });
  });

  describe('the creation is offered only where the save accepts it (M-5)', () => {
    // Enforced permissions: restores every entry of the register, but may change no incident (the creation writes one).
    const restoresOnly = (write: PreciseScope): DataScope => {
      const subjects = Object.fromEntries(
        RECORD_SUBJECTS.map((s) => [s, { read: NOTHING, write: NOTHING }]),
      ) as PreciseScopes['subjects'];
      subjects.SuspensionEntry = {
        read: { ...NOTHING, all: true },
        write: NOTHING,
        actions: { restore: { ...NOTHING, all: true } },
      };
      subjects.Incident = { read: { ...NOTHING, all: true }, write };
      return {
        teamIds: [],
        userIds: [],
        writableTeamIds: [],
        writableUserIds: [],
        precise: { userId: 'u1', subjects },
      } as DataScope;
    };
    const held = ['restore:SuspensionEntry', 'write:Incident'];

    it('a person who holds write of the kind but reaches no such record is offered the box, not the creation', async () => {
      expect(
        await unattachedVerdict(entry(), restoresOnly(NOTHING), reader(held)),
      ).toEqual({ canRestoreUnattached: true, canCreateRecord: false });
    });

    it('the same person with a write reach over the entry is offered both', async () => {
      expect(
        await unattachedVerdict(
          entry(),
          restoresOnly({ ...NOTHING, all: true }),
          reader(held),
        ),
      ).toEqual({ canRestoreUnattached: true, canCreateRecord: true });
    });

    it('the predicate the save uses is the one the verdict uses', () => {
      expect(mayWriteRecordOf(entry(), restoresOnly(NOTHING))).toBe(false);
      expect(
        mayWriteRecordOf(entry(), restoresOnly({ ...NOTHING, all: true })),
      ).toBe(true);
      expect(mayWriteRecordOf(entry(), null)).toBe(true);
    });
  });
});
