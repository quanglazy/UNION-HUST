import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { EnvConfigError, loadServerEnv } from './server/config/env.ts';
import { createApp } from './server/createApp.ts';
import { createSpaSecurityHeaders } from './server/middleware/securityHeaders.ts';
import {
  DatabaseConfigError,
  DatabaseSchemaError,
  DatabaseUnavailableError,
} from './server/database/errors.ts';

async function startServer() {
  // Nạp .env và kiểm tra cấu hình TRƯỚC khi khởi tạo app/database.
  const { env, warnings } = loadServerEnv();
  for (const warning of warnings) {
    console.warn(`[env] Cảnh báo: ${warning}`);
  }

  const PORT = env.port;
  const IS_PROD = process.env.NODE_ENV === 'production';

  // Kết nối PostgreSQL và kiểm tra migration/schema MỘT LẦN trước khi nhận request.
  // K4 (B1-T6): server.ts nhận kết nối trực tiếp ⇒ IP client = địa chỉ socket (mặc định 'socket'),
  // không tin X-Forwarded-For. HSTS chỉ ở production.
  const { app, store } = await createApp({ hsts: IS_PROD });
  if ('label' in store) {
    console.log(`[db] PostgreSQL sẵn sàng: ${String(store.label)} – migration và schema hợp lệ.`);
  }

  // B1-T6: security headers cho trang giao diện (CSP ở chế độ report-only). Gắn SAU các route /api.
  app.use(createSpaSecurityHeaders({ dev: !IS_PROD, hsts: IS_PROD }));

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Not found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`UNION HUST server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  if (err instanceof EnvConfigError) {
    console.error(`[env] ${err.message}`);
    console.error('[env] Kiểm tra lại file .env (tham khảo .env.example).');
  } else if (err instanceof DatabaseConfigError) {
    console.error(`[db] Cấu hình database không hợp lệ: ${err.message}`);
  } else if (err instanceof DatabaseUnavailableError) {
    console.error(`[db] ${err.message}`);
    console.error(
      '[db] Gợi ý: kiểm tra PostgreSQL đang chạy ("bun run db:up", "bun run db:check") và thông tin trong DATABASE_URL.'
    );
  } else if (err instanceof DatabaseSchemaError) {
    console.error(`[db] Từ chối khởi động: ${err.message}`);
  } else {
    console.error('Failed to start server:', err);
  }
  process.exit(1);
});
