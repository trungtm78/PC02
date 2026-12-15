import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import {
  NotificationType,
  type StayEntry,
  type StayEntryStatus,
  type StayRegisterKind,
} from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import type { DataScope } from '../auth/services/unit-scope.service';
import { CaseGovernanceService } from '../cases/governance/case-governance.service';
import { ROLE_NAMES } from '../common/constants/role.constants';
import { PrismaService } from '../prisma/prisma.service';
import {
  bulkForbidden,
  bulkRefusalOf,
  type BulkRefusal,
} from './stay-bulk-refusal';
import {
  chainPartners,
  chainReader,
  continuationsFirst,
  withLinkFlag,
} from './stay-entry-chain';
import {
  assertNothingMergedInto,
  reachableEntry,
} from './stay-entry-command.service';
import {
  registerSubjectOf,
  StayEntryQueryService,
} from './stay-entry-query.service';
import {
  assertCanArchive,
  assertCanDelete,
  assertCanUnarchive,
} from './stay-entry.rules';
import { assertSameStamp, refuseChangedEntry } from './stay-entry-stamp';
import { StayRuleError } from './stay-errors';
import { STAY_ALERT_PATHS } from './stay-alerts/stay-alert.dispatch';
import {
  STAY_AUDIT,
  STAY_CHANGE_KIND,
  STAY_ERROR,
} from './stay-register.codes';
import type { StayActor } from './stay-register.service';

/** One row of a bulk command: the entry and the stamp the screen last read it with (BR-20). */
export interface LifecycleItem {
  id: string;
  expectedUpdatedAt: string | Date;
}

export interface BulkArchiveResult {
  archived: { id: string; code: string }[];
  refused: BulkRefusal[];
}

export interface BulkUnarchiveResult {
  unarchived: { id: string; code: string }[];
  refused: BulkRefusal[];
}

/** The rows that go with an entry deleted with its data (counts only: the screen names them, the audit keeps them). */
export interface StayEntryDataCounts {
  accusedCount: number;
  reviewCount: number;
  changeCount: number;
  importRowCount: number;
  alertCount: number;
}

/** Another entry of the chain of the entry named, which goes with it: the links between them are RESTRICT. */
export interface StayLinkedEntry {
  id: string;
  code: string;
  register: StayRegisterKind;
  status: StayEntryStatus;
  updatedAt: Date;
}

/**
 * What the confirmation of a delete with data names (AC-72), with the stamps the delete must then carry. The counts are
 * those of every entry that goes.
 */
export interface StayEntryDataDeletionImpact extends StayEntryDataCounts {
  id: string;
  code: string;
  status: StayEntryStatus;
  updatedAt: Date;
  /** Left out when the entry goes alone. */
  linked?: StayLinkedEntry[];
}

/** What a delete with data took away. */
export interface StayEntryDataDeletion extends StayEntryDataCounts {
  id: string;
  code: string;
}

/** The body of a delete with data: the code typed back, and the stamp the screen last read the entry with (BR-20). */
export interface DeleteWithDataCommand {
  confirmCode: string;
  expectedUpdatedAt: string | Date;
  /** The `linked` entries the confirmation named, each with the stamp it was named with. */
  linked?: readonly LifecycleItem[];
}

/**
 * What happens to an entry beside its cells (SPEC L11, BR-19): it is archived and taken out of the archive here. Each is
 * ONE transaction: the row locked, the person's reach checked, the stamp compared (BR-20), the rule, then the write, one
 * history row and one audit line of metadata (BR-24).
 *
 * Archiving hides an entry that has ended; it changes neither its status nor the record it is about, which is why an
 * entry still ACTIVE (a legal deadline to follow) is refused. The right asked is `edit` of the register of the entry,
 * within its reach (SPEC section 2); the route asks for the right, this service for the reach.
 */
