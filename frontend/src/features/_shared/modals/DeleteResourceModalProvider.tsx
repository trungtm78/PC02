import {
  useCallback,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { Trash2, AlertTriangle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '@/lib/api';
import { useDauHieuDangSua } from '@/lib/cap-nhat/formDoDang';
import { flashSuccess } from '@/hooks/useFlashMessage';
import { PetitionDeletionFacts } from '@/features/petitions/components/PetitionDeletionFacts';
import { petitionForm } from '@/locales/petitionForm.vi';
import { extractApiError } from '@/lib/api-errors';
import { explainStayError } from '@/features/stay-register/errors';
import { STAY_PATHS } from '@/features/stay-register/menu';
import { stayRegister as stayTexts } from '@/locales/stayRegister.vi';
import { StayRegisterKind } from '@/shared/enums/generated';
import { DeleteResourceContext, type DeleteResourceArgs, type DeleteResourceType, type DeleteResourceModalApi } from './DeleteResourceModalContext';
import {
  BTN_DANGER,
  BTN_OUTLINE_SLATE,
  A11Y_FOCUS_RING,
} from '@/constants/styles';

/**
 * v0.62 PR1a — Singleton DeleteResourceModal provider.
 *
 * One <DeleteConfirmDialog> mounted at App root, triggered imperatively via
 * useDeleteResourceModal().open(args).
 *
 * Issues DELETE /{resource}/{id} on confirm. Calls onSuccess to refetch.
 *
 * Future: extend with delete-preflight (willUnlink banner) per legacy
 * CaseListPage.tsx:460-700. For now simple confirm + delete (matches
 * Lawyers/Subjects v0.51 pattern).
 */

/**
 * Tài nguyên mà máy chủ BẮT BUỘC kèm lý do khi xóa.
 *
 * `DeleteCaseDto` và `DeleteIncidentDto` đòi `reason` dài 10–500 ký tự. Hộp thoại trước nay
 * gửi lệnh xóa không kèm thân nên mọi lần xóa vụ án đều trả 400: cán bộ bấm Xóa, hộp thoại
 * đóng lại như đã xong, hồ sơ vẫn còn nguyên trong danh sách.
 */
const CAN_LY_DO: ReadonlySet<DeleteResourceType> = new Set(['cases', 'incidents']);

/** Cùng ngưỡng với DTO máy chủ — chặn tại chỗ thay vì để máy chủ trả 400. */
const LY_DO_TOI_THIEU = 10;
const LY_DO_TOI_DA = 500;

/** The entry in force a refused delete leads to, when the server named it: only to a person who may read it (BR-18). */
function entryOfRefusal(details: Record<string, unknown>[]): { entryId: string; code: string } | null {
  const { entryId, code } = details[0] ?? {};
  return typeof entryId === 'string' && typeof code === 'string' ? { entryId, code } : null;
}

/** The code of an entry says its register (BR-25): "DC-" is the discontinuation one. */
const pathOfEntry = ({ entryId, code }: { entryId: string; code: string }): string =>
  STAY_PATHS[code.startsWith('DC-') ? StayRegisterKind.DISCONTINUATION : StayRegisterKind.SUSPENSION].view(entryId);

export function DeleteResourceModalProvider({ children }: { children: ReactNode }) {
  const [args, setArgs] = useState<DeleteResourceArgs | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [entry, setEntry] = useState<{ entryId: string; code: string } | null>(null);
  const [lyDo, setLyDo] = useState('');
  // A petition is named, and what goes with it is said, before it can be confirmed (BH-37).
  const [petition, setPetition] = useState<{ name: string } | null>(null);
  const isPetition = args?.resourceType === 'petitions';
  const label = (isPetition ? petition?.name : undefined) ?? args?.recordLabel ?? args?.recordId;
  // Ô lý do xoá đã gõ thì app không tự lên bản mới (tải lại sẽ cuốn mất chữ).
  useDauHieuDangSua(args !== null && lyDo.trim() !== '');

  const canLyDo = args ? CAN_LY_DO.has(args.resourceType) : false;
  const lyDoHopLe =
    lyDo.trim().length >= LY_DO_TOI_THIEU && lyDo.trim().length <= LY_DO_TOI_DA;

  const open = useCallback((next: DeleteResourceArgs) => {
    setArgs(next);
    setError(null);
    setEntry(null);
    setLyDo('');
  }, []);

  const close = useCallback(() => {
    setArgs(null);
    setError(null);
    setEntry(null);
    setLyDo('');
  }, []);

  const confirm = useCallback(async () => {
    if (!args) return;
    const duong = `/${args.resourceType}/${args.recordId}`;
    setLoading(true);
    setError(null);
    setEntry(null);
    try {
      if (CAN_LY_DO.has(args.resourceType)) {
        await api.delete(duong, { data: { reason: lyDo.trim() } });
      } else {
        await api.delete(duong);
      }
      // An id says nothing to the person: without a name the record is only "the record".
      flashSuccess(`Đã xóa ${(label !== args.recordId && label) || "hồ sơ"}.`);
      args.onSuccess?.();
      close();
    } catch (e) {
      const refusal = explainStayError(e);
      if (refusal.code === 'STAY_RECORD_HAS_ACTIVE_ENTRY') {
        setError(refusal.message);
        setEntry(entryOfRefusal(refusal.details));
        return;
      }
      // Máy chủ trả lỗi dạng `{ error: { message } }`; đọc `data.message` là luôn rơi về câu chung chung
      // và giấu mất lý do thật (vd "chỉ xóa được hồ sơ đang Tiếp nhận").
      setError(extractApiError(e, 'Xóa thất bại').messages.join(', '));
    } finally {
      setLoading(false);
    }
  }, [args, close, label, lyDo]);

  const apiObj = useMemo<DeleteResourceModalApi>(() => ({ open }), [open]);

  return (
    <DeleteResourceContext.Provider value={apiObj}>
      {children}
      {args && (
        <div
          data-testid="delete-confirm-modal"
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/40 p-4"
        >
          <div className="w-full max-w-md rounded-lg bg-white p-6 shadow-xl">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-6 h-6 text-red-500 flex-shrink-0 mt-1" aria-hidden="true" />
              <div className="flex-1">
                <h2 className="text-lg font-semibold text-slate-900">Xác nhận xóa</h2>
                <p className="mt-1 text-sm text-slate-700">
                  Bạn có chắc muốn xóa{' '}
                  <strong data-testid="xoa-ten-ban-ghi">{label}</strong>?
                </p>
                {isPetition && <PetitionDeletionFacts id={args.recordId} onReady={setPetition} />}
                <p className="mt-2 text-xs text-red-600">
                  {canLyDo
                    ? 'Hồ sơ sẽ bị gỡ khỏi danh sách. Lý do được ghi vào nhật ký.'
                    : isPetition
                      ? petitionForm.remove.final
                      : 'Hành động này không thể hoàn tác.'}
                </p>
                {canLyDo && (
                  <div className="mt-3">
                    <label
                      htmlFor="ly-do-xoa"
                      className="block text-sm font-medium text-slate-700"
                    >
                      Lý do xóa <span className="text-red-500">*</span>
                    </label>
                    <textarea
                      id="ly-do-xoa"
                      data-testid="input-ly-do-xoa"
                      rows={3}
                      value={lyDo}
                      maxLength={LY_DO_TOI_DA}
                      onChange={(e) => setLyDo(e.target.value)}
                      placeholder="Vì sao gỡ hồ sơ này? (ít nhất 10 ký tự)"
                      className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm focus:border-blue-400 focus:ring-2 focus:ring-blue-400"
                    />
                    <p className="mt-1 text-xs text-slate-500">
                      {lyDo.trim().length}/{LY_DO_TOI_DA} ký tự — tối thiểu {LY_DO_TOI_THIEU}.
                    </p>
                  </div>
                )}
                {error && (
                  <p
                    role="alert"
                    className="mt-2 rounded bg-red-50 px-2 py-1 text-xs text-red-700"
                  >
                    {error}
                    {entry && (
                      <Link to={pathOfEntry(entry)} onClick={close} className={`mt-1 block font-medium underline ${A11Y_FOCUS_RING}`}>
                        {stayTexts.openEntryOfRecord(entry.code)}
                      </Link>
                    )}
                  </p>
                )}
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                data-testid="btn-cancel-delete"
                className={`${BTN_OUTLINE_SLATE} ${A11Y_FOCUS_RING}`}
                onClick={close}
                disabled={loading}
              >
                Hủy
              </button>
              <button
                type="button"
                data-testid="btn-confirm-delete"
                className={`${BTN_DANGER} ${A11Y_FOCUS_RING} inline-flex items-center gap-1.5`}
                onClick={confirm}
                disabled={loading || (canLyDo && !lyDoHopLe) || (isPetition && !petition)}
              >
                <Trash2 className="w-4 h-4" />
                {loading ? 'Đang xóa...' : 'Xóa'}
              </button>
            </div>
          </div>
        </div>
      )}
    </DeleteResourceContext.Provider>
  );
}
