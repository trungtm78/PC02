import { useState, useEffect } from 'react';
import { api } from '@/lib/api';
import { extractApiError } from '@/lib/api-errors';
import { Modal } from '@/components/shared/Modal';
import { BTN_PRIMARY, BTN_SECONDARY } from '@/constants/styles';
import { useOfficerOptions } from '@/hooks/useOfficerOptions';
import { fkSelect } from '@/locales/fkSelect.vi';

export type AssignResourceType = 'cases' | 'incidents' | 'petitions';

interface Team {
  id: string;
  name: string;
}

interface AssignModalProps {
  open: boolean;
  onClose: () => void;
  resourceType: AssignResourceType;
  recordId: string;
  currentUpdatedAt?: string;
  currentTeamId?: string | null;
  currentInvestigatorId?: string | null;
  onSuccess: (response: unknown) => void;
}

export function AssignModal({
  open,
  onClose,
  resourceType,
  recordId,
  currentUpdatedAt,
  currentTeamId,
  currentInvestigatorId,
  onSuccess,
}: AssignModalProps) {
  const [teams, setTeams] = useState<Team[]>([]);
  /**
   * MỘT nguồn cán bộ duy nhất, rồi lọc theo tổ TẠI MÁY.
   *
   * Bản cũ hỏi `GET /admin/users?teamId=...`, nhưng `QueryUsersDto` KHÔNG khai `teamId` và
   * máy chủ bật `forbidNonWhitelisted` → 400, bị `.catch` nuốt, ô cán bộ LUÔN RỖNG trên prod.
   * Đúng lớp lỗi `isActive` bắt được ngày 09/09/2026. Lời gọi ấy còn dựa vào `limit` mặc định
   * 20, nên kể cả có chạy thì tổ đông hơn 20 người vẫn bị cắt.
   */
  const { data: dsCanBo = [], isError: officersFailed } = useOfficerOptions(open);
  const [selectedTeamId, setSelectedTeamId] = useState(currentTeamId ?? '');
  const [selectedUserId, setSelectedUserId] = useState(currentInvestigatorId ?? '');
  const [deadline, setDeadline] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    // `GET /teams/options` trả MẢNG THÔ, không bọc `{data}` — đọc `r.data.data` là luôn `undefined`,
    // nên danh sách Tổ RỖNG trên prod mà không báo gì. Nhận cả hai hình cho chắc.
    api
      .get<Team[] | { data?: Team[] }>('/teams/options')
      .then((r) => setTeams(Array.isArray(r.data) ? r.data : (r.data?.data ?? [])))
      .catch(() => {
        setTeams([]);
        setError(fkSelect.loadFailed);
      });
  }, [open]);

  /** Cán bộ của tổ đang chọn. Lọc tại máy vì máy chủ không nhận khoá `teamId` (xem trên). */
  const users = selectedTeamId
    ? dsCanBo.filter((u) => u.teams.some((t) => t.teamId === selectedTeamId))
    : [];

  // Reset state when modal opens
  useEffect(() => {
    if (open) {
      setSelectedTeamId(currentTeamId ?? '');
      setSelectedUserId(currentInvestigatorId ?? '');
      setDeadline('');
      setError(null);
    }
  }, [open, currentTeamId, currentInvestigatorId]);

  const handleSubmit = async () => {
    if (!selectedTeamId) {
      setError('Vui lòng chọn tổ điều tra');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const body: Record<string, unknown> = {
        assignedTeamId: selectedTeamId,
        ...(selectedUserId && { [resourceType === 'petitions' ? 'assignedToId' : 'investigatorId']: selectedUserId }),
        ...(currentUpdatedAt && { expectedUpdatedAt: currentUpdatedAt }),
        ...(deadline && resourceType === 'petitions' && { deadline }),
      };
      const response = await api.patch(`/${resourceType}/${recordId}/assign`, body);
      onSuccess(response.data);
      onClose();
    } catch (err: unknown) {
      setError(extractApiError(err, 'Phân công thất bại. Vui lòng thử lại.').message);
    } finally {
      setLoading(false);
    }
  };

  const title = currentTeamId ? 'Phân công lại' : 'Phân công';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      maxWidth="max-w-lg"
      footer={
        <>
          <button onClick={onClose} className={BTN_SECONDARY} disabled={loading}>
            Hủy
          </button>
          <button onClick={handleSubmit} className={BTN_PRIMARY} disabled={loading || !selectedTeamId}>
            {loading ? 'Đang lưu...' : 'Phân công'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {error && (
          <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg p-3">
            {error}
          </div>
        )}

        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">
            Tổ điều tra <span className="text-red-500">*</span>
          </label>
          <select
            className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            value={selectedTeamId}
            onChange={(e) => { setSelectedTeamId(e.target.value); setSelectedUserId(''); }}
          >
            <option value="">-- Chọn tổ --</option>
            {teams.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">
            {resourceType === 'petitions' ? 'Cán bộ xử lý' : 'Điều tra viên'}{' '}
            <span className="text-slate-400 text-xs">(tuỳ chọn)</span>
          </label>
          <select
            className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-slate-50"
            value={selectedUserId}
            onChange={(e) => setSelectedUserId(e.target.value)}
            disabled={!selectedTeamId}
          >
            <option value="">-- Chọn cán bộ --</option>
            {users.map((u) => (
              <option key={u.value} value={u.value}>
                {u.label}
              </option>
            ))}
          </select>
          {officersFailed && <p role="alert" className="mt-1 text-xs text-red-600">{fkSelect.loadFailed}</p>}
        </div>

        {resourceType === 'petitions' && (
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Thời hạn <span className="text-slate-400 text-xs">(tuỳ chọn)</span>
            </label>
            <input
              type="date"
              className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              value={deadline}
              onChange={(e) => setDeadline(e.target.value)}
            />
          </div>
        )}
      </div>
    </Modal>
  );
}
