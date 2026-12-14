import { Injectable, Logger, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { StayAlertDispatchService } from './stay-alert.dispatch';

const SWITCH = 'stay-register';

/**
 * The 07:00 trigger (Viet Nam time) of the bells of the suspension register (SPEC L9.1). A job of its own: it shares no
 * promise, query or failure with the other schedulers. Nothing runs while the register is switched off. What is told
 * and when is `StayAlertDispatchService.run`; a run that fails is caught and logged, taken back whole, and the next
 * day's run tells what was due. A run that is still going when the next is asked for (it never is at one a day, but a
 * manual call can overlap) is not started twice in the same process; across processes the unique sent mark keeps a
 * person from being told twice.
 *
 * Changing the thresholds or the years in the settings needs no job of its own (Task 34): the run of the next 07:00
 * tells the bells by the new levels.
 */
@Injectable()
export class StayAlertScheduler {
  private readonly logger = new Logger(StayAlertScheduler.name);
  private running = false;

  constructor(
    private readonly dispatch: StayAlertDispatchService,
    @Optional() private readonly flags?: FeatureFlagsService,
  ) {}

  @Cron('0 7 * * *', {
    name: 'stay-alerts-0700',
    timeZone: 'Asia/Ho_Chi_Minh',
  })
  async run(now: Date = new Date()): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      if (this.flags && !(await this.flags.isEnabled(SWITCH))) return;
      const result = await this.dispatch.run(now);
      if (result.skipped) {
        this.logger.warn(
          'Stay alerts not run: permissions by team are not enforced',
        );
        return;
      }
      this.logger.log(
        `Stay alerts: ${result.levelChanges} level changes, ${result.marks} marks, ${result.notifications} notifications`,
      );
    } catch (error) {
      this.logger.error('Stay alerts run failed', error);
    } finally {
      this.running = false;
    }
  }
}
