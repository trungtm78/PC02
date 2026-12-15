import {
  ordinaryCaseAuthorityFixture,
  ordinaryCaseActorFixture,
} from './governance/case-ordinary-test.fixture';
import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { CasesService } from './cases.service';

/**
 * PUT /cases/:id — đối tượng / vật chứng / tài liệu THÊM trong lúc sửa vụ án phải được lưu (tồn đọng PR #217/#220).
 *
 * Trước 19/09/2026: form sửa vụ án có tab ĐTBS và Vật chứng; cán bộ thêm mục, bấm Lưu, thấy "Cập nhật hồ sơ thành
 * công!" — nhưng `update` không đọc ba mảng ấy, mục thêm biến mất. Mảng trong PUT là mục THÊM MỚI (form sửa không
 * nạp mục cũ vào tab, nên không bao giờ gửi lại mục cũ).
 *
 * Mục con phải ghi CÙNG giao dịch với vụ án: hỏng một mục thì vụ án cũng không đổi, không có trạng thái nửa vời.
 */
const VU_AN = {
  id: 'c1',
  sensitivity: 'NORMAL',
  name: 'Tên ban đầu',
  status: 'TIEP_NHAN',
  assignedTeamId: 't1',
  investigatorId: 'u1',
  metadata: {},
  createdAt: new Date('2026-09-01'),
  ngayGiaiQuyet: null,
  deletedAt: null,
};

function dung() {
  const nhatKy: string[] = [];
  const tx = {
    ...ordinaryCaseAuthorityFixture(),
    case: {
      findFirst: jest.fn().mockResolvedValue(VU_AN),
      findUnique: jest.fn().mockResolvedValue(VU_AN),
      update: jest.fn(() => {
        nhatKy.push('tx.case.update');
        return Promise.resolve({ ...VU_AN, updatedAt: new Date() });
      }),
    },
    subject: {
      createMany: jest.fn((a: { data: unknown[] }) => {
        nhatKy.push('tx.subject.createMany');
        return Promise.resolve({ count: a.data.length });
      }),
    },
    evidence: {
      createMany: jest.fn((a: { data: unknown[] }) => {
        nhatKy.push('tx.evidence.createMany');
        return Promise.resolve({ count: a.data.length });
      }),
    },
    document: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
    caseStatistic: { upsert: jest.fn().mockResolvedValue({}) },
  };
  const prisma = {
    ...ordinaryCaseAuthorityFixture(),
    case: {
      findFirst: jest.fn().mockResolvedValue(VU_AN),
      findUnique: jest.fn().mockResolvedValue(VU_AN),
      findMany: jest.fn().mockResolvedValue([]),
      // Ghi NGOÀI giao dịch là sai — ca kiểm khẳng định không ai gọi.
      update: jest.fn(() => {
        nhatKy.push('NGOAI.case.update');
        return Promise.resolve(VU_AN);
      }),
    },
    caseStatistic: {
      upsert: jest.fn(() => {
        nhatKy.push('NGOAI.caseStatistic.upsert');
        return Promise.resolve({});
      }),
    },
    petition: { findFirst: jest.fn().mockResolvedValue(null) },
    user: {
      findUnique: jest.fn().mockResolvedValue(ordinaryCaseActorFixture('u1')),
    },
    $transaction: jest.fn((fn: (t: typeof tx) => Promise<unknown>) => {
      nhatKy.push('$transaction');
      return fn(tx);
    }),
  };
  const audit = {
    log: jest.fn().mockResolvedValue(undefined),
    wrapUpdate: jest.fn(
      async (o: {
        fetchFn: () => Promise<unknown>;
        updateFn: () => Promise<unknown>;
      }) => {
        await o.fetchFn();
        return o.updateFn();
      },
    ),
  };
  const service = new CasesService(
    prisma as never,
    audit as never,
    { getNumericValue: jest.fn(), getKyThongKe: jest.fn() } as never,
    {} as never,
    { emit: jest.fn() } as never,
  );
  return { service, prisma, tx, audit, nhatKy };
}

