import type { KhaiThucThe } from '../sinh/sinh-tim-kiem';

/**
 * Teams (`teams`). No tag search of its own: it builds the shadow column `name_bd`, the target of the "Đơn vị lưu
 * giữ" tag of the registers (so-tam-dinh-chi.khai.ts).
 */
export const KHAI_TIM_KIEM_TO_CONG_TAC: KhaiThucThe = {
  thucThe: 'to-cong-tac',
  bang: 'teams',
  model: 'Team',
  // A short table: the migration loads the teams that exist.
  refreshExisting: true,
  truong: [
    { key: 'ma', nhan: 'Mã', kieu: 'ma-thuong', cot: 'code' },
    { key: 'ten', nhan: 'Tên tổ', kieu: 'chu', cot: 'name' },
  ],
};
