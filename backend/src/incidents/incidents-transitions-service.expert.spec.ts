import { ordinaryChildFixture } from '../case-child-access/test-child-access-fixture';
import { ordinarySourceFixture } from '../case-child-access/test-source-creation-fixture';
import { BadRequestException } from '@nestjs/common';
import { IncidentStatus } from '@prisma/client';
import { IncidentsService } from './incidents.service';
import { VALID_TRANSITIONS, TERMINAL_STATUSES } from './incidents.constants';

/**
 * EXPERT model-based — bản đồ trạng thái phải được CHẶN Ở SERVICE, không chỉ khai trong hằng số.
 *
 * ── Khe hở mà bộ kiểm cũ để lại ──
 *
 * `incidents-transitions.expert.spec.ts` chứng minh ĐỒ THỊ hợp lệ (không self-loop, terminal
 * không có cạnh ra, không dead-end...). Nhưng đồ thị đúng mà tầng service không đọc nó thì hệ
 * thống vẫn cho nhảy bừa — và không ca nào biết. Đây đúng lớp "khe hở giữa bộ nạp và bộ đọc":
 * hai bên tự nó đúng, chỗ hỏng nằm ở khoảng giữa.
 *
 * Ca dưới đây VÉT CẠN toàn bộ ma trận từ × đến (15 × 15) qua chính `updateStatus` của service.
 * Cạnh hợp lệ phải đi được; MỌI cạnh còn lại phải bị từ chối bằng lỗi rõ ràng.
 */
const MOI_TRANG_THAI = Object.values(IncidentStatus) as IncidentStatus[];
const COMMAND_ONLY = new Set<IncidentStatus>([
  IncidentStatus.DA_CHUYEN_VU_AN,
  IncidentStatus.DA_NHAP_VU_KHAC,
  IncidentStatus.DA_CHUYEN_DON_VI,
]);

function dungService(trangThaiHienTai: IncidentStatus, withDoor = true) {
  const ban = {
    id: 'i1',
    code: 'VV-1',
    status: trangThaiHienTai,
    deletedAt: null,
    assignedTeamId: null,
    createdById: 'u1',
    unitId: null,
    metadata: {},
  };
  const incident = {
    findFirst: jest.fn<Promise<typeof ban>, [unknown]>().mockResolvedValue(ban),
    update: jest
      .fn<Promise<typeof ban>, [{ data: Partial<typeof ban> }]>()
      .mockImplementation((args) => Promise.resolve({ ...ban, ...args.data })),
  };
  const incidentStatusHistory = {
    create: jest
      .fn<Promise<Record<string, never>>, [unknown]>()
      .mockResolvedValue({}),
  };
  // Tạm đình chỉ and Phục hồi nguồn tin go through the register's door (Task 15): the door is a stand-in here, the
  // database specs prove what it writes; what the matrix asks is only whether the edge is let through.
  const stayEntry = {
    count: jest.fn().mockResolvedValue(0),
    findFirst: jest.fn().mockResolvedValue({ id: 'e1' }),
  };
  const transactionClient = {
    incident: {
      ...incident,
      findUniqueOrThrow: jest.fn().mockResolvedValue(ban),
    },
    incidentStatusHistory,
    stayEntry,
  };
  const door = {
    suspendIncident: jest.fn().mockResolvedValue({ entry: { id: 'e1' } }),
    restoreIncident: jest.fn().mockResolvedValue({ entry: { id: 'e1' } }),
    recordExpiryForIncident: jest
      .fn()
      .mockResolvedValue({ entry: { id: 'e1' } }),
  };
  const transaction = jest.fn<
    Promise<unknown>,
    [Promise<unknown>[] | ((tx: typeof transactionClient) => unknown)]
  >((operation) =>
    Array.isArray(operation)
      ? Promise.all(operation)
      : Promise.resolve(operation(transactionClient)),
  );
  const prisma = { ...transactionClient, $transaction: transaction };
  const svc = new IncidentsService(
    prisma as never,
    { log: jest.fn().mockResolvedValue(undefined) } as never,
    {} as never,
    {
      getActive: jest.fn().mockResolvedValue({ id: 'r1', value: 20 }),
    } as never,
    {} as never,
    { emit: jest.fn() } as never,
    ordinarySourceFixture(prisma as never),
    ordinaryChildFixture(prisma as never) as never,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    (withDoor ? door : undefined) as never,
  );
  /** How many writes the change made: the generic one, or one command of the register's door. */
  const writes = () =>
    incident.update.mock.calls.length +
    door.suspendIncident.mock.calls.length +
    door.restoreIncident.mock.calls.length +
    door.recordExpiryForIncident.mock.calls.length;
  return { svc, prisma, writes };
}

