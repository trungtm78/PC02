import { Test } from '@nestjs/testing';
import { NotificationType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  ALL_PREF_TYPES,
  NotificationPreferencesService,
} from './notification-preferences.service';

interface PrefRow {
  eventType: NotificationType;
  inApp: boolean;
  push: boolean;
}

const mockPrisma = {
  notificationPreference: {
    findMany: jest.fn<Promise<PrefRow[]>, [unknown]>(),
    upsert: jest.fn<Promise<unknown>, [unknown]>(),
    deleteMany: jest.fn<Promise<{ count: number }>, [unknown]>(),
  },
};

describe('NotificationPreferencesService', () => {
  let service: NotificationPreferencesService;

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      providers: [
        NotificationPreferencesService,
        { provide: PrismaService, useValue: mockPrisma },
      ],
    }).compile();
    service = module.get(NotificationPreferencesService);
    jest.clearAllMocks();
  });

  describe('getPreferences()', () => {
    it('returns defaults for all types when no DB records exist', async () => {
      mockPrisma.notificationPreference.findMany.mockResolvedValue([]);
      const result = await service.getPreferences('user-1');
      expect(result.success).toBe(true);
      expect(result.data).toHaveLength(ALL_PREF_TYPES.length);
      result.data.forEach((pref) => {
        expect(pref.inApp).toBe(true);
        expect(pref.push).toBe(true);
      });
    });

    it('merges saved DB prefs over defaults', async () => {
      mockPrisma.notificationPreference.findMany.mockResolvedValue([
        { eventType: NotificationType.CASE_ASSIGNED, inApp: true, push: false },
      ]);
      const result = await service.getPreferences('user-1');
      const casePref = result.data.find(
        (p) => p.eventType === NotificationType.CASE_ASSIGNED,
      );
      expect(casePref!.push).toBe(false);
      const otherPref = result.data.find(
        (p) => p.eventType === NotificationType.INCIDENT_ASSIGNED,
      );
      expect(otherPref!.push).toBe(true);
    });

    it('queries only for the current userId', async () => {
      mockPrisma.notificationPreference.findMany.mockResolvedValue([]);
      await service.getPreferences('user-42');
      expect(mockPrisma.notificationPreference.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { userId: 'user-42' } }),
      );
    });
  });

  describe('upsertPreference()', () => {
    it('calls prisma upsert with correct args and returns success', async () => {
      mockPrisma.notificationPreference.upsert.mockResolvedValue({
        userId: 'user-1',
        eventType: NotificationType.CASE_ASSIGNED,
        inApp: true,
        push: false,
      });
      const result = await service.upsertPreference(
        'user-1',
        NotificationType.CASE_ASSIGNED,
        { inApp: true, push: false },
      );
      expect(result.success).toBe(true);
      expect(mockPrisma.notificationPreference.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            userId_eventType: {
              userId: 'user-1',
              eventType: NotificationType.CASE_ASSIGNED,
            },
          },
          create: expect.objectContaining({
            userId: 'user-1',
            eventType: NotificationType.CASE_ASSIGNED,
            inApp: true,
            push: false,
          }) as unknown,
          update: expect.objectContaining({
            inApp: true,
            push: false,
          }) as unknown,
        }),
      );
    });
  });

  // The bells of the suspension register are a legal deadline (G-35, AC-124): a person cannot switch them off.
  describe('the bells of the suspension register cannot be switched off (AC-124)', () => {
    const STAY_TYPES = [
      NotificationType.STAY_ALERT_LEVEL,
      NotificationType.STAY_ALERT_DIGEST,
    ];

    it('are not in the list of types a person may switch (a later addition turns this red)', () => {
      for (const type of STAY_TYPES) expect(ALL_PREF_TYPES).not.toContain(type);
    });

    it('are not listed by getPreferences, even when a stray row exists', async () => {
      mockPrisma.notificationPreference.findMany.mockResolvedValue(
        STAY_TYPES.map((eventType) => ({
          eventType,
          inApp: false,
          push: false,
        })),
      );
      const result = await service.getPreferences('user-1');
      for (const type of STAY_TYPES)
        expect(
          result.data.find((pref) => pref.eventType === type),
        ).toBeUndefined();
    });

    it.each(STAY_TYPES)(
      'switching %s off is refused with a code, and nothing is written',
      async (type) => {
        const refused = await service
          .upsertPreference('user-1', type, { inApp: false, push: false })
          .then(
            () => null,
            (error: {
              getStatus(): number;
              getResponse(): { code: string };
            }) => ({
              status: error.getStatus(),
              code: error.getResponse().code,
            }),
          );
        expect(refused).toEqual({
          status: 400,
          code: 'NOTIFICATION_TYPE_NOT_SWITCHABLE',
        });
        expect(mockPrisma.notificationPreference.upsert).not.toHaveBeenCalled();
      },
    );

    it.each(STAY_TYPES)(
      'even "keep on" for %s writes no row: there is no choice to store',
      async (type) => {
        await expect(
          service.upsertPreference('user-1', type, { inApp: true, push: true }),
        ).rejects.toBeDefined();
        expect(mockPrisma.notificationPreference.upsert).not.toHaveBeenCalled();
      },
    );
  });

  describe('resetPreferences()', () => {
    it('deletes all prefs for userId and returns success', async () => {
      mockPrisma.notificationPreference.deleteMany.mockResolvedValue({
        count: 5,
      });
      const result = await service.resetPreferences('user-1');
      expect(result.success).toBe(true);
      expect(mockPrisma.notificationPreference.deleteMany).toHaveBeenCalledWith(
        { where: { userId: 'user-1' } },
      );
    });
  });
});
