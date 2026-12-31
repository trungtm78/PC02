import { Reflector } from '@nestjs/core';
import {
  ANY_PERMISSIONS_KEY,
  PERMISSIONS_KEY,
} from '../auth/decorators/permissions.decorator';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';

/** BH-126: whoever fills in a record names an officer in it, also without the right to manage accounts. */
describe('GET /admin/users/options', () => {
  const reflector = new Reflector();

  it('asks for any right to read records, not for the right to read accounts', () => {
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const handler = AdminController.prototype.getUserOptions;
    expect(reflector.get(PERMISSIONS_KEY, handler)).toBeUndefined();
    expect(
      reflector.get<{ subject: string }[]>(ANY_PERMISSIONS_KEY, handler),
    ).toEqual(
      ['User', 'Petition', 'Incident', 'Case'].map((subject) => ({
        action: 'read',
        subject,
      })),
    );
  });

  it('is declared before the route of one account, which would take "options" for an id', () => {
    const methods = Object.getOwnPropertyNames(AdminController.prototype);
    expect(methods.indexOf('getUserOptions')).toBeLessThan(
      methods.indexOf('getUserById'),
    );
  });

  it('gives every active account by name and unit, and nothing about reaching it', async () => {
    const findMany = jest.fn().mockResolvedValue([
      {
        id: 'u1',
        username: 'a',
        firstName: 'A',
        lastName: 'B',
        userTeams: [
          { isLeader: true, team: { id: 't', name: 'T', wardId: null } },
        ],
      },
    ]);
    const service = Object.assign(Object.create(AdminService.prototype), {
      prisma: { user: { findMany } },
    }) as AdminService;
    expect(await service.getUserOptions()).toEqual({
      total: 1,
      data: [
        {
          id: 'u1',
          username: 'a',
          firstName: 'A',
          lastName: 'B',
          teams: [
            { teamId: 't', teamName: 'T', isLeader: true, laDiaBan: false },
          ],
        },
      ],
    });
    const [asked] = findMany.mock.calls[0] as [
      { where: unknown; take?: number; select: Record<string, unknown> },
    ];
    expect(asked.where).toEqual({ isActive: true });
    expect(asked.take).toBeUndefined();
    expect(Object.keys(asked.select).sort()).toEqual([
      'firstName',
      'id',
      'lastName',
      'userTeams',
      'username',
    ]);
  });
});
