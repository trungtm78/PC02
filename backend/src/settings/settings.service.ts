import { Injectable, BadRequestException, Optional } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { SETTINGS_KEY } from '../common/constants/settings-keys.constants';
import {
  MAC_DINH_KY,
  MAC_DINH_TRUONG,
  giaiKyThongKe,
  type CauHinhKyThongKe,
  type KyDaGiai,
} from '../common/utils/thong-ke-ky.util';
import {
  BAM_DONG_MAC_DINH,
  BAM_DONG_NHAN,
  GIA_TRI_HOP_LE_THEO_KHOA,
  KHOA_GIAO_DIEN,
} from '../common/constants/giao-dien.constants';
import {
  DEADLINE_RULE_KEY_SET,
  DEADLINE_RULE_KEYS,
} from '../deadline-rules/constants/deadline-rule-keys.constants';
import {
  STAY_SETTING_DESCRIPTORS,
  STAY_SETTINGS_SAVED_EVENT,
  isStaySettingKey,
  type StaySettingKey,
} from '../stay-register/stay-settings';
import {
  STAY_SETTINGS_TRANSACTION,
  saveStaySettings,
} from '../stay-register/stay-limitation.service';
import {
  NUMBERING_YEAR_START_DEFAULT,
  formatYearStart,
  parseYearStart,
} from '../document-numbers/numbering-year-setting';

/**
 * Hard-guard: the 12 deadline rule keys are managed by DeadlineRulesService
 * (table `deadline_rule_versions`) post-migration `20260511_deadline_rule_versioning`.
 * Any call here for those keys is a contract violation — surface it loudly
 * rather than silently returning stale data.
 */
function assertNotDeadlineKey(key: string): void {
  if (DEADLINE_RULE_KEY_SET.has(key)) {
    throw new BadRequestException(
      `[contract] '${key}' is a deadline rule managed by DeadlineRulesService. ` +
        `Call deadlineRules.getActiveValue('${key}') instead. ` +
        `Direct settings access for this key was removed in migration 20260511_deadline_rule_versioning.`,
    );
  }
}

