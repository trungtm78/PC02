import { Link } from 'react-router-dom';

/**
 * An address no screen answers to. It used to lead to the sign-in page, which reads as "you have been signed out"
 * although the session was alive.
 */
export default function NotFoundPage() {
  return (
    <div className="flex items-center justify-center h-full p-8" data-testid="not-found-page">
      <div className="max-w-lg text-center">
        <h1 className="text-xl font-semibold text-slate-900 mb-2">Không có trang này</h1>
        <p className="text-slate-600 mb-4">
          Đường dẫn không đúng hoặc trang đã được bỏ. Bạn vẫn đang đăng nhập.
        </p>
        <Link to="/dashboard" className="text-[#003973] font-medium underline">
          Về bảng điều khiển
        </Link>
      </div>
    </div>
  );
}
