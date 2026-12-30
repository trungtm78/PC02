import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { TeamChoice } from '@/features/petitions/internalUnit';

export interface TeamOption {
  value: string; // Team.name (lưu vào donViXuLy — text; Team.name là @unique)
  label: string; // Team.name
}

const activeTeams = {
  queryKey: ['teams', 'options'],
  queryFn: async (): Promise<TeamChoice[]> => {
    const res = await api.get('/teams/options');
    return Array.isArray(res.data) ? res.data : (res.data?.data ?? []);
  },
  staleTime: 10 * 60 * 1000,
};

const toTeamOptions = (teams: TeamChoice[]): TeamOption[] =>
  teams.filter((t) => t.wardId == null).map((t) => ({ value: t.name, label: t.name }));

/**
 * Options Tổ/Nhóm cho FKSelect "Đơn vị xử lý" khi thuộc thẩm quyền.
 * GET /teams/options trả MẢNG THÔ (không bọc {data}) — đọc res.data trực tiếp.
 * Máy chủ chỉ trả tổ đang hoạt động nên không lọc isActive ở máy khách; value = name (lưu tên tổ vào donViXuLy, đồng nhất với nhánh danh mục DON_VI).
 *
 * CHỈ Tổ/Nhóm NỘI BỘ — bỏ tổ địa bàn (công an phường/xã).
 *
 * Đo prod 20/09/2026: danh sách tổ hoạt động có 192 tổ, trong đó **166 là công an phường/xã**
 * và chỉ **26 là Tổ/Nhóm thật**. Không lọc thì cán bộ gõ "Công an" vào ô nhãn "Chọn Tổ/Nhóm
 * xử lý" nhận về 166 dòng công an phường, còn Tổ mình cần thì chôn trong đó.
 *
 * Lọc không mất dữ liệu: 0 đơn thư đang dùng tên tổ ĐỊA BÀN làm Đơn vị xử lý, trong khi 17.199
 * đơn dùng tên Tổ chức năng.
 *
 * Phân biệt bằng cột `Team.wardId` (khai từ v0.33: rỗng = tổ chức năng), KHÔNG đoán theo tên —
 * tên là thứ người ta sửa được. Máy chủ không gửi `wardId` thì coi là chức năng: đoán nhầm
 * theo chiều kia sẽ xoá sạch danh sách.
 */
export function useTeamOptions(enabled = true) {
  return useQuery({ ...activeTeams, enabled, select: toTeamOptions });
}

/** Every active team with its place in the tree, from the same request: to tell a unit of PC02 from the root and the wards. */
export function useTeamChoices(enabled = true) {
  return useQuery({ ...activeTeams, enabled });
}
