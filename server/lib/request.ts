/**
 * Thông tin rút ra từ request: IP client (khóa rate limit), host mong đợi (kiểm tra Origin chống CSRF)
 * và URL gốc của website (dựng liên kết trong email).
 *
 * K4 (B1-T6) – KHÔNG BAO GIỜ tin header do client tự gửi. Nguồn thông tin được chọn theo ĐIỂM KHỞI CHẠY,
 * không theo biến môi trường (biến VERCEL chỉ có khi project bật "Enable access to System Environment
 * Variables", nên không đủ tin cậy để quyết định):
 *
 *   'socket' – server.ts (local dev, production tự host), mặc định của createApp:
 *              IP = địa chỉ socket TCP; bỏ qua X-Forwarded-For, X-Real-IP, X-Vercel-Forwarded-For,
 *              X-Forwarded-Host, X-Forwarded-Proto. Express "trust proxy" TẮT.
 *   'vercel' – api/index.ts (chỉ chạy sau hạ tầng proxy của Vercel):
 *              IP = header x-vercel-forwarded-for (dự phòng x-real-ip) do Vercel đặt/ghi đè
 *              (https://vercel.com/docs/headers/request-headers: Vercel ghi đè X-Forwarded-For
 *              "to prevent IP spoofing"; x-vercel-forwarded-for và x-real-ip "identical to x-forwarded-for").
 *              Header thiếu hoặc không phải địa chỉ IP hợp lệ ⇒ dùng địa chỉ socket (mọi request như vậy
 *              chung MỘT nhóm rate limit – chặt hơn, không bao giờ lỏng hơn).
 */
import net from 'node:net';
import type { Express, Request } from 'express';

export type ClientIpSource = 'socket' | 'vercel';

const CLIENT_IP_SOURCE_SETTING = 'union.clientIpSource';

/** Ghi nguồn IP vào app; gọi một lần trong createApp. */
export function configureClientIpSource(app: Express, source: ClientIpSource) {
  app.set(CLIENT_IP_SOURCE_SETTING, source);
  // "trust proxy" chỉ bật sau proxy đáng tin cậy (Vercel, một tầng); local/self-host thì tắt.
  app.set('trust proxy', source === 'vercel' ? 1 : false);
}

export function clientIpSourceOf(req: Request): ClientIpSource {
  return req.app?.get(CLIENT_IP_SOURCE_SETTING) === 'vercel' ? 'vercel' : 'socket';
}

/** Chuẩn hóa một địa chỉ IP; trả về null nếu không phải IPv4/IPv6 hợp lệ. */
export function normalizeIp(value: string | undefined | null): string | null {
  if (typeof value !== 'string') return null;
  let ip = value.trim();
  if (ip.startsWith('[') && ip.endsWith(']')) ip = ip.slice(1, -1);
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip);
  if (mapped) ip = mapped[1];
  const version = net.isIP(ip);
  if (version === 4) return ip;
  if (version === 6) return ip.toLowerCase();
  return null;
}

/**
 * Giá trị của header do proxy tin cậy đặt. Nếu có nhiều mục (ngăn cách bởi dấu phẩy hoặc header lặp lại)
 * chỉ lấy mục CUỐI – mục do proxy gần nhất ghi; các mục phía trước có thể do client tự thêm.
 * Mục cuối không hợp lệ ⇒ null (không lùi về các mục phía trước).
 */
function lastIpFromHeader(value: string | string[] | undefined): string | null {
  if (value === undefined) return null;
  const joined = Array.isArray(value) ? value.join(',') : value;
  const entries = joined.split(',');
  return normalizeIp(entries[entries.length - 1]);
}

function socketIp(req: Request): string {
  return normalizeIp(req.socket?.remoteAddress) ?? 'unknown';
}

export function getClientIp(req: Request): string {
  if (clientIpSourceOf(req) === 'vercel') {
    const fromVercel =
      lastIpFromHeader(req.headers['x-vercel-forwarded-for']) ??
      lastIpFromHeader(req.headers['x-real-ip']);
    if (fromVercel) return fromVercel;
  }
  return socketIp(req);
}

function firstHeaderValue(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  return typeof raw === 'string' ? raw.split(',')[0].trim() : '';
}

/**
 * Host mà request được gửi tới (dùng so với Origin). Chế độ 'socket': chỉ header Host.
 * Chế độ 'vercel': x-forwarded-host do Vercel đặt ("identical to the host header"), dự phòng Host.
 */
export function getRequestHost(req: Request): string {
  if (clientIpSourceOf(req) === 'vercel') {
    return firstHeaderValue(req.headers['x-forwarded-host']) || firstHeaderValue(req.headers.host);
  }
  return firstHeaderValue(req.headers.host);
}

export function getBaseAppUrl(req: Request): string {
  const envUrl = process.env.APP_URL?.trim();
  if (envUrl && /^https?:\/\//i.test(envUrl)) {
    return envUrl.replace(/\/+$/, '');
  }
  const proto =
    (clientIpSourceOf(req) === 'vercel' ? firstHeaderValue(req.headers['x-forwarded-proto']) : '') ||
    req.protocol ||
    'http';
  const host = getRequestHost(req) || 'localhost:3000';
  return `${proto}://${host}`;
}
