import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { randomUUID } from 'node:crypto';
import type { DataScope } from '../auth/services/unit-scope.service';
import { actionNotInPublishedRule } from '../cases/governance/legal-action.validation';
import { CasesService } from '../cases/cases.service';
import { IncidentsService } from '../incidents/incidents.service';
import type { Prisma, StayRegisterKind } from '@prisma/client';
import type { UpdateCaseDto } from '../cases/dto/update-case.dto';
import { LegalWorkflowService } from '../cases/governance/legal-workflow.service';
import { PrismaService } from '../prisma/prisma.service';

/** The legal action a register command drafted for a case under legal actions. */
export interface DraftedCaseAction {
  /** The `CaseActionRequest` the screen opens, prefilled. */
  id: string;
  actionCode: string;
}

/**
 * Drafts the legal action behind a register command on a case the governance has taken over (restoration, expiry): the
 * register never changes such a case itself, it hands the person to the action form with the decision typed so far (AC-35,
 * AC-41). The workflow of legal actions belongs to a module that already imports the register, so it is resolved when the
 * command runs, not when the module is built.
 */
@Injectable()
export class StayCaseActionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly moduleRef: ModuleRef,
  ) {}

  /**
   * Creates the draft `actionCode` for `caseId` under the rule version published for it, with `payload`. The action
   * absent from every published rule: `ACTION_NOT_IN_PUBLISHED_RULE` (nothing is drafted).
   */
  async draft(
    caseId: string,
    actionCode: string,
    payload: Record<string, unknown>,
    actor: { id: string; dataScope?: DataScope | null },
    requestKey?: string | null,
  ): Promise<DraftedCaseAction> {
    const workflow = this.moduleRef.get(LegalWorkflowService, {
      strict: false,
    });
    const context = { actorId: actor.id, dataScope: actor.dataScope };
    const capabilities = await workflow.actionCapabilities(caseId, context);
    const ruleVersionId = capabilities.data.actions.find(
      (action) => action.code === actionCode,
    )?.ruleVersionIds[0];
    if (!ruleVersionId) throw actionNotInPublishedRule(actionCode);
    const record = await this.prisma.case.findUniqueOrThrow({
      where: { id: caseId },
      select: { updatedAt: true },
    });
    const created = await workflow.create(
      caseId,
      {
        requestKey: requestKey?.trim() || randomUUID(),
        expectedUpdatedAt: record.updatedAt.toISOString(),
        actionCode,
        ruleVersionId,
        payload,
      },
      context,
    );
    return { id: created.data.id, actionCode };
  }

  /**
   * Edits a case NOT under legal actions through the case's own edit (`CasesService.update`), which moves the registers
   * in its transaction: a restoration typed in the register is the same edit as one typed on the case screen (AC-28).
   * `decisionTypedNow`: the decision cells are this restoration's, not told apart from an earlier one.
   */
  async editCase(
    caseId: string,
    changes: UpdateCaseDto,
    actor: { id: string; ipAddress?: string; userAgent?: string },
    dataScope: DataScope | null | undefined,
  ): Promise<void> {
    const cases = this.moduleRef.get(CasesService, { strict: false });
    await cases.update(
      caseId,
      { ...changes, decisionTypedNow: true },
      actor.id,
      { ipAddress: actor.ipAddress, userAgent: actor.userAgent },
      dataScope,
    );
  }

  /**
   * "Tạo hồ sơ mới" (BR-17), an incident: the incident the entry will be attached to and restored through, in the
   * transaction of the register's command. It lives in the incidents module (its code counter, its columns).
   */
  createIncident(
    tx: Prisma.TransactionClient,
    seed: Parameters<IncidentsService['createForStayEntry']>[1],
    actorId: string,
  ): Promise<{ id: string; code: string }> {
    const incidents = this.moduleRef.get(IncidentsService, { strict: false });
    return incidents.createForStayEntry(tx, seed, actorId);
  }

  /** "Tạo hồ sơ mới" (BR-17), a case: created in the status of `register`, the entry attached before the transaction ends. */
  createCase(
    tx: Prisma.TransactionClient,
    seed: Parameters<CasesService['createForStayEntry']>[1] & {
      register: StayRegisterKind;
    },
    actorId: string,
  ): Promise<{ id: string; caseCode: string }> {
    const cases = this.moduleRef.get(CasesService, { strict: false });
    return cases.createForStayEntry(tx, seed, actorId);
  }
}
