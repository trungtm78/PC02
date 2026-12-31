/**
 * What the sign-in pages show, as it is, when the server refuses (QR-05): what is wrong and what to do next.
 *
 * `SIGN_IN_REFUSED` is ONE text for an unknown name, a wrong password and a locked account: different words would tell a
 * stranger which accounts exist.
 */
export const AUTH_MESSAGE = {
  SIGN_IN_REFUSED:
    'Tên đăng nhập hoặc mật khẩu không đúng. Hãy kiểm tra và nhập lại; nếu vẫn không vào được, liên hệ quản trị viên.',
  SESSION_ENDED: 'Phiên đăng nhập đã kết thúc. Hãy đăng nhập lại.',
  STEP_EXPIRED: 'Bước xác thực này đã hết hạn. Hãy đăng nhập lại từ đầu.',
  PASSWORD_REPLACED:
    'Mật khẩu tạm này đã được thay bằng mật khẩu tạm mới hơn. Hãy đăng nhập lại bằng mật khẩu mới nhất.',
  ACCOUNT_OFF: 'Tài khoản không còn hoạt động. Hãy liên hệ quản trị viên.',
} as const;
