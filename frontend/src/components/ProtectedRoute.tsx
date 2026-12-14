import { useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { authStore } from '@/stores/auth.store';
import { coTheCoPhienOTabKhac, xinPhienTuTabKhac } from '@/lib/chiaSePhien';
import { rememberReturnPath } from '@/lib/returnPath';
import type { ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

/**
 * Cổng đăng nhập. Tab MỚI mở không có token (token ở `sessionStorage`, riêng từng tab): trước khi đẩy sang /login, xin
 * phiên từ các tab khác đang mở (`lib/chiaSePhien.ts`). Chỉ chờ khi trình duyệt còn dấu vết một phiên chưa đăng xuất;
 * chưa đăng nhập thật thì chuyển thẳng sang /login như cũ, không chờ.
 */
export function ProtectedRoute({ children }: Props) {
  const location = useLocation();
  const [dangXin, setDangXin] = useState(() => !authStore.isAuthenticated() && coTheCoPhienOTabKhac());

  useEffect(() => {
    if (!dangXin) return;
    let huy = false;
    void xinPhienTuTabKhac().then(() => {
      if (!huy) setDangXin(false);
    });
    return () => {
      huy = true;
    };
  }, [dangXin]);

  if (authStore.isAuthenticated()) return <>{children}</>;
  if (dangXin) {
    return (
      <div role="status" data-testid="dang-kiem-tra-phien" className="p-8 text-center text-sm text-slate-500">
        Đang kiểm tra phiên đăng nhập…
      </div>
    );
  }
  // The page asked for is where the sign-in comes back to (AC-107): after the session ended, or in a tab opened at it.
  // Writing it is idempotent, so doing it while rendering is harmless.
  rememberReturnPath(`${location.pathname}${location.search}${location.hash}`);
  return <Navigate to="/login" replace />;
}
