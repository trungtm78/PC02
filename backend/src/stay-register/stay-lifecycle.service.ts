import { Injectable, Logger } from '@nestjs/common';
import type { StayEntry, StayRegisterKind } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import type { DataScope } from '../auth/services/unit-scope.service';
import { CaseGovernanceService } from '../cases/governance/case-governance.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  bulkForbidden,
  bulkRefusalOf,
  type BulkRefusal,
} from './stay-bulk-refusal';
import { reachableEntry } from './stay-entry-command.service';
import {
  registerSubjectOf,
  StayEntryQueryService,
} from './stay-entry-query.service';
import { assertCanArchive, assertCanUnarchive } from './stay-entry.rules';
import { assertSameStamp } from './stay-entry-stamp';
import { STAY_AUDIT, STAY_CHANGE_KIND } from './stay-register.codes';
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
