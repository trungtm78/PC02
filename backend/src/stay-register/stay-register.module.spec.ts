import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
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
  // AuthService reads the JWT key files in its constructor and CI has no `./keys/private.pem` (git-ignored): write
  // a throw-away pair so the real container builds on every machine, as `app.bootstrap.spec.ts` does.
  let privatePath: string;
  let publicPath: string;
  beforeAll(() => {
    const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    });
    privatePath = path.join(
      os.tmpdir(),
      `pc02-stay-module-priv-${process.pid}.pem`,
    );
    publicPath = path.join(
      os.tmpdir(),
      `pc02-stay-module-pub-${process.pid}.pem`,
    );
    fs.writeFileSync(privatePath, privateKey);
    fs.writeFileSync(publicPath, publicKey);
    process.env.JWT_PRIVATE_KEY_PATH = privatePath;
    process.env.JWT_PUBLIC_KEY_PATH = publicPath;
  });
  afterAll(() => {
    for (const file of [privatePath, publicPath]) {
      try {
        if (file) fs.unlinkSync(file);
      } catch {
        /* already gone */
      }
    }
  });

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
      Reflect.get(module.get(StayEntryCommandService), 'caseActions'),
    ).toBeInstanceOf(StayCaseActionService);
    await module.close();
  });
});
