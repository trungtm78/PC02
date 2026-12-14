import 'reflect-metadata';
import {
  GUARDS_METADATA,
  HTTP_CODE_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';
import { ANY_PERMISSIONS_KEY } from '../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { FEATURE_FLAG_KEY } from '../feature-flags/decorators/feature-flag.decorator';
import { FeatureFlagGuard } from '../feature-flags/guards/feature-flag.guard';
import type { PrismaService } from '../prisma/prisma.service';
import type { StayLimitationService } from './stay-limitation.service';
import { StayLimitationPreviewController } from './stay-register.controller';

/**
 * The preview of the limitation (AC-15): the form asks it whenever the classification or a day changes. One rule, the
 * server's; nothing is written, so the route is a POST only because the cells travel in a body.
 */
const handler = Object.getOwnPropertyDescriptor(
  StayLimitationPreviewController.prototype,
  'preview',
)!.value as object;

describe('StayLimitationPreviewController: what the route declares', () => {
  it('sits at stay-register/limitation, behind sign-in, the feature switch and the permission guard', () => {
    expect(
      Reflect.getMetadata(PATH_METADATA, StayLimitationPreviewController),
    ).toBe('stay-register/limitation');
    expect(
      Reflect.getMetadata(GUARDS_METADATA, StayLimitationPreviewController),
    ).toEqual([JwtAuthGuard, FeatureFlagGuard, PermissionsGuard]);
    expect(
      Reflect.getMetadata(FEATURE_FLAG_KEY, StayLimitationPreviewController),
    ).toBe('stay-register');
  });

  it('is POST preview, answers 200, and asks one of the rights that lead to a screen showing the date', () => {
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(
      RequestMethod.POST,
    );
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe('preview');
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, handler)).toBe(200);
    expect(Reflect.getMetadata(ANY_PERMISSIONS_KEY, handler)).toEqual([
      { action: 'read', subject: 'SuspensionEntry' },
      { action: 'read', subject: 'DiscontinuationEntry' },
      { action: 'edit', subject: 'Incident' },
      { action: 'edit', subject: 'Case' },
    ]);
  });
});

describe('StayLimitationPreviewController: what it does', () => {
  const prisma = { prisma: true } as unknown as PrismaService;
  const limitation = {
    previewLimitation: jest.fn().mockResolvedValue({ status: 'COMPUTED' }),
  };
  const controller = new StayLimitationPreviewController(
    limitation as unknown as StayLimitationService,
    prisma,
  );

  it('computes with the cells sent, as calendar days, and writes nothing', async () => {
    await expect(
      controller.preview({
        severity: 'NGHIEM_TRONG',
        occurredOn: '2018-03-08',
        receivedOn: null,
      }),
    ).resolves.toEqual({ status: 'COMPUTED' });
    expect(limitation.previewLimitation).toHaveBeenCalledWith(prisma, {
      severity: 'NGHIEM_TRONG',
      occurredOn: new Date('2018-03-08T00:00:00.000Z'),
      receivedOn: null,
    });
  });

  it('reads a cell left out as empty', async () => {
    await controller.preview({});
    expect(limitation.previewLimitation).toHaveBeenLastCalledWith(prisma, {
      severity: null,
      occurredOn: null,
      receivedOn: null,
    });
  });
});