describe('PUT /cases/:id — mục con thêm khi sửa', () => {
  it('đối tượng và vật chứng thêm mới được ghi, gắn đúng vụ án, TRONG cùng giao dịch với vụ án', async () => {
    const { service, tx, nhatKy } = dung();
    await service.update(
      'c1',
      {
        name: 'Tên mới',
        subjects: [{ fullName: 'Nguyễn Văn B', type: 'VICTIM' }],
        evidences: [{ code: 'VC-1', name: 'Dao' }],
      } as never,
      'u1',
    );
    expect(tx.subject.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          fullName: 'Nguyễn Văn B',
          caseId: 'c1',
          type: 'VICTIM',
        }),
      ],
    });
    expect(tx.evidence.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          code: 'VC-1',
          caseId: 'c1',
          createdById: 'u1',
        }),
      ],
    });
    expect(nhatKy).toEqual([
      '$transaction',
      'tx.case.update',
      'tx.subject.createMany',
      'tx.evidence.createMany',
    ]);
  });

  it('thống kê mở rộng cũng ghi trong giao dịch, không ghi ngoài', async () => {
    const { service, tx, nhatKy } = dung();
    await service.update('c1', { statistic: {} } as never, 'u1');
    expect(tx.caseStatistic.upsert).toHaveBeenCalled();
    expect(nhatKy).not.toContain('NGOAI.caseStatistic.upsert');
  });

  it('nhật ký sửa (before/after) ghi cùng giao dịch', async () => {
    const { service, audit, tx } = dung();
    await service.update('c1', { name: 'X' } as never, 'u1');
    expect(audit.wrapUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ tx }),
    );
  });

  it('khoá lạc quan vẫn thành 409 khi vụ án đã bị người khác sửa', async () => {
    const { service, tx } = dung();
    tx.case.update.mockImplementationOnce(() =>
      Promise.reject(Object.assign(new Error('x'), { code: 'P2025' })),
    );
    await expect(
      service.update(
        'c1',
        { name: 'X', expectedUpdatedAt: new Date().toISOString() } as never,
        'u1',
      ),
    ).rejects.toThrow(ConflictException);
  });

  it('không có mục con → không gọi createMany', async () => {
    const { service, tx } = dung();
    await service.update('c1', { name: 'X' } as never, 'u1');
    expect(tx.subject.createMany).not.toHaveBeenCalled();
    expect(tx.evidence.createMany).not.toHaveBeenCalled();
  });
});

/**
 * Form sửa hiện vật chứng ĐÃ CÓ (chỉ xem) để cán bộ không nhập lại — rà mã độc lập 19/09/2026: trước đây không nơi
 * nào đọc được bảng `evidences`, ghi chú "xem ở trang chi tiết" là lời hứa rỗng dẫn tới nhập trùng.
 */
describe('GET /cases/:id/evidences', () => {
  const canBo = {
    teamIds: ['t1'],
    userIds: ['u1'],
    writableTeamIds: ['t1'],
    writableUserIds: ['u1'],
    canDispatch: false,
  };

  function dungDoc(vuAn: Record<string, unknown> | null) {
    const prisma = {
      ...ordinaryCaseAuthorityFixture(),
      case: { findFirst: jest.fn().mockResolvedValue(vuAn) },
      evidence: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: 'e1', code: 'VC-1', name: 'Dao' }]),
      },
    };
    const service = new CasesService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      { emit: jest.fn() } as never,
    );
    return { service, prisma };
  }

  it('trả vật chứng chưa xoá của vụ án trong phạm vi', async () => {
    const { service, prisma } = dungDoc(VU_AN);
    const kq = await service.getEvidences('c1', canBo as never);
    expect(kq.data).toEqual([{ id: 'e1', code: 'VC-1', name: 'Dao' }]);
    expect(prisma.evidence.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { caseId: 'c1', deletedAt: null },
        select: expect.objectContaining({
          receivedDate: true,
          evidenceType: true,
          entryOrder: true,
          warehouseReceipt: true,
        }) as Record<string, unknown>,
      }),
    );
  });

  it('vụ án ngoài phạm vi → 403, không đọc vật chứng', async () => {
    const { service, prisma } = dungDoc({
      ...VU_AN,
      assignedTeamId: 't-khac',
      investigatorId: 'u-khac',
    });
    await expect(service.getEvidences('c1', canBo as never)).rejects.toThrow(
      ForbiddenException,
    );
    expect(prisma.evidence.findMany).not.toHaveBeenCalled();
  });

  it('vụ án không có → 404', async () => {
    const { service } = dungDoc(null);
    await expect(
      service.getEvidences('c-khong', canBo as never),
    ).rejects.toThrow(NotFoundException);
  });
});

