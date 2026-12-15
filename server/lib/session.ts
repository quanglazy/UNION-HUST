/**
 * Phiên đăng nhập: cookie union_session (token ngẫu nhiên, database chỉ lưu SHA-256).
 * Giữ NGUYÊN thuộc tính cookie và thời hạn 7 ngày từ createApp.ts trước B1-T5.
 */
import type { Request, Response } from 'express';
import type { AccountStore, StoredAccount } from '../db.ts';
import { generateRawToken, hashToken } from './credentials.ts';

export const SESSION_COOKIE_NAME = 'union_session';
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function parseCookies(
  cookieHeader: string | undefined
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

function setSessionCookie(res: Response, rawToken: string) {
  const maxAgeSeconds = Math.floor(SESSION_TTL_MS / 1000);
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${maxAgeSeconds}`
  );
}

export function clearSessionCookie(res: Response) {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`
  );
}

export interface AuthenticatedSession {
  user: StoredAccount;
  tokenHash: string;
}

export interface SessionManager {
  /** Phiên hợp lệ của request, hoặc null (không cookie / token sai / hết hạn / tài khoản đã xóa). */
  getAuthenticatedSession(req: Request): Promise<AuthenticatedSession | null>;
  /** Tạo phiên mới trong database và đặt cookie. Trả về hash của token. */
  issueSessionForUser(res: Response, userId: string): Promise<string>;
}

export function createSessionManager(store: AccountStore): SessionManager {
  return {
    async getAuthenticatedSession(req) {
      const cookies = parseCookies(req.headers.cookie);
      const rawToken = cookies[SESSION_COOKIE_NAME];
      if (!rawToken || rawToken.length < 32) return null;

      const tokenHash = hashToken(rawToken);
      const session = await store.findSession(tokenHash);
      if (!session) return null;

      const user = await store.findUserById(session.userId);
      if (!user) {
        await store.deleteSession(tokenHash);
        return null;
      }
      return { user, tokenHash };
    },

    async issueSessionForUser(res, userId) {
      const rawToken = generateRawToken();
      const tokenHash = hashToken(rawToken);
      await store.createSession(userId, tokenHash, Date.now() + SESSION_TTL_MS);
      setSessionCookie(res, rawToken);
      return tokenHash;
    },
  };
}
