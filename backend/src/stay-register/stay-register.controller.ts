import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Optional,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { StayEntry, StayRegisterKind } from '@prisma/client';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import {
  RequireAnyPermissions,
  RequirePermissions,
} from '../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import type { ScopedRequest } from '../auth/interfaces/scoped-request.interface';
import type { DataScope } from '../auth/services/unit-scope.service';
import { CaseGovernanceService } from '../cases/governance/case-governance.service';
import { FeatureFlag } from '../feature-flags/decorators/feature-flag.decorator';
import { FeatureFlagGuard } from '../feature-flags/guards/feature-flag.guard';
import { PrismaService } from '../prisma/prisma.service';
import { StayAlertDispatchService } from './stay-alerts/stay-alert.dispatch';
import { ArchiveStayEntryDto } from './dto/archive-stay-entry.dto';
import {
  ManualLimitationDto,
  NotApplicableLimitationDto,
  RecomputeLimitationDto,
} from './dto/adjust-limitation.dto';
import { CreateStayEntryDto } from './dto/create-stay-entry.dto';
import { DeleteStayEntryWithDataDto } from './dto/delete-stay-entry-with-data.dto';
import {
  ListStayEntriesQueryDto,
  ListStayStatsQueryDto,
} from './dto/list-stay-entries.dto';
import { PreviewLimitationDto } from './dto/preview-limitation.dto';
import { PreviousManualLimitationQueryDto } from './dto/previous-manual-limitation.query.dto';
import { RecogniseExpiryDto } from './dto/recognise-expiry.dto';
import { RestoreStayEntryDto } from './dto/restore-stay-entry.dto';
import { StayChoicesQueryDto } from './dto/stay-choices-query.dto';
import { DeleteStayEntryQueryDto } from './dto/stay-entry-query.dto';
import {
  CorrectStayReviewDto,
  CreateStayReviewDto,
} from './dto/stay-review.dto';
import { StaySettingsChangeDto } from './dto/stay-settings.dto';
import { UpdateStayEntryDto } from './dto/update-stay-entry.dto';
import { stayChoices } from './stay-choices';
import { StayLifecycleService } from './stay-lifecycle.service';
import { StayEntryCommandService } from './stay-entry-command.service';
import { publicStayEntry, stayCaseMask } from './stay-case-mask';
import { describeStayEntry, describeStayPage } from './stay-entry-view';
import {
  registerSubjectOf,
  StayEntryQueryService,
} from './stay-entry-query.service';
import {
  STAY_SETTINGS_TRANSACTION,
  StayLimitationService,
} from './stay-limitation.service';
import { stayRowReader } from './stay-list-rows';
import { pendingActionsOf } from './stay-pending-action';
import {
  previousManualLimitationFor,
  recordOfQuery,
} from './stay-previous-manual-limitation';
import type { StayActor } from './stay-register.service';
import { StayReviewService } from './stay-review.service';

type Action =
  | 'read'
  | 'write'
  | 'edit'
  | 'delete'
  | 'restore'
  | 'recordReview'
  | 'adjustLimitation';

/** The guard of a route that serves both registers: who holds `action` of neither is refused at the door. */
const ofEitherRegister = (action: Action) =>
  RequireAnyPermissions(
    { action, subject: 'SuspensionEntry' },
    { action, subject: 'DiscontinuationEntry' },
  );

/**
 * The scope the request interceptor resolved: null for an administrator, a scope for everybody else. A request that
 * reached here without one is refused: the record helpers read "no scope" as "no restriction".
 */
