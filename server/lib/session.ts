/**
 * Phiên đăng nhập: cookie union_session (token ngẫu nhiên, database chỉ lưu SHA-256). Thời hạn 7 ngày (giữ nguyên).
 *
 * B1-T6 – cookie theo kiến trúc website độc lập (Frontend và API cùng nguồn):
 *   union_session=<token>; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=604800
 * (trước T6: SameSite=None; Partitioned – dành cho trang chạy trong iframe khác site).
 * Secure luôn bật (kể cả local: trình duyệt coi http://localhost là ngữ cảnh an toàn); không nới lỏng
 * cho HTTP qua địa chỉ LAN.
 *
 * Chuyển tiếp từ cookie cũ: trình duyệt hỗ trợ CHIPS lưu cookie "Partitioned" TÁCH BIỆT với cookie thường
 * cùng tên, nên một trình duyệt từng đăng nhập trước T6 có thể gửi HAI giá trị union_session. Vì vậy:
 *   - mỗi lần đặt/xóa cookie, gửi kèm (TRƯỚC) một Set-Cookie xóa bản Partitioned cũ;
 *   - khi đọc phiên, thử lần lượt mọi giá trị union_session và dùng giá trị hợp lệ đầu tiên;
 *   - đăng xuất hủy phiên của MỌI giá trị union_session mà request gửi lên.
 * Có thể bỏ phần chuyển tiếp sau khi mọi cookie cũ đã hết hạn (7 ngày kể từ khi triển khai T6).
 */
import type { Request, Response } from 'express';
import type { AccountStore, StoredAccount } from '../db.ts';
import { generateRawToken, hashToken } from './credentials.ts';

export const SESSION_COOKIE_NAME = 'union_session';
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const SESSION_COOKIE_ATTRIBUTES = 'Path=/; HttpOnly; Secure; SameSite=Lax';
/** Xóa cookie phiên kiểu cũ (trước B1-T6). */
export const LEGACY_SESSION_COOKIE_CLEAR = `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`;
const MAX_SESSION_COOKIE_VALUES = 4;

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

/** Mọi giá trị union_session có thể là token (≥ 32 ký tự), không trùng lặp, tối đa 4. */
export function readSessionTokens(req: Request): string[] {
  const header = req.headers.cookie;
  if (!header) return [];
  const tokens: string[] = [];
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0 || part.slice(0, idx).trim() !== SESSION_COOKIE_NAME) continue;
    let value = part.slice(idx + 1).trim();
    try {
      value = decodeURIComponent(value);
    } catch {
      // giữ nguyên giá trị thô
    }
    if (value.length >= 32 && !tokens.includes(value)) tokens.push(value);
    if (tokens.length >= MAX_SESSION_COOKIE_VALUES) break;
  }
  return tokens;
}

function setSessionCookie(res: Response, rawToken: string) {
  const maxAgeSeconds = Math.floor(SESSION_TTL_MS / 1000);
  res.setHeader('Set-Cookie', [
    LEGACY_SESSION_COOKIE_CLEAR,
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}; ${SESSION_COOKIE_ATTRIBUTES}; Max-Age=${maxAgeSeconds}`,
  ]);
}

export function clearSessionCookie(res: Response) {
  res.setHeader('Set-Cookie', [
    LEGACY_SESSION_COOKIE_CLEAR,
    `${SESSION_COOKIE_NAME}=; ${SESSION_COOKIE_ATTRIBUTES}; Max-Age=0`,
  ]);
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
  /** Hủy phiên của mọi giá trị union_session mà request gửi lên (đăng xuất). */
  revokeRequestSessions(req: Request): Promise<void>;
}

export function createSessionManager(store: AccountStore): SessionManager {
  return {
    async getAuthenticatedSession(req) {
      for (const rawToken of readSessionTokens(req)) {
        const tokenHash = hashToken(rawToken);
        const session = await store.findSession(tokenHash);
        if (!session) continue;

        const user = await store.findUserById(session.userId);
        if (!user) {
          await store.deleteSession(tokenHash);
          continue;
        }
        return { user, tokenHash };
      }
      return null;
    },

    async issueSessionForUser(res, userId) {
      const rawToken = generateRawToken();
      const tokenHash = hashToken(rawToken);
      await store.createSession(userId, tokenHash, Date.now() + SESSION_TTL_MS);
      setSessionCookie(res, rawToken);
      return tokenHash;
    },

    async revokeRequestSessions(req) {
      for (const rawToken of readSessionTokens(req)) {
        await store.deleteSession(hashToken(rawToken));
      }
    },
  };
}
