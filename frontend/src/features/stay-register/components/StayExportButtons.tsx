/**
 * The Excel exports of a register list (AC-08), in the filter panel beside "Áp dụng": "đang xem" (the columns on
 * the screen), "theo mẫu sổ" (the import sheet of the register, to be imported again) and "mọi trường" (for who holds
 * `exportFull`). All send the filters, search tags and order of the list
 * as they are applied, so the file holds the rows the screen shows; the server decides what the person may read.
 */
import { NutXuatTheoBoLoc } from '@/features/_shared/list-filters/NutXuatTheoBoLoc';
import { stayRegisterIo as T } from '@/locales/stayRegisterIo.vi';
import type { StayRecordKind, StayRegisterKind } from '@/shared/enums/generated';

export interface StayExportButtonsProps {
  register: StayRegisterKind;
  recordKind: StayRecordKind;
  /** The filters, tags and order of the list as applied, without the page. */
  params: Record<string, unknown>;
  /** The keys of the columns shown, in their order (without the actions column). */
  columns: string[];
  total: number | null;
  hasUnappliedChanges: boolean;
  onApply: () => void;
  canExportFull: boolean;
}

export function StayExportButtons({
  register,
  recordKind,
  params,
  columns,
  total,
  hasUnappliedChanges,
  onApply,
  canExportFull,
}: StayExportButtonsProps) {
  const sent = { ...params, register, recordKind };
  return (
    <>
      {total !== null && (
        <span className="text-xs text-slate-500" data-testid="stay-export-matched">
          {T.export.matched(total)}
        </span>
      )}
      <NutXuatTheoBoLoc
        duongDan="/stay-register/export/list"
        thamSo={sent}
        cot={columns}
        tong={total}
        hasUnappliedChanges={hasUnappliedChanges}
        onApply={onApply}
        tenDuPhong={T.export.fileName.list}
        nhanRieng={T.export.list}
        testId="stay-export-list"
        doneMessage={T.export.done}
      />
      <NutXuatTheoBoLoc
        duongDan="/stay-register/export/layout"
        thamSo={sent}
        cot={[]}
        boQuaCot
        tong={total}
        hasUnappliedChanges={hasUnappliedChanges}
        onApply={onApply}
        tenDuPhong={T.export.fileName.layout}
        nhanRieng={T.export.layout}
        goiY={T.export.layoutHint}
        testId="stay-export-layout"
        doneMessage={T.export.done}
      />
      {canExportFull && (
        <NutXuatTheoBoLoc
          duongDan="/stay-register/export/full"
          thamSo={sent}
          cot={[]}
          boQuaCot
          tong={total}
          hasUnappliedChanges={hasUnappliedChanges}
          onApply={onApply}
          tenDuPhong={T.export.fileName.full}
          nhanRieng={T.export.full}
          goiY={T.export.fullHint}
          testId="stay-export-full"
          doneMessage={T.export.done}
        />
      )}
    </>
  );
}