/** Vài trạng thái đòi thêm trường bắt buộc — cấp sẵn để không nhầm lỗi thiếu trường với lỗi cạnh. */
function dtoCho(den: IncidentStatus): Record<string, unknown> {
  const d: Record<string, unknown> = { status: den };
  if (
    [
      IncidentStatus.DA_PHAN_CONG,
      IncidentStatus.KHONG_KHOI_TO,
      IncidentStatus.TAM_DINH_CHI,
      IncidentStatus.PHUC_HOI_NGUON_TIN,
      // Recording an expiry asks for the number and date of its decision (L6.3, AC-41).
      IncidentStatus.TDC_HET_THOI_HIEU,
      IncidentStatus.TDC_HTH_KHONG_KT,
    ].includes(den as never)
  ) {
    d.decisionNumber = 'QD-MATRIX';
    d.decisionDate = '2026-10-06';
  }
  if (den === IncidentStatus.TAM_DINH_CHI)
    d.lyDoTamDinhChiVuViec = ['CHUA_CO_KET_QUA_GIAM_DINH'];
  if (den === IncidentStatus.KHONG_KHOI_TO)
    d.lyDoKhongKhoiTo = 'Điều 157 khoản 1';
  return d;
}

describe('EXPERT — service chặn ĐÚNG ma trận transition (vét cạn 15×15)', () => {
  const capHopLe: [IncidentStatus, IncidentStatus][] = [];
  const capTraiLuat: [IncidentStatus, IncidentStatus][] = [];
  for (const tu of MOI_TRANG_THAI) {
    const duoc = VALID_TRANSITIONS[tu] ?? [];
    for (const den of MOI_TRANG_THAI) {
      (duoc.includes(den) && !COMMAND_ONLY.has(den)
        ? capHopLe
        : capTraiLuat
      ).push([tu, den]);
    }
  }

  it('ma trận có đủ cả hai loại cạnh (ca kiểm này không rỗng)', () => {
    expect(capHopLe.length).toBeGreaterThan(0);
    expect(capTraiLuat.length).toBeGreaterThan(0);
    expect(capHopLe.length + capTraiLuat.length).toBe(
      MOI_TRANG_THAI.length ** 2,
    );
  });

  it.each(capHopLe)('cạnh HỢP LỆ %s → %s phải đi được', async (tu, den) => {
    const { svc, writes } = dungService(tu);
    await expect(
      svc.updateStatus('i1', dtoCho(den) as never, 'u1', undefined as never),
    ).resolves.toBeDefined();
    expect(writes()).toBe(1);
  });

  it.each(capTraiLuat)(
    'cạnh TRÁI LUẬT %s → %s phải bị chặn Ở SERVICE',
    async (tu, den) => {
      const { svc, writes } = dungService(tu);
      await expect(
        svc.updateStatus('i1', dtoCho(den) as never, 'u1', undefined as never),
      ).rejects.toBeInstanceOf(BadRequestException);
      // Chặn nghĩa là KHÔNG ghi gì — từ chối rồi vẫn ghi là tệ hơn không chặn.
      expect(writes()).toBe(0);
    },
  );

  /** Trạng thái kết thúc: mọi lối ra đều phải bị chặn, không có ngoại lệ nào lọt. */
  it.each(TERMINAL_STATUSES.map((t) => [t]))(
    'trạng thái kết thúc %s không đi đâu được nữa',
    async (tu) => {
      for (const den of MOI_TRANG_THAI) {
        const { svc } = dungService(tu);
        await expect(
          svc.updateStatus(
            'i1',
            dtoCho(den) as never,
            'u1',
            undefined as never,
          ),
        ).rejects.toBeInstanceOf(BadRequestException);
      }
    },
  );

  it('a service built without the register door refuses Tạm đình chỉ instead of writing it around the register (BR-03)', async () => {
    const { svc, writes } = dungService(IncidentStatus.DANG_XAC_MINH, false);
    await expect(
      svc.updateStatus(
        'i1',
        dtoCho(IncidentStatus.TAM_DINH_CHI) as never,
        'u1',
        undefined as never,
      ),
    ).rejects.toThrow('built without StayRegisterService');
    expect(writes()).toBe(0);
  });
});
