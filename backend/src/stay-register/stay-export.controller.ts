import {
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequireAnyPermissions } from '../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import type { ScopedRequest } from '../auth/interfaces/scoped-request.interface';
import { CaseGovernanceService } from '../cases/governance/case-governance.service';
import { FeatureFlag } from '../feature-flags/decorators/feature-flag.decorator';
import { FeatureFlagGuard } from '../feature-flags/guards/feature-flag.guard';
import { PrismaService } from '../prisma/prisma.service';
import { ExportStayEntriesQueryDto } from './dto/export-stay-entries.dto';
import { registerSubjectOf } from './stay-entry-query.service';
import { StayExportService } from './stay-export.service';
import type { StayActor } from './stay-register.service';

/** The permission a route of this controller asks of the register it names (the guard only saw "either register"). */
type ExportAction = 'read' | 'exportFull';

const ofEitherRegister = (action: ExportAction) =>
  RequireAnyPermissions(
    { action, subject: 'SuspensionEntry' },
    { action, subject: 'DiscontinuationEntry' },
  );

/**
 * The Excel exports of the two stay registers (AC-08, AC-75). At `stay-register/export`, a controller of its own: the
 * routes of `StayRegisterController` all sit under `stay-register/entries`, where `:id` would take "export" for an id.
 * "Danh sách" and "Theo mẫu sổ" ask `read` of the register named; "Đầy đủ" asks `exportFull` of it (the template of the custody officer
 * has none). Both read the rows THE list reads; what the person may not see is not in the file.
 */
@Controller('stay-register/export')
@UseGuards(JwtAuthGuard, FeatureFlagGuard, PermissionsGuard)
@FeatureFlag('stay-register')
export class StayExportController {
  private readonly governance: CaseGovernanceService;

  constructor(
    private readonly exports: StayExportService,
    private readonly prisma: PrismaService,
  ) {
    this.governance = new CaseGovernanceService(prisma);
  }

  /** The columns on the screen, the rows of the list under its filters, search and order. */
  @Get('list')
  @HttpCode(HttpStatus.OK)
  @ofEitherRegister('read')
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  async list(
    @Query() query: ExportStayEntriesQueryDto,
    @CurrentUser() user: { id: string },
    @Req() req: ScopedRequest,
    @Res() res: Response,
  ): Promise<void> {
    await this.assertHolds(user, query, 'read');
    await this.exports.exportList(actorOf(user, req), query, query.cot, res);
  }

  /** The rows of the list laid out as the import sheet of the register, to be filled in and imported again. */
  @Get('layout')
  @HttpCode(HttpStatus.OK)
  @ofEitherRegister('read')
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  async layout(
    @Query() query: ExportStayEntriesQueryDto,
    @CurrentUser() user: { id: string },
    @Req() req: ScopedRequest,
    @Res() res: Response,
  ): Promise<void> {
    await this.assertHolds(user, query, 'read');
    await this.exports.exportLayout(actorOf(user, req), query, res);
  }

  /** Every field of the entries, their accused and their reviews. */
  @Get('full')
  @HttpCode(HttpStatus.OK)
  @ofEitherRegister('exportFull')
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  async full(
    @Query() query: ExportStayEntriesQueryDto,
    @CurrentUser() user: { id: string },
    @Req() req: ScopedRequest,
    @Res() res: Response,
  ): Promise<void> {
    await this.assertHolds(user, query, 'exportFull');
    await this.exports.exportFull(actorOf(user, req), scopeOf(req), query, res);
  }

  private async assertHolds(
    user: { id: string },
    query: ExportStayEntriesQueryDto,
    action: ExportAction,
  ): Promise<void> {
    const held = await this.governance.hasEntityPermission(
      this.prisma,
      user.id,
      registerSubjectOf(query.register),
      action,
    );
    if (!held) throw new ForbiddenException('Insufficient permissions');
  }
}

function actorOf(user: { id: string }, req: ScopedRequest): StayActor {
  return {
    id: user.id,
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  };
}

/** The scope the request interceptor resolved: null for an administrator; a request without one is refused. */
function scopeOf(req: ScopedRequest) {
  if (req.dataScope === undefined)
    throw new ForbiddenException('Insufficient permissions');
  return req.dataScope;
}
