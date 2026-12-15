import { buildControllerModule } from '../test-utils/controller-test-helpers';
import { SettingsController } from './settings.controller';
import { SettingsService } from './settings.service';

const mockService = {
  getAll: jest.fn(),
  getDeadlines: jest.fn(),
  updateValue: jest.fn(),
  seed: jest.fn(),
};

describe('SettingsController — delegation', () => {
  let controller: SettingsController;

  beforeEach(async () => {
    const module = await buildControllerModule(
      SettingsController,
      SettingsService,
      mockService,
    );
    controller = module.get(SettingsController);
    jest.clearAllMocks();
  });

  it('getAll() delegates to service.getAll', async () => {
    mockService.getAll.mockResolvedValue({ data: [] });
    await controller.getAll();
    expect(mockService.getAll).toHaveBeenCalled();
  });

  it('getDeadlines() delegates to service.getDeadlines', async () => {
    mockService.getDeadlines.mockResolvedValue({ data: {} });
    await controller.getDeadlines();
    expect(mockService.getDeadlines).toHaveBeenCalled();
  });

  it('updateValue() saves as the signed-in user: JwtStrategy.validate gives `id` (there is no `sub` on req.user)', async () => {
    mockService.updateValue.mockResolvedValue({ success: true });
    const mockReq = {
      ip: '127.0.0.1',
      headers: { 'user-agent': 'jest' },
    } as never;
    await controller.updateValue(
      'NAM_THOI_HIEU_IT_NGHIEM_TRONG',
      '6',
      { id: 'admin-1' },
      mockReq,
    );
    expect(mockService.updateValue).toHaveBeenCalledWith(
      'NAM_THOI_HIEU_IT_NGHIEM_TRONG',
      '6',
      'admin-1',
      { ipAddress: '127.0.0.1', userAgent: 'jest' },
    );
  });

  it('seed() delegates to service.seed', async () => {
    mockService.seed.mockResolvedValue({ seeded: true });
    await controller.seed();
    expect(mockService.seed).toHaveBeenCalled();
  });
});
