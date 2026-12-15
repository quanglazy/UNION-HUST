/**
 * Xử lý lỗi thống nhất cho API.
 *
 * - K1 (B1-T5): JSON sai định dạng → 400 { error }.
 * - K2 (B1-T5): body vượt giới hạn hiện có (700kb) → 413 { error }.
 * - K3 (B1-T5): route /api không tồn tại (mọi method) → 404 { error } JSON
 *   (không rơi xuống trang SPA của Vite/production, không trả trang HTML của Express).
 * - Database không khả dụng → 503; lỗi khác → 500 với thông báo chung (như trước).
 * - Phản hồi không bao giờ có stack trace, SQL, mật khẩu, token. Log chỉ ghi tên/mã lỗi
 *   (không có `detail` của PostgreSQL); với lỗi phân tích body chỉ ghi loại lỗi, vì thông báo
 *   của JSON.parse có thể trích một đoạn nội dung body (có thể chứa mật khẩu).
 */
import type { NextFunction, Request, Response } from 'express';
import {
  DatabaseConfigError,
  DatabaseSchemaError,
  DatabaseUnavailableError,
  describeDatabaseError,
  isConnectivityError,
} from '../database/errors.ts';
import { type ApiLogger, isApiPath, loggablePath, requestIdOf } from './requestLog.ts';

export const DATABASE_UNAVAILABLE_MESSAGE =
  'Hệ thống dữ liệu UNION HUST tạm thời không khả dụng. Vui lòng thử lại sau.';
export const INTERNAL_ERROR_MESSAGE = 'Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau.';
export const MALFORMED_JSON_MESSAGE = 'Dữ liệu gửi lên không đúng định dạng JSON.';
export const PAYLOAD_TOO_LARGE_MESSAGE = 'Dữ liệu gửi lên vượt quá dung lượng cho phép.';
export const API_NOT_FOUND_MESSAGE = 'Không tìm thấy API được yêu cầu.';

/** Lỗi do express.json() (body-parser) phát sinh – nhận diện qua thuộc tính `type`. */
function bodyParserErrorType(err: unknown): string | null {
  if (err && typeof err === 'object' && typeof (err as { type?: unknown }).type === 'string') {
    const type = (err as { type: string }).type;
    const status = (err as { status?: unknown }).status;
    if (typeof status === 'number' && status >= 400 && status < 600) return type;
  }
  return null;
}

export function isDatabaseUnavailable(err: unknown): boolean {
  return (
    err instanceof DatabaseConfigError ||
    err instanceof DatabaseSchemaError ||
    err instanceof DatabaseUnavailableError ||
    isConnectivityError(err)
  );
}

/** Đặt SAU mọi router API: mọi request /api chưa được xử lý → 404 JSON. */
export function apiNotFound(_req: Request, res: Response) {
  res.status(404).json({ error: API_NOT_FOUND_MESSAGE });
}

export function createErrorHandler(log: ApiLogger) {
  return function errorHandler(err: unknown, req: Request, res: Response, next: NextFunction) {
    if (res.headersSent) {
      // Đã gửi một phần phản hồi: để Express đóng kết nối.
      next(err);
      return;
    }
    const where = `${req.method} ${loggablePath(req)} rid=${requestIdOf(res)}`;

    const bodyType = bodyParserErrorType(err);
    if (bodyType === 'entity.parse.failed') {
      log.info(`[api] ${where}: body không phải JSON hợp lệ (${bodyType})`);
      res.status(400).json({ error: MALFORMED_JSON_MESSAGE });
      return;
    }
    if (bodyType === 'entity.too.large') {
      log.info(`[api] ${where}: body vượt giới hạn dung lượng (${bodyType})`);
      res.status(413).json({ error: PAYLOAD_TOO_LARGE_MESSAGE });
      return;
    }

    log.error(
      `[api] ${where} thất bại: ${bodyType ? `lỗi đọc body (${bodyType})` : describeDatabaseError(err)}`
    );
    if (isDatabaseUnavailable(err)) {
      res.status(503).json({ error: DATABASE_UNAVAILABLE_MESSAGE });
      return;
    }
    if (isApiPath(loggablePath(req))) {
      res.status(500).json({ error: INTERNAL_ERROR_MESSAGE });
      return;
    }
    res.status(500).send('Internal Server Error');
  };
}
