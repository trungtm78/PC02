import { Injectable, Logger, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { BACKUP_FEATURE } from './backup.codes';
import { BackupDrillService } from './backup-drill.service';
import { BackupHealthService } from './backup-health.service';
import { BackupRunner } from './backup-runner.service';

/**
 * The clock of the backup system (Viet Nam time): the daily backup at 02:30 then the retention rule, a restore drill
 * every Sunday at 03:30, and a health check at 09:00 (also after every run and drill). Each job catches its own
 * failure: the health check is what turns a failure into a notice for the administrators.
 */
@Injectable()
export class BackupsScheduler {
  private readonly logger = new Logger(BackupsScheduler.name);

  constructor(
    private readonly runner: BackupRunner,
    private readonly drills: BackupDrillService,
    private readonly health: BackupHealthService,
    @Optional() private readonly flags?: FeatureFlagsService,
  ) {}

  private async enabled(): Promise<boolean> {
    return !this.flags || (await this.flags.isEnabled(BACKUP_FEATURE));
  }

  @Cron('30 2 * * *', { timeZone: 'Asia/Ho_Chi_Minh' })
  async daily(): Promise<void> {
    if (!(await this.enabled())) return;
    try {
      const { done } = await this.runner.start('DAILY');
      const run = await done;
      this.logger.log(`Daily backup ${run.id}: ${run.status}`);
      await this.runner.prune();
    } catch (error) {
      this.logger.error('Daily backup could not run', error);
    }
    await this.health.check();
  }

  @Cron('30 3 * * 0', { timeZone: 'Asia/Ho_Chi_Minh' })
  async weeklyDrill(): Promise<void> {
    if (!(await this.enabled())) return;
    try {
      const { done } = await this.drills.start(undefined);
      const drill = await done;
      this.logger.log(`Weekly restore drill ${drill.id}: ${drill.status}`);
    } catch (error) {
      this.logger.error('Weekly restore drill could not run', error);
    }
    await this.health.check();
  }

  @Cron('0 9 * * *', { timeZone: 'Asia/Ho_Chi_Minh' })
  async morningCheck(): Promise<void> {
    if (!(await this.enabled())) return;
    await this.health.check();
  }
}
