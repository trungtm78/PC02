import {
  StayAlertLevel,
  StayEntryStatus,
  StayLimitationMode,
  StayRecordKind,
  StayRegisterKind,
  StaySource,
} from '@prisma/client';
import type { DataScope } from '../auth/services/unit-scope.service';
import type { StayListItem } from './stay-entry-query.service';
import { describeStayRows } from './stay-list-rows';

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
    archivedAt: null,
    assignedTeamId: 't1',
    custodyOfficerId: null,
    limitationEndsOn: day('2027-02-14'),
    limitationMode: StayLimitationMode.BY_OCCURRENCE,
    ...over,
  } as StayListItem;
}

const everything = [
  'edit:SuspensionEntry',
  'delete:SuspensionEntry',
  'restore:SuspensionEntry',
  'edit:Incident',
];

function reader(held: string[] = everything, thresholds = THRESHOLDS) {
  return {
    holds: jest.fn((subject: string, action: string) =>
      Promise.resolve(held.includes(`${action}:${subject}`)),
    ),
    alertThresholds: jest.fn(() => Promise.resolve(thresholds)),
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
  register: StayRegisterKind = over.register ?? StayRegisterKind.SUSPENSION,
) => {
  const [described] = await describeStayRows(
    [row(over)],
    register,
    as,
    reader(held),
    NOW,
  );
  return described;
};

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
    expect(asked.alertThresholds).toHaveBeenCalledTimes(1);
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
    expect(asked.alertThresholds).not.toHaveBeenCalled();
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
    expect(asked.alertThresholds).not.toHaveBeenCalled();
  });
});

describe('describeStayRows: what the person may do with a row', () => {
  const linked = { incidentId: 'i1', everLinked: true };

  it('offers edit and delete of an entry typed by hand, within reach', async () => {
    expect((await describeOne()).can).toEqual({
      edit: true,
      delete: true,
      restore: false,
    });
  });

  it('offers restore of an incident entry in force that is linked', async () => {
    expect((await describeOne(linked)).can).toEqual({
      edit: true,
      delete: false,
      restore: true,
    });
  });

  it('offers nothing out of reach', async () => {
    expect(
      (await describeOne({ ...linked, assignedTeamId: 't9' })).can,
    ).toEqual({ edit: false, delete: false, restore: false });
  });

  it('offers an administrator the same rules without a reach', async () => {
    expect(
      (await describeOne({ assignedTeamId: 't9' }, everything, null)).can,
    ).toMatchObject({ edit: true, delete: true });
  });

  it('offers nothing the person holds no permission for', async () => {
    expect((await describeOne(linked, [])).can).toEqual({
      edit: false,
      delete: false,
      restore: false,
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
