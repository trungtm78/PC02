import 'reflect-metadata';
import type { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import type {
  StayAlertDispatchService,
  StayAlertRun,
} from './stay-alert.dispatch';
import { StayAlertScheduler } from './stay-alert.scheduler';

const RAN: StayAlertRun = {
  skipped: false,
  levelChanges: 1,
  items: 1,
  marks: 1,
  notifications: 1,
};

function make(
  dispatch: Partial<StayAlertDispatchService>,
  enabled: boolean | undefined,
) {
  const flags =
    enabled === undefined
      ? undefined
      : ({
          isEnabled: jest.fn().mockResolvedValue(enabled),
        } as unknown as FeatureFlagsService);
  return new StayAlertScheduler(dispatch as StayAlertDispatchService, flags);
}

describe('StayAlertScheduler', () => {
  it('runs at 07:00 Viet Nam time every day (L9.1)', () => {
    const run = Object.getOwnPropertyDescriptor(
      StayAlertScheduler.prototype,
      'run',
    )?.value as object;
    const cron = Reflect.getMetadata('SCHEDULE_CRON_OPTIONS', run) as {
      cronTime: string;
      timeZone: string;
    };
    expect(cron).toMatchObject({
      cronTime: '0 7 * * *',
      timeZone: 'Asia/Ho_Chi_Minh',
    });
  });

  it('runs the whole register with the clock given', async () => {
    const run = jest.fn().mockResolvedValue(RAN);
    const now = new Date('2026-12-14T00:00:00.000Z');
    await make({ run }, true).run(now);
    expect(run).toHaveBeenCalledWith(now);
  });

  it('does nothing while the register is switched off', async () => {
    const run = jest.fn();
    await make({ run }, false).run();
    expect(run).not.toHaveBeenCalled();
  });

  it('a failing run is caught: the scheduler never throws, and the next call runs again', async () => {
    const run = jest
      .fn()
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValue(RAN);
    const scheduler = make({ run }, undefined);
    await expect(scheduler.run()).resolves.toBeUndefined();
    await scheduler.run();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('a run asked for while one is going is not started twice', async () => {
    let finish: (value: StayAlertRun) => void = () => undefined;
    const run = jest.fn(
      () => new Promise<StayAlertRun>((resolve) => (finish = resolve)),
    );
    const scheduler = make({ run }, undefined);
    const first = scheduler.run();
    await scheduler.run();
    expect(run).toHaveBeenCalledTimes(1);
    finish(RAN);
    await first;
  });

  it('bells not addressable: warned, nothing thrown', async () => {
    const run = jest.fn().mockResolvedValue({ ...RAN, skipped: true });
    await expect(make({ run }, undefined).run()).resolves.toBeUndefined();
  });
});
