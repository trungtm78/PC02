import type { KhaiThucThe } from '../sinh/sinh-tim-kiem';

/**
 * The accused of a register entry (`stay_entry_accused`). No list screen of its own: it builds the shadow column
 * `full_name_bd`, the target of the "Bị can" tag of the registers (so-tam-dinh-chi.khai.ts).
 */
export const KHAI_TIM_KIEM_BI_CAN_SO: KhaiThucThe = {
  thucThe: 'bi-can-so-tam-dinh-chi',
  bang: 'stay_entry_accused',
  model: 'StayEntryAccused',
  refreshExisting: true,
  truong: [{ key: 'hoTen', nhan: 'Họ tên', kieu: 'chu', cot: 'fullName' }],
};
