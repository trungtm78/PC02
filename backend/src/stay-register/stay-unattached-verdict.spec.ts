import {
  StayEntryStatus,
  StayRecordKind,
  StayRegisterKind,
} from '@prisma/client';
import type { DataScope } from '../auth/services/unit-scope.service';
import type { StayRowReader } from './stay-list-rows';
import {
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
  ...over,
});

const reader = (held: string[]) =>
  ({
    holds: jest.fn((subject: string, action: string) =>
      Promise.resolve(held.includes(`${action}:${subject}`)),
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
});
