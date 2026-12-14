import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { EnvConfigError, loadServerEnv } from './server/config/env.ts';
import { createApp } from './server/createApp.ts';

async function startServer() {
  // Nạp .env và kiểm tra cấu hình TRƯỚC khi khởi tạo app/database.
  const { env, warnings } = loadServerEnv();
  for (const warning of warnings) {
    console.warn(`[env] Cảnh báo: ${warning}`);
  }

  const PORT = env.port;
  const IS_PROD = process.env.NODE_ENV === 'production';

  const { app } = await createApp();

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
  } else {
    console.error('Failed to start server:', err);
  }
  process.exit(1);
});
