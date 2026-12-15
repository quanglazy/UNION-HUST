/**
 * Lắp ráp ứng dụng Express của UNION HUST (dùng chung cho server.ts cục bộ và api/index.ts trên Vercel).
 *
 * Cấu trúc (B1-T5, bổ sung B1-T6):
 *   lib/request.ts             – nguồn IP client tin cậy (K4): 'socket' (mặc định) | 'vercel' (api/index.ts)
 *   middleware/securityHeaders – helmet cho /api (B1-T6)
 *   middleware/requestLog.ts   – request ID (header X-Request-Id) + một dòng log mỗi request /api
 *   express.json (700kb)
 *   routes/auth.ts             – /api/auth/*
 *   routes/account.ts          – /api/account/*
 *   routes/profile.ts          – /api/profile/*
 *   routes/challenge.ts        – /api/challenge/*
 *   routes/health.ts           – /api/health
 *   middleware/errorHandler.ts – /api không tồn tại → 404 JSON; xử lý lỗi thống nhất
 *
 * Hợp đồng API: docs/API_CONTRACT.md. Quy ước: docs/API_CONVENTIONS.md.
 */
import express, { type Express } from 'express';
import { type AccountStore, createAccountStore } from './db.ts';
import { type ClientIpSource, configureClientIpSource } from './lib/request.ts';
import { createSessionManager } from './lib/session.ts';
import { apiNotFound, createErrorHandler } from './middleware/errorHandler.ts';
import { type ApiLogger, consoleLogger, createRequestLogger } from './middleware/requestLog.ts';
import { createApiSecurityHeaders } from './middleware/securityHeaders.ts';
import { createAccountRouter } from './routes/account.ts';
import { createAuthRouter } from './routes/auth.ts';
import { createChallengeRouter } from './routes/challenge.ts';
import { createHealthRouter } from './routes/health.ts';
import { createProfileRouter } from './routes/profile.ts';

// Giữ các export cũ để mã và kiểm thử hiện có không phải đổi.
export {
  hashPassword,
  hashToken,
  validatePasswordStrength,
  verifyPassword,
} from './lib/credentials.ts';
export { SESSION_COOKIE_NAME } from './lib/session.ts';
export type { ApiLogger } from './middleware/requestLog.ts';
export type { ClientIpSource } from './lib/request.ts';

export interface CreateAppOptions {
  store?: AccountStore;
  /** Nơi ghi log (mặc định console). Kiểm thử truyền logger riêng để thu và kiểm tra log. */
  logger?: ApiLogger;
  /** Giới hạn thời gian của GET /api/health (mặc định 3000ms). */
  healthTimeoutMs?: number;
  /**
   * K4 (B1-T6): nguồn IP client. Mặc định 'socket' (local / tự host: KHÔNG tin header nào).
   * CHỈ api/index.ts (chạy sau proxy của Vercel) truyền 'vercel'. Xem server/lib/request.ts.
   */
  clientIpSource?: ClientIpSource;
  /** Gửi Strict-Transport-Security (production / Vercel). Mặc định tắt. */
  hsts?: boolean;
}

export async function createApp(
  options?: CreateAppOptions
): Promise<{ app: Express; store: AccountStore }> {
  const store = options?.store ?? createAccountStore();
  await store.init();
  const log = options?.logger ?? consoleLogger;
  const sessions = createSessionManager(store);

  const app = express();
  configureClientIpSource(app, options?.clientIpSource ?? 'socket');
  app.disable('x-powered-by');
  app.use('/api', createApiSecurityHeaders({ hsts: options?.hsts ?? false }));
  app.use(createRequestLogger(log));
  app.use(express.json({ limit: '700kb' }));

  app.use(createAuthRouter({ store, sessions }));
  app.use(createAccountRouter({ store, sessions }));
  app.use(createProfileRouter({ store, sessions }));
  app.use(createChallengeRouter({ store, sessions }));
  app.use(createHealthRouter({ store, log, timeoutMs: options?.healthTimeoutMs }));

  // K3: mọi request /api không khớp route nào → 404 JSON. Đăng ký TRƯỚC middleware SPA
  // mà server.ts gắn thêm (Vite dev / dist production), nên API không bao giờ rơi vào trang giao diện.
  app.use('/api', apiNotFound);
  app.use(createErrorHandler(log));

  return { app, store };
}
