import {
  Body,
  Controller,
  ForbiddenException,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  StayRecordKind,
  StayRegisterKind,
  type StayEntry,
} from '@prisma/client';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequireAnyPermissions } from '../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import type { ScopedRequest } from '../auth/interfaces/scoped-request.interface';
import { CaseGovernanceService } from '../cases/governance/case-governance.service';
import { FeatureFlag } from '../feature-flags/decorators/feature-flag.decorator';
import { FeatureFlagGuard } from '../feature-flags/guards/feature-flag.guard';
import { PrismaService } from '../prisma/prisma.service';
import { StayCorrectionDto } from './dto/stay-correction.dto';
import { publicStayEntry, stayCaseMask } from './stay-case-mask';
import {
  registerSubjectOf,
  StayEntryQueryService,
} from './stay-entry-query.service';
import { StayLinkService } from './stay-link.service';
import { StayReconcileService } from './stay-reconcile.service';
import type { StayActor } from './stay-register.service';
import { StayUndoService } from './stay-undo.service';

type Action = 'edit' | 'restore';

/** The guard of a route that serves both registers: who holds `action` of neither is refused at the door. */
const ofEitherRegister = (action: Action) =>
  RequireAnyPermissions(
    { action, subject: 'SuspensionEntry' },
    { action, subject: 'DiscontinuationEntry' },
  );

/**
 * The ways back (T9, BR-16, BR-35, BR-36), under the entry they act on: "Huỷ phục hồi", "Huỷ ghi nhận hết thời hiệu", "Bỏ
 * gộp" and "Đóng do đối soát". Behind the `stay-register` switch. An entry the person may not read is "not found" before
 * anything is asked of the permissions. Each asks the right of the register of the entry (and, for an entry linked to an
 * incident, to change incidents, as the restoration it takes back did); how far each reaches, and the administrator's
 * role for the reconciliation, are the services'.
 */
@Controller('stay-register/entries/:id')
@UseGuards(JwtAuthGuard, FeatureFlagGuard, PermissionsGuard)
@FeatureFlag('stay-register')
export class StayCorrectionController {
  private readonly governance: CaseGovernanceService;

  constructor(
    private readonly undo: StayUndoService,
    private readonly links: StayLinkService,
    private readonly reconciliation: StayReconcileService,
    private readonly queries: StayEntryQueryService,
    private readonly prisma: PrismaService,
  ) {
    this.governance = new CaseGovernanceService(prisma);
  }

  /** "Huỷ phục hồi": `restore` of the register, and the right to change the incident the restoration changed. */
  @Post('undo-restore')
  @HttpCode(HttpStatus.OK)
  @ofEitherRegister('restore')
  async undoRestore(
    @Param('id') id: string,
    @Body() body: StayCorrectionDto,
    @CurrentUser() user: { id: string },
    @Req() req: ScopedRequest,
  ) {
    await this.assertMayUndo(user, id);
    const done = await this.undo.undoRestore(
      actorOf(user, req),
      scopeOf(req),
      id,
      body,
    );
    return { ...done, entry: await this.shown(user, done.entry) };
  }

  /** "Huỷ ghi nhận hết thời hiệu": the same rights as the restoration. */
  @Post('undo-expiry')
  @HttpCode(HttpStatus.OK)
  @ofEitherRegister('restore')
  async undoExpiry(
    @Param('id') id: string,
    @Body() body: StayCorrectionDto,
    @CurrentUser() user: { id: string },
    @Req() req: ScopedRequest,
  ) {
    await this.assertMayUndo(user, id);
    const done = await this.undo.undoExpiry(
      actorOf(user, req),
      scopeOf(req),
      id,
      body,
    );
    // The entry that went with it was one of the other register: its code is told only to who reads that (BR-18).
    const readsContinuation =
      done.removedContinuationCode !== null &&
      (await this.governance.hasEntityPermission(
        this.prisma,
        user.id,
        registerSubjectOf(StayRegisterKind.DISCONTINUATION),
        'read',
      ));
    return {
      ...done,
      removedContinuationCode: readsContinuation
        ? done.removedContinuationCode
        : null,
      entry: await this.shown(user, done.entry),
    };
  }

  /** "Bỏ gộp": `edit` of the register and of the kind of record, as the merge it takes back asked. */
  @Post('unmerge')
  @HttpCode(HttpStatus.OK)
  @ofEitherRegister('edit')
  async unmerge(
    @Param('id') id: string,
    @Body() body: StayCorrectionDto,
    @CurrentUser() user: { id: string },
    @Req() req: ScopedRequest,
  ) {
    const { register, recordKind } = await this.queries.detail(
      { id: user.id },
      id,
    );
    await this.assertHolds(user, registerSubjectOf(register), 'edit');
    // The kind of record the merge was into is the kind of this entry (the register keeps one kind per merge).
    await this.assertHolds(
      user,
      recordKind === StayRecordKind.INCIDENT ? 'Incident' : 'Case',
      'edit',
    );
    const done = await this.links.unmerge(
      actorOf(user, req),
      scopeOf(req),
      id,
      body,
    );
    return {
      unmerged: await this.shown(user, done.unmerged),
      target: await this.shown(user, done.target),
    };
  }

  /** "Đóng do đối soát": `edit` of the register here, the administrator's role in the service (the matrix of section 2). */
  @Post('reconcile')
  @HttpCode(HttpStatus.OK)
  @ofEitherRegister('edit')
  async reconcile(
    @Param('id') id: string,
    @Body() body: StayCorrectionDto,
    @CurrentUser() user: { id: string },
    @Req() req: ScopedRequest,
  ) {
    const { register } = await this.queries.detail({ id: user.id }, id);
    await this.assertHolds(user, registerSubjectOf(register), 'edit');
    const closed = await this.reconciliation.reconcile(
      actorOf(user, req),
      scopeOf(req),
      id,
      body,
    );
    return { entry: await this.shown(user, closed) };
  }

  /** `restore` of the register of the entry and, for an entry linked to an incident, `edit` of incidents. */
  private async assertMayUndo(user: { id: string }, id: string): Promise<void> {
    const entry = await this.queries.detail({ id: user.id }, id);
    await this.assertHolds(user, registerSubjectOf(entry.register), 'restore');
    if (entry.incidentId !== null)
      await this.assertHolds(user, 'Incident', 'edit');
  }

  private async assertHolds(
    user: { id: string },
    subject: string,
    action: Action,
  ): Promise<void> {
    const held = await this.governance.hasEntityPermission(
      this.prisma,
      user.id,
      subject,
      action,
    );
    if (!held) throw new ForbiddenException('Insufficient permissions');
  }

  /** An entry as a write replies it: masked like every read of it, without what only the server reads (M-2, C1). */
  private async shown(user: { id: string }, entry: StayEntry) {
    return publicStayEntry(
      (
        await stayCaseMask(this.prisma, user.id, entry.register, [entry.caseId])
      ).apply(entry),
    );
  }
}

/** A request that reached here without a resolved scope is refused: "no scope" would read as "no restriction". */
function scopeOf(req: ScopedRequest) {
  if (req.dataScope === undefined)
    throw new ForbiddenException('Insufficient permissions');
  return req.dataScope;
}

function actorOf(user: { id: string }, req: ScopedRequest): StayActor {
  return {
    id: user.id,
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  };
}
