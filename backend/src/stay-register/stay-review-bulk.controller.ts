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
import { BulkCreateStayReviewDto } from './dto/stay-review.dto';
import type { StayActor } from './stay-register.service';
import { StayReviewService } from './stay-review.service';

/**
 * "Ghi nhận rà soát" of several rows of the list at once, at `stay-register/reviews/bulk` (a controller of its own: the
 * routes of `StayRegisterController` all sit under `stay-register/entries`). The guard asks for `recordReview` on either
 * register; the service asks it again, row by row, for the register of each row.
 */
@Controller('stay-register/reviews')
@UseGuards(JwtAuthGuard, FeatureFlagGuard, PermissionsGuard)
@FeatureFlag('stay-register')
export class StayReviewBulkController {
  constructor(private readonly reviews: StayReviewService) {}

  /** The rows that took the review and, for each one that did not, the code of why (the others are not stopped). */
  @Post('bulk')
  @HttpCode(HttpStatus.OK)
  @RequireAnyPermissions(
    { action: 'recordReview', subject: 'SuspensionEntry' },
    { action: 'recordReview', subject: 'DiscontinuationEntry' },
  )
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  recordMany(
    @Body() body: BulkCreateStayReviewDto,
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
    return this.reviews.recordMany(actor, req.dataScope, body);
  }
}
