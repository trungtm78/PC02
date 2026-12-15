import {
  Controller,
  ForbiddenException,
  Get,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { StayRecordKind } from '@prisma/client';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequireAnyPermissions } from '../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import type { ScopedRequest } from '../auth/interfaces/scoped-request.interface';
import { CaseGovernanceService } from '../cases/governance/case-governance.service';
import { FeatureFlag } from '../feature-flags/decorators/feature-flag.decorator';
import { FeatureFlagGuard } from '../feature-flags/guards/feature-flag.guard';
import { PrismaService } from '../prisma/prisma.service';
import { EligibleRecordsQueryDto } from './dto/eligible-records-query.dto';
import { registerSubjectOf } from './stay-entry-query.service';
import { StayEligibleRecordsService } from './stay-eligible-records.service';

/**
 * "Thêm từ hồ sơ" (AC-29), at `stay-register/eligible-records`: the records the register may take now, to type-to-search.
 * Behind the `stay-register` switch. The person must be able to ADD to the register asked (`write`) and to change the
 * kind of record asked (`edit` of the incident or the case: the dialog that follows writes it); how far the second
 * reaches is the person's edit scope, which the query applies.
 */
@Controller('stay-register/eligible-records')
@UseGuards(JwtAuthGuard, FeatureFlagGuard, PermissionsGuard)
@FeatureFlag('stay-register')
export class StayEligibleRecordsController {
  private readonly governance: CaseGovernanceService;

  constructor(
    private readonly records: StayEligibleRecordsService,
    private readonly prisma: PrismaService,
  ) {
    this.governance = new CaseGovernanceService(prisma);
  }

  @Get()
  @RequireAnyPermissions(
    { action: 'write', subject: 'SuspensionEntry' },
    { action: 'write', subject: 'DiscontinuationEntry' },
  )
  async find(
    @Query() query: EligibleRecordsQueryDto,
    @CurrentUser() user: { id: string },
    @Req() req: ScopedRequest,
  ) {
    // A request that reached here without a resolved scope is refused: "no scope" would read as "no restriction".
    if (req.dataScope === undefined)
      throw new ForbiddenException('Insufficient permissions');
    const [addsToRegister, changesRecord] = await Promise.all([
      this.governance.hasEntityPermission(
        this.prisma,
        user.id,
        registerSubjectOf(query.register),
        'write',
      ),
      this.governance.hasEntityPermission(
        this.prisma,
        user.id,
        query.recordKind === StayRecordKind.INCIDENT ? 'Incident' : 'Case',
        'edit',
      ),
    ]);
    if (!addsToRegister || !changesRecord)
      throw new ForbiddenException('Insufficient permissions');
    return this.records.find({ id: user.id }, req.dataScope, query);
  }
}
