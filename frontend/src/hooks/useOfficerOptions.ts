import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { hoTen } from '@/lib/hoTen';

/** Tổ của một cán bộ — ĐÚNG hình `/auth/me` và `GET /admin/users/options` trả, kể cả `isLeader`. */
export interface ToCuaCanBo {
  teamId: string;
  teamName: string;
  /** Tổ trưởng. Ô chọn theo tổ xếp tổ trưởng lên đầu nhóm, nên cắt trường này đi là buộc hỏi lại. */
  isLeader: boolean;
  /**
   * Tổ ĐỊA BÀN (công an phường/xã) chứ không phải tổ công tác trong đơn vị.
   *
   * Máy chủ suy từ `Team.wardId`. Tầng dựng nhóm gộp toàn bộ tổ địa bàn vào MỘT nhóm — đo
   * prod 20/09 thì 167/207 tổ có người là công an phường/xã, mỗi nơi một tài khoản.
   */
  laDiaBan: boolean;
}

export interface OfficerOption {
  caseAccessMode?: 'INTERNAL' | 'REPRESENTATION_ONLY';
  value: string; // User.id
  label: string; // Họ và tên, lùi về username khi thiếu
  /** Tổ của cán bộ. RỖNG (không phải undefined) khi chưa thuộc tổ nào — tầng dựng nhóm gom vào "Chưa có tổ". */
  teams: ToCuaCanBo[];
}

/** One account as `GET /admin/users/options` returns it (`GET /stay-register/choices` returns the same shape). */
export interface OfficerAccount {
  caseAccessMode?: 'INTERNAL' | 'REPRESENTATION_ONLY';
  id: string;
  firstName?: string | null;
  lastName?: string | null;
  username?: string | null;
  teams?: {
    teamId: string;
    teamName: string;
    isLeader?: boolean;
    laDiaBan?: boolean;
  }[] | null;
}

/** Accounts as options of an officer box: labelled by full name, with the user name when two share it, by name. */
export function toOfficerOptions(users: OfficerAccount[]): OfficerOption[] {
  // Dùng `hoTen` dùng chung, không chép tay phép ghép: tệp ấy tự nhận là "NƠI DUY NHẤT
  // quyết định thứ tự HỌ-trước-TÊN-sau", và phép ghép này từng bị chép ở 19 chỗ rồi lệch nhau.
  const tenHienThi = (u: OfficerAccount) => hoTen(u, undefined) || u.id;
  // Trùng họ tên (13 cặp trên prod, vd tài khoản cũ + tài khoản `.doi2`) → ghi kèm tên đăng nhập, không thì hai
  // dòng y hệt và chọn nhầm là lọc ra 0.
  const soLan = new Map<string, number>();
  for (const u of users) soLan.set(tenHienThi(u), (soLan.get(tenHienThi(u)) ?? 0) + 1);
  return users
    .map((u) => {
      const nhan = tenHienThi(u);
      return {
        ...(u.caseAccessMode && { caseAccessMode: u.caseAccessMode }),
        value: u.id,
        label: (soLan.get(nhan) ?? 0) > 1 ? `${nhan} (${u.username ?? u.id})` : nhan,
        // Máy chủ cũ (trước khi trả tổ) gửi `undefined` — quy về mảng rỗng ngay tại đây để
        // mọi nơi dùng chỉ gặp MỘT hình, không phải tự đỡ `undefined` từng chỗ.
        teams: (u.teams ?? []).map((t) => ({
          teamId: t.teamId,
          teamName: t.teamName,
          isLeader: t.isLeader ?? false,
          laDiaBan: t.laDiaBan ?? false,
        })),
      };
    })
    .sort((a, b) => a.label.localeCompare(b.label, 'vi')) as OfficerOption[];
}

/**
 * Every active account as an option, for the boxes that name an officer (forms, filters, assignment).
 *
 * `GET /admin/users/options`, never `GET /admin/users`: that one is the management list and needs `read:User`, which the
 * units do not hold. For 92 people on production it was refused and the boxes were silently empty (BH-126). The list is
 * whole: a page cut short would hide people. The forms show `isError`: an empty box must not pass for "nobody to choose".
 *
 * `enabled`: a screen whose filters are closed does not ask.
 */
export function useOfficerOptions(enabled = true) {
  return useQuery({
    queryKey: ['officers', 'options'],
    queryFn: async () => {
      const res = await api.get('/admin/users/options');
      const body = res.data as OfficerAccount[] | { data?: OfficerAccount[] } | undefined;
      return toOfficerOptions(Array.isArray(body) ? body : (body?.data ?? []));
    },
    enabled,
    staleTime: 10 * 60 * 1000,
  });
}
