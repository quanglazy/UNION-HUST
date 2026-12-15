/**
 * B3.2 – Tiện ích dùng chung cho các nhóm route mới: xác thực bằng phiên + kiểm tra header X-Union-Account-Id
 * (cùng quy tắc với routes/social.ts và routes/interaction.ts, không thay đổi hai nhóm đó).
 *   - API đọc: phiên hợp lệ (401 nếu không).
 *   - API ghi: thêm header X-Union-Account-Id bắt buộc và phải khớp phiên (400 ACCOUNT_HEADER_REQUIRED / 409 ACCOUNT_MISMATCH).
 * Lỗi nghiệp vụ SocialError ⇒ JSON { error, code? } với đúng mã trạng thái.
 */
import type { NextFunction, Request, Response } from 'express';
import type { AuthenticatedSession, SessionManager } from '../lib/session.ts';
import { ACCOUNT_HEADER, ACCOUNT_MISMATCH_CODE, ACCOUNT_MISMATCH_MESSAGE } from '../middleware/accountMatch.ts';
import { SocialError } from '../social/socialStore.ts';

const ACCOUNT_HEADER_REQUIRED_CODE = 'ACCOUNT_HEADER_REQUIRED';

export type RouteWork = (auth: AuthenticatedSession, req: Request, res: Response) => Promise<unknown>;

export function cleanId(raw: unknown, max = 200): string {
  return typeof raw === 'string' && raw.length > 0 && raw.length <= max ? raw : '';
}

export function createHandlerFactory(sessions: SessionManager) {
  async function requireSession(req: Request, res: Response): Promise<AuthenticatedSession | null> {
    const auth = await sessions.getAuthenticatedSession(req);
    if (!auth) {
      res.status(401).json({ error: 'Vui lòng đăng nhập để sử dụng tính năng này.' });
      return null;
    }
    return auth;
  }

  async function requireWriteSession(req: Request, res: Response): Promise<AuthenticatedSession | null> {
    const auth = await requireSession(req, res);
    if (!auth) return null;
    const header = req.get(ACCOUNT_HEADER);
    if (header === undefined || header.trim() === '') {
      res.status(400).json({
        error: 'Thiếu thông tin tài khoản đang dùng trên giao diện. Vui lòng tải lại trang.',
        code: ACCOUNT_HEADER_REQUIRED_CODE,
      });
      return null;
    }
    if (header.trim() !== auth.user.id) {
      res.status(409).json({ error: ACCOUNT_MISMATCH_MESSAGE, code: ACCOUNT_MISMATCH_CODE });
      return null;
    }
    return auth;
  }

  return function handler(kind: 'read' | 'write', work: RouteWork) {
    return async (req: Request, res: Response, next: NextFunction) => {
      try {
        const auth = kind === 'write' ? await requireWriteSession(req, res) : await requireSession(req, res);
        if (!auth) return;
        await work(auth, req, res);
      } catch (err) {
        if (err instanceof SocialError) {
          res.status(err.status).json({ error: err.message, ...(err.code ? { code: err.code } : {}) });
          return;
        }
        next(err);
      }
    };
  };
}
