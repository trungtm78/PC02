import { Injectable } from '@nestjs/common';
import type { StayEntry } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import type { DataScope } from '../auth/services/unit-scope.service';
import { ROLE_NAMES } from '../common/constants/role.constants';
import { PrismaService } from '../prisma/prisma.service';
import { reachableEntry } from './stay-entry-command.service';
import { registerSubjectOf } from './stay-entry-query.service';
import { assertSameStamp } from './stay-entry-stamp';
import { assertFieldsFilled, transitionTarget } from './stay-entry.rules';
import { StayRuleError } from './stay-errors';
import {
  STAY_AUDIT,
  STAY_CHANGE_KIND,
  STAY_ERROR,
} from './stay-register.codes';
import type { StayActor } from './stay-register.service';

/** The body of "Đóng do đối soát": the entry as the screen last read it (BR-20) and why (required). */
export interface ReconcileInput {
  expectedUpdatedAt: string | Date;
  reason?: string | null;
}

/**
 * "Đóng do đối soát" (BR-36, AC-103, AC-122, L11 step 4): the administrator closes an ACTIVE entry linked to a record
 * that has left the register's status (the entry diverges from it), or linked to the wrong record, with a reason.
 * ONE transaction: the entry locked and within the administrator's reach, the stamp compared (BR-20), the role read from
 * the database (not from the request), a reason given, then the entry RECONCILED, its history row (with the reason) and
 * one audit line of metadata (BR-24).
 *
 * The record is not touched: it is not where the entry says it is, or it is the wrong one, and the reconciliation that
 * follows (L10) gives a record in the register its right entry. There is no way to detach an entry from its record
 * (G-32): this is the way out of a wrong link.
 */
@Injectable()
export class StayReconcileService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  reconcile(
    actor: StayActor,
    scope: DataScope | null | undefined,
    id: string,
    input: ReconcileInput,
    now: Date = new Date(),
  ): Promise<StayEntry> {
    return this.prisma.$transaction(async (tx) => {
      await this.assertAdministrator(actor);
      const entry = await reachableEntry(
        this.prisma,
        tx,
        actor,
        scope,
        id,
        'change',
        true,
      );
      assertSameStamp(entry, input.expectedUpdatedAt);
      const status = transitionTarget(
        {
          register: entry.register,
          recordKind: entry.recordKind,
          status: entry.status,
          linked: entry.incidentId !== null || entry.caseId !== null,
        },
        'RECONCILE',
      );
      const reason = input.reason?.trim() || null;
      assertFieldsFilled({ reason }, ['reason']);
      const closed = await tx.stayEntry.update({
        where: { id: entry.id },
        data: { status, endedAt: now },
      });
      await tx.stayEntryChange.create({
        data: {
          entryId: entry.id,
          kind: STAY_CHANGE_KIND.RECONCILE,
          reason,
          oldValue: { status: entry.status },
          newValue: { status: closed.status },
          changedById: actor.id,
        },
      });
      await this.audit.log(
        {
          userId: actor.id,
          action: STAY_AUDIT.ENTRY_RECONCILED,
          subject: registerSubjectOf(entry.register),
          subjectId: entry.id,
          metadata: {
            code: entry.code,
            register: entry.register,
            recordKind: entry.recordKind,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
      return closed;
    });
  }

  /** The reconciliation is the administrator's alone: the role is read from the database, not from the request. */
  private async assertAdministrator(actor: StayActor): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: actor.id },
      select: { isActive: true, role: { select: { name: true } } },
    });
    if (!user?.isActive || user.role.name !== ROLE_NAMES.ADMIN)
      throw new StayRuleError(STAY_ERROR.RECONCILE_ADMIN_ONLY);
  }
}
