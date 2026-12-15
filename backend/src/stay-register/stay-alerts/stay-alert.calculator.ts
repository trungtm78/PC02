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
 * - "Đã hết thời hiệu" unchanged and not recorded (`expiryConfirmed`) is told again (AC-50, L9.3): while the generation
 *   has no sent mark at all (nobody could be told yet: no officer, no leader, nobody passing the read check) the bell of
 *   the generation (repeat 0) stays due on every pass; once marked, the next repeat is due `reminderRepeatDays` days
 *   after the last one sent, numbered one above it (weeks missed give one item, not one per week).
 * An entry with no end date or marked "Không áp dụng" has the level NONE (AC-48); an ended entry and every entry of the
 * discontinuation register are not looked at (AC-97). An entry made ACTIVE again (an undone restoration) is compared
 * with the level it had told before it ended: the same level tells nothing again, another level is a new generation.
 *
 * The level shown on the screens is not stored: the list computes it at query time. The generation and the level told are
 * the only state of the bells, besides the sent marks (`StayAlertSent`) the sender writes. A second pass on the same day
 * gives no item for a level already told: the generation holds it, and a repeat is due only once its days have passed.
 *
 * HANDOFF to the sender (Task 81, K-09). This pass writes no notification and no mark. The sender:
 * - runs this pass and writes the notifications and the marks in ONE transaction, so that a failure takes back the
 *   generation too and nothing to tell is lost;
 * - turns the items into notices with `stayAlertNotices` (`stay-alert.recipients.ts`) in that same transaction: the
 *   recipients are checked against the read policy at that moment, and more than 5 entries for one recipient become
 *   one summary notice;
 * - does NOT run this pass at all unless `stayAlertsAddressable` is true (permissions by team ENFORCED): this pass
 *   consumes the levels it reports, and while nothing is enforced nobody may be told, so they would be lost. When the
 *   configuration is unavailable that call throws (and `stayAlertNotices` throws too): let it take the transaction back;
 * - gives the transaction a timeout far above Prisma's 5 s default: the recipients cost a few queries per person (the
 *   read policy reloads the person and builds the case policy: about 6–7 queries) on top of the pass itself;
 * - writes each mark `(entryId, levelGeneration, recipientId, repeatSequence)` with ON CONFLICT DO NOTHING and tells
 *   only the recipients whose mark was new: the repeat-0 item of an unmarked generation comes back on every pass;
 * - writes the marks also for the entries it folds into a summary notification (L9.4), one per entry and recipient,
 *   or those entries would be due again on the next pass.
 */

