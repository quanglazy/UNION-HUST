import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Express } from 'express';
import { EnvConfigError, loadServerEnv } from '../server/config/env.ts';
import { createApp } from '../server/createApp.ts';
import {
  DatabaseConfigError,
  DatabaseSchemaError,
  DatabaseUnavailableError,
  describeDatabaseError,
} from '../server/database/errors.ts';

let appPromise: Promise<Express> | null = null;

async function getApp(): Promise<Express> {
  if (!appPromise) {
    appPromise = Promise.resolve()
      .then(() => {
        const { warnings } = loadServerEnv();
        for (const warning of warnings) {
          console.warn(`[env] Cảnh báo: ${warning}`);
        }
      })
      .then(() => createApp())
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
      res.statusCode = 503;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          error:
            'Máy chủ UNION HUST chưa được cấu hình đúng. Vui lòng thử lại sau.',
        })
      );
      return;
    }
    // Chi tiết chỉ ghi vào log máy chủ; phản hồi API không chứa thông tin cấu hình/kết nối.
    console.error(`[api] Không thể khởi tạo API: ${describeDatabaseError(err)}`);
    const databaseProblem =
      err instanceof DatabaseConfigError ||
      err instanceof DatabaseSchemaError ||
      err instanceof DatabaseUnavailableError;
    res.statusCode = databaseProblem ? 503 : 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(
      JSON.stringify({
        error: databaseProblem
          ? 'Hệ thống dữ liệu UNION HUST tạm thời không khả dụng. Vui lòng thử lại sau.'
          : 'Không thể khởi tạo máy chủ API UNION HUST.',
      })
    );
  }
}
