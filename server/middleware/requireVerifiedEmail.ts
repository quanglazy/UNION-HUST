/**
 * requireVerifiedEmail – middleware CHUẨN BỊ cho tương lai (B1-T7). HIỆN CHƯA GẮN VÀO ROUTE NÀO:
 * theo quyết định B1, người dùng chưa xác minh email vẫn dùng đầy đủ Khám phá, Kết bạn, Tin nhắn,
 * Bảng tin và Thử thách 3 phút. Chỉ gắn khi có quyết định riêng.
 *
 * Nguồn dữ liệu tin cậy duy nhất là Backend: phiên lấy từ cookie union_session → bảng sessions
 * (còn hạn) → dòng users đọc lại từ PostgreSQL ở MỖI request (cột email_verified). Không tin bất kỳ
 * giá trị nào client gửi lên (body, query, header, trạng thái lưu ở trình duyệt).
 *
 *   - Chưa đăng nhập / phiên hết hạn / tài khoản đã xóa → 401 { error }
 *     (Frontend xử lý như mọi 401 khác: sự kiện hết phiên – src/utils/authApi.ts).
 *   - Đã đăng nhập nhưng email chưa xác minh → 403 { error, emailVerificationRequired: true }.
 *   - Đã xác minh → gắn phiên vào res.locals.auth rồi chuyển tiếp.
 *   - Lỗi database → chuyển cho error handler chung (503/500 theo quy ước).
 *
 * Dùng: router.post('/api/...', verifyMutationCsrf, requireVerifiedEmail, handler)
 * (đặt SAU verifyMutationCsrf để yêu cầu giả mạo bị chặn trước khi chạm database).
 */
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { AuthenticatedSession, SessionManager } from '../lib/session.ts';

export const LOGIN_REQUIRED_MESSAGE = 'Vui lòng đăng nhập để tiếp tục.';
export const EMAIL_VERIFICATION_REQUIRED_MESSAGE =
  'Vui lòng xác minh email sinh viên HUST của bạn để sử dụng chức năng này.';

/** Phiên đã kiểm tra, do requireVerifiedEmail gắn vào res.locals. */
export function verifiedAuthOf(res: Response): AuthenticatedSession | undefined {
  return res.locals.auth as AuthenticatedSession | undefined;
}

export function createRequireVerifiedEmail(sessions: SessionManager): RequestHandler {
  return async function requireVerifiedEmail(req: Request, res: Response, next: NextFunction) {
    try {
      const auth = await sessions.getAuthenticatedSession(req);
      if (!auth) {
        res.status(401).json({ error: LOGIN_REQUIRED_MESSAGE });
        return;
      }
      if (auth.user.emailVerified !== true) {
        res.status(403).json({
          error: EMAIL_VERIFICATION_REQUIRED_MESSAGE,
          emailVerificationRequired: true,
        });
        return;
      }
      res.locals.auth = auth;
      next();
    } catch (err) {
      next(err);
    }
  };
}
