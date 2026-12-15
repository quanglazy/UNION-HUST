/**
 * B1-FINAL – chống ghi nhầm tài khoản khi mở nhiều tab.
 *
 * Cookie phiên dùng chung giữa các tab: tab 1 đang hiển thị tài khoản A, tab 2 đăng nhập B ⇒ cookie đã là B.
 * Frontend gửi kèm header `X-Union-Account-Id: <id tài khoản giao diện đang dùng>` ở mọi request; với thao tác
 * GHI (POST/PUT/PATCH/DELETE), nếu phiên thực tế thuộc tài khoản khác ⇒ `409 { error, code: 'ACCOUNT_MISMATCH' }`
 * và KHÔNG thực hiện thao tác.
 *
 * Không áp dụng cho: request không có header (client khác, công cụ dòng lệnh – hành vi như trước), request không
 * có phiên hợp lệ (route tự trả 401), và các endpoint tạo/kết thúc phiên hoặc không dựa vào phiên
 * (đăng nhập, đăng ký, đăng xuất, quên/đặt lại mật khẩu, xác minh email).
 */
import type { NextFunction, Request, Response } from 'express';
import type { SessionManager } from '../lib/session.ts';

export const ACCOUNT_HEADER = 'X-Union-Account-Id';
export const ACCOUNT_MISMATCH_CODE = 'ACCOUNT_MISMATCH';
export const ACCOUNT_MISMATCH_MESSAGE =
  'Tài khoản đăng nhập trên trình duyệt này đã thay đổi (ví dụ ở một tab khác). Thao tác chưa được thực hiện – trang sẽ chuyển sang tài khoản đang đăng nhập.';

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export const ACCOUNT_MATCH_EXEMPT_PATHS = new Set([
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/logout',
  '/api/auth/forgot-password',
  '/api/auth/reset-password',
  '/api/auth/verify-email',
]);

export function createAccountMatchGuard({ sessions }: { sessions: SessionManager }) {
  return async function accountMatchGuard(req: Request, res: Response, next: NextFunction) {
    try {
      if (!WRITE_METHODS.has(req.method) || !req.path.startsWith('/api/')) return next();
      if (ACCOUNT_MATCH_EXEMPT_PATHS.has(req.path)) return next();
      const expected = req.get(ACCOUNT_HEADER);
      if (expected === undefined) return next();

      const auth = await sessions.getAuthenticatedSession(req);
      if (!auth) return next();
      if (auth.user.id === expected.trim()) return next();

      res.status(409).json({ error: ACCOUNT_MISMATCH_MESSAGE, code: ACCOUNT_MISMATCH_CODE });
    } catch (err) {
      next(err);
    }
  };
}
