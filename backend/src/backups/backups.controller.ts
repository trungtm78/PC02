import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import type { AuthUser } from '../auth/interfaces/auth-user.interface';
import { FeatureFlag } from '../feature-flags/decorators/feature-flag.decorator';
import { FeatureFlagGuard } from '../feature-flags/guards/feature-flag.guard';
import { BACKUP_FEATURE } from './backup.codes';
import { BackupDrillService } from './backup-drill.service';
import { BackupHealthService } from './backup-health.service';
import { BackupRunner, type BackupActor } from './backup-runner.service';
import { BackupsQuery, runView } from './backups.query';
import {
  DeleteBackupDto,
  ListBackupsDto,
  StartBackupDto,
  StartDrillDto,
} from './dto/backups.dto';

const WRITE_THROTTLE = { default: { ttl: 60000, limit: 10 } };
const actorOf = (user: AuthUser, req: Request): BackupActor => ({
  id: user.id,
  ip: req.ip,
  userAgent: req.headers['user-agent'],
});

/**
 * Quản trị → Sao lưu. Reading needs `read:Backup`, every action `manage:Backup` (administrators only). There is no
 * download of a backup and no restore over production here: a restore is done on the server (docs/BACKUP.md).
 */
@Controller('backups')
@UseGuards(JwtAuthGuard, FeatureFlagGuard, PermissionsGuard)
@FeatureFlag(BACKUP_FEATURE)
export class BackupsController {
  constructor(
    private readonly query: BackupsQuery,
    private readonly runner: BackupRunner,
    private readonly drills: BackupDrillService,
    private readonly health: BackupHealthService,
  ) {}

  @Get('overview')
  @RequirePermissions({ action: 'read', subject: 'Backup' })
  overview() {
    return this.query.overview();
  }

  @Get('runs')
  @RequirePermissions({ action: 'read', subject: 'Backup' })
  list(@Query() q: ListBackupsDto) {
    return this.query.list(q.page, q.pageSize);
  }

  @Get('runs/:id')
  @RequirePermissions({ action: 'read', subject: 'Backup' })
  detail(@Param('id') id: string) {
    return this.query.detail(id);
  }

  /** "Sao lưu ngay": answers as soon as the run holds the turn (202); the run goes on in the background. */
  @Post('runs')
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle(WRITE_THROTTLE)
  @RequirePermissions({ action: 'manage', subject: 'Backup' })
  async start(
    @Body() dto: StartBackupDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    const { run, done } = await this.runner.start(
      'MANUAL',
      actorOf(user, req),
      dto.reason,
    );
    void done.then(() => this.health.check()).catch(() => undefined);
    return runView(run);
  }

  @Post('runs/:id/cancel')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle(WRITE_THROTTLE)
  @RequirePermissions({ action: 'manage', subject: 'Backup' })
  async cancel(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    await this.runner.cancel(id, actorOf(user, req));
  }

  @Delete('runs/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle(WRITE_THROTTLE)
  @RequirePermissions({ action: 'manage', subject: 'Backup' })
  async remove(
    @Param('id') id: string,
    @Body() dto: DeleteBackupDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    await this.runner.deleteManual(id, dto.confirm, actorOf(user, req));
  }

  /** "Thử khôi phục ngay" (default: the newest run whose files are still here). */
  @Post('drills')
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle(WRITE_THROTTLE)
  @RequirePermissions({ action: 'manage', subject: 'Backup' })
  async drill(
    @Body() dto: StartDrillDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    const { drill, done } = await this.drills.start(
      dto.runId,
      actorOf(user, req),
    );
    void done.then(() => this.health.check()).catch(() => undefined);
    return drill;
  }
}
