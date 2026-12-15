/**
 * Request ID và nhật ký truy cập cho các request /api.
 *
 * - Mỗi request /api nhận một ID ngẫu nhiên (UUID), trả về client qua header X-Request-Id
 *   và có mặt trong mọi dòng log của request đó (kể cả log lỗi) để truy vết.
 * - Một dòng log mỗi request: method, đường dẫn (KHÔNG có query string), status, thời gian xử lý.
 * - KHÔNG BAO GIỜ ghi body, query string, cookie, header Authorization, mật khẩu hay token.
 *   (Query string bị bỏ vì có thể chứa token.)
 * - B1-T6: đường dẫn /api hợp lệ không chứa bí mật, nhưng client có thể gọi sai (ví dụ đặt token hoặc
 *   email vào đường dẫn). Mọi đoạn đường dẫn dài ≥ 32 ký tự (dạng token) hoặc có "@" / "%40" (email)
 *   được thay bằng "[redacted]" trước khi ghi log.
 * - Không dùng thư viện logging: chỉ ghi một dòng văn bản qua ApiLogger (mặc định là console).
 */
import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export interface ApiLogger {
  info(line: string): void;
  error(line: string): void;
}

export const consoleLogger: ApiLogger = {
  info: (line) => console.log(line),
  error: (line) => console.error(line),
};

export const REQUEST_ID_HEADER = 'X-Request-Id';

export function isApiPath(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  return lower === '/api' || lower.startsWith('/api/');
}

export const REDACTED_SEGMENT = '[redacted]';
const MAX_PLAIN_SEGMENT_LENGTH = 31;

function redactSegment(segment: string): string {
  if (segment.length > MAX_PLAIN_SEGMENT_LENGTH) return REDACTED_SEGMENT;
  if (segment.includes('@') || /%40/i.test(segment)) return REDACTED_SEGMENT;
  return segment;
}

/**
 * Đường dẫn an toàn để ghi log: bỏ query string (và fragment), che đoạn giống token/email,
 * bỏ ký tự điều khiển, giới hạn độ dài.
 */
export function loggablePath(req: Request): string {
  const pathname = (req.originalUrl || req.url || '').split('?')[0].split('#')[0];
  return pathname
    .split('/')
    .map(redactSegment)
    .join('/')
    .replace(/[\u0000-\u001f\u007f]/g, '?')
    .slice(0, 200);
}

export function requestIdOf(res: Response): string {
  return typeof res.locals.requestId === 'string' ? res.locals.requestId : '-';
}

export function createRequestLogger(log: ApiLogger) {
  return function requestLogger(req: Request, res: Response, next: NextFunction) {
    const pathname = loggablePath(req);
    if (!isApiPath(pathname)) {
      next();
      return;
    }
    const requestId = crypto.randomUUID();
    res.locals.requestId = requestId;
    res.setHeader(REQUEST_ID_HEADER, requestId);
    const startedAt = process.hrtime.bigint();
    const elapsedMs = () => Number((process.hrtime.bigint() - startedAt) / 1_000_000n);

    res.on('finish', () => {
      const line = `[http] ${req.method} ${pathname} ${res.statusCode} ${elapsedMs()}ms rid=${requestId}`;
      if (res.statusCode >= 500) log.error(line);
      else log.info(line);
    });
    res.on('close', () => {
      if (!res.writableFinished) {
        log.info(`[http] ${req.method} ${pathname} – client đóng kết nối trước khi nhận phản hồi, ${elapsedMs()}ms rid=${requestId}`);
      }
    });
    next();
  };
}
