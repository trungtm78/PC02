import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { StayRecordKind, type StayEntry } from '@prisma/client';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequireAnyPermissions } from '../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import type { ScopedRequest } from '../auth/interfaces/scoped-request.interface';
import { CaseGovernanceService } from '../cases/governance/case-governance.service';
import { FeatureFlag } from '../feature-flags/decorators/feature-flag.decorator';
import { FeatureFlagGuard } from '../feature-flags/guards/feature-flag.guard';
import { PrismaService } from '../prisma/prisma.service';
import {
  AttachableRecordsQueryDto,
  AttachStayEntryDto,
  MergeComparisonQueryDto,
  MergeStayEntryDto,
} from './dto/stay-link.dto';
import { RestoreStayEntryDto } from './dto/restore-stay-entry.dto';
import { publicStayEntry, stayCaseMask } from './stay-case-mask';
import {
  registerSubjectOf,
  StayEntryQueryService,
} from './stay-entry-query.service';
import { StayLinkService } from './stay-link.service';
import type { StayActor } from './stay-register.service';

const EDIT_EITHER_REGISTER = RequireAnyPermissions(
  { action: 'edit', subject: 'SuspensionEntry' },
  { action: 'edit', subject: 'DiscontinuationEntry' },
);

const RESTORE_EITHER_REGISTER = RequireAnyPermissions(
  { action: 'restore', subject: 'SuspensionEntry' },
  { action: 'restore', subject: 'DiscontinuationEntry' },
);

/**
 * "Gắn hồ sơ gốc" and "Gộp" (L8, S-09, BR-16, AC-18, AC-67, AC-68), under the entry they act on. Behind the
 * `stay-register` switch. The person needs `edit` of the register of the entry AND of the kind of record it is about
 * ("sửa được hồ sơ gốc", the matrix of section 2); how far each reaches is the service's. An entry the person may not
 * read is "not found" before anything is asked of the permissions.
 */
@Controller('stay-register/entries/:id')
@UseGuards(JwtAuthGuard, FeatureFlagGuard, PermissionsGuard)
@FeatureFlag('stay-register')
export class StayLinkController {
  private readonly governance: CaseGovernanceService;

  constructor(
    private readonly links: StayLinkService,
    private readonly queries: StayEntryQueryService,
    private readonly prisma: PrismaService,
  ) {
    this.governance = new CaseGovernanceService(prisma);
  }

  /** The records the entry may be attached to (or merged into), to type-to-search. */
  @Get('attachable-records')
  @EDIT_EITHER_REGISTER
  async attachable(
    @Param('id') id: string,
    @Query() query: AttachableRecordsQueryDto,
    @CurrentUser() user: { id: string },
    @Req() req: ScopedRequest,
  ) {
    await this.assertMayLink(user, id);
    return this.links.attachableRecords(
      actorOf(user, req),
      scopeOf(req),
      id,
      query.q ?? '',
    );
  }

  /** The entry next to the entry in force of the record, cell by cell: what a merge would do. */
  @Get('merge-comparison')
  @EDIT_EITHER_REGISTER
  async comparison(
    @Param('id') id: string,
    @Query() query: MergeComparisonQueryDto,
    @CurrentUser() user: { id: string },
    @Req() req: ScopedRequest,
  ) {
    await this.assertMayLink(user, id);
    return this.links.compare(
      actorOf(user, req),
      scopeOf(req),
      id,
      query.recordId,
    );
  }

  @Post('attach')
  @HttpCode(HttpStatus.OK)
  @EDIT_EITHER_REGISTER
  async attach(
    @Param('id') id: string,
    @Body() body: AttachStayEntryDto,
    @CurrentUser() user: { id: string },
    @Req() req: ScopedRequest,
  ) {
    await this.assertMayLink(user, id);
    const done = await this.links.attach(
      actorOf(user, req),
      scopeOf(req),
      id,
      body,
    );
    return { ...done, entry: await this.shown(user, done.entry) };
  }

  @Post('merge')
  @HttpCode(HttpStatus.OK)
  @EDIT_EITHER_REGISTER
  async merge(
    @Param('id') id: string,
    @Body() body: MergeStayEntryDto,
    @CurrentUser() user: { id: string },
    @Req() req: ScopedRequest,
  ) {
    await this.assertMayLink(user, id);
    const done = await this.links.merge(
      actorOf(user, req),
      scopeOf(req),
      id,
      body,
    );
    return {
      merged: await this.shown(user, done.merged),
      target: await this.shown(user, done.target),
    };
  }

  /**
   * "Tạo hồ sơ mới từ bản ghi này" (BR-17, AC-39): restores an entry that has no record by making one. `restore` of the
   * register and the right to create the kind of record (`write`, as `POST /incidents` and `POST /cases` ask); without
   * it the person is told no (the screen does not offer the choice).
   */
  @Post('restore-new-record')
  @HttpCode(HttpStatus.OK)
  @RESTORE_EITHER_REGISTER
  async restoreNew(
    @Param('id') id: string,
    @Body() body: RestoreStayEntryDto,
    @CurrentUser() user: { id: string },
    @Req() req: ScopedRequest,
  ) {
    const { register, recordKind } = await this.queries.detail(
      { id: user.id },
      id,
    );
    const [restores, creates] = await Promise.all([
      this.governance.hasEntityPermission(
        this.prisma,
        user.id,
        registerSubjectOf(register),
        'restore',
      ),
      this.governance.hasEntityPermission(
        this.prisma,
        user.id,
        recordKind === StayRecordKind.INCIDENT ? 'Incident' : 'Case',
        'write',
      ),
    ]);
    if (!restores || !creates)
      throw new ForbiddenException('Insufficient permissions');
    const done = await this.links.restoreWithNewRecord(
      actorOf(user, req),
      scopeOf(req),
      id,
      body,
    );
    return { ...done, entry: await this.shown(user, done.entry) };
  }

  /** `edit` of the register of the entry and of the kind of record it is about; the entry is read under the read policy first. */
  private async assertMayLink(user: { id: string }, id: string): Promise<void> {
    const { register, recordKind } = await this.queries.detail(
      { id: user.id },
      id,
    );
    const [editsRegister, editsRecord] = await Promise.all([
      this.governance.hasEntityPermission(
        this.prisma,
        user.id,
        registerSubjectOf(register),
        'edit',
      ),
      this.governance.hasEntityPermission(
        this.prisma,
        user.id,
        recordKind === StayRecordKind.INCIDENT ? 'Incident' : 'Case',
        'edit',
      ),
    ]);
    if (!editsRegister || !editsRecord)
      throw new ForbiddenException('Insufficient permissions');
  }

  /** An entry as a write replies it: masked like every read of it, and without the columns kept only for the server (M-2). */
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
