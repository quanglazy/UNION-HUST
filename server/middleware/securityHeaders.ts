/**
 * Security headers bằng helmet (B1-T6).
 *
 * 1. API (/api/*, mọi điểm khởi chạy – gắn trong createApp): phản hồi chỉ là JSON nên dùng chính sách
 *    chặt nhất, BẮT BUỘC: CSP "default-src 'none'; frame-ancestors 'none'…", X-Frame-Options: DENY,
 *    Referrer-Policy: no-referrer, nosniff, CORP/COOP same-origin, ẩn X-Powered-By.
 *
 * 2. Trang giao diện (SPA) do server.ts phục vụ (Vite dev / dist production): CSP ở chế độ
 *    REPORT-ONLY (trình duyệt chỉ báo vi phạm ra console, không chặn) – theo yêu cầu kiểm thử trước khi
 *    áp dụng bắt buộc. Các header còn lại áp dụng bình thường. Referrer-Policy: strict-origin-when-cross-origin
 *    (mặc định của trình duyệt) thay vì no-referrer để không thay đổi cách trình duyệt gửi request.
 *    Lưu ý: trên Vercel, trang giao diện do CDN của Vercel phục vụ (không qua Express) ⇒ phần này
 *    KHÔNG áp dụng ở đó (cần cấu hình "headers" trong vercel.json – chưa thay đổi ở T6).
 *
 * HSTS chỉ bật khi được yêu cầu (production / Vercel); trình duyệt bỏ qua HSTS gửi qua HTTP.
 */
import helmet from 'helmet';
import type { RequestHandler } from 'express';

const HSTS = { maxAge: 31_536_000, includeSubDomains: true } as const;

export interface SecurityHeaderOptions {
  hsts: boolean;
}

export function createApiSecurityHeaders({ hsts }: SecurityHeaderOptions): RequestHandler {
  return helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
    crossOriginOpenerPolicy: { policy: 'same-origin' },
    crossOriginResourcePolicy: { policy: 'same-origin' },
    referrerPolicy: { policy: 'no-referrer' },
    strictTransportSecurity: hsts ? HSTS : false,
    xFrameOptions: { action: 'deny' },
  }) as RequestHandler;
}

/**
 * CSP cho trang giao diện. Nguồn tài nguyên hiện có (đã rà soát src/ và index.html):
 *   - script/style/ảnh/font của chính website; Google Fonts (CSS: fonts.googleapis.com, font: fonts.gstatic.com);
 *   - ảnh đại diện/ảnh hồ sơ dạng data: (tải lên) và blob: (xem trước, IndexedDB);
 *   - API cùng nguồn (connect-src 'self').
 * Chế độ dev thêm những gì Vite cần: script/style nội tuyến (React Refresh, CSS HMR) và WebSocket HMR.
 */
export function spaCspDirectives(dev: boolean): Record<string, string[]> {
  return {
    defaultSrc: ["'self'"],
    baseUri: ["'self'"],
    objectSrc: ["'none'"],
    frameAncestors: ["'self'"],
    formAction: ["'self'"],
    scriptSrc: dev ? ["'self'", "'unsafe-inline'"] : ["'self'"],
    scriptSrcAttr: ["'none'"],
    styleSrc: dev
      ? ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com']
      : ["'self'", 'https://fonts.googleapis.com'],
    fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
    imgSrc: ["'self'", 'data:', 'blob:'],
    mediaSrc: ["'self'", 'data:', 'blob:'],
    connectSrc: dev ? ["'self'", 'ws:', 'wss:'] : ["'self'"],
    workerSrc: ["'self'", 'blob:'],
    manifestSrc: ["'self'"],
  };
}

export function createSpaSecurityHeaders({ hsts, dev }: SecurityHeaderOptions & { dev: boolean }): RequestHandler {
  return helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      reportOnly: true,
      directives: spaCspDirectives(dev),
    },
    crossOriginEmbedderPolicy: false,
    crossOriginOpenerPolicy: { policy: 'same-origin' },
    crossOriginResourcePolicy: { policy: 'same-origin' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    strictTransportSecurity: hsts ? HSTS : false,
    xFrameOptions: { action: 'sameorigin' },
  }) as RequestHandler;
}
