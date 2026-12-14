import { Injectable, type ExecutionContext } from '@nestjs/common';
import { ThrottlerGuard, type ThrottlerLimitDetail } from '@nestjs/throttler';
import type { AuthUser } from '../../auth/interfaces/auth-user.interface';
import { STAY_IMPORT_ERROR } from './stay-import.codes';
import { refuse } from './stay-import.file';

/** AC-100, NF-06: the previews one person may ask for in a minute. */
export const STAY_IMPORT_PREVIEW_LIMIT = 10;
export const STAY_IMPORT_PREVIEW_WINDOW_MS = 60_000;

/** The name of this guard's own throttler: the application-wide one (`default`, per address) is left alone. */
const THROTTLER_NAME = 'stayImportPreview';

/**
 * The limit of the preview route of the Excel import (AC-100): `STAY_IMPORT_PREVIEW_LIMIT` calls a minute for each
 * PERSON, refused with the code `STAY_IMPORT_PREVIEW_RATE_LIMITED` the import dialog words ("thử lại sau"), never a bare
 * 429.
 *
 * It is a throttler of its own, counted by the person and not by the address: the application-wide throttler counts per
 * address, so with the usual `@Throttle` a whole office behind one address would share ten previews a minute, and the
 * refusal would be the application's plain 429 without a code. Here another person is not affected, whatever their
 * address. It reads the same storage and the same switch (`skipIf`, `THROTTLE_DISABLE`) as the rest of the application.
 */
@Injectable()
export class StayImportPreviewThrottleGuard extends ThrottlerGuard {
  override async onModuleInit(): Promise<void> {
    await super.onModuleInit();
    this.throttlers = [
      {
        name: THROTTLER_NAME,
        ttl: STAY_IMPORT_PREVIEW_WINDOW_MS,
        limit: STAY_IMPORT_PREVIEW_LIMIT,
      },
    ];
  }

  protected override getTracker(req: Record<string, unknown>): Promise<string> {
    const user = req['user'] as AuthUser | undefined;
    return Promise.resolve(
      user?.id ?? (req['ip'] as string | undefined) ?? 'unknown',
    );
  }

  protected override throwThrottlingException(
    _context: ExecutionContext,
    detail: ThrottlerLimitDetail,
  ): Promise<void> {
    return refuse(STAY_IMPORT_ERROR.PREVIEW_RATE_LIMITED, {
      limit: detail.limit,
      retryAfterSeconds: detail.timeToBlockExpire,
    });
  }
}
