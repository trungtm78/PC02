import { GUARDS_METADATA } from '@nestjs/common/constants';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  ThrottlerGuard,
  ThrottlerStorageService,
  type ThrottlerModuleOptions,
} from '@nestjs/throttler';
import { STAY_IMPORT_ERROR } from './stay-import.codes';
import { StayImportController } from './stay-import.controller';
import {
  STAY_IMPORT_PREVIEW_LIMIT,
  StayImportPreviewThrottleGuard,
} from './stay-import-preview-throttle.guard';

/**
 * AC-100, NF-06: the 11th preview of one person in a minute is refused with the code the import dialog words, another
 * person is not affected (not even from the same address), and the application-wide throttler is not the one counting.
 */
describe('the limit of the import preview route (AC-100)', () => {
  const handler = Object.getOwnPropertyDescriptor(
    StayImportController.prototype,
    'preview',
  )!.value as () => unknown;

  const storages: ThrottlerStorageService[] = [];
  afterEach(() => {
    for (const storage of storages.splice(0)) storage.onApplicationShutdown();
  });

  async function guard(
    options: ThrottlerModuleOptions = [{ ttl: 60_000, limit: 200 }],
  ) {
    const storage = new ThrottlerStorageService();
    storages.push(storage);
    const subject = new StayImportPreviewThrottleGuard(
      options,
      storage,
      new Reflector(),
    );
    await subject.onModuleInit();
    return subject;
  }

  /** One request of `userId` (from `ip`) to the preview route. */
  function requestOf(userId: string | undefined, ip = '10.0.0.1') {
    const headers: Record<string, unknown> = {};
    const context = {
      getHandler: () => handler,
      getClass: () => StayImportController,
      switchToHttp: () => ({
        getRequest: () => ({
          ip,
          headers: {},
          user: userId === undefined ? undefined : { id: userId },
        }),
        getResponse: () => ({
          header: (name: string, value: unknown) => (headers[name] = value),
        }),
      }),
    } as unknown as ExecutionContext;
    return { context, headers };
  }

  async function refusal(promise: Promise<unknown>) {
    const error = (await promise.then(
      () => {
        throw new Error('expected the preview to be refused');
      },
      (e: unknown) => e,
    )) as { getStatus(): number; getResponse(): unknown };
    return { status: error.getStatus(), body: error.getResponse() };
  }

  it('lets one person ask for 10 previews in a minute and refuses the 11th with its code', async () => {
    const subject = await guard();
    for (let call = 1; call <= STAY_IMPORT_PREVIEW_LIMIT; call += 1)
      await expect(subject.canActivate(requestOf('anh').context)).resolves.toBe(
        true,
      );

    const eleventh = await refusal(
      subject.canActivate(requestOf('anh').context),
    );

    expect(eleventh.status).toBe(429);
    expect(eleventh.body).toMatchObject({
      code: STAY_IMPORT_ERROR.PREVIEW_RATE_LIMITED,
      details: [{ limit: STAY_IMPORT_PREVIEW_LIMIT }],
    });
  });

  it('does not count another person, even from the same address', async () => {
    const subject = await guard();
    for (let call = 0; call <= STAY_IMPORT_PREVIEW_LIMIT; call += 1)
      await subject.canActivate(requestOf('anh').context).catch(() => false);

    await expect(subject.canActivate(requestOf('chi').context)).resolves.toBe(
      true,
    );
  });

  it('lets the person ask again once the minute has passed', async () => {
    jest.useFakeTimers({ now: Date.now(), doNotFake: ['nextTick'] });
    try {
      const subject = await guard();
      for (let call = 0; call < STAY_IMPORT_PREVIEW_LIMIT; call += 1)
        await subject.canActivate(requestOf('anh').context);
      await refusal(subject.canActivate(requestOf('anh').context));

      jest.advanceTimersByTime(61_000);

      await expect(subject.canActivate(requestOf('anh').context)).resolves.toBe(
        true,
      );
    } finally {
      jest.useRealTimers();
    }
  });

  it('keeps its own count apart from the application-wide throttler of the route', async () => {
    const storage = new ThrottlerStorageService();
    storages.push(storage);
    const options: ThrottlerModuleOptions = [{ ttl: 60_000, limit: 200 }];
    const global = new ThrottlerGuard(options, storage, new Reflector());
    await global.onModuleInit();
    const own = new StayImportPreviewThrottleGuard(
      options,
      storage,
      new Reflector(),
    );
    await own.onModuleInit();

    // Eleven previews from one address by eleven people: the application-wide guard (per address) lets them through,
    // and so does this one (per person).
    for (let person = 0; person <= STAY_IMPORT_PREVIEW_LIMIT; person += 1) {
      const { context } = requestOf(`person-${person}`);
      await expect(global.canActivate(context)).resolves.toBe(true);
      await expect(own.canActivate(context)).resolves.toBe(true);
    }
  });

  it('follows the application switch that turns throttling off', async () => {
    const subject = await guard({
      throttlers: [{ ttl: 60_000, limit: 200 }],
      skipIf: () => true,
    });
    for (let call = 0; call <= STAY_IMPORT_PREVIEW_LIMIT + 5; call += 1)
      await expect(subject.canActivate(requestOf('anh').context)).resolves.toBe(
        true,
      );
  });

  it('is on the preview route and on no other route of the import', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toEqual([
      StayImportPreviewThrottleGuard,
    ]);
    for (const name of ['template', 'confirm']) {
      const other = Object.getOwnPropertyDescriptor(
        StayImportController.prototype,
        name,
      )!.value as () => unknown;
      expect(Reflect.getMetadata(GUARDS_METADATA, other)).toBeUndefined();
    }
  });
});
