import {
  Prisma,
  StayAlertLevel,
  StayEntryStatus,
  StayLimitationMode,
  StayRegisterKind,
} from '@prisma/client';
import { alertLevelOf, todayInVietnam } from '../alert-level';
import { readStaySettings, type StaySettings } from '../stay-settings';

/**
 * One pass of the bell calculator of the suspension register (SPEC L9, BR-10, BR-11, K-09).
 *
 * For every ACTIVE entry of the suspension register, the level of today (the Vietnamese day of `now`) is compared with
 * the level last told (`alertedLevel`):
 * - a different level raises the level generation (`alertGeneration`) and becomes the level told;
 * - a heavier one is an item to tell, numbered by its generation; a lighter one is not told (AC-95, E-11);
 * - "Đã hết thời hiệu" unchanged is told again every `reminderRepeatDays` days, counted from the first bell of its
 *   generation, until the expiry is recorded (`expiryConfirmed`): the item carries the number of the repeat.
 * An entry with no end date or marked "Không áp dụng" has the level NONE (AC-48); an ended entry and every entry of the
 * discontinuation register are not looked at (AC-97).
 *
 * The level shown on the screens is not stored: the list computes it at query time. The generation and the level told are
 * the only state of the bells, besides the sent marks (`StayAlertSent`) the sender writes. This pass writes no
 * notification and no mark: the sender (K-09) runs it in the transaction where it writes both, so that a failure takes
 * back the generation too and nothing told is lost. A second pass on the same day gives no item: the generation already
 * holds the level, and a repeat is given only while its number is above the numbers marked.
 */

/** Something to tell: an entry reached `level` (generation `levelGeneration`), or `level` EXPIRED is due again. */
export interface StayAlertItem {
  entryId: string;
  levelGeneration: number;
  level: StayAlertLevel;
  /** 0 for the bell of a new level; 1, 2, … for the repeats of "Đã hết thời hiệu". */
  repeatSequence: number;
}

export interface StayAlertPass {
  /** The Vietnamese day the levels were computed for (midnight UTC). */
  today: Date;
  items: StayAlertItem[];
  /** How many entries changed level (lighter ones included), each raising its generation. */
  levelChanges: number;
}

export interface StayAlertPassOptions {
  /** Only these entries (the pass after a command that changed their limitation); left out, the whole register. */
  entryIds?: readonly string[];
  /** The settings to compute with; left out, the stored ones (`readStaySettings`). */
  settings?: StaySettings;
}

/** A Prisma client or a transaction of one. */
export type StayAlertDb = Prisma.TransactionClient;

/** Lightest to heaviest. */
const SEVERITY: Readonly<Record<StayAlertLevel, number>> = {
  NONE: 0,
  GREEN: 1,
  YELLOW: 2,
  RED: 3,
  EXPIRED: 4,
};

const MS_PER_DAY = 86_400_000;

interface Candidate {
  id: string;
  limitationEndsOn: Date | null;
  limitationMode: StayLimitationMode;
  alertGeneration: number;
  alertedLevel: StayAlertLevel;
  expiryConfirmed: boolean;
}

function levelToday(
  entry: Candidate,
  today: Date,
  settings: StaySettings,
): StayAlertLevel {
  if (
    entry.limitationMode === StayLimitationMode.NOT_APPLICABLE ||
    !entry.limitationEndsOn
  ) {
    return StayAlertLevel.NONE;
  }
  return alertLevelOf(entry.limitationEndsOn, today, settings.alertThresholds)
    .level;
}

/**
 * Raises the generation of one entry and stores the new level, unless another pass did first (the generation read is
 * compared). Raw SQL on purpose: `updatedAt` is the stamp a person edits against (BR-20), and a bell must not make their
 * save fail as if somebody had changed the entry.
 */
async function raiseGeneration(
  db: StayAlertDb,
  entry: Candidate,
  level: StayAlertLevel,
): Promise<boolean> {
  const updated = await db.$executeRaw`
    UPDATE "stay_entries"
       SET "alertGeneration" = "alertGeneration" + 1,
           "alertedLevel" = ${level}::"StayAlertLevel"
     WHERE "id" = ${entry.id}
       AND "alertGeneration" = ${entry.alertGeneration}`;
  return updated === 1;
}

/**
 * The repeats of "Đã hết thời hiệu" due today, for entries whose level did not change. The count starts at the first
 * bell of the current generation: a generation nobody was told (no mark) has nothing to repeat.
 */
async function dueRepeats(
  db: StayAlertDb,
  expired: readonly Candidate[],
  today: Date,
  repeatDays: number,
): Promise<StayAlertItem[]> {
  if (expired.length === 0) return [];
  const marks = await db.stayAlertSent.groupBy({
    by: ['entryId', 'levelGeneration'],
    where: { entryId: { in: expired.map((entry) => entry.id) } },
    _min: { sentAt: true },
    _max: { repeatSequence: true },
  });
  const items: StayAlertItem[] = [];
  for (const entry of expired) {
    const mark = marks.find(
      (row) =>
        row.entryId === entry.id &&
        row.levelGeneration === entry.alertGeneration,
    );
    const firstBell = mark?._min.sentAt;
    if (!firstBell) continue;
    const days = Math.round(
      (today.getTime() - todayInVietnam(firstBell).getTime()) / MS_PER_DAY,
    );
    const repeatSequence = Math.floor(days / repeatDays);
    if (repeatSequence > (mark._max.repeatSequence ?? 0)) {
      items.push({
        entryId: entry.id,
        levelGeneration: entry.alertGeneration,
        level: StayAlertLevel.EXPIRED,
        repeatSequence,
      });
    }
  }
  return items;
}

export async function calculateStayAlerts(
  db: StayAlertDb,
  now: Date,
  options: StayAlertPassOptions = {},
): Promise<StayAlertPass> {
  const today = todayInVietnam(now);
  const settings = options.settings ?? (await readStaySettings(db));
  const candidates: Candidate[] = await db.stayEntry.findMany({
    where: {
      register: StayRegisterKind.SUSPENSION,
      status: StayEntryStatus.ACTIVE,
      ...(options.entryIds && { id: { in: [...options.entryIds] } }),
    },
    select: {
      id: true,
      limitationEndsOn: true,
      limitationMode: true,
      alertGeneration: true,
      alertedLevel: true,
      expiryConfirmed: true,
    },
    orderBy: { id: 'asc' },
  });

  const items: StayAlertItem[] = [];
  const stillExpired: Candidate[] = [];
  let levelChanges = 0;
  for (const entry of candidates) {
    const level = levelToday(entry, today, settings);
    if (level === entry.alertedLevel) {
      if (level === StayAlertLevel.EXPIRED && !entry.expiryConfirmed) {
        stillExpired.push(entry);
      }
      continue;
    }
    if (!(await raiseGeneration(db, entry, level))) continue;
    levelChanges += 1;
    if (SEVERITY[level] > SEVERITY[entry.alertedLevel]) {
      items.push({
        entryId: entry.id,
        levelGeneration: entry.alertGeneration + 1,
        level,
        repeatSequence: 0,
      });
    }
  }
  items.push(
    ...(await dueRepeats(db, stillExpired, today, settings.reminderRepeatDays)),
  );
  return { today, items, levelChanges };
}