/** Something to tell: an entry reached `level` (generation `levelGeneration`), or `level` EXPIRED is due again. */
export interface StayAlertItem {
  entryId: string;
  levelGeneration: number;
  level: StayAlertLevel;
  /** 0 for the bell of a level; 1, 2, … for the repeats of "Đã hết thời hiệu". */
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

/** Rows per bulk UPDATE: one round trip per chunk, whatever the number of entries whose level changed. */
export const LEVEL_UPDATE_CHUNK = 1000;

const CANDIDATE_SELECT = {
  id: true,
  limitationEndsOn: true,
  limitationMode: true,
  alertGeneration: true,
  alertedLevel: true,
  expiryConfirmed: true,
} as const;

interface Candidate {
  id: string;
  limitationEndsOn: Date | null;
  limitationMode: StayLimitationMode;
  alertGeneration: number;
  alertedLevel: StayAlertLevel;
  expiryConfirmed: boolean;
}

interface LevelChange {
  entry: Candidate;
  level: StayAlertLevel;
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

function readCandidates(
  db: StayAlertDb,
  entryIds: readonly string[] | undefined,
): Promise<Candidate[]> {
  return db.stayEntry.findMany({
    where: {
      register: StayRegisterKind.SUSPENSION,
      status: StayEntryStatus.ACTIVE,
      ...(entryIds && { id: { in: [...entryIds] } }),
    },
    select: CANDIDATE_SELECT,
    orderBy: { id: 'asc' },
  });
}

/**
 * Raises the generation of the changed entries and stores their new level, in bulk; an entry whose generation is no
 * longer the one read (another pass got there first) is left alone. Returns the ids updated. Raw SQL on purpose:
 * `updatedAt` is the stamp a person edits against (BR-20), and a bell must not make their save fail as if somebody had
 * changed the entry.
 */
async function raiseGenerations(
  db: StayAlertDb,
  changes: readonly LevelChange[],
): Promise<Set<string>> {
  const updated = new Set<string>();
  for (let start = 0; start < changes.length; start += LEVEL_UPDATE_CHUNK) {
    const chunk = changes.slice(start, start + LEVEL_UPDATE_CHUNK);
    const rows = await db.$queryRaw<{ id: string }[]>`
      UPDATE "stay_entries" AS e
         SET "alertGeneration" = e."alertGeneration" + 1,
             "alertedLevel" = v.level::"StayAlertLevel"
        FROM unnest(
               ${chunk.map((change) => change.entry.id)}::text[],
               ${chunk.map((change) => change.entry.alertGeneration)}::int[],
               ${chunk.map((change) => change.level)}::text[]
             ) AS v(id, generation, level)
       WHERE e."id" = v.id
         AND e."alertGeneration" = v.generation
      RETURNING e."id"`;
    for (const row of rows) updated.add(row.id);
  }
  return updated;
}

/**
 * The repeats of "Đã hết thời hiệu" due today, for entries whose level did not change (see the rules above). The last
 * repeat sent is the highest number marked for the generation, on the day of its latest mark.
 */
async function dueRepeats(
  db: StayAlertDb,
  expired: readonly Candidate[],
  today: Date,
  repeatDays: number,
): Promise<StayAlertItem[]> {
  if (expired.length === 0) return [];
  const marks = await db.stayAlertSent.groupBy({
    by: ['entryId', 'levelGeneration', 'repeatSequence'],
    where: { entryId: { in: expired.map((entry) => entry.id) } },
    _max: { sentAt: true },
  });
  const lastSent = new Map<string, { repeatSequence: number; sentAt: Date }>();
  for (const mark of marks) {
    const key = `${mark.entryId}:${mark.levelGeneration}`;
    const known = lastSent.get(key);
    if (!known || mark.repeatSequence > known.repeatSequence) {
      lastSent.set(key, {
        repeatSequence: mark.repeatSequence,
        sentAt: mark._max.sentAt!,
      });
    }
  }
  const items: StayAlertItem[] = [];
  for (const entry of expired) {
    const last = lastSent.get(`${entry.id}:${entry.alertGeneration}`);
    const item = (repeatSequence: number) => ({
      entryId: entry.id,
      levelGeneration: entry.alertGeneration,
      level: StayAlertLevel.EXPIRED,
      repeatSequence,
    });
    if (!last) {
      items.push(item(0));
      continue;
    }
    const days = Math.round(
      (today.getTime() - todayInVietnam(last.sentAt).getTime()) / MS_PER_DAY,
    );
    if (days >= repeatDays) items.push(item(last.repeatSequence + 1));
  }
  return items;
}

function assertSettings(settings: StaySettings): void {
  const days = settings.reminderRepeatDays;
  if (!Number.isInteger(days) || days < 1) {
    throw new RangeError(
      `reminderRepeatDays must be a positive integer, got ${String(days)}`,
    );
  }
}

export async function calculateStayAlerts(
  db: StayAlertDb,
  now: Date,
  options: StayAlertPassOptions = {},
): Promise<StayAlertPass> {
  const today = todayInVietnam(now);
  const settings = options.settings ?? (await readStaySettings(db));
  assertSettings(settings);

  const items: StayAlertItem[] = [];
  const stillExpired: Candidate[] = [];
  let levelChanges = 0;

  /** Sorts the entries; returns those whose level change lost to another pass. */
  const settle = async (entries: readonly Candidate[]) => {
    const changes: LevelChange[] = [];
    for (const entry of entries) {
      const level = levelToday(entry, today, settings);
      if (level !== entry.alertedLevel) {
        changes.push({ entry, level });
      } else if (level === StayAlertLevel.EXPIRED && !entry.expiryConfirmed) {
        stillExpired.push(entry);
      }
    }
    const updated = await raiseGenerations(db, changes);
    for (const { entry, level } of changes) {
      if (!updated.has(entry.id)) continue;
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
    return changes
      .filter((change) => !updated.has(change.entry.id))
      .map((change) => change.entry.id);
  };

  const lost = await settle(await readCandidates(db, options.entryIds));
  // Another pass changed these entries between our read and our update: read them again and decide once more. A row
  // that loses twice is left to the next pass.
  if (lost.length > 0) await settle(await readCandidates(db, lost));

  items.push(
    ...(await dueRepeats(db, stillExpired, today, settings.reminderRepeatDays)),
  );
  return { today, items, levelChanges };
}
