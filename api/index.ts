import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Express } from 'express';
import { assertAppStartupEnv, EnvConfigError, loadServerEnv } from '../server/config/env.ts';
import { createApp } from '../server/createApp.ts';
import {
  DatabaseConfigError,
  DatabaseSchemaError,
  DatabaseUnavailableError,
  describeDatabaseError,
} from '../server/database/errors.ts';

let appPromise: Promise<Express> | null = null;

/**
 * GET /api/health khi ứng dụng chưa khởi tạo được (thiếu cấu hình, database không khả dụng…):
 * vẫn trả đúng hợp đồng health check (503, không lộ chi tiết). Xem docs/API_CONTRACT.md.
 */
function isHealthRequest(req: IncomingMessage): boolean {
  return (req.url ?? '').split('?')[0].toLowerCase() === '/api/health';
}

function sendInitFailure(
  req: IncomingMessage,
  res: ServerResponse,
  status: number,
  error: string
) {
  const health = isHealthRequest(req);
  res.statusCode = health ? 503 : status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (health) res.setHeader('Cache-Control', 'no-store');
  res.end(
    JSON.stringify(
      health
        ? { status: 'unavailable', checks: { database: 'unavailable' }, error }
        : { error }
    )
  );
}

async function getApp(): Promise<Express> {
  if (!appPromise) {
    appPromise = Promise.resolve()
      .then(() => {
        const { env, warnings } = loadServerEnv();
        for (const warning of warnings) {
          console.warn(`[env] Cảnh báo: ${warning}`);
        }
        // B1-T7: production bắt buộc APP_URL hợp lệ ⇒ thiếu thì trả 503 (chi tiết chỉ ở log máy chủ).
        assertAppStartupEnv(env);
      })
      // K4 (B1-T6): handler này CHỈ chạy sau hạ tầng proxy của Vercel ⇒ IP client lấy từ header do
      // Vercel đặt/ghi đè (x-vercel-forwarded-for, x-real-ip). Xem server/lib/request.ts.
      // B1-T7: KHÔNG BAO GIỜ bật hộp thư giả lập (dev-outbox) trên Vercel.
      .then(() => createApp({ clientIpSource: 'vercel', hsts: true, allowDevOutbox: false }))
      .then(({ app }) => app)
      .catch((err) => {
        // Không giữ lỗi khởi tạo vĩnh viễn: request sau sẽ thử khởi tạo lại
        // (ví dụ PostgreSQL vừa khởi động lại hoặc vừa chạy xong migration).
        appPromise = null;
        throw err;
      });
  }
  return appPromise;
}

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse
) {
  try {
    const app = await getApp();
    return app(req as Parameters<Express>[0], res as Parameters<Express>[1]);
  } catch (err) {
    if (err instanceof EnvConfigError) {
      // Không trả chi tiết cấu hình ra ngoài; chi tiết chỉ ghi vào log máy chủ.
      console.error(`[env] ${err.message}`);
      sendInitFailure(
        req,
        res,
        503,
        'Máy chủ UNION HUST chưa được cấu hình đúng. Vui lòng thử lại sau.'
      );
      return;
    }
    // Chi tiết chỉ ghi vào log máy chủ; phản hồi API không chứa thông tin cấu hình/kết nối.
    console.error(`[api] Không thể khởi tạo API: ${describeDatabaseError(err)}`);
    const databaseProblem =
      err instanceof DatabaseConfigError ||
      err instanceof DatabaseSchemaError ||
      err instanceof DatabaseUnavailableError;
    sendInitFailure(
      req,
      res,
      databaseProblem ? 503 : 500,
      databaseProblem
        ? 'Hệ thống dữ liệu UNION HUST tạm thời không khả dụng. Vui lòng thử lại sau.'
        : 'Không thể khởi tạo máy chủ API UNION HUST.'
    );
  }
}
