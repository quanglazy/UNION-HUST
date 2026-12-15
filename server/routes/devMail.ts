/**
 * GET /api/dev/mail – hộp thư giả lập cho developer (B1-T7). KHÔNG phải API của sản phẩm.
 *
 * Mục đích: kiểm thử xác minh email và đặt lại mật khẩu trên localhost mà không cần Resend và không
 * gửi email thật. Email được EmailService lưu trong bộ nhớ khi transport là 'dev-outbox' (server/email.ts).
 *
 * Chỉ trả dữ liệu khi ĐỦ mọi điều kiện, ngược lại trả 404 giống như route không tồn tại:
 *   1. createApp({ allowDevOutbox: true }) – chỉ server.ts ngoài production; api/index.ts (Vercel) không bao giờ;
 *   2. transport hiện tại là 'dev-outbox' (EMAIL_TRANSPORT="dev-outbox", môi trường development/test,
 *      NODE_ENV khác production, không có VERCEL/VERCEL_ENV);
 *   3. kết nối TCP đến từ chính máy (địa chỉ socket 127.0.0.0/8 hoặc ::1 – không xét header do client gửi);
 *   4. header Host là localhost / 127.0.0.1 / [::1] (chặn DNS rebinding từ trang web lạ).
 *
 * Phản hồi chứa liên kết có token (đúng mục đích); đường dẫn /api/dev/mail không chứa bí mật nên
 * dòng log HTTP không có token. Query ?to=<email> chỉ để lọc (query không bao giờ được ghi log).
 */
import express, { type Request, type Response, type Router } from 'express';
import { isLoopbackHostname } from '../config/env.ts';
import type { DevOutboxMessage, EmailService } from '../email.ts';
import { clientIpSourceOf, normalizeIp } from '../lib/request.ts';
import { apiNotFound } from '../middleware/errorHandler.ts';

export const DEV_MAIL_PATH = '/api/dev/mail';

function isLoopbackAddress(ip: string | null): boolean {
  if (!ip) return false;
  return ip === '::1' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(ip);
}

function isLoopbackHostHeader(host: string | undefined): boolean {
  if (!host || !/^[a-z0-9.:[\]-]+$/i.test(host)) return false;
  try {
    return isLoopbackHostname(new URL(`http://${host}`).hostname);
  } catch {
    return false;
  }
}

/** Request có được xem hộp thư giả lập không (điều kiện 2–4; điều kiện 1 là việc router được gắn). */
export function canReadDevOutbox(req: Request, email: EmailService): boolean {
  return (
    email.devOutbox !== null &&
    email.transport() === 'dev-outbox' &&
    clientIpSourceOf(req) === 'socket' &&
    isLoopbackAddress(normalizeIp(req.socket?.remoteAddress)) &&
    isLoopbackHostHeader(req.headers.host)
  );
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderHtml(messages: DevOutboxMessage[]): string {
  const items = messages
    .map(
      (m) => `<li><p><strong>${escapeHtml(m.subject)}</strong><br>Tới: ${escapeHtml(m.to)}<br>Lúc: ${escapeHtml(
        new Date(m.createdAt).toLocaleString('vi-VN')
      )}</p>${m.links
        .map((link) => `<p><a href="${escapeHtml(link)}">${escapeHtml(link)}</a></p>`)
        .join('')}</li>`
    )
    .join('');
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>UNION HUST – Hộp thư giả lập (dev)</title></head><body><h1>Hộp thư giả lập (chỉ dành cho máy phát triển)</h1><p>Email KHÔNG được gửi ra ngoài. Mới nhất ở trên; tối đa 50 thư, lưu trong bộ nhớ tới khi tắt server.</p>${
    messages.length ? `<ol>${items}</ol>` : '<p>Chưa có email nào.</p>'
  }</body></html>`;
}

export function createDevMailRouter(deps: { email: EmailService }): Router {
  const router = express.Router();
  router.get(DEV_MAIL_PATH, (req: Request, res: Response) => {
    if (!canReadDevOutbox(req, deps.email)) {
      apiNotFound(req, res);
      return;
    }
    const to = typeof req.query.to === 'string' ? req.query.to : undefined;
    const messages = deps.email.devOutbox!.list({ to });
    res.setHeader('Cache-Control', 'no-store');
    if (req.accepts(['json', 'html']) === 'html') {
      res.type('html').send(renderHtml(messages));
      return;
    }
    res.json({ transport: 'dev-outbox', messages });
  });
  return router;
}
