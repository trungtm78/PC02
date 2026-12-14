import 'reflect-metadata';
import { ForbiddenException } from '@nestjs/common';
import { StayRecordKind, StayRegisterKind } from '@prisma/client';
import { ANY_PERMISSIONS_KEY } from '../auth/decorators/permissions.decorator';
import type { ScopedRequest } from '../auth/interfaces/scoped-request.interface';
import { CaseGovernanceService } from '../cases/governance/case-governance.service';
import { FEATURE_FLAG_KEY } from '../feature-flags/decorators/feature-flag.decorator';
import type { PrismaService } from '../prisma/prisma.service';
import { StayEligibleRecordsController } from './stay-eligible-records.controller';
import type { StayEligibleRecordsService } from './stay-eligible-records.service';

/**
 * `GET stay-register/eligible-records` (AC-29): behind the `stay-register` switch, open to a person who may add to either
 * register, and answered only for one who may add to the register ASKED and change the kind of record asked, with the
 * scope of the request handed on; a request with no resolved scope is refused, never read as "no restriction".
 */
const QUERY = {
  register: StayRegisterKind.SUSPENSION,
  recordKind: StayRecordKind.CASE,
  q: 'nguyen',
};
const SCOPE = {
  teamIds: ['t1'],
  userIds: ['u1'],
  writableTeamIds: ['t1'],
  writableUserIds: ['u1'],
};

function build(held: string[]) {
  const find = jest.fn().mockResolvedValue({ items: [] });
  const asked: string[] = [];
  jest
    .spyOn(CaseGovernanceService.prototype, 'hasEntityPermission')
    .mockImplementation((_db, _user, subject: string, action: string) => {
      asked.push(`${action}:${subject}`);
      return Promise.resolve(held.includes(`${action}:${subject}`));
    });
  const controller = new StayEligibleRecordsController(
    { find } as unknown as StayEligibleRecordsService,
    {} as PrismaService,
  );
  return { controller, find, asked };
}
const request = (dataScope: unknown) =>
  ({ dataScope }) as unknown as ScopedRequest;

afterEach(() => jest.restoreAllMocks());

describe('StayEligibleRecordsController', () => {
  it('sits behind the stay-register switch and asks for the write right of either register', () => {
    expect(
      Reflect.getMetadata(FEATURE_FLAG_KEY, StayEligibleRecordsController),
    ).toBe('stay-register');
    const handler = Reflect.get(
      StayEligibleRecordsController.prototype,
      'find',
    ) as object;
    expect(Reflect.getMetadata(ANY_PERMISSIONS_KEY, handler)).toEqual([
      { action: 'write', subject: 'SuspensionEntry' },
      { action: 'write', subject: 'DiscontinuationEntry' },
    ]);
  });

  it('answers a person who may add to the register and change the case, with the scope of the request', async () => {
    const { controller, find } = build(['write:SuspensionEntry', 'edit:Case']);
    await expect(
      controller.find(QUERY, { id: 'u1' }, request(SCOPE)),
    ).resolves.toEqual({ items: [] });
    expect(find).toHaveBeenCalledWith({ id: 'u1' }, SCOPE, QUERY);
  });

  it('asks the right of the register addressed, not of the other', async () => {
    const { controller, asked } = build([
      'write:DiscontinuationEntry',
      'edit:Case',
    ]);
    await controller.find(
      { ...QUERY, register: StayRegisterKind.DISCONTINUATION },
      { id: 'u1' },
      request(SCOPE),
    );
    expect(asked).toContain('write:DiscontinuationEntry');
    expect(asked).not.toContain('write:SuspensionEntry');
  });

  it.each([
    ['may not add to the register asked', ['edit:Case']],
    ['may not change the kind of record asked', ['write:SuspensionEntry']],
    [
      'may add to the other register only',
      ['write:DiscontinuationEntry', 'edit:Case'],
    ],
  ])('refuses a person who %s, reading nothing', async (_name, held) => {
    const { controller, find } = build(held);
    await expect(
      controller.find(QUERY, { id: 'u1' }, request(SCOPE)),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(find).not.toHaveBeenCalled();
  });

  it('asks the incident right for incidents, not the case right', async () => {
    const { controller, find } = build(['write:SuspensionEntry', 'edit:Case']);
    await expect(
      controller.find(
        { ...QUERY, recordKind: StayRecordKind.INCIDENT },
        { id: 'u1' },
        request(SCOPE),
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(find).not.toHaveBeenCalled();
  });

  it('refuses a request that reached it without a resolved scope', async () => {
    const { controller, find } = build(['write:SuspensionEntry', 'edit:Case']);
    await expect(
      controller.find(QUERY, { id: 'u1' }, request(undefined)),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(find).not.toHaveBeenCalled();
  });
});