/**
 * Đối tượng ĐÃ CÓ cho form sửa — KHÔNG giới hạn 100 như GET /subjects (rà mã lần 2, 19/09/2026: vụ án 130 đối tượng
 * thì 30 người cũ nhất biến khỏi danh sách "đã có", cán bộ nhập lại → trùng).
 */
describe('GET /cases/:id/subjects', () => {
  const canBo = {
    teamIds: ['t1'],
    userIds: ['u1'],
    writableTeamIds: ['t1'],
    writableUserIds: ['u1'],
    canDispatch: false,
  };
  function dungDoc(
    vuAn: Record<string, unknown> | null,
    subjectActions: string[] = [],
  ) {
    const actor = ordinaryCaseActorFixture();
    actor.role.permissions.push(
      ...subjectActions.map((action) => ({
        permission: { subject: 'Subject', action, conditions: null },
      })),
    );
    const prisma = {
      ...ordinaryCaseAuthorityFixture(),
      user: { findUnique: jest.fn().mockResolvedValue(actor) },
      case: { findFirst: jest.fn().mockResolvedValue(vuAn) },
      subject: {
        findMany: jest.fn().mockResolvedValue([{ id: 's1', fullName: 'A' }]),
      },
    };
    const service = new CasesService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      { emit: jest.fn() } as never,
    );
    return { service, prisma };
  }

  it('trả MỌI đối tượng chưa xoá của vụ án (không có take)', async () => {
    const { service, prisma } = dungDoc(VU_AN, ['read']);
    const kq = await service.getSubjectsDaCo('c1', canBo as never, 'actor-1');
    expect(kq.data).toEqual([{ id: 's1', fullName: 'A' }]);
    expect(kq.detailsWithheld).toBe(false);
    const [[arg]] = prisma.subject.findMany.mock.calls as unknown as [
      [Record<string, unknown>],
    ];
    expect(arg.where).toEqual({ caseId: 'c1', deletedAt: null });
    expect(arg).not.toHaveProperty('take');
    expect(arg.select).toMatchObject({
      fullName: true,
      dateOfBirth: true,
      gender: true,
      idNumber: true,
      address: true,
      phone: true,
      occupationId: true,
      nationalityId: true,
      crimeId: true,
      notes: true,
    });
  });

  it('vụ án ngoài phạm vi → 403, không đọc', async () => {
    const { service, prisma } = dungDoc({
      ...VU_AN,
      assignedTeamId: 't-khac',
      investigatorId: 'u-khac',
    });
    await expect(service.getSubjectsDaCo('c1', canBo as never)).rejects.toThrow(
      ForbiddenException,
    );
    expect(prisma.subject.findMany).not.toHaveBeenCalled();
  });

  /*
    The case detail already gives every case reader the name, type and birth date of each subject. What identifies and
    locates a person (identity number, address, phone, notes...) is the subject record itself: `read:Subject`.
  */
  it.each([
    ['a case reader without read:Subject', 'actor-1'],
    ['a call that names no actor', undefined],
  ])(
    'gives %s only what the case detail gives, and says so',
    async (_who, actorId) => {
      const { service, prisma } = dungDoc(VU_AN, ['write']);
      const result = await service.getSubjectsDaCo(
        'c1',
        canBo as never,
        actorId,
      );
      expect(result.detailsWithheld).toBe(true);
      const [[arg]] = prisma.subject.findMany.mock.calls as unknown as [
        [{ select: Record<string, boolean> }],
      ];
      expect(Object.keys(arg.select).sort()).toEqual([
        'dateOfBirth',
        'fullName',
        'id',
        'type',
      ]);
    },
  );
});

