import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import {
  NotificationType,
  type Prisma,
  StayAlertLevel,
  StayEntryStatus,
  StayRecordKind,
  StayRegisterKind,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { NotificationSseService } from '../../notifications/notification-sse.service';
import { nextWorkHoursTime } from '../../notifications/work-hours.util';
import { PrismaService } from '../../prisma/prisma.service';
import { STAY_SETTINGS_SAVED_EVENT } from '../stay-settings';
import {
  calculateStayAlerts,
  type StayAlertDb,
  type StayAlertItem,
} from './stay-alert.calculator';
import {
  composeStayAlertNotices,
  stayAlertRecipients,
  stayAlertsAddressable,
  type StayAlertNotice,
} from './stay-alert.recipients';

/**
 * The sender of the bells of the suspension register (SPEC L9, K-09, BR-11; AC-49, AC-50, AC-87).
 *
 * ONE transaction does everything that is written: the pass of the calculator (it raises the level generations), the
 * sent marks and the notifications. A failure takes all three back, so a bell is never lost with its generation
 * already raised, and never half told. Only after the commit are the open screens of the recipients told to look
 * again (SSE): nothing leaves the transaction before it is certain.
 *
 * There is no outbox table and no sender of its own: a notification is a row of `notifications` like the others, and
 * the push queue of the notification centre takes it from there.
 *
 * - A mark `(entry, level generation, recipient, repeat sequence)` is written with `ON CONFLICT DO NOTHING` and
 *   RETURNING; the recipient is told only for a mark that was new. Two runs at once (the 07:00 one and the one after a
 *   command) cannot tell a person twice: the second waits for the first on the unique key and writes nothing.
 * - The notices are composed from the marks written, not from the items of the pass: a recipient who was already told
 *   of some of them counts only the new ones towards the summary (L9.4).
 * - The preferences of the recipient are NOT read: this bell is a legal deadline, not a courtesy (G-35; Task 115). The
 *   case policy of the notification centre is not consulted either: the recipients were checked by the register's own
 *   read policy, and by the field policy of the case, at this very moment (`stayAlertRecipients`).
 * - The run does nothing at all unless permissions by team are ENFORCED (`stayAlertsAddressable`): the pass consumes
 *   the levels it reports, and with nobody addressable they would be lost. Unavailable configuration throws.
 */

/** Far above Prisma's 5 s default: the recipients cost a few queries per person on top of the pass itself. */
const TRANSACTION = { timeout: 300_000, maxWait: 30_000 } as const;

/** Rows per bulk INSERT of marks. */
export const MARK_INSERT_CHUNK = 5000;

/** The addresses the notices open (WIRE FORMAT: the notices are stored with them). */
export const STAY_ALERT_PATHS = {
  entry: (entryId: string) => `/so-tam-dinh-chi/${encodeURIComponent(entryId)}`,
  /**
   * The register filtered to the entries the run of a summary told its reader of (AC-104): the key of the filter is
   * `stdc_dot_canh_bao` (list page), its value the instant of the run. The list opens on its tab "Vụ việc" unless
   * `stdc_loai` says otherwise: a summary of cases alone names the tab "Vụ án", which has its entries.
   */
  digest: (runAt: Date, casesOnly = false) =>
    `/so-tam-dinh-chi?${casesOnly ? `stdc_loai=${StayRecordKind.CASE}&` : ''}stdc_dot_canh_bao=${encodeURIComponent(runAt.toISOString())}`,
} as const;

/** The entries that one of the runs `runs` told `recipientId` of: what the link of a summary opens. */
export function alertRunWhere(
  recipientId: string,
  runs: readonly string[],
): Prisma.StayEntryWhereInput {
  return {
    alertsSent: {
      some: { recipientId, sentAt: { in: runs.map((run) => new Date(run)) } },
    },
  };
}

/** Heaviest last, so that the filter of a summary lists the levels in the order of the colours. */
const LEVEL_ORDER: readonly StayAlertLevel[] = [
  StayAlertLevel.GREEN,
  StayAlertLevel.YELLOW,
  StayAlertLevel.RED,
  StayAlertLevel.EXPIRED,
];

/**
 * The words of the level in the title and message the server writes into the notice, as every other type of bell does
 * (the web renders `title` and `message` as stored; only the label of the TYPE comes from its locale file).
 */
const LEVEL_WORDS: Readonly<Record<StayAlertLevel, string>> = {
  NONE: 'chưa đến mức cảnh báo',
  GREEN: 'Xanh',
  YELLOW: 'Vàng',
  RED: 'Đỏ',
  EXPIRED: 'Đã hết thời hiệu',
};

export interface StayAlertRun {
  /** The bells were not addressable (permissions by team not enforced): nothing was calculated, nothing written. */
  skipped: boolean;
  /** Entries that changed level in this run, lighter ones included. */
  levelChanges: number;
  /** Items the pass found to tell. */
  items: number;
  /** Marks written, one per entry and recipient newly told. */
  marks: number;
  /** Notifications written (a summary counts once). */
  notifications: number;
}

interface WrittenNotice {
  recipientId: string;
}

interface Written {
  run: StayAlertRun;
  recipients: string[];
}

const SKIPPED: StayAlertRun = {
  skipped: true,
  levelChanges: 0,
  items: 0,
  marks: 0,
  notifications: 0,
};

@Injectable()
export class StayAlertDispatchService {
  private readonly logger = new Logger(StayAlertDispatchService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sse: NotificationSseService,
  ) {}

  /**
   * One run for the Vietnamese day of `now`: the whole register, or only `entryIds` (the run after a command that moved
   * the limitation of an entry). Throws when the permission configuration is unavailable, taking nothing with it: the
   * check is made before anything is written.
   */
  async run(
    now: Date = new Date(),
    options: { entryIds?: readonly string[] } = {},
  ): Promise<StayAlertRun> {
    if (!stayAlertsAddressable(StayRegisterKind.SUSPENSION)) return SKIPPED;
    const written = await this.prisma.$transaction(
      (tx) => this.runIn(tx, now, options.entryIds),
      TRANSACTION,
    );
    // Only now, with the transaction committed: the screens that are open look again and find the notices.
    for (const recipientId of written.recipients)
      this.sse.notifyUser(recipientId);
    return written.run;
  }

  /**
   * The run right after a command moved the limitation of `entryIds` (left out: of any entry, as a change of the
   * settings does). EVERY command that opens an entry or moves a date calls this or `runAfterRecordCommand` once it has
   * committed (L9.1); one run for all of them, so that a bulk makes one summary per person (L9.4). The command is
   * already committed and must not be failed by its bell: a run that fails is logged, and the 07:00 run tells the bell
   * (the generation was taken back with it).
   */
  async runAfterCommand(
    entryIds?: readonly string[],
    now: Date = new Date(),
  ): Promise<void> {
    if (entryIds?.length === 0) return;
    try {
      await this.run(now, { entryIds });
    } catch (error) {
      this.logFailedRun(error);
    }
  }

  /**
   * The run right after a command on a RECORD that may have opened its suspension entry or moved its date: the entries
   * in force of that record; none, no run.
   */
  async runAfterRecordCommand(
    record: { incidentId: string } | { caseId: string },
    now: Date = new Date(),
  ): Promise<void> {
    let entries: { id: string }[];
    try {
      entries = await this.prisma.stayEntry.findMany({
        where: {
          ...record,
          register: StayRegisterKind.SUSPENSION,
          status: StayEntryStatus.ACTIVE,
        },
        select: { id: true },
      });
    } catch (error) {
      this.logFailedRun(error);
      return;
    }
    await this.runAfterCommand(
      entries.map((entry) => entry.id),
      now,
    );
  }

  /** The generic settings route stored the settings of the registers: the whole register is looked at again. */
  @OnEvent(STAY_SETTINGS_SAVED_EVENT)
  async onSettingsSaved(): Promise<void> {
    await this.runAfterCommand();
  }

  private logFailedRun(error: unknown): void {
    this.logger.error('The alert run after a limitation change failed', error);
  }

  private async runIn(
    tx: StayAlertDb,
    now: Date,
    entryIds: readonly string[] | undefined,
  ): Promise<Written> {
    const pass = await calculateStayAlerts(tx, now, { entryIds });
    const run: StayAlertRun = {
      skipped: false,
      levelChanges: pass.levelChanges,
      items: pass.items.length,
      marks: 0,
      notifications: 0,
    };
    if (pass.items.length === 0) return { run, recipients: [] };

    const recipients = await stayAlertRecipients(this.prisma, tx, [
      ...new Set(pass.items.map((item) => item.entryId)),
    ]);
    const told = await markSent(tx, pass.items, recipients, now);
    run.marks = [...told.values()].reduce((sum, who) => sum + who.length, 0);
    const notices = composeStayAlertNotices(pass.items, told);
    const named = await namedEntries(tx, pass.items);
    const written = await writeNotices(tx, notices, named, now);
    run.notifications = written.length;
    return {
      run,
      recipients: [...new Set(written.map(({ recipientId }) => recipientId))],
    };
  }
}

/**
 * Writes the mark of every item for every recipient with `ON CONFLICT DO NOTHING`, and answers, per entry, only the
 * recipients whose mark was NEW. One statement per chunk of rows. The marks of the entries folded into a summary are
 * written too, one per entry and recipient: they would be due again on the next run.
 */
async function markSent(
  tx: StayAlertDb,
  items: readonly StayAlertItem[],
  recipients: ReadonlyMap<string, readonly string[]>,
  now: Date,
): Promise<Map<string, string[]>> {
  const rows = items.flatMap((item) =>
    (recipients.get(item.entryId) ?? []).map((recipientId) => ({
      id: randomUUID(),
      entryId: item.entryId,
      levelGeneration: item.levelGeneration,
      level: item.level,
      recipientId,
      repeatSequence: item.repeatSequence,
    })),
  );
  const told = new Map<string, string[]>();
  const sentAt = now.toISOString();
  for (let start = 0; start < rows.length; start += MARK_INSERT_CHUNK) {
    const chunk = rows.slice(start, start + MARK_INSERT_CHUNK);
    const written = await tx.$queryRaw<
      {
        entryId: string;
        recipientId: string;
        levelGeneration: number;
        repeatSequence: number;
      }[]
    >`
      INSERT INTO "stay_alert_sent"
        ("id", "entryId", "levelGeneration", "level", "recipientId", "repeatSequence", "sentAt")
      SELECT v.id, v."entryId", v.generation, v.level::"StayAlertLevel", v."recipientId", v.sequence, ${sentAt}::timestamp
        FROM unnest(
               ${chunk.map((row) => row.id)}::text[],
               ${chunk.map((row) => row.entryId)}::text[],
               ${chunk.map((row) => row.levelGeneration)}::int[],
               ${chunk.map((row) => row.level)}::text[],
               ${chunk.map((row) => row.recipientId)}::text[],
               ${chunk.map((row) => row.repeatSequence)}::int[]
             ) AS v(id, "entryId", generation, level, "recipientId", sequence)
      ON CONFLICT ("entryId", "levelGeneration", "recipientId", "repeatSequence") DO NOTHING
      RETURNING "entryId", "recipientId", "levelGeneration", "repeatSequence"`;
    for (const row of written) {
      const who = told.get(row.entryId);
      if (who) who.push(row.recipientId);
      else told.set(row.entryId, [row.recipientId]);
    }
  }
  return told;
}

/** What a notice says of an entry: the code that names it and the kind of record that places it on a tab. */
export interface NamedEntry {
  code: string;
  recordKind: StayRecordKind;
}

async function namedEntries(
  tx: StayAlertDb,
  items: readonly StayAlertItem[],
): Promise<Map<string, NamedEntry>> {
  const entries = await tx.stayEntry.findMany({
    where: { id: { in: [...new Set(items.map((item) => item.entryId))] } },
    select: { id: true, code: true, recordKind: true },
  });
  return new Map(entries.map(({ id, ...named }) => [id, named]));
}

/** The words of one notice: its title and its message, and what the web bell reads from the metadata. */
export function wordsOfNotice(
  notice: StayAlertNotice,
  named: ReadonlyMap<string, NamedEntry>,
  /** The instant of the run, which its marks carry (`sentAt`). */
  runAt: Date,
): {
  type: NotificationType;
  title: string;
  message: string;
  link: string;
  metadata: Prisma.InputJsonObject;
} {
  if (notice.kind === 'LEVEL') {
    const { item } = notice;
    const code = named.get(item.entryId)?.code ?? item.entryId;
    const repeated = item.repeatSequence > 0;
    return {
      type: NotificationType.STAY_ALERT_LEVEL,
      title: `Cảnh báo thời hiệu: ${LEVEL_WORDS[item.level]}`,
      message: repeated
        ? `Bản ghi ${code} của Sổ tạm đình chỉ vẫn đã hết thời hiệu, chưa ghi nhận.`
        : `Bản ghi ${code} của Sổ tạm đình chỉ đã chuyển sang mức ${LEVEL_WORDS[item.level]}.`,
      link: STAY_ALERT_PATHS.entry(item.entryId),
      metadata: {
        entryId: item.entryId,
        code,
        level: item.level,
        levelGeneration: item.levelGeneration,
        repeatSequence: item.repeatSequence,
      },
    };
  }
  const entries = new Set(notice.items.map((item) => item.entryId));
  const repeated = new Set(
    notice.items
      .filter((item) => item.repeatSequence > 0)
      .map((item) => item.entryId),
  );
  const changed = entries.size - repeated.size;
  const levels = LEVEL_ORDER.filter((level) =>
    notice.items.some((item) => item.level === level),
  );
  const parts = [
    ...(changed > 0 ? [`${changed} bản ghi đổi mức cảnh báo`] : []),
    ...(repeated.size > 0
      ? [`${repeated.size} bản ghi vẫn đã hết thời hiệu, chưa ghi nhận`]
      : []),
  ];
  return {
    type: NotificationType.STAY_ALERT_DIGEST,
    title: `Cảnh báo thời hiệu: ${entries.size} bản ghi`,
    message: `${parts.join('; ')}.`,
    link: STAY_ALERT_PATHS.digest(
      runAt,
      [...entries].every(
        (entryId) => named.get(entryId)?.recordKind === StayRecordKind.CASE,
      ),
    ),
    metadata: {
      count: entries.size,
      changed,
      repeated: repeated.size,
      levels,
    },
  };
}

async function writeNotices(
  tx: StayAlertDb,
  notices: readonly StayAlertNotice[],
  named: ReadonlyMap<string, NamedEntry>,
  now: Date,
): Promise<WrittenNotice[]> {
  if (notices.length === 0) return [];
  // Held back to the next working hours like the others; the preferences of the person are not read (see above).
  const pushAt = nextWorkHoursTime(now);
  await tx.notification.createMany({
    data: notices.map((notice) => {
      const words = wordsOfNotice(notice, named, now);
      return {
        userId: notice.recipientId,
        type: words.type,
        title: words.title,
        message: words.message,
        link: words.link,
        metadata: words.metadata,
        pushNextRetryAt: pushAt,
        pushMaxRetries: 3,
      };
    }),
  });
  return notices.map(({ recipientId }) => ({ recipientId }));
}
