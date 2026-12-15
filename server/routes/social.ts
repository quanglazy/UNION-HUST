/**
 * B2 – Nhóm route xã hội của người dùng thật:
 *   GET  /api/discover                       Khám phá (lọc khoa / sở thích; loại bản thân và người bị chặn)
 *   GET  /api/users/:userId                  xem hồ sơ công khai
 *   POST /api/users/lookup                   lấy hồ sơ theo danh sách id (đã lọc theo quyền riêng tư)
 *   GET  /api/social/sync                    trạng thái kết bạn / chặn / thông báo / presence (dùng cho polling)
 *   POST /api/friends/requests               gửi lời mời      { receiverId }
 *   POST /api/friends/requests/:id/accept|decline|cancel
 *   DELETE /api/friends/:userId              hủy kết bạn
 *   PUT|DELETE /api/blocks/:userId           chặn / bỏ chặn
 *   POST /api/notifications/:id/read, POST /api/notifications/read-all
 *   PUT  /api/presence { status }, POST /api/presence/heartbeat
 *
 * Xác thực: CHỈ bằng phiên (cookie) ở Backend; chủ sở hữu luôn là auth.user.id, không đọc userId từ body.
 * API GHI còn bắt buộc header X-Union-Account-Id khớp phiên (thiếu ⇒ 400 ACCOUNT_HEADER_REQUIRED,
 * lệch ⇒ 409 ACCOUNT_MISMATCH). Header chỉ để chống ghi nhầm tài khoản, KHÔNG thay thế xác thực.
 */
import express, { type NextFunction, type Request, type Response, type Router } from 'express';
import type { AuthenticatedSession } from '../lib/session.ts';
import {
  ACCOUNT_HEADER,
  ACCOUNT_MISMATCH_CODE,
  ACCOUNT_MISMATCH_MESSAGE,
} from '../middleware/accountMatch.ts';
import { verifyMutationCsrf } from '../middleware/csrf.ts';
import {
  PRESENCE_MAX_IDS,
  PRESENCE_STATUSES,
  type PresenceStatus,
  SocialError,
  type SocialStore,
} from '../social/socialStore.ts';
import type { RouteDeps } from './deps.ts';

export const ACCOUNT_HEADER_REQUIRED_CODE = 'ACCOUNT_HEADER_REQUIRED';
const ID_MAX_LENGTH = 100;

function cleanId(raw: unknown): string {
  return typeof raw === 'string' && raw.length > 0 && raw.length <= ID_MAX_LENGTH ? raw : '';
}

function parseIdList(raw: unknown, max: number): string[] {
  const items = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : [];
  const out: string[] = [];
  for (const item of items) {
    const id = cleanId(typeof item === 'string' ? item.trim() : item);
    if (id && !out.includes(id)) out.push(id);
    if (out.length >= max) break;
  }
  return out;
}

/** B3.1: móc để Backend tương tác hủy lời mời / kết thúc phòng 3 phút khi một người chặn người kia. */
export interface SocialHooks {
  onBlock?: (blockerId: string, blockedId: string) => Promise<void>;
}

