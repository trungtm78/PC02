import {
  Body,
  Controller,
  ForbiddenException,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequireAnyPermissions } from '../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import type { ScopedRequest } from '../auth/interfaces/scoped-request.interface';
import { FeatureFlag } from '../feature-flags/decorators/feature-flag.decorator';
import { FeatureFlagGuard } from '../feature-flags/guards/feature-flag.guard';
import { BulkDeleteStayEntriesDto } from './dto/bulk-delete-stay-entries.dto';
import { StayBulkService } from './stay-bulk.service';
import type { StayActor } from './stay-register.service';

/**
 * The commands on several rows of the list at once, at `stay-register/bulk` (a controller of its own: the routes of
 * `StayRegisterController` all sit under `stay-register/entries`, where `:id` would take "bulk" for an id). The guard
 * asks for `delete` on either register; the service asks it again, row by row, for the register of each row.
 */
@Controller('stay-register/bulk')
@UseGuards(JwtAuthGuard, FeatureFlagGuard, PermissionsGuard)
@FeatureFlag('stay-register')
export class StayBulkController {
  constructor(private readonly bulk: StayBulkService) {}

  /** The rows that were deleted and, for each one that was not, the code of why (the others are not stopped). */
  @Post('delete')
  @HttpCode(HttpStatus.OK)
  @RequireAnyPermissions(
    { action: 'delete', subject: 'SuspensionEntry' },
    { action: 'delete', subject: 'DiscontinuationEntry' },
  )
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  deleteMany(
    @Body() body: BulkDeleteStayEntriesDto,
    @CurrentUser() user: { id: string },
    @Req() req: ScopedRequest,
  ) {
    // A request that reached here without a scope is refused: the record helpers read "no scope" as "no restriction".
    if (req.dataScope === undefined)
      throw new ForbiddenException('Insufficient permissions');
    const actor: StayActor = {
      id: user.id,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    };
    return this.bulk.deleteMany(actor, req.dataScope, body.items);
  }
}
