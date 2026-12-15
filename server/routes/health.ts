/**
 * GET /api/health – kiểm tra Backend còn phục vụ được không (B1-T5).
 *
 * - 200 { status: "ok", checks: { database: "ok" } } khi truy vấn được PostgreSQL.
 * - 503 { status: "unavailable", checks: { database: "unavailable" }, error } khi không.
 * - Không trả thông tin kết nối, phiên bản, schema hay dữ liệu người dùng. Không cache.
 * - Kiểm tra migration/schema chỉ chạy MỘT LẦN khi store khởi tạo (đã ghi nhớ); mỗi lần gọi
 *   health chỉ chạy "SELECT 1", có giới hạn thời gian (mặc định 3 giây).
 * - Không cần đăng nhập, không cần header chống CSRF (GET chỉ đọc).
 */
import express, { type Router } from 'express';
import { describeDatabaseError } from '../database/errors.ts';
import { type AccountStore, supportsHealthProbe } from '../db.ts';
import { DATABASE_UNAVAILABLE_MESSAGE } from '../middleware/errorHandler.ts';
import { type ApiLogger, loggablePath, requestIdOf } from '../middleware/requestLog.ts';

export const DEFAULT_HEALTH_TIMEOUT_MS = 3000;

class HealthTimeoutError extends Error {
  constructor(ms: number) {
    super(`Kiểm tra database quá ${ms}ms`);
    this.name = 'HealthTimeoutError';
  }
}

async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new HealthTimeoutError(ms)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export function createHealthRouter(deps: {
  store: AccountStore;
  log: ApiLogger;
  timeoutMs?: number;
}): Router {
  const { store, log } = deps;
  const timeoutMs = deps.timeoutMs ?? DEFAULT_HEALTH_TIMEOUT_MS;
  const router = express.Router();

  router.get('/api/health', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      await withTimeout(
        (async () => {
          await store.init(); // đã ghi nhớ sau lần đầu thành công: không truy vấn lại schema
          if (supportsHealthProbe(store)) await store.ping();
        })(),
        timeoutMs
      );
      res.status(200).json({ status: 'ok', checks: { database: 'ok' } });
    } catch (err) {
      log.error(
        `[health] ${req.method} ${loggablePath(req)} rid=${requestIdOf(res)}: database không khả dụng – ${describeDatabaseError(err)}`
      );
      res.status(503).json({
        status: 'unavailable',
        checks: { database: 'unavailable' },
        error: DATABASE_UNAVAILABLE_MESSAGE,
      });
    }
  });

  return router;
}