export function createSocialRouter({ sessions }: RouteDeps, social: SocialStore, hooks: SocialHooks = {}): Router {
  const router = express.Router();

  async function requireSession(req: Request, res: Response): Promise<AuthenticatedSession | null> {
    const auth = await sessions.getAuthenticatedSession(req);
    if (!auth) {
      res.status(401).json({ error: 'Vui lòng đăng nhập để sử dụng tính năng này.' });
      return null;
    }
    return auth;
  }

  /** API ghi: phiên hợp lệ + header định danh bắt buộc và phải khớp phiên. */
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

  function handler(kind: 'read' | 'write', work: (auth: AuthenticatedSession, req: Request, res: Response) => Promise<void>) {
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
  }

  /** Trả về thông điệp + trạng thái xã hội mới nhất để giao diện cập nhật ngay. */
  async function respondWithSnapshot(auth: AuthenticatedSession, res: Response, message: string, extra: object = {}) {
    res.json({ message, ...extra, snapshot: await social.snapshot(auth.user.id) });
  }

  // ---- Khám phá & hồ sơ ----
  router.get('/api/discover', handler('read', async (auth, req, res) => {
    const faculty = typeof req.query.faculty === 'string' && req.query.faculty !== 'Tất cả' ? req.query.faculty.slice(0, 200) : undefined;
    const interest = typeof req.query.interest === 'string' && req.query.interest !== 'Tất cả' ? req.query.interest.slice(0, 100) : undefined;
    const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined;
    res.json(await social.discover(auth.user.id, { faculty, interest, limit }));
  }));

  router.post('/api/users/lookup', verifyMutationCsrf, handler('read', async (auth, req, res) => {
    res.json({ profiles: await social.lookupProfiles(auth.user.id, parseIdList(req.body?.ids, 50)) });
  }));

  router.get('/api/users/:userId', handler('read', async (auth, req, res) => {
    const id = cleanId(req.params.userId);
    const profile = id ? await social.getProfile(auth.user.id, id) : null;
    if (!profile) {
      res.status(404).json({ error: 'Hồ sơ này hiện không còn khả dụng.', code: 'NOT_FOUND' });
      return;
    }
    res.json({ profile });
  }));

  // ---- Đồng bộ (polling) ----
  router.get('/api/social/sync', handler('read', async (auth, req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(await social.snapshot(auth.user.id, parseIdList(req.query.presenceIds, PRESENCE_MAX_IDS)));
  }));

  // ---- Kết bạn ----
  router.post('/api/friends/requests', verifyMutationCsrf, handler('write', async (auth, req, res) => {
    const result = await social.sendFriendRequest(auth.user.id, cleanId(req.body?.receiverId));
    await respondWithSnapshot(auth, res.status(201), result.message, { request: result.request });
  }));

  for (const action of ['accept', 'decline', 'cancel'] as const) {
    router.post(`/api/friends/requests/:requestId/${action}`, verifyMutationCsrf, handler('write', async (auth, req, res) => {
      const id = cleanId(req.params.requestId);
      const run = { accept: social.acceptFriendRequest, decline: social.declineFriendRequest, cancel: social.cancelFriendRequest }[action];
      const result = await run.call(social, auth.user.id, id);
      await respondWithSnapshot(auth, res, result.message);
    }));
  }

  router.delete('/api/friends/:userId', verifyMutationCsrf, handler('write', async (auth, req, res) => {
    const result = await social.unfriend(auth.user.id, cleanId(req.params.userId));
    await respondWithSnapshot(auth, res, result.message);
  }));

  // ---- Chặn ----
  router.put('/api/blocks/:userId', verifyMutationCsrf, handler('write', async (auth, req, res) => {
    const targetId = cleanId(req.params.userId);
    const result = await social.block(auth.user.id, targetId);
    await hooks.onBlock?.(auth.user.id, targetId);
    await respondWithSnapshot(auth, res, result.message);
  }));

  router.delete('/api/blocks/:userId', verifyMutationCsrf, handler('write', async (auth, req, res) => {
    const result = await social.unblock(auth.user.id, cleanId(req.params.userId));
    await respondWithSnapshot(auth, res, result.message);
  }));

  // ---- Thông báo ----
  router.post('/api/notifications/read-all', verifyMutationCsrf, handler('write', async (auth, req, res) => {
    const scope = req.body?.scope === 'bell' || req.body?.scope === 'friend_notices' ? req.body.scope : 'all';
    await social.markAllNotificationsRead(auth.user.id, scope);
    await respondWithSnapshot(auth, res, 'Đã đánh dấu tất cả thông báo là đã đọc.');
  }));

  router.post('/api/notifications/:notificationId/read', verifyMutationCsrf, handler('write', async (auth, req, res) => {
    await social.markNotificationRead(auth.user.id, cleanId(req.params.notificationId));
    await respondWithSnapshot(auth, res, 'Đã đánh dấu đã đọc.');
  }));

  // ---- Presence ----
  router.put('/api/presence', verifyMutationCsrf, handler('write', async (auth, req, res) => {
    const status = req.body?.status;
    if (typeof status !== 'string' || !(PRESENCE_STATUSES as readonly string[]).includes(status)) {
      res.status(400).json({ error: 'Trạng thái không hợp lệ.', field: 'status' });
      return;
    }
    const presence = await social.setPresence(auth.user.id, status as PresenceStatus);
    res.json({ presence });
  }));

  router.post('/api/presence/heartbeat', verifyMutationCsrf, handler('write', async (auth, _req, res) => {
    res.json({ presence: await social.heartbeat(auth.user.id) });
  }));

  return router;
}
