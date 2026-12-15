import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  GUARDS_METADATA,
  HTTP_CODE_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';
import { PERMISSIONS_KEY } from '../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { FEATURE_FLAG_KEY } from '../feature-flags/decorators/feature-flag.decorator';
import { FeatureFlagGuard } from '../feature-flags/guards/feature-flag.guard';
import type { PrismaService } from '../prisma/prisma.service';
import { StaySettingsChangeDto } from './dto/stay-settings.dto';
import {
  STAY_SETTINGS_TRANSACTION,
  type StayLimitationService,
} from './stay-limitation.service';
import type { StayAlertDispatchService } from './stay-alerts/stay-alert.dispatch';
import { StaySettingsController } from './stay-register.controller';

/**
 * The routes of the settings block of the registers (S-12, AC-55): behind sign-in, the `stay-register` switch and the
 * permission of the system settings (reading them to show the block, writing them to ask the impact or to save), and a
 * save that runs in ONE transaction so a change of the years has recomputed every auto-computed date when it returns.
 */
const handlerOf = (name: string) =>
  Object.getOwnPropertyDescriptor(StaySettingsController.prototype, name)!
    .value as object;

describe('StaySettingsController: what each route declares', () => {
  it('sits at stay-register/settings, behind sign-in, the feature switch and the permission guard', () => {
    expect(Reflect.getMetadata(PATH_METADATA, StaySettingsController)).toBe(
      'stay-register/settings',
    );
    expect(
      Reflect.getMetadata(GUARDS_METADATA, StaySettingsController),
    ).toEqual([JwtAuthGuard, FeatureFlagGuard, PermissionsGuard]);
    expect(Reflect.getMetadata(FEATURE_FLAG_KEY, StaySettingsController)).toBe(
      'stay-register',
    );
  });

  it.each([
    ['read', RequestMethod.GET, '/', 'read'],
    ['impact', RequestMethod.POST, 'impact', 'write'],
    ['save', RequestMethod.PUT, '/', 'write'],
  ])('%s is %s %s and asks %s of Setting', (name, method, path, action) => {
    expect(Reflect.getMetadata(METHOD_METADATA, handlerOf(name))).toBe(method);
    expect(Reflect.getMetadata(PATH_METADATA, handlerOf(name))).toBe(path);
    expect(Reflect.getMetadata(PERMISSIONS_KEY, handlerOf(name))).toEqual([
      { action, subject: 'Setting' },
    ]);
  });

  it('the impact answers 200: it computes, it creates nothing', () => {
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, handlerOf('impact'))).toBe(
      200,
    );
  });

  it('has no route beyond these', () => {
    const routes = Object.getOwnPropertyNames(StaySettingsController.prototype)
      .filter((name) => name !== 'constructor')
      .filter(
        (name) =>
          Reflect.getMetadata(METHOD_METADATA, handlerOf(name)) !== undefined,
      );
    expect(routes.sort()).toEqual(['impact', 'read', 'save']);
  });
});

describe('StaySettingsChangeDto', () => {
  it.each([[undefined], ['12'], [['12']], [null]])(
    'refuses values = %p',
    async (values) => {
      const errors = await validate(
        plainToInstance(StaySettingsChangeDto, { values }),
      );
      expect(errors.map((e) => e.property)).toEqual(['values']);
    },
  );

  it('takes an object of key → value', async () => {
    const dto = plainToInstance(StaySettingsChangeDto, {
      values: { CANH_BAO_THOI_HIEU_XANH_THANG: '18' },
    });
    expect(await validate(dto)).toEqual([]);
  });
});

describe('StaySettingsController: what each route does', () => {
  const tx = { tx: true };
  const prisma = {
    $transaction: jest.fn((fn: (client: unknown) => Promise<unknown>) =>
      fn(tx),
    ),
  };
  const limitation = {
    readSettings: jest.fn().mockResolvedValue({ KY_RA_SOAT_THANG: 1 }),
    settingsImpact: jest
      .fn()
      .mockResolvedValue({ levelChanges: 4, dateChanges: 0 }),
    saveSettings: jest.fn().mockResolvedValue({ changedKeys: [] }),
  };
  const alerts = { runAfterCommand: jest.fn().mockResolvedValue(undefined) };
  const controller = new StaySettingsController(
    limitation as unknown as StayLimitationService,
    prisma as unknown as PrismaService,
    alerts as unknown as StayAlertDispatchService,
  );
  const values = { CANH_BAO_THOI_HIEU_XANH_THANG: '18' };

  beforeEach(() => jest.clearAllMocks());

  it('reads the values from the database', async () => {
    await expect(controller.read()).resolves.toEqual({ KY_RA_SOAT_THANG: 1 });
    expect(limitation.readSettings).toHaveBeenCalledWith(prisma);
  });

  it('counts the impact at the time of the request, writing nothing', async () => {
    const before = Date.now();
    await expect(controller.impact({ values })).resolves.toEqual({
      levelChanges: 4,
      dateChanges: 0,
    });
    const [db, changes, now] = limitation.settingsImpact.mock.calls[0] as [
      unknown,
      unknown,
      Date,
    ];
    expect(db).toBe(prisma);
    expect(changes).toBe(values);
    expect(now.getTime()).toBeGreaterThanOrEqual(before);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('saves in one transaction, as the person who asked', async () => {
    await controller.save({ values }, { id: 'admin-1' }, {
      ip: '10.0.0.1',
      headers: { 'user-agent': 'jest' },
    } as never);
    expect(prisma.$transaction).toHaveBeenCalledWith(
      expect.any(Function),
      STAY_SETTINGS_TRANSACTION,
    );
    expect(limitation.saveSettings).toHaveBeenCalledWith(
      tx,
      { id: 'admin-1', ipAddress: '10.0.0.1', userAgent: 'jest' },
      values,
    );
    // The new years or thresholds may move any entry: one run of the whole register, once saved (L9.1).
    expect(alerts.runAfterCommand).toHaveBeenCalledWith();
  });
});
