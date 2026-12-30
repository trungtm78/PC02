import { CaseGraphAccessService } from '../reports/graph-access/case-graph-access.service';
import { buildControllerModule } from '../test-utils/controller-test-helpers';
import { CalendarController } from './calendar.controller';
import { CalendarService } from './calendar.service';

const mockService = {
  getEvents: jest.fn(),
};

describe('CalendarController — delegation', () => {
  let controller: CalendarController;

  beforeEach(async () => {
    const module = await buildControllerModule(
      CalendarController,
      CalendarService,
      mockService,
      [{ token: CaseGraphAccessService, mock: {} }],
    );
    controller = module.get(CalendarController);
    jest.clearAllMocks();
  });

  it('getEvents() delegates to service.getEvents with year and month', async () => {
    mockService.getEvents.mockResolvedValue({ data: [] });
    await controller.getEvents({ year: 2025, month: 5 }, { dataScope: null });
    expect(mockService.getEvents).toHaveBeenCalledWith(null, 2025, 5);
  });

  it('getEvents() passes undefined when query has no year/month', async () => {
    mockService.getEvents.mockResolvedValue({ data: [] });
    await controller.getEvents({}, { dataScope: null });
    expect(mockService.getEvents).toHaveBeenCalledWith(
      null,
      undefined,
      undefined,
    );
  });
});
