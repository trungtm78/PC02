import 'reflect-metadata';
import {
  GUARDS_METADATA,
  HTTP_CODE_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { BadRequestException, RequestMethod } from '@nestjs/common';
import { ANY_PERMISSIONS_KEY } from '../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { FEATURE_FLAG_KEY } from '../feature-flags/decorators/feature-flag.decorator';
import { FeatureFlagGuard } from '../feature-flags/guards/feature-flag.guard';
import type { PrismaService } from '../prisma/prisma.service';
import type { StayLimitationService } from './stay-limitation.service';
import {
  previousManualLimitationFor,
  recordOfQuery,
} from './stay-previous-manual-limitation';
import { StayLimitationPreviewController } from './stay-register.controller';

jest.mock('./stay-previous-manual-limitation', () => ({
  ...jest.requireActual<object>('./stay-previous-manual-limitation'),
  previousManualLimitationFor: jest.fn(),
}));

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

describe('StayLimitationPreviewController: the limitation set by hand the time before (AC-123)', () => {
  const handlerOf = Object.getOwnPropertyDescriptor(
    StayLimitationPreviewController.prototype,
    'previousManual',
  )?.value as object;
  const prisma = { prisma: true } as unknown as PrismaService;
  const controller = new StayLimitationPreviewController(
    {} as unknown as StayLimitationService,
    prisma,
  );
  const ask = jest.mocked(previousManualLimitationFor);

  it('is GET previous-manual, behind the same rights as the preview', () => {
    expect(Reflect.getMetadata(METHOD_METADATA, handlerOf)).toBe(
      RequestMethod.GET,
    );
    expect(Reflect.getMetadata(PATH_METADATA, handlerOf)).toBe(
      'previous-manual',
    );
    expect(Reflect.getMetadata(ANY_PERMISSIONS_KEY, handlerOf)).toEqual(
      Reflect.getMetadata(ANY_PERMISSIONS_KEY, handler),
    );
  });

  it('asks as the person signed in, for the register and the record of the query, and wraps the answer', async () => {
    const said = {
      entryId: 'e1',
      code: 'TDC-1',
      endsOn: '1999-09-09',
      mode: 'MANUAL' as const,
      reason: 'because',
    };
    ask.mockResolvedValueOnce(said);
    await expect(
      controller.previousManual(
        { register: 'SUSPENSION', incidentId: 'inc-1' },
        { id: 'u1' },
      ),
    ).resolves.toEqual({
      previousManualLimitation: said,
    });
    expect(ask).toHaveBeenCalledWith(prisma, { id: 'u1' }, 'SUSPENSION', {
      incidentId: 'inc-1',
      caseId: null,
    });
    ask.mockResolvedValueOnce(null);
    await expect(
      controller.previousManual(
        { register: 'SUSPENSION', caseId: 'case-1' },
        { id: 'u1' },
      ),
    ).resolves.toEqual({ previousManualLimitation: null });
    expect(ask).toHaveBeenLastCalledWith(prisma, { id: 'u1' }, 'SUSPENSION', {
      incidentId: null,
      caseId: 'case-1',
    });
  });

  it('wants exactly one record: none, or both, is a 400', () => {
    expect(recordOfQuery({ incidentId: 'a' })).toEqual({
      incidentId: 'a',
      caseId: null,
    });
    expect(() => recordOfQuery({})).toThrow(BadRequestException);
    expect(() => recordOfQuery({ incidentId: 'a', caseId: 'b' })).toThrow(
      BadRequestException,
    );
  });
});
