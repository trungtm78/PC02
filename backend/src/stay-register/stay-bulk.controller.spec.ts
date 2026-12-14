import 'reflect-metadata';
import { ForbiddenException } from '@nestjs/common';
import { ANY_PERMISSIONS_KEY } from '../auth/decorators/permissions.decorator';
import type { ScopedRequest } from '../auth/interfaces/scoped-request.interface';
import { StayBulkController } from './stay-bulk.controller';
import type { StayBulkService } from './stay-bulk.service';
import type { StayLifecycleService } from './stay-lifecycle.service';

/**
 * The bulk routes of the registers hand the service the person, the scope of the request and the rows, and ask the right
 * of either register at the door (the service asks it again for the register of each row).
 */
const STAMP = '2026-12-13T03:00:00.000Z';
const body = { items: [{ id: 'e1', expectedUpdatedAt: STAMP }] };
const user = { id: 'u-1' };
const scope = {
  teamIds: ['t-1'],
  userIds: [],
  writableTeamIds: [],
  writableUserIds: [],
};
const request = (dataScope: unknown): ScopedRequest =>
  ({
    dataScope,
    ip: '10.0.0.1',
    headers: { 'user-agent': 'spec-agent' },
  }) as unknown as ScopedRequest;

describe('StayBulkController: archive and unarchive', () => {
  const lifecycle = {
    archiveMany: jest.fn().mockResolvedValue({ archived: [], refused: [] }),
    unarchiveMany: jest.fn().mockResolvedValue({ unarchived: [], refused: [] }),
  };
  const bulk = {
    deleteMany: jest.fn().mockResolvedValue({ deleted: [], refused: [] }),
  };
  const controller = new StayBulkController(
    bulk as unknown as StayBulkService,
    lifecycle as unknown as StayLifecycleService,
  );
  const actor = {
    id: 'u-1',
    ipAddress: '10.0.0.1',
    userAgent: 'spec-agent',
  };

  beforeEach(() => jest.clearAllMocks());

  it.each(['archiveMany', 'unarchiveMany'] as const)(
    '%s asks for edit of either register at the door',
    (route) => {
      const rules = (
        Reflect.getMetadata(
          ANY_PERMISSIONS_KEY,
          StayBulkController.prototype[route],
        ) as { action: string; subject: string }[]
      )
        .map((rule) => `${rule.action}:${rule.subject}`)
        .sort();
      expect(rules).toEqual([
        'edit:DiscontinuationEntry',
        'edit:SuspensionEntry',
      ]);
    },
  );

  it('hands the lifecycle service the actor, the scope and the rows', async () => {
    await controller.archiveMany(body, user, request(scope));
    await controller.unarchiveMany(body, user, request(null));
    expect(lifecycle.archiveMany).toHaveBeenCalledWith(
      actor,
      scope,
      body.items,
    );
    expect(lifecycle.unarchiveMany).toHaveBeenCalledWith(
      actor,
      null,
      body.items,
    );
  });

  it('refuses a request that carries no resolved scope: "no scope" is never "no restriction"', () => {
    expect(() =>
      controller.archiveMany(body, user, request(undefined)),
    ).toThrow(ForbiddenException);
    expect(() =>
      controller.unarchiveMany(body, user, request(undefined)),
    ).toThrow(ForbiddenException);
    expect(() => controller.deleteMany(body, user, request(undefined))).toThrow(
      ForbiddenException,
    );
    expect(lifecycle.archiveMany).not.toHaveBeenCalled();
    expect(bulk.deleteMany).not.toHaveBeenCalled();
  });

  it('the delete still hands the bulk service the same', async () => {
    await controller.deleteMany(body, user, request(scope));
    expect(bulk.deleteMany).toHaveBeenCalledWith(actor, scope, body.items);
  });
});