/**
 * Soát IDOR 19/09/2026: GET /cases/:id/status-history không kiểm phạm vi — cán bộ đọc được dòng thời gian trạng thái
 * và tên cán bộ thao tác của vụ án bất kỳ; id không tồn tại trả [] thay vì 404 (dò được id).
 */
describe('GET /cases/:id/status-history', () => {
  const canBo = {
    teamIds: ['t1'],
    userIds: ['u1'],
    writableTeamIds: ['t1'],
    writableUserIds: ['u1'],
    canDispatch: false,
  };
  function dungDoc(vuAn: Record<string, unknown> | null) {
    const prisma = {
      ...ordinaryCaseAuthorityFixture(),
      case: { findFirst: jest.fn().mockResolvedValue(vuAn) },
      caseStatusHistory: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new CasesService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      { emit: jest.fn() } as never,
    );
    return { service, prisma };
  }

  it('vụ án ngoài phạm vi → 403, không đọc lịch sử', async () => {
    const { service, prisma } = dungDoc({
      ...VU_AN,
      assignedTeamId: 't-khac',
      investigatorId: 'u-khac',
    });
    await expect(
      service.getStatusHistory('c1', canBo as never),
    ).rejects.toThrow(ForbiddenException);
    expect(prisma.caseStatusHistory.findMany).not.toHaveBeenCalled();
  });

  it('vụ án không tồn tại → 404 (không trả [] cho phép dò id)', async () => {
    const { service } = dungDoc(null);
    await expect(
      service.getStatusHistory('c-khong', canBo as never),
    ).rejects.toThrow(NotFoundException);
  });

  it('trong phạm vi → đọc được', async () => {
    const { service, prisma } = dungDoc(VU_AN);
    await service.getStatusHistory('c1', canBo as never);
    expect(prisma.caseStatusHistory.findMany).toHaveBeenCalled();
  });
});

/**
 * Trang chi tiết vụ án ẩn nút GHI (thêm đối tượng, luật sư, kết luận…) khi người xem chỉ ĐỌC được vụ án — vd điều phối
 * viên xem vụ án tổ khác (ngoài phạm vi chỉ xem + phân công, quyết định 19/09/2026). Trước đây nút vẫn hiện, bấm → 403.
 * Máy chủ trả `quyenGhi` tính bằng CHÍNH luật của checkWriteScope — giao diện không tự đoán phạm vi.
 */
describe('GET /cases/:id — quyenGhi', () => {
  function dungDoc(vuAn: Record<string, unknown>) {
    const prisma = {
      ...ordinaryCaseAuthorityFixture(),
      case: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ ...vuAn, subjects: [], petitions: [] }),
      },
      incident: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const service = new CasesService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      { emit: jest.fn() } as never,
    );
    return service;
  }
  const phamVi = (o: Record<string, unknown>) => ({
    teamIds: ['t1', 't2'],
    userIds: ['u1'],
    writableTeamIds: ['t1'],
    writableUserIds: ['u1'],
    canDispatch: false,
    ...o,
  });

  it('vụ án tổ ghi được → quyenGhi = true', async () => {
    const kq = await dungDoc(VU_AN).getById('c1', phamVi({}) as never);
    expect(kq.data.quyenGhi).toBe(true);
  });

  it('vụ án tổ CHỈ XEM → quyenGhi = false', async () => {
    const kq = await dungDoc({
      ...VU_AN,
      assignedTeamId: 't2',
      investigatorId: 'u-khac',
    }).getById('c1', phamVi({}) as never);
    expect(kq.data.quyenGhi).toBe(false);
  });

  it('điều phối viên xem vụ án tổ khác → đọc được nhưng quyenGhi = false', async () => {
    const kq = await dungDoc({
      ...VU_AN,
      assignedTeamId: 't9',
      investigatorId: 'u-khac',
    }).getById('c1', phamVi({ canDispatch: true }) as never);
    expect(kq.data.quyenGhi).toBe(false);
  });

  it('quản trị (không phạm vi) → quyenGhi = true', async () => {
    const kq = await dungDoc({ ...VU_AN, assignedTeamId: 't9' }).getById(
      'c1',
      null,
    );
    expect(kq.data.quyenGhi).toBe(true);
  });
});
