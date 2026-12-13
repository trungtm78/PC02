import { buildControllerModule } from '../test-utils/controller-test-helpers';
import { CrimesController } from './crimes.controller';
import { CrimesService } from './crimes.service';
import { PERMISSIONS_KEY } from '../auth/decorators/permissions.decorator';

const mockService = {
  findAll: jest.fn(),
  findOne: jest.fn(),
  updateDefaultSeverity: jest.fn(),
};

describe('CrimesController', () => {
  let controller: CrimesController;

  beforeEach(async () => {
    const module = await buildControllerModule(
      CrimesController,
      CrimesService,
      mockService,
    );
    controller = module.get<CrimesController>(CrimesController);
    jest.clearAllMocks();
  });

  it('GET /crimes ủy quyền findAll với query', () => {
    mockService.findAll.mockResolvedValue({ data: [], total: 0 });
    const q = { pc02Only: true, search: 'giết' };
    void controller.findAll(q as never);
    expect(mockService.findAll).toHaveBeenCalledWith(q);
  });

  it('GET /crimes/:id ủy quyền findOne', () => {
    mockService.findOne.mockResolvedValue({ id: 'c1' });
    void controller.findOne('c1');
    expect(mockService.findOne).toHaveBeenCalledWith('c1');
  });

  it('PATCH /crimes/:id/default-severity hands the value, null included, and the actor to the service', async () => {
    mockService.updateDefaultSeverity.mockResolvedValue({ id: 'c1' });
    const user = { id: 'admin-1' };
    const req = { ip: '10.0.0.1', headers: { 'user-agent': 'jest' } };
    await controller.updateDefaultSeverity(
      'c1',
      { defaultSeverity: null },
      user,
      req as never,
    );
    expect(mockService.updateDefaultSeverity).toHaveBeenCalledWith('c1', null, {
      id: 'admin-1',
      ipAddress: '10.0.0.1',
      userAgent: 'jest',
    });
  });

  /** The handler function of a route, read off the prototype without binding it. */
  function handlerOf(name: keyof CrimesController): object {
    return Object.getOwnPropertyDescriptor(CrimesController.prototype, name)
      ?.value as object;
  }

  it('PATCH asks for the write permission on Directory, the one the directory screen edits with', () => {
    const meta: unknown = Reflect.getMetadata(
      PERMISSIONS_KEY,
      handlerOf('updateDefaultSeverity'),
    );
    expect(meta).toEqual([{ action: 'write', subject: 'Directory' }]);
  });

  it('the read routes stay open to every signed-in user', () => {
    expect(
      Reflect.getMetadata(PERMISSIONS_KEY, handlerOf('findAll')),
    ).toBeUndefined();
    expect(
      Reflect.getMetadata(PERMISSIONS_KEY, handlerOf('findOne')),
    ).toBeUndefined();
  });
});
