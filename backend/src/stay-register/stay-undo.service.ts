import { ForbiddenException, Injectable, Optional } from '@nestjs/common';
import {
  StayRecordKind,
  type IncidentStatus,
  type StayEntry,
} from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import type { DataScope } from '../auth/services/unit-scope.service';
import { recordInScope } from '../common/utils/scope-filter.util';
import { PrismaService } from '../prisma/prisma.service';
import { StayAlertDispatchService } from './stay-alerts/stay-alert.dispatch';
import { reachableEntry } from './stay-entry-command.service';
import { assertSameStamp } from './stay-entry-stamp';
import { StayLimitationService } from './stay-limitation.service';
import {
  StayRegisterService,
  type StayActor,
  type UndoEndingResult,
} from './stay-register.service';
import { endedBy, refuseCaseEntry, type UndoKind } from './stay-undo.rules';

type Scope = DataScope | null | undefined;

/** The body of an undo: the stamp the screen last read the entry with (BR-20) and the reason (required, BR-35). */
export interface UndoEndingInput {
  expectedUpdatedAt: string | Date;
  reason?: string | null;
}

export interface UndoEndingOutcome {
  entry: StayEntry;
  /** The status the incident went back to; none for an entry with no record. */
  recordStatus: IncidentStatus | null;
  /** The code of the discontinuation entry that went with the undo of a case entry's expiry. */
  removedContinuationCode: string | null;
}

/**
 * "Huỷ phục hồi" and "Huỷ ghi nhận hết thời hiệu" from the register (BR-35, AC-102, AC-119) in one transaction each: the
 * entry within the reach of `restore` and readable, the stamp compared, an entry of a CASE refused (a new legal action
 * takes it back), an entry linked to an incident undone through the door with the incident one the person may change,
 * an entry linked to no record undone alone. The door (`StayRegisterService`) holds every rule that needs the world
 * around the entry and writes everything the ending wrote; back in force, the entry then takes the values the record
 * holds now (BR-34, `StayLimitationService.syncFromParent`).
 */
@Injectable()
export class StayUndoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly door: StayRegisterService,
    private readonly limitation: StayLimitationService,
    @Optional() private readonly alerts?: StayAlertDispatchService,
  ) {}

  /** Takes back the restoration of an entry (L5 step 6). */
  undoRestore(
    actor: StayActor,
    scope: Scope,
    id: string,
    input: UndoEndingInput,
    now: Date = new Date(),
  ): Promise<UndoEndingOutcome> {
    return this.undo('RESTORE', actor, scope, id, input, now);
  }

  /** Takes back the recorded expiry of an entry (L6 step 7). */
  undoExpiry(
    actor: StayActor,
    scope: Scope,
    id: string,
    input: UndoEndingInput,
    now: Date = new Date(),
  ): Promise<UndoEndingOutcome> {
    return this.undo('RECORD_EXPIRY', actor, scope, id, input, now);
  }

  private async undo(
    kind: UndoKind,
    actor: StayActor,
    scope: Scope,
    id: string,
    input: UndoEndingInput,
    now: Date,
  ): Promise<UndoEndingOutcome> {
    const outcome = await this.undoInTransaction(
      kind,
      actor,
      scope,
      id,
      input,
      now,
    );
    // Back in force with the values the record holds now: a level reached meanwhile is told at once (L9.1).
    await this.alerts?.runAfterCommand([outcome.entry.id]);
    return outcome;
  }

  private undoInTransaction(
    kind: UndoKind,
    actor: StayActor,
    scope: Scope,
    id: string,
    input: UndoEndingInput,
    now: Date,
  ): Promise<UndoEndingOutcome> {
    return this.prisma.$transaction(async (tx): Promise<UndoEndingOutcome> => {
      const entry = await reachableEntry(
        this.prisma,
        tx,
        actor,
        scope,
        id,
        'restore',
        false,
      );
      // Read before the door locks anything: a person acting on an entry that changed meanwhile is told so.
      assertSameStamp(entry, input.expectedUpdatedAt);
      // A case under legal actions is taken back by a new action, not from here (the entry only ends with the case).
      if (entry.caseId !== null && endedBy(kind, entry.status))
        refuseCaseEntry(entry.recordKind);

      if (entry.incidentId === null)
        return this.undoUnlinked(tx, actor, entry, kind, input, now);
      const incidentId = entry.incidentId;
      const undone = await this.door.undoIncidentEnding(
        tx,
        {
          incidentId,
          entryId: entry.id,
          kind,
          reason: input.reason,
          expectedEntryUpdatedAt: input.expectedUpdatedAt,
          // Judged on the rows as they are once the door holds the incident, the entry locked here too (record, then
          // entry: the door's order).
          assertReach: async (locked) => {
            await reachableEntry(
              this.prisma,
              tx,
              actor,
              scope,
              id,
              'restore',
              true,
            );
            if (
              !recordInScope(
                {
                  assignedTeamId: locked.assignedTeamId,
                  ownerId: locked.investigatorId,
                },
                scope,
                'write',
                'Incident',
              )
            )
              throw new ForbiddenException('Insufficient permissions');
          },
        },
        actor,
        now,
      );
      // Nothing followed the entry while it had ended: it takes the record as it is now, not as it was (BR-34).
      await this.limitation.syncFromParent(
        tx,
        { kind: StayRecordKind.INCIDENT, id: incidentId },
        actor,
      );
      return {
        ...undone,
        entry: await tx.stayEntry.findUniqueOrThrow({
          where: { id: entry.id },
        }),
      };
    });
  }

  /**
   * An entry linked to no record: only the expiry has anything to take back (a restoration needs a record, BR-17). The
   * entry is locked by the door; a restored one is refused as having nothing to undo, which the door words.
   */
  private undoUnlinked(
    tx: Parameters<StayRegisterService['undoUnlinkedExpiry']>[0],
    actor: StayActor,
    entry: StayEntry,
    kind: UndoKind,
    input: UndoEndingInput,
    now: Date,
  ): Promise<UndoEndingResult> {
    return this.door.undoUnlinkedExpiry(
      tx,
      {
        entryId: entry.id,
        kind,
        reason: input.reason,
        expectedEntryUpdatedAt: input.expectedUpdatedAt,
      },
      actor,
      now,
    );
  }
}
