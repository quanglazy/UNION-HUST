/**
 * Thông tin rút ra từ request: IP client (dùng làm khóa rate limit) và URL gốc của website
 * (dùng dựng liên kết trong email). Giữ NGUYÊN hành vi từ createApp.ts trước B1-T5.
 *
 * Lưu ý (K4, xử lý ở T6): getClientIp tin header X-Forwarded-For do client gửi.
 */
import type { Request } from 'express';

export function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

export function getBaseAppUrl(req: Request): string {
  const envUrl = process.env.APP_URL?.trim();
  if (envUrl && /^https?:\/\//i.test(envUrl)) {
    return envUrl.replace(/\/+$/, '');
  }
  const proto =
    (typeof req.headers['x-forwarded-proto'] === 'string'
      ? req.headers['x-forwarded-proto'].split(',')[0].trim()
      : req.protocol) || 'http';
  const host =
    (typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0].trim()
      : req.headers.host) || 'localhost:3000';
  return `${proto}://${host}`;
}
