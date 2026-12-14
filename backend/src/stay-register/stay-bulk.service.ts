import { Injectable, Logger } from '@nestjs/common';
import type { StayRegisterKind } from '@prisma/client';
import type { DataScope } from '../auth/services/unit-scope.service';
import { CaseGovernanceService } from '../cases/governance/case-governance.service';
import { PrismaService } from '../prisma/prisma.service';
import type { BulkStayItemDto } from './dto/bulk-delete-stay-entries.dto';
import {
  bulkForbidden,
  bulkRefusalOf,
  type BulkRefusal,
} from './stay-bulk-refusal';
import { StayEntryCommandService } from './stay-entry-command.service';
import {
  registerSubjectOf,
  StayEntryQueryService,
} from './stay-entry-query.service';
import type { StayActor } from './stay-register.service';

export interface BulkDeleteResult {
  deleted: { id: string; code: string }[];
  refused: BulkRefusal[];
}

/**
 * The commands of the register that take several rows at once (AC-03, AC-53). Each row is its OWN command: its own
 * transaction, its own stamp, its own audit line and its own permission, exactly as if the person had done it by
 * itself. A row that cannot be done is told with the reason and the others go on; nothing is rolled back for the
 * refusal of another row, and a row cannot be refused for being in a company it did not choose.
 */
@Injectable()
export class StayBulkService {
  private readonly logger = new Logger(StayBulkService.name);
  private readonly governance: CaseGovernanceService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly commands: StayEntryCommandService,
    private readonly queries: StayEntryQueryService,
  ) {
    this.governance = new CaseGovernanceService(prisma);
  }

  /** "Xoá" of the rows, one by one in the order given; an id named twice is deleted once and refused no more. */
  async deleteMany(
    actor: StayActor,
    scope: DataScope | null,
    items: readonly BulkStayItemDto[],
  ): Promise<BulkDeleteResult> {
    const result: BulkDeleteResult = { deleted: [], refused: [] };
    const held = new Map<StayRegisterKind, boolean>();
    const seen = new Set<string>();
    for (const item of items) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      try {
        // The read policy first: an entry the person may not see is "not found", as for a single delete.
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
              'delete',
            ),
          );
        if (!held.get(register)) throw bulkForbidden();
        const deletion = await this.commands.remove(
          actor,
          scope,
          item.id,
          item.expectedUpdatedAt,
        );
        result.deleted.push({ id: deletion.id, code: deletion.code });
      } catch (error) {
        result.refused.push(bulkRefusalOf(item.id, error, this.logger));
      }
    }
    return result;
  }
}