@Injectable()
export class StayLifecycleService {
  private readonly logger = new Logger(StayLifecycleService.name);
  private readonly governance: CaseGovernanceService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly queries: StayEntryQueryService,
  ) {
    this.governance = new CaseGovernanceService(prisma);
  }

  /** "Lưu trữ": an ended entry that is not archived yet. */
  archive(
    actor: StayActor,
    scope: DataScope | null | undefined,
    id: string,
    expectedUpdatedAt: string | Date,
    now: Date = new Date(),
  ): Promise<StayEntry> {
    return this.prisma.$transaction(async (tx) => {
      const entry = await reachableEntry(
        this.prisma,
        tx,
        actor,
        scope,
        id,
        'change',
        true,
      );
      assertSameStamp(entry, expectedUpdatedAt);
      assertCanArchive({
        status: entry.status,
        archived: entry.archivedAt !== null,
      });
      const archived = await tx.stayEntry.update({
        where: { id: entry.id },
        data: { archivedAt: now, archivedById: actor.id },
      });
      await tx.stayEntryChange.create({
        data: {
          entryId: entry.id,
          kind: STAY_CHANGE_KIND.ARCHIVE,
          newValue: { status: entry.status },
          changedById: actor.id,
        },
      });
      await this.auditOf(tx, actor, STAY_AUDIT.ENTRY_ARCHIVED, entry);
      return archived;
    });
  }

  /** "Khôi phục lưu trữ": an archived entry goes back to the card of its status. */
  unarchive(
    actor: StayActor,
    scope: DataScope | null | undefined,
    id: string,
    expectedUpdatedAt: string | Date,
  ): Promise<StayEntry> {
    return this.prisma.$transaction(async (tx) => {
      const entry = await reachableEntry(
        this.prisma,
        tx,
        actor,
        scope,
        id,
        'change',
        true,
      );
      assertSameStamp(entry, expectedUpdatedAt);
      assertCanUnarchive({ archived: entry.archivedAt !== null });
      const restored = await tx.stayEntry.update({
        where: { id: entry.id },
        data: { archivedAt: null, archivedById: null },
      });
      await tx.stayEntryChange.create({
        data: {
          entryId: entry.id,
          kind: STAY_CHANGE_KIND.UNARCHIVE,
          newValue: { status: entry.status },
          changedById: actor.id,
        },
      });
      await this.auditOf(tx, actor, STAY_AUDIT.ENTRY_UNARCHIVED, entry);
      return restored;
    });
  }

  /** The archive of several rows, each as its own command; a row that cannot be done is told with its reason. */
  async archiveMany(
    actor: StayActor,
    scope: DataScope | null | undefined,
    items: readonly LifecycleItem[],
  ): Promise<BulkArchiveResult> {
    const done = await this.each(actor, items, (item) =>
      this.archive(actor, scope, item.id, item.expectedUpdatedAt),
    );
    return { archived: done.done, refused: done.refused };
  }

  /** The same for taking rows out of the archive. */
  async unarchiveMany(
    actor: StayActor,
    scope: DataScope | null | undefined,
    items: readonly LifecycleItem[],
  ): Promise<BulkUnarchiveResult> {
    const done = await this.each(actor, items, (item) =>
      this.unarchive(actor, scope, item.id, item.expectedUpdatedAt),
    );
    return { unarchived: done.done, refused: done.refused };
  }

  /**
   * What the confirmation of a delete with data names (AC-72): the code, the other entries of its chain and the rows
   * that go with them. Refused here already for anyone but the administrator and for an entry that may not be deleted.
   */
  async deletionWithDataImpact(
    actor: StayActor,
    scope: DataScope | null | undefined,
    id: string,
  ): Promise<StayEntryDataDeletionImpact> {
    await this.assertAdministrator(actor);
    const entry = await reachableEntry(
      this.prisma,
      this.prisma,
      actor,
      scope,
      id,
      'delete',
      false,
    );
    const [, ...partners] = await this.deletionGroup(
      this.prisma,
      actor,
      scope,
      entry,
      false,
    );
    return {
      id: entry.id,
      code: entry.code,
      status: entry.status,
      ...(await this.dataOf(this.prisma, [entry, ...partners])),
      updatedAt: entry.updatedAt,
      ...(partners.length > 0 && {
        linked: partners.map(
          ({ id, code, register, status, updatedAt }): StayLinkedEntry => ({
            id,
            code,
            register,
            status,
            updatedAt,
          }),
        ),
      }),
    };
  }

  /**
   * "Xoá kèm dữ liệu" (BR-19, AC-72): the administrator deletes an entry that was never linked to a record, in any status
   * and of any source, after typing its code back. An entry of a chain "Tạm đình chỉ → Đình chỉ" goes with the whole
   * chain, each of which the command names with its stamp. ONE transaction. The rows that name the entries go first and
   * the entries last, a continuation before what it continues, written out in that order (the schema would take most
   * rows by CASCADE, but the delete does not rest on how a foreign key happens to be declared, and the order is what a
   * test on PostgreSQL pins). One audit line an entry: its code and counts, no content (BR-24).
   */
  async deleteWithData(
    actor: StayActor,
    scope: DataScope | null | undefined,
    id: string,
    command: DeleteWithDataCommand,
  ): Promise<StayEntryDataDeletion> {
    await this.assertAdministrator(actor);
    return this.prisma.$transaction(async (tx) => {
      const entry = await reachableEntry(
        this.prisma,
        tx,
        actor,
        scope,
        id,
        'delete',
        true,
      );
      assertSameStamp(entry, command.expectedUpdatedAt);
      const group = await this.deletionGroup(tx, actor, scope, entry, true);
      assertSameEntries(group.slice(1), command.linked ?? []);
      if (command.confirmCode.trim() !== entry.code)
        throw new StayRuleError(STAY_ERROR.DELETE_CODE_MISMATCH);

      const total = await this.dataOf(tx, group);
      for (const member of continuationsFirst(group)) {
        const counts = await this.dataOf(tx, [member]);
        await this.deleteEntry(tx, member.id);
        const together = group
          .filter((other) => other.id !== member.id)
          .map((other) => other.code);
        await this.audit.log(
          {
            userId: actor.id,
            action: STAY_AUDIT.ENTRY_DELETED_WITH_DATA,
            subject: registerSubjectOf(member.register),
            subjectId: member.id,
            metadata: {
              code: member.code,
              register: member.register,
              recordKind: member.recordKind,
              status: member.status,
              source: member.source,
              ...counts,
              ...(together.length > 0 && { deletedTogether: together }),
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );
      }
      return { id: entry.id, code: entry.code, ...total };
    });
  }

  /**
   * The entry named and the other entries of its chain, which are deleted together: each never linked to a record
   * (BR-19), within the person's reach of deleting and in a register they may delete in (locked when `lock`), and none
   * with an entry merged into it (that one is deleted first: it is not part of the chain).
   */
  private async deletionGroup(
    client: Parameters<typeof reachableEntry>[1],
    actor: StayActor,
    scope: DataScope | null | undefined,
    entry: StayEntry,
    lock: boolean,
  ): Promise<StayEntry[]> {
    assertCanDelete(withLinkFlag(entry), 'WITH_DATA');
    const chain = await chainPartners([entry], chainReader(client));
    const group = [entry];
    for (const { id } of chain.get(entry.id)!) {
      const partner = await reachableEntry(
        this.prisma,
        client,
        actor,
        scope,
        id,
        'delete',
        lock,
      );
      assertCanDelete(withLinkFlag(partner), 'WITH_DATA');
      const held = await this.governance.hasEntityPermission(
        client,
        actor.id,
        registerSubjectOf(partner.register),
        'delete',
      );
      if (!held) throw new ForbiddenException('Insufficient permissions');
      group.push(partner);
    }
    await assertNothingMergedInto(
      client,
      group.map((member) => member.id),
    );
    return group;
  }

  /** The rows that name an entry, then the entry. */
  private async deleteEntry(
    tx: Parameters<typeof reachableEntry>[1],
    entryId: string,
  ): Promise<void> {
    const own = { entryId };
    await tx.stayAlertSent.deleteMany({ where: own });
    await tx.stayEntryReview.deleteMany({ where: own });
    await tx.stayEntryAccused.deleteMany({ where: own });
    await tx.stayEntryChange.deleteMany({ where: own });
    await tx.stayImportBatchRow.deleteMany({ where: own });
    // The bells of the level notices open this entry: left behind they would open a page that is not there.
    await tx.notification.deleteMany({
      where: {
        type: NotificationType.STAY_ALERT_LEVEL,
        link: STAY_ALERT_PATHS.entry(entryId),
      },
    });
    await tx.stayEntry.delete({ where: { id: entryId } });
  }

  /** The delete with data is the administrator's alone: the role is read from the database, not from the request. */
  private async assertAdministrator(actor: StayActor): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: actor.id },
      select: { isActive: true, role: { select: { name: true } } },
    });
    if (!user?.isActive || user.role.name !== ROLE_NAMES.ADMIN)
      throw new StayRuleError(STAY_ERROR.DELETE_WITH_DATA_ADMIN_ONLY);
  }

  private async dataOf(
    client: Pick<
      PrismaService,
      | 'stayEntryAccused'
      | 'stayEntryReview'
      | 'stayEntryChange'
      | 'stayImportBatchRow'
      | 'stayAlertSent'
    >,
    entries: readonly Pick<StayEntry, 'id'>[],
  ): Promise<StayEntryDataCounts> {
    const own = {
      where: { entryId: { in: entries.map((entry) => entry.id) } },
    };
    return {
      accusedCount: await client.stayEntryAccused.count(own),
      reviewCount: await client.stayEntryReview.count(own),
      changeCount: await client.stayEntryChange.count(own),
      importRowCount: await client.stayImportBatchRow.count(own),
      alertCount: await client.stayAlertSent.count(own),
    };
  }

  /**
   * `command` for each row in the order given, an id named twice once. The read policy first (an entry the person may not
   * see is "not found", as for the command alone), then the right to `edit` the register of the row, then the command.
   */
  private async each(
    actor: StayActor,
    items: readonly LifecycleItem[],
    command: (item: LifecycleItem) => Promise<StayEntry>,
  ): Promise<{
    done: { id: string; code: string }[];
    refused: BulkRefusal[];
  }> {
    const done: { id: string; code: string }[] = [];
    const refused: BulkRefusal[] = [];
    const held = new Map<StayRegisterKind, boolean>();
    const seen = new Set<string>();
    for (const item of items) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      try {
        const { register } = await this.queries.detail(
          { id: actor.id },
          item.id,
        );
        if (!held.has(register))
          held.set(
            register,
            await this.governance.hasEntityPermission(
              this.prisma,
              actor.id,
              registerSubjectOf(register),
              'edit',
            ),
          );
        if (!held.get(register)) throw bulkForbidden();
        const entry = await command(item);
        done.push({ id: entry.id, code: entry.code });
      } catch (error) {
        refused.push(bulkRefusalOf(item.id, error, this.logger));
      }
    }
    return { done, refused };
  }

  /** One line of metadata in the audit log: which entry, never a value of it (BR-24). */
  private auditOf(
    tx: Parameters<AuditService['log']>[1],
    actor: StayActor,
    action: string,
    entry: StayEntry,
  ): Promise<void> {
    return this.audit.log(
      {
        userId: actor.id,
        action,
        subject: registerSubjectOf(entry.register),
        subjectId: entry.id,
        metadata: {
          code: entry.code,
          register: entry.register,
          recordKind: entry.recordKind,
          status: entry.status,
        },
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      },
      tx,
    );
  }
}

/** The command confirmed exactly the entries that go with the one named, each as it is stored now (BR-20). */
function assertSameEntries(
  partners: readonly StayEntry[],
  confirmed: readonly LifecycleItem[],
): void {
  const stamps = new Map(
    confirmed.map((item) => [item.id, item.expectedUpdatedAt]),
  );
  for (const partner of partners) {
    const stamp = stamps.get(partner.id);
    if (stamp === undefined) refuseChangedEntry(partner);
    assertSameStamp(partner, stamp);
  }
}
