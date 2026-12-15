import { CaseStatus } from '@prisma/client';
import { CasesService } from './cases.service';

/**
 * "Tạo hồ sơ mới" from a discontinued entry makes a case that IS resolved: its resolution day is the day of the
 * discontinuation decision, which the reports of resolved cases read. A day nobody stated is never made up.
 */
function creating() {
  const create = jest
    .fn()
    .mockResolvedValue({ id: 'case-1', caseCode: 'VA-1' });
  const tx = { case: { create }, documentNumberLog: { update: jest.fn() } };
  const service = Object.create(CasesService.prototype) as CasesService;
  Object.assign(service, {
    docNums: {
      commitWithTx: jest
        .fn()
        .mockResolvedValue({ number: 'VA-1', logId: 'log-1' }),
    },
  });
  return { create, tx: tx as never, service };
}

const SEED = {
  name: 'n',
  description: null,
  severity: null,
  occurredOn: null,
  receivedOn: null,
  crimeId: null,
  assignedTeamId: null,
  investigatorId: null,
  decisionNumber: '1/QĐ',
};

async function dataOf(
  register: 'SUSPENSION' | 'DISCONTINUATION',
  decisionDate: Date | null,
) {
  const { create, tx, service } = creating();
  await service.createForStayEntry(
    tx,
    { ...SEED, register, decisionDate },
    'u-1',
  );
  return (create.mock.calls[0] as [{ data: Record<string, unknown> }])[0].data;
}

describe('CasesService.createForStayEntry: the resolution day', () => {
  const DECIDED = new Date('2019-05-04T00:00:00.000Z');

  it('a discontinued case is resolved on the day of its decision', async () => {
    const data = await dataOf('DISCONTINUATION', DECIDED);
    expect(data).toMatchObject({
      status: CaseStatus.DINH_CHI,
      ngayGiaiQuyet: DECIDED,
    });
  });

  it('no decision day: none is made up', async () => {
    expect(await dataOf('DISCONTINUATION', null)).not.toHaveProperty(
      'ngayGiaiQuyet',
    );
  });

  it('a suspended case is not resolved', async () => {
    expect(await dataOf('SUSPENSION', DECIDED)).not.toHaveProperty(
      'ngayGiaiQuyet',
    );
  });
});
