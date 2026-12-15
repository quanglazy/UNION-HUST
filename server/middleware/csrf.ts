/**
 * Chống CSRF cho mọi route thay đổi dữ liệu (POST/PATCH/DELETE).
 * Giữ NGUYÊN hành vi từ createApp.ts trước B1-T5. Xem docs/API_CONVENTIONS.md mục 3.
 */
import type { NextFunction, Request, Response } from 'express';

export function verifyMutationCsrf(req: Request, res: Response, next: NextFunction) {
  const requestedWith = req.headers['x-requested-with'];
  if (requestedWith !== 'XMLHttpRequest') {
    res
      .status(403)
      .json({ error: 'Yêu cầu không hợp lệ (thiếu header xác thực).' });
    return;
  }

  const origin = req.headers.origin;
  if (origin) {
    const hostHeader =
      (typeof req.headers['x-forwarded-host'] === 'string'
        ? req.headers['x-forwarded-host'].split(',')[0].trim()
        : req.headers.host) || '';
    try {
      const originHost = new URL(origin).host;
      if (hostHeader && originHost !== hostHeader) {
        res.status(403).json({ error: 'Nguồn gửi yêu cầu không được phép.' });
        return;
      }
    } catch {
      res.status(403).json({ error: 'Nguồn gửi yêu cầu không hợp lệ.' });
      return;
    }
  }

  next();
}
