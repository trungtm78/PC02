/**
 * The cells of the case and incident forms that the registers of stays write (BR-21, AC-R06): decision number and date,
 * reasons, basis, restoration and limitation. The forms keep showing them, read-only, and never send them; the server
 * leaves them out when an old body still carries them.
 *
 * Names are the ones of the legacy layout (`legacy-form-layout.def.ts`): the case form reads its own columns by them,
 * the incident form by the same names bound to its columns (`features/incidents/legacy-form-binding.ts`).
 *
 * The "Vụ việc TĐC" tab of the CASE form keeps its cells editable: they are columns of the case itself
 * (`soQDTamDinhChiNguonTin`, ...) that the registers never write, unlike the same tab of the INCIDENT form, whose
 * cells are the incident's register columns.
 */
import type { LegacyLayoutItem } from '@/features/legacy-form/types';

/** Layout fields of the case form written by the registers (the case's own columns of `CASE_REGISTER_COLUMNS`). */
export const CASE_REGISTER_OWNED_FIELDS: ReadonlySet<string> = new Set([
  'soQuyetDinhTamDinhChi',
  'ngayTamDinhChi',
  'canCuTamDinhChiVuAn',
  'lyDoTamDinhChiVuAn',
  'ngayHetThoiHieu',
  'soQuyetDinhPhucHoi',
  'ngayPhucHoi',
  'canCuPhucHoiVuAn',
  'soQDDinhChiVuAn',
  'ngayDinhChiVuAn',
]);

/** Layout fields of the incident form written by the registers (its columns of `INCIDENT_REGISTER_COLUMNS`). */
export const INCIDENT_REGISTER_OWNED_FIELDS: ReadonlySet<string> = new Set([
  'soQuyetDinhTamDinhChiVV',
  'ngayTamDinhChiVV',
  'canCuTamDinhChi',
  'lyDoTamDinhChiVuViec',
  'ngayHetThoiHieuVV',
  'soQuyetDinhPhucHoiVV',
  'ngayPhucHoiVV',
]);

/** The items of a tab that the register owns, in the order of the layout (a field shown twice is listed once). */
export function registerOwnedItems<Item extends Pick<LegacyLayoutItem, 'field'>>(
  items: readonly Item[],
  owned: ReadonlySet<string>,
): Item[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (!owned.has(item.field) || seen.has(item.field)) return false;
    seen.add(item.field);
    return true;
  });
}
