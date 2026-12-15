/**
 * Request ID và nhật ký truy cập cho các request /api.
 *
 * - Mỗi request /api nhận một ID ngẫu nhiên (UUID), trả về client qua header X-Request-Id
 *   và có mặt trong mọi dòng log của request đó (kể cả log lỗi) để truy vết.
 * - Một dòng log mỗi request: method, đường dẫn (KHÔNG có query string), status, thời gian xử lý.
 * - KHÔNG BAO GIỜ ghi body, query string, cookie, header Authorization, mật khẩu hay token.
 *   (Query string bị bỏ vì có thể chứa token; đường dẫn /api hiện tại không chứa bí mật.)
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

/** Đường dẫn an toàn để ghi log: bỏ query string, bỏ ký tự điều khiển, giới hạn độ dài. */
export function loggablePath(req: Request): string {
  const pathname = (req.originalUrl || req.url || '').split('?')[0];
  return pathname.replace(/[\u0000-\u001f\u007f]/g, '?').slice(0, 200);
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
