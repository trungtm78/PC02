import { ConfigModule } from '@nestjs/config';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ScheduleModule } from '@nestjs/schedule';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthzModule } from '../authz/authz.module';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { MetricsModule } from '../metrics/metrics.module';
import { PrismaModule } from '../prisma/prisma.module';
import { PrismaService } from '../prisma/prisma.service';
import { StayCaseActionService } from './stay-case-action.service';
import { StayEntryCommandService } from './stay-entry-command.service';
import { StayRegisterModule } from './stay-register.module';
import { StayRegisterService } from './stay-register.service';

describe('StayRegisterModule wiring', () => {
  it('lists each controller once (a repeated entry is a silent typo: Nest keys controllers by class)', () => {
    const controllers = Reflect.getMetadata(
      'controllers',
      StayRegisterModule,
    ) as { name: string }[] | undefined;
    expect(controllers?.length ?? 0).toBeGreaterThan(0);
    const repeated = (controllers ?? []).filter(
      (controller, at) => (controllers ?? []).indexOf(controller) !== at,
    );
    expect(repeated.map((controller) => controller.name)).toEqual([]);
  });

  it('builds with the real Nest container and exports the one door of the register', async () => {
    const module = await Test.createTestingModule({
      // What `AppModule` makes global, which the modules the door depends on (the deadline rules, the processing flow)
      // read: the configuration, the throttler, the scheduler, the events, and the four @Global modules.
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        ThrottlerModule.forRoot({ throttlers: [{ ttl: 60000, limit: 200 }] }),
        ScheduleModule.forRoot(),
        EventEmitterModule.forRoot({ global: true }),
        PrismaModule,
        FeatureFlagsModule,
        MetricsModule,
        AuthzModule,
        StayRegisterModule,
      ],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .compile();
    expect(module.get(StayRegisterService)).toBeInstanceOf(StayRegisterService);
    await module.close();
  });
  it('gives the commands of an entry the service that drafts the legal actions of a case (a class loaded in a cycle must still be injected)', async () => {
    const module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        ThrottlerModule.forRoot({ throttlers: [{ ttl: 60000, limit: 200 }] }),
        ScheduleModule.forRoot(),
        EventEmitterModule.forRoot({ global: true }),
        PrismaModule,
        FeatureFlagsModule,
        MetricsModule,
        AuthzModule,
        StayRegisterModule,
      ],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .compile();
    // `restoreCase` and `recogniseExpiry` of a case under legal actions throw without it: the dependency is optional, so
    // an undefined one is not a start-up error, it is a 500 at the first restoration of a case.
    expect(
      (module.get(StayEntryCommandService) as unknown as Record<string, unknown>)
        .caseActions,
    ).toBeInstanceOf(StayCaseActionService);
    await module.close();
  });
});
