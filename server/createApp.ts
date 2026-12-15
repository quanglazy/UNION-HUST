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
 *   routes/feed.ts, routes/media.ts – Bảng tin, Ẩn gợi ý, ảnh (B3.2; chỉ khi store là PostgreSQL)
 *   routes/social.ts           – Khám phá, kết bạn, chặn, thông báo, presence (B2; chỉ khi store là PostgreSQL)
 *   routes/health.ts           – /api/health
 *   routes/devMail.ts          – /api/dev/mail: hộp thư giả lập cho developer (B1-T7), CHỈ khi allowDevOutbox
 *   middleware/errorHandler.ts – /api không tồn tại → 404 JSON; xử lý lỗi thống nhất
 *
 * Hợp đồng API: docs/API_CONTRACT.md. Quy ước: docs/API_CONVENTIONS.md.
 */
import express, { type Express } from 'express';
import { type AccountStore, createAccountStore, getStorePool } from './db.ts';
import { type EmailService, createEmailService } from './email.ts';
import { type ClientIpSource, configureClientIpSource } from './lib/request.ts';
import { createSessionManager } from './lib/session.ts';
import { createAccountMatchGuard } from './middleware/accountMatch.ts';
import { apiNotFound, createErrorHandler } from './middleware/errorHandler.ts';
import { type ApiLogger, consoleLogger, createRequestLogger } from './middleware/requestLog.ts';
import { createApiSecurityHeaders } from './middleware/securityHeaders.ts';
import { createAccountRouter } from './routes/account.ts';
import { createAuthRouter } from './routes/auth.ts';
import { createChallengeRouter } from './routes/challenge.ts';
import { createDevMailRouter } from './routes/devMail.ts';
import { createHealthRouter } from './routes/health.ts';
import { createProfileRouter } from './routes/profile.ts';
import { createSocialRouter } from './routes/social.ts';
import { SocialStore } from './social/socialStore.ts';
import { InteractionStore } from './interaction/interactionStore.ts';
import { createInteractionRouter } from './routes/interaction.ts';
import { FeedStore } from './feed/feedStore.ts';
import { MediaStore } from './media/mediaStore.ts';
import { createFeedRouter } from './routes/feed.ts';
import { createMediaRouter } from './routes/media.ts';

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
export type { EmailService } from './email.ts';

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
  /**
   * B1-T7: cho phép hộp thư giả lập EMAIL_TRANSPORT="dev-outbox" và route /api/dev/mail.
   * Mặc định TẮT; chỉ server.ts truyền true khi không phải production. api/index.ts không bao giờ bật.
   */
  allowDevOutbox?: boolean;
  /** B1-T7: dịch vụ email dựng sẵn (kiểm thử). Mặc định createEmailService({ allowDevOutbox, log }). */
  email?: EmailService;
  /** B1-T7: thời gian phản hồi tối thiểu của forgot-password (mặc định 1000ms). */
  forgotPasswordMinResponseMs?: number;
}

export async function createApp(
  options?: CreateAppOptions
): Promise<{ app: Express; store: AccountStore; email: EmailService }> {
  const store = options?.store ?? createAccountStore();
  await store.init();
  const log = options?.logger ?? consoleLogger;
  const sessions = createSessionManager(store);
  const allowDevOutbox = options?.allowDevOutbox === true;
  const email = options?.email ?? createEmailService({ allowDevOutbox, log });
  const pool = getStorePool(store);
  const social = pool ? new SocialStore(pool) : null;
  const interactions = pool ? new InteractionStore(pool) : null;
  const feed = pool ? new FeedStore(pool) : null;
  const media = pool ? new MediaStore(pool) : null;
  const deps = { store, sessions, email, social };

  const app = express();
  configureClientIpSource(app, options?.clientIpSource ?? 'socket');
  app.disable('x-powered-by');
  app.use('/api', createApiSecurityHeaders({ hsts: options?.hsts ?? false }));
  app.use(createRequestLogger(log));
  app.use(express.json({ limit: '700kb' }));
  // B1-FINAL: thao tác ghi từ giao diện đang dùng tài khoản khác với phiên thực tế (nhiều tab) ⇒ 409.
  app.use(createAccountMatchGuard({ sessions }));

  app.use(
    createAuthRouter(deps, { forgotPasswordMinResponseMs: options?.forgotPasswordMinResponseMs })
  );
  app.use(createAccountRouter(deps));
  app.use(createProfileRouter(deps, media));
  app.use(createChallengeRouter(deps));
  if (social) {
    app.use(createSocialRouter(deps, social, { onBlock: interactions ? (a, b) => interactions.onBlock(a, b) : undefined }));
  }
  if (interactions) app.use(createInteractionRouter(deps, interactions));
  if (feed) app.use(createFeedRouter(deps, feed));
  if (media) app.use(createMediaRouter(deps, media));
  if (allowDevOutbox) app.use(createDevMailRouter({ email }));
  app.use(createHealthRouter({ store, log, timeoutMs: options?.healthTimeoutMs }));

  // K3: mọi request /api không khớp route nào → 404 JSON. Đăng ký TRƯỚC middleware SPA
  // mà server.ts gắn thêm (Vite dev / dist production), nên API không bao giờ rơi vào trang giao diện.
  app.use('/api', apiNotFound);
  app.use(createErrorHandler(log));

  return { app, store, email };
}