function scopeOf(req: ScopedRequest): DataScope | null {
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

/** 403 unless the person holds `action` on the resource of `register` (the guard only saw "either register"). */
async function assertHoldsRegister(
  governance: CaseGovernanceService,
  prisma: PrismaService,
  user: { id: string },
  register: StayRegisterKind,
  action: Action,
): Promise<void> {
  const held = await governance.hasEntityPermission(
    prisma,
    user.id,
    registerSubjectOf(register),
    action,
  );
  if (!held) throw new ForbiddenException('Insufficient permissions');
}

/**
 * The entries of the two stay registers. Behind the `stay-register` switch (404 while it is off; the status doors keep
 * opening and closing entries, BR-26). Each register is a permission resource of its own (AC-74): the guard asks for
 * the action on either one, then the route asks for it on the register actually addressed, which is named by the
 * request or is the one of the entry. How far the permission reaches is the services'.
 */
@Controller('stay-register/entries')
@UseGuards(JwtAuthGuard, FeatureFlagGuard, PermissionsGuard)
@FeatureFlag('stay-register')
export class StayRegisterController {
  private readonly governance: CaseGovernanceService;

  constructor(
    private readonly commands: StayEntryCommandService,
    private readonly queries: StayEntryQueryService,
    private readonly prisma: PrismaService,
    private readonly reviews: StayReviewService,
    private readonly lifecycle: StayLifecycleService,
  ) {
    this.governance = new CaseGovernanceService(prisma);
  }

  /** A page of the list, each row with its limitation alert and what this person may do with it (`can`). */
  @Get()
  @ofEitherRegister('read')
  async list(
    @Query() query: ListStayEntriesQueryDto,
    @CurrentUser() user: { id: string },
    @Req() req: ScopedRequest,
  ) {
    const scope = scopeOf(req);
    await this.assertHolds(user, query.register, 'read');
    const { mask, ...page } = await this.queries.list({ id: user.id }, query);
    return describeStayPage(
      page,
      query.register,
      scope,
      this.rowReader(user),
      mask,
      await pendingActionsOf(this.prisma, page.items),
    );
  }

  /** The numbers of the cards and of the kinds of record, under the list's own condition (AC-04). Before `:id`. */
  @Get('list-stats')
  @ofEitherRegister('read')
  async listStats(
    @Query() query: ListStayStatsQueryDto,
    @CurrentUser() user: { id: string },
  ) {
    await this.assertHolds(user, query.register, 'read');
    return this.queries.listStats({ id: user.id }, query);
  }

  /**
   * One entry with what the person may do with it and its source record. The read policy inside the query service
   * decides: it gives nothing of a register the person does not read.
   */
  @Get(':id')
  @ofEitherRegister('read')
  async detail(
    @Param('id') id: string,
    @CurrentUser() user: { id: string },
    @Req() req: ScopedRequest,
  ) {
    const scope = scopeOf(req);
    const entry = await this.queries.detail({ id: user.id }, id);
    return {
      ...(await describeStayEntry(
        entry,
        scope,
        this.rowReader(user),
        await this.maskOf(user, entry.register, [entry]),
        new Date(),
        await pendingActionsOf(this.prisma, [entry]),
      )),
      // The other entries of the same decision this person may be warned of (BR-15).
      duplicates: await this.queries.duplicatesOf({ id: user.id }, entry),
      // The entry this one continues, and the one that continues it, when the person reads that register (BR-33).
      links: await this.queries.linksOf({ id: user.id }, entry),
    };
  }

  /**
   * The history of an entry, newest first (AC-21): what changed, by whom and when. The read policy inside the query
   * service decides, as for the detail; what the case policy hides from the person is blank in it.
   */
  @Get(':id/history')
  @ofEitherRegister('read')
  entryHistory(@Param('id') id: string, @CurrentUser() user: { id: string }) {
    return this.queries.entryHistory({ id: user.id }, id);
  }

  @Post()
  @ofEitherRegister('write')
  async create(
    @Body() body: CreateStayEntryDto,
    @CurrentUser() user: { id: string },
    @Req() req: ScopedRequest,
  ) {
    const scope = scopeOf(req);
    await this.assertHolds(user, body.register, 'write');
    const result = await this.commands.create(actorOf(user, req), scope, body);
    return { ...result, entry: await this.shown(user, result.entry) };
  }

  @Patch(':id')
  @ofEitherRegister('edit')
  async update(
    @Param('id') id: string,
    @Body() body: UpdateStayEntryDto,
    @CurrentUser() user: { id: string },
    @Req() req: ScopedRequest,
  ) {
    const scope = scopeOf(req);
    await this.assertHoldsOnEntry(user, id, 'edit');
    return this.shown(
      user,
      await this.commands.update(actorOf(user, req), scope, id, body),
    );
  }

  /** What the confirmation of a delete names (AC-70). */
  @Get(':id/deletion-impact')
  @ofEitherRegister('delete')
  async deletionImpact(
    @Param('id') id: string,
    @CurrentUser() user: { id: string },
    @Req() req: ScopedRequest,
  ) {
    const scope = scopeOf(req);
    await this.assertHoldsOnEntry(user, id, 'delete');
    return this.commands.deletionImpact(actorOf(user, req), scope, id);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @ofEitherRegister('delete')
  async remove(
    @Param('id') id: string,
    @Query() query: DeleteStayEntryQueryDto,
    @CurrentUser() user: { id: string },
    @Req() req: ScopedRequest,
  ) {
    const scope = scopeOf(req);
    await this.assertHoldsOnEntry(user, id, 'delete');
    return this.commands.remove(
      actorOf(user, req),
      scope,
      id,
      query.expectedUpdatedAt,
    );
  }

  /**
   * What the confirmation of a delete with data names (AC-72): the code and the rows that go with the entry. The
   * administrator alone; the service reads the role.
   */
  @Get(':id/deletion-with-data-impact')
  @ofEitherRegister('delete')
  async deletionWithDataImpact(
    @Param('id') id: string,
    @CurrentUser() user: { id: string },
    @Req() req: ScopedRequest,
  ) {
    const scope = scopeOf(req);
    await this.assertHoldsOnEntry(user, id, 'delete');
    return this.lifecycle.deletionWithDataImpact(actorOf(user, req), scope, id);
  }

  /**
   * "Xoá kèm dữ liệu" (BR-19, AC-72): the administrator deletes an entry never linked to a record, in any status, with
   * the code typed back; the accused, reviews, history, batch rows and alert marks go with it.
   */
  @Delete(':id/with-data')
  @HttpCode(HttpStatus.OK)
  @ofEitherRegister('delete')
  async removeWithData(
    @Param('id') id: string,
    @Body() body: DeleteStayEntryWithDataDto,
    @CurrentUser() user: { id: string },
    @Req() req: ScopedRequest,
  ) {
    const scope = scopeOf(req);
    await this.assertHoldsOnEntry(user, id, 'delete');
    return this.lifecycle.deleteWithData(actorOf(user, req), scope, id, body);
  }

  /**
   * "Lưu trữ" (L11, BR-19, AC-69): an entry that has ended is hidden from the live list; its status and its record do not
   * change. `edit` of the register of the entry; how far it reaches is the service's.
   */
  @Post(':id/archive')
  @HttpCode(HttpStatus.OK)
  @ofEitherRegister('edit')
  async archive(
    @Param('id') id: string,
    @Body() body: ArchiveStayEntryDto,
    @CurrentUser() user: { id: string },
    @Req() req: ScopedRequest,
  ) {
    const scope = scopeOf(req);
    await this.assertHoldsOnEntry(user, id, 'edit');
    return this.shown(
      user,
      await this.lifecycle.archive(
        actorOf(user, req),
        scope,
        id,
        body.expectedUpdatedAt,
      ),
    );
  }

  /** "Khôi phục lưu trữ": an archived entry goes back to the card of its status. */
  @Post(':id/unarchive')
  @HttpCode(HttpStatus.OK)
  @ofEitherRegister('edit')
  async unarchive(
    @Param('id') id: string,
    @Body() body: ArchiveStayEntryDto,
    @CurrentUser() user: { id: string },
    @Req() req: ScopedRequest,
  ) {
    const scope = scopeOf(req);
    await this.assertHoldsOnEntry(user, id, 'edit');
    return this.shown(
      user,
      await this.lifecycle.unarchive(
        actorOf(user, req),
        scope,
        id,
        body.expectedUpdatedAt,
      ),
    );
  }

  /** The review rows of an entry ("Rà soát"); the read policy inside the review service decides, as for the detail. */
  @Get(':id/reviews')
  @ofEitherRegister('read')
  reviewHistory(@Param('id') id: string, @CurrentUser() user: { id: string }) {
    return this.reviews.history({ id: user.id }, id);
  }

  /** "Ghi nhận rà soát" (L7). A review row has no edit nor delete route: it is add-only (BR-13). */
  @Post(':id/reviews')
  @ofEitherRegister('recordReview')
  async recordReview(
    @Param('id') id: string,
    @Body() body: CreateStayReviewDto,
    @CurrentUser() user: { id: string },
    @Req() req: ScopedRequest,
  ) {
    const scope = scopeOf(req);
    await this.assertHoldsOnEntry(user, id, 'recordReview');
    return this.reviews.record(actorOf(user, req), scope, id, body);
  }

  /** "Đính chính": the way to take back a wrong row, by adding one that names it. */
  @Post(':id/reviews/:reviewId/correction')
  @ofEitherRegister('recordReview')
  async correctReview(
    @Param('id') id: string,
    @Param('reviewId') reviewId: string,
    @Body() body: CorrectStayReviewDto,
    @CurrentUser() user: { id: string },
    @Req() req: ScopedRequest,
  ) {
    const scope = scopeOf(req);
    await this.assertHoldsOnEntry(user, id, 'recordReview');
    return this.reviews.correct(actorOf(user, req), scope, id, reviewId, body);
  }

  /**
   * "Phục hồi" (L5, S-06): `restore` of the entry's register and, for an entry linked to an incident, the right to change
   * incidents ("restore + sửa được hồ sơ gốc"); how far both reach is the command's.
   */
  @Post(':id/restore')
  @HttpCode(HttpStatus.OK)
  @ofEitherRegister('restore')
  async restore(
    @Param('id') id: string,
    @Body() body: RestoreStayEntryDto,
    @CurrentUser() user: { id: string },
    @Req() req: ScopedRequest,
  ) {
    const scope = scopeOf(req);
    const entry = await this.queries.detail({ id: user.id }, id);
    await this.assertHolds(user, entry.register, 'restore');
    const linked = entry.incidentId ? 'Incident' : entry.caseId ? 'Case' : null;
    if (
      linked &&
      !(await this.governance.hasEntityPermission(
        this.prisma,
        user.id,
        linked,
        'edit',
      ))
    )
      throw new ForbiddenException('Insufficient permissions');
    if (entry.caseId) {
      const done = await this.commands.restoreCase(
        actorOf(user, req),
        scope,
        id,
        body,
      );
      return { ...done, entry: await this.shown(user, done.entry) };
    }
    const done = await this.commands.restore(
      actorOf(user, req),
      scope,
      id,
      body,
    );
    return { ...done, entry: await this.shown(user, done.entry) };
  }

  /**
   * "Ghi nhận hết thời hiệu" (L6, S-11): `restore` of the entry's register, and the right to change the record it is
   * linked to (an incident or a case); how far both reach is the command's. A case under legal actions answers with the
   * draft action to open instead of a change.
   */
  @Post(':id/recognise-expiry')
  @HttpCode(HttpStatus.OK)
  @ofEitherRegister('restore')
  async recogniseExpiry(
    @Param('id') id: string,
    @Body() body: RecogniseExpiryDto,
    @CurrentUser() user: { id: string },
    @Req() req: ScopedRequest,
  ) {
    const scope = scopeOf(req);
    const entry = await this.queries.detail({ id: user.id }, id);
    await this.assertHolds(user, entry.register, 'restore');
    const linked = entry.incidentId ? 'Incident' : entry.caseId ? 'Case' : null;
    if (
      linked &&
      !(await this.governance.hasEntityPermission(
        this.prisma,
        user.id,
        linked,
        'edit',
      ))
    )
      throw new ForbiddenException('Insufficient permissions');
    const result = await this.commands.recogniseExpiry(
      actorOf(user, req),
      scope,
      id,
      body,
    );
    return {
      ...result,
      entry: await this.shown(user, result.entry),
      // The entry of the other register is told only to who reads it (BR-18).
      continuation:
        result.continuation &&
        (await this.queries.mayRead({ id: user.id }, result.continuation))
          ? await this.shown(user, result.continuation)
          : null,
    };
  }

  /** "Sửa tay" the last day of the limitation, with a reason (BR-09, AC-47). */
  @Post(':id/limitation/manual')
  @HttpCode(HttpStatus.OK)
  @ofEitherRegister('adjustLimitation')
  async setLimitationByHand(
    @Param('id') id: string,
    @Body() body: ManualLimitationDto,
    @CurrentUser() user: { id: string },
    @Req() req: ScopedRequest,
  ) {
    const scope = scopeOf(req);
    await this.assertHoldsOnEntry(user, id, 'adjustLimitation');
    return this.shown(
      user,
      await this.commands.adjustLimitation(actorOf(user, req), scope, id, {
        ...body,
        kind: 'MANUAL',
      }),
    );
  }

  /** "Không áp dụng thời hiệu", with a reason (BR-09, AC-48). */
  @Post(':id/limitation/not-applicable')
  @HttpCode(HttpStatus.OK)
  @ofEitherRegister('adjustLimitation')
  async markLimitationNotApplicable(
    @Param('id') id: string,
    @Body() body: NotApplicableLimitationDto,
    @CurrentUser() user: { id: string },
    @Req() req: ScopedRequest,
  ) {
    const scope = scopeOf(req);
    await this.assertHoldsOnEntry(user, id, 'adjustLimitation');
    return this.shown(
      user,
      await this.commands.adjustLimitation(actorOf(user, req), scope, id, {
        ...body,
        kind: 'NOT_APPLICABLE',
      }),
    );
  }

  /** "Tính lại theo quy tắc": the date goes back to the rule (BR-09, AC-47). */
  @Post(':id/limitation/recompute')
  @HttpCode(HttpStatus.OK)
  @ofEitherRegister('adjustLimitation')
  async recomputeLimitation(
    @Param('id') id: string,
    @Body() body: RecomputeLimitationDto,
    @CurrentUser() user: { id: string },
    @Req() req: ScopedRequest,
  ) {
    const scope = scopeOf(req);
    await this.assertHoldsOnEntry(user, id, 'adjustLimitation');
    return this.shown(
      user,
      await this.commands.adjustLimitation(actorOf(user, req), scope, id, {
        expectedUpdatedAt: body.expectedUpdatedAt,
        kind: 'RECOMPUTE',
      }),
    );
  }

  /** What `user` may not see of these entries of `register` (the case policy of their cases). */
  private maskOf(
    user: { id: string },
    register: StayRegisterKind,
    entries: readonly Pick<StayEntry, 'caseId'>[],
  ) {
    return stayCaseMask(
      this.prisma,
      user.id,
      register,
      entries.map((entry) => entry.caseId),
    );
  }

  /** An entry as a write replies it: masked like every read of it, without what only the server reads (M-2, C1). */
  private async shown(user: { id: string }, entry: StayEntry) {
    return publicStayEntry(
      (await this.maskOf(user, entry.register, [entry])).apply(entry),
    );
  }

  /** What the judging of a row asks the database, for the permissions of `user`. */
  private rowReader(user: { id: string }) {
    return stayRowReader(
      this.prisma,
      (subject, action) =>
        this.governance.hasEntityPermission(
          this.prisma,
          user.id,
          subject,
          action,
        ),
      user.id,
    );
  }

  private assertHolds(
    user: { id: string },
    register: StayRegisterKind,
    action: Action,
  ): Promise<void> {
    return assertHoldsRegister(
      this.governance,
      this.prisma,
      user,
      register,
      action,
    );
  }

  /**
   * The same for a route that names an entry. The entry is read first, under the read policy: a person who may not see
   * it (no `read` of its register, or out of reach) is told "not found" and learns nothing from the 403.
   */
  private async assertHoldsOnEntry(
    user: { id: string },
    id: string,
    action: Action,
  ): Promise<void> {
    const { register } = await this.queries.detail({ id: user.id }, id);
    await this.assertHolds(user, register, action);
  }
}

/**
 * The units and officers the pickers of a register offer (the form of an entry and the filter panel of the list), at
 * `stay-register/choices`: a controller of its own, the entries' routes all sitting under `stay-register/entries`.
 * NOT behind the switch of the register: the form of a legal action on a case offers the same units and officers, and a
 * record is suspended whether or not the register is switched on (BR-26, AC-81). Under the `read` of the register named.
 */
@Controller('stay-register/choices')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class StayChoicesController {
  private readonly governance: CaseGovernanceService;

  constructor(private readonly prisma: PrismaService) {
    this.governance = new CaseGovernanceService(prisma);
  }

  @Get()
  @ofEitherRegister('read')
  async choices(
    @Query() { register }: StayChoicesQueryDto,
    @CurrentUser() user: { id: string },
    @Req() req: ScopedRequest,
  ) {
    const scope = scopeOf(req);
    await assertHoldsRegister(
      this.governance,
      this.prisma,
      user,
      register,
      'read',
    );
    const [canCreate, canEdit] = await Promise.all(
      (['write', 'edit'] as const).map((action) =>
        this.governance.hasEntityPermission(
          this.prisma,
          user.id,
          registerSubjectOf(register),
          action,
        ),
      ),
    );
    return stayChoices(this.prisma, register, scope, user.id, {
      canCreate,
      canEdit,
    });
  }
}

/**
 * The settings block of the registers (S-12, AC-55), at `stay-register/settings`: a controller of its own because the
 * routes of `StayRegisterController` all sit under `stay-register/entries`. Behind the same switch; the permission is
 * the one of the system settings it is a block of (reading them shows the block, writing them asks the impact and
 * saves). A save is ONE transaction: a change of the years has recomputed every auto-computed date when it returns
 * (F16); the thresholds take effect at the next read, levels being computed then (BR-10).
 */
@Controller('stay-register/settings')
@UseGuards(JwtAuthGuard, FeatureFlagGuard, PermissionsGuard)
@FeatureFlag('stay-register')
export class StaySettingsController {
  constructor(
    private readonly limitation: StayLimitationService,
    private readonly prisma: PrismaService,
    @Optional() private readonly alerts?: StayAlertDispatchService,
  ) {}

  @Get()
  @RequirePermissions({ action: 'read', subject: 'Setting' })
  read() {
    return this.limitation.readSettings(this.prisma);
  }

  /** "N bản ghi sẽ đổi mức": what a change would do, refused with the codes of the save, writing nothing. */
  @Post('impact')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions({ action: 'write', subject: 'Setting' })
  impact(@Body() body: StaySettingsChangeDto) {
    return this.limitation.settingsImpact(this.prisma, body.values, new Date());
  }

  @Put()
  @RequirePermissions({ action: 'write', subject: 'Setting' })
  async save(
    @Body() body: StaySettingsChangeDto,
    @CurrentUser() user: { id: string },
    @Req() req: ScopedRequest,
  ) {
    const saved = await this.prisma.$transaction(
      (tx) => this.limitation.saveSettings(tx, actorOf(user, req), body.values),
      STAY_SETTINGS_TRANSACTION,
    );
    // The new years recomputed the dates and the new thresholds moved the levels: the bells are due at once (L9.1).
    await this.alerts?.runAfterCommand();
    return saved;
  }
}

/**
 * The date the form of an entry (and the dialog that suspends an incident) shows while it is being filled (AC-15), at
 * `stay-register/limitation`: a controller of its own, the routes of the entries all sitting under
 * `stay-register/entries`. It computes and writes nothing, with the same rule the save uses (`computeLimitation`), so
 * the screen holds no second copy of it. Open to whoever reaches a screen that shows the date: a reader of either
 * register, or a person who edits the incident or the case the dialog is opened from. NOT behind the switch of the
 * register: the dialog that suspends a record does not depend on it (SPEC L1, AC-81).
 */
@Controller('stay-register/limitation')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class StayLimitationPreviewController {
  constructor(
    private readonly limitation: StayLimitationService,
    private readonly prisma: PrismaService,
  ) {}

  @Post('preview')
  @HttpCode(HttpStatus.OK)
  @RequireAnyPermissions(
    { action: 'read', subject: 'SuspensionEntry' },
    { action: 'read', subject: 'DiscontinuationEntry' },
    { action: 'edit', subject: 'Incident' },
    { action: 'edit', subject: 'Case' },
  )
  preview(@Body() body: PreviewLimitationDto) {
    const dayOf = (value?: string | null) =>
      value ? new Date(`${value}T00:00:00.000Z`) : null;
    return this.limitation.previewLimitation(this.prisma, {
      severity: body.severity ?? null,
      occurredOn: dayOf(body.occurredOn),
      receivedOn: dayOf(body.receivedOn),
    });
  }

  /**
   * What the dialog that suspends a record AGAIN says of the limitation set by hand the time before (AC-123): a hint,
   * never a value to fill. Said only to who reads that entry and its limitation (BR-18); `null` is also the answer to
   * who may not, so it never tells a hidden entry from none.
   */
  @Get('previous-manual')
  @RequireAnyPermissions(
    { action: 'read', subject: 'SuspensionEntry' },
    { action: 'read', subject: 'DiscontinuationEntry' },
    { action: 'edit', subject: 'Incident' },
    { action: 'edit', subject: 'Case' },
  )
  async previousManual(
    @Query() query: PreviousManualLimitationQueryDto,
    @CurrentUser() user: { id: string },
  ) {
    return {
      previousManualLimitation: await previousManualLimitationFor(
        this.prisma,
        { id: user.id },
        query.register,
        recordOfQuery(query),
      ),
    };
  }
}
