import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Express } from 'express';
import { EnvConfigError, loadServerEnv } from '../server/config/env.ts';
import { createApp } from '../server/createApp.ts';
import { DatabaseConfigError } from '../server/db.ts';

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
      .then(({ app }) => app);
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
    res.statusCode = err instanceof DatabaseConfigError ? 503 : 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(
      JSON.stringify({
        error:
          err instanceof Error
            ? err.message
            : 'Không thể khởi tạo máy chủ API UNION HUST.',
      })
    );
  }
}