@Injectable()
export class SettingsService {
  private cache: Map<string, string> = new Map();
  private cacheTimestamp = 0;
  private readonly CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes — single-instance assumption

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly events?: EventEmitter2,
  ) {}

  async getAll() {
    const settings = await this.prisma.systemSetting.findMany({
      orderBy: { key: 'asc' },
    });
    return { success: true, data: settings };
  }

  /**
   * Kỳ thống kê đang áp — dùng cho thẻ số, danh sách và badge trên thanh menu.
   *
   * `override` là lựa chọn TẠM THỜI của cán bộ trên trang; không truyền thì lấy mặc định
   * admin đặt trong Cài đặt hệ thống. Một nguồn sự thật duy nhất cho cả ba chỗ đếm.
   */
  async getKyThongKe(
    override?: CauHinhKyThongKe,
    now: Date = new Date(),
  ): Promise<KyDaGiai> {
    if (override?.ky) return giaiKyThongKe(override, now);

    return giaiKyThongKe(
      {
        ky: await this.getValue(SETTINGS_KEY.THONG_KE_KY),
        truong:
          override?.truong ??
          (await this.getValue(SETTINGS_KEY.THONG_KE_TRUONG_NGAY)),
        tuNgay: await this.getValue(SETTINGS_KEY.THONG_KE_TU_NGAY),
        denNgay: await this.getValue(SETTINGS_KEY.THONG_KE_DEN_NGAY),
      },
      now,
    );
  }

  async getValue(key: string): Promise<string | null> {
    assertNotDeadlineKey(key);

    if (
      Date.now() - this.cacheTimestamp < this.CACHE_TTL_MS &&
      this.cache.has(key)
    ) {
      return this.cache.get(key) ?? null;
    }

    const settings = await this.prisma.systemSetting.findMany();
    this.cache.clear();
    for (const s of settings) {
      this.cache.set(s.key, s.value);
    }
    this.cacheTimestamp = Date.now();

    return this.cache.get(key) ?? null;
  }

  /**
   * Cấu hình giao diện cho MỌI người dùng đăng nhập. Danh sách trắng `KHOA_GIAO_DIEN`: không bao giờ lộ khoá khác
   * (2FA, thời hạn…) qua đường không đòi quyền Setting. Thiếu dòng hoặc giá trị không còn hợp lệ → mặc định trong mã.
   */
  async getGiaoDien(): Promise<{
    success: true;
    data: Record<string, string>;
  }> {
    const data: Record<string, string> = {};
    for (const key of KHOA_GIAO_DIEN) {
      const val = await this.getValue(key);
      const hopLe = GIA_TRI_HOP_LE_THEO_KHOA[key];
      data[key] =
        val !== null && (!hopLe || hopLe.includes(val))
          ? val
          : BAM_DONG_MAC_DINH[key];
    }
    return { success: true, data };
  }

  async getNumericValue(key: string, fallback: number): Promise<number> {
    assertNotDeadlineKey(key);
    const val = await this.getValue(key);
    if (val === null) return fallback;
    const num = parseInt(val, 10);
    return isNaN(num) ? fallback : num;
  }

  /**
   * @deprecated The legacy /settings/deadlines endpoint returns deadline data
   * via DeadlineRulesService.listActive() now. This method is preserved only
   * to keep the route URL stable — internally it proxies a deprecation hint.
   */
  getDeadlines() {
    return Promise.resolve({
      success: false,
      message:
        'Endpoint chuyển sang /api/v1/deadline-rules. Vui lòng cập nhật client gọi getActiveDeadlineRules thay thế.',
      data: {},
    });
  }

  async updateValue(
    key: string,
    value: string,
    actorId?: string,
    meta?: { ipAddress?: string; userAgent?: string },
  ) {
    assertNotDeadlineKey(key);

    // Giá trị lạ cho khoá có danh mục → 400, KHÔNG lưu: lưu rồi thì giao diện nhận một giá trị không hiểu và
    // lặng lẽ rơi về mặc định, còn admin tưởng cấu hình đã có hiệu lực.
    const hopLe = GIA_TRI_HOP_LE_THEO_KHOA[key];
    if (hopLe && !hopLe.includes(value)) {
      throw new BadRequestException(
        `Giá trị '${String(value)}' không hợp lệ cho '${key}'. Chọn một trong: ${hopLe.join(', ')}`,
      );
    }

    // The settings of the stay registers have their own checks (a positive number, the order of the three thresholds),
    // refused with a code the screen translates, and the audit line is written in the same transaction as the change.
    if (isStaySettingKey(key)) {
      return this.updateStaySetting(key, value, actorId, meta);
    }

    const existing = await this.prisma.systemSetting.findUnique({
      where: { key },
    });
    if (!existing) {
      return { success: false, message: `Cấu hình '${key}' không tồn tại` };
    }

    // The mode of permissions by team changes what every officer may do, in BOTH directions: switching it off gives
    // back what a team's configuration took away. It is changed only on the permission screen (administrators, a
    // reason, a history, two people to enforce): never from this generic form, whatever the value.
    if (key === SETTINGS_KEY.QUYEN_THEO_TO_CHE_DO) {
      return {
        success: false,
        message:
          'Chế độ này chỉ đổi được ở màn Phân quyền theo tổ (tab Áp dụng).',
      };
    }

    let normalizedValue = value;
    // The day the numbering year of every number begins: a day of every year, stored as DD/MM. A value the number
    // engine could not read would put every series back on the calendar year without a word, so it is refused.
    if (key === SETTINGS_KEY.NAM_DANH_SO_BAT_DAU) {
      const start = parseYearStart(value);
      if (!start) {
        throw new BadRequestException(
          `Ngày bắt đầu năm đánh số phải có dạng ngày/tháng và có trong mọi năm (vd 15/12; 01/01 là theo năm dương lịch; không dùng 29/02). Đã nhập: '${String(value)}'`,
        );
      }
      normalizedValue = formatYearStart(start);
    }
    if (existing.unit === 'ngày' || existing.unit === 'lần') {
      const num = parseInt(value, 10);
      if (isNaN(num) || num < 0 || num > 365) {
        return {
          success: false,
          message: `Giá trị phải là số nguyên từ 0 đến 365`,
        };
      }
      normalizedValue = String(num);
    }

    const updated = await this.prisma.systemSetting.update({
      where: { key },
      data: { value: normalizedValue },
    });

    this.cache.clear();
    this.cacheTimestamp = 0;

    // v0.29: audit log setting change with before/after value pair.
    if (actorId) {
      await this.audit.log({
        userId: actorId,
        action: 'SETTING_UPDATED',
        subject: 'SystemSetting',
        subjectId: key,
        metadata: {
          before: { key, value: existing.value },
          after: { key, value: normalizedValue },
        },
        ipAddress: meta?.ipAddress,
        userAgent: meta?.userAgent,
      });
    }

    return {
      success: true,
      data: updated,
      message: 'Cập nhật cấu hình thành công',
    };
  }

  /**
   * One setting of the stay registers (AC-55). The checks that need the other thresholds read them inside the same
   * transaction as the write, so the order that was judged is the order that is stored; a refusal throws a
   * `StayRuleError` and leaves the row, the audit log and the cache untouched.
   */
  private async updateStaySetting(
    key: StaySettingKey,
    value: string,
    actorId: string | undefined,
    meta: { ipAddress?: string; userAgent?: string } | undefined,
  ) {
    // The same save as the block of the stay settings (S-12): serialised, audited, and a change of a year count
    // recomputes every auto-computed end date before this request returns (F16).
    const updated = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.systemSetting.findUnique({ where: { key } });
      if (!existing) return null;
      const saved = await saveStaySettings(
        tx,
        this.audit,
        { id: actorId, ...meta },
        { [key]: value },
      );
      return saved.rows[0];
    }, STAY_SETTINGS_TRANSACTION);
    if (!updated) {
      return { success: false, message: `Cấu hình '${key}' không tồn tại` };
    }

    this.cache.clear();
    this.cacheTimestamp = 0;
    // The years and thresholds moved dates and levels: the bells of the registers follow at once (L9.1).
    await this.events?.emitAsync(STAY_SETTINGS_SAVED_EVENT);
    return {
      success: true,
      data: updated,
      message: 'Cập nhật cấu hình thành công',
    };
  }

  /**
   * Seed only non-deadline ops settings. Deadline rules (12 keys) are seeded
   * by `seedDeadlineRules.ts` into `deadline_rule_versions`.
   */
  async seed() {
    const defaults = [
      {
        key: SETTINGS_KEY.NAM_DANH_SO_BAT_DAU,
        value: NUMBERING_YEAR_START_DEFAULT,
        label:
          'Ngày bắt đầu năm đánh số chứng từ (ngày/tháng; 01/01 = năm dương lịch; chỉ áp cho mã số, không áp cho kỳ báo cáo)',
        unit: null,
        legalBasis: null,
      },
      {
        key: SETTINGS_KEY.THONG_BAO_DON_VI_XU_LY,
        value: 'true',
        label:
          'Thông báo chuông cho đơn vị xử lý khi được giao đơn, và cho người nhập, đơn vị tạo khi có báo cáo kết quả',
        unit: null,
        legalBasis: null,
      },
      {
        key: SETTINGS_KEY.TWO_FA_ENABLED,
        value: 'false',
        label: 'Bật xác thực 2 lớp (2FA)',
        unit: null,
        legalBasis: null,
      },
      {
        key: SETTINGS_KEY.CANH_BAO_SAP_HAN,
        value: '7',
        label: 'Ngưỡng cảnh báo sắp đến hạn (app mobile)',
        unit: 'ngày',
        legalBasis: null,
      },
      {
        key: SETTINGS_KEY.NHAC_VIEC_DON_DOC_CAP_TREN_NGAY,
        value: '3',
        label:
          'Bước xử lý quá hạn bao nhiêu ngày thì báo trưởng đơn vị cấp trên (0 = không báo; bước của quy trình có thể đặt riêng)',
        unit: 'ngày',
        legalBasis: null,
      },
      {
        key: SETTINGS_KEY.NHAC_VIEC_DON_DOC_LANH_DAO_NGAY,
        value: '7',
        label:
          'Bước xử lý quá hạn bao nhiêu ngày thì báo nhóm lãnh đạo (0 = không báo; bước của quy trình có thể đặt riêng)',
        unit: 'ngày',
        legalBasis: null,
      },
      {
        key: SETTINGS_KEY.THOI_HAN_XOA_VU_VIEC,
        value: '180',
        label: 'Số ngày giữ vụ việc đã xóa mềm',
        unit: 'ngày',
        legalBasis: 'Quy chế nội bộ',
      },
      // v0.31.0.2: số giờ creator có thể tự xóa vụ án (status=TIEP_NHAN). Ngoài window → chỉ ADMIN.
      {
        key: SETTINGS_KEY.THOI_HAN_XOA_VU_AN,
        value: '72',
        label: 'Số giờ creator được tự xóa vụ án sau khi tạo',
        unit: 'giờ',
        legalBasis: 'Quy chế nội bộ',
      },
      // v0.33.0.0 Phase 5-lite: edit window cho ward officer
      // v0.36.0.0: bump default 24h → 168h (7 ngày) per /autoplan UC1 — BLTTHS Đ.147
      // cho 20 ngày verify tin báo, 24h là quá ngắn cho điều tra thực tế.
      {
        key: SETTINGS_KEY.THOI_HAN_EDIT_VU_VAN,
        value: '168',
        label:
          'Số giờ cán bộ phường khuyến nghị sửa dữ liệu (warning-only, override per-Team). Default 168h = 7 ngày (BLTTHS Đ.147 verify 20 ngày).',
        unit: 'giờ',
        legalBasis: 'BLTTHS Đ.147 + Quy chế nội bộ',
      },
      // v0.75 — Kỳ thống kê. Mặc định THÁNG HIỆN TẠI theo NGÀY TIẾP NHẬN; admin đổi được
      // trong Cài đặt hệ thống hoặc bấm "Về mặc định". Hai khoá ngày chỉ dùng khi kỳ là
      // KHOANG_TUY_CHON; để rỗng thì `giaiKyThongKe` rơi về mặc định chứ không ném lỗi.
      {
        key: SETTINGS_KEY.THONG_KE_KY,
        value: MAC_DINH_KY,
        label: 'Kỳ thống kê mặc định (thẻ số, danh sách, badge menu)',
        unit: null,
        legalBasis: null,
      },
      {
        key: SETTINGS_KEY.THONG_KE_TRUONG_NGAY,
        value: MAC_DINH_TRUONG,
        label: 'Thống kê tính theo ngày nào',
        unit: null,
        legalBasis: null,
      },
      {
        key: SETTINGS_KEY.THONG_KE_TU_NGAY,
        value: '',
        label: 'Kỳ thống kê — từ ngày (chỉ dùng khi chọn khoảng tuỳ chọn)',
        unit: null,
        legalBasis: null,
      },
      {
        key: SETTINGS_KEY.THONG_KE_DEN_NGAY,
        value: '',
        label: 'Kỳ thống kê — đến ngày (chỉ dùng khi chọn khoảng tuỳ chọn)',
        unit: null,
        legalBasis: null,
      },
      {
        key: SETTINGS_KEY.QUYEN_THEO_TO_CHE_DO,
        value: 'OFF',
        label:
          'Phân quyền theo tổ: OFF (theo vai trò như cũ), SHADOW (tính song song để so sánh), ENFORCE (áp dụng)',
        unit: null,
        legalBasis: null,
      },
      // Sổ Tạm đình chỉ / Đình chỉ (AC-55): the defaults live in `stay-settings.ts`, the one place that reads them.
      ...STAY_SETTING_DESCRIPTORS.map((d) => ({
        key: d.key,
        value: String(d.defaultValue),
        label: d.label,
        unit: d.unit,
        legalBasis: null,
      })),
      ...KHOA_GIAO_DIEN.map((key) => ({
        key,
        value: BAM_DONG_MAC_DINH[key],
        label: BAM_DONG_NHAN[key],
        unit: null,
        legalBasis: null,
      })),
    ];

    for (const d of defaults) {
      await this.prisma.systemSetting.upsert({
        where: { key: d.key },
        create: d,
        update: {},
      });
    }

    // Defensive cleanup: if any deadline keys exist in system_settings post-migration
    // (e.g. someone manually inserted them), remove them.
    await this.prisma.systemSetting.deleteMany({
      where: { key: { in: [...DEADLINE_RULE_KEYS] } },
    });

    return {
      success: true,
      message: `Seeded ${defaults.length} ops settings (deadline rules managed by DeadlineRulesService)`,
    };
  }
}
