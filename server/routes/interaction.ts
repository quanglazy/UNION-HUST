/**
 * B3.1 – Nhóm route tương tác trực tiếp của người dùng thật: Thử thách 3 phút + Tin nhắn.
 *
 *   GET    /api/interactions/sync?since=<ms>             trạng thái thử thách + tin nhắn (polling; since = mốc tin nhắn đã có)
 *   POST   /api/challenges/invites                       gửi lời mời            { receiverId }
 *   POST   /api/challenges/invites/:id/accept|decline|cancel   (accept nhận thêm { quickTags })
 *   POST   /api/challenges/rooms/:roomId/messages        { text }
 *   POST   /api/challenges/rooms/:roomId/prompt          { promptIndex, category, question }
 *   POST   /api/challenges/rooms/:roomId/end             { reason }
 *   POST   /api/challenges/rooms/:roomId/decision        { choice: "connect" | "pass" }
 *   POST   /api/challenges/icebreakers                   { receiverId, question, category, sharedBasis?, senderAnswer }
 *   POST   /api/challenges/icebreakers/:id/reply|dismiss
 *   POST   /api/safety-reports                           { targetId, reason, details?, context }
 *   POST   /api/messages/:partnerId                      { text }
 *   POST   /api/messages/:partnerId/read
 *   PUT    /api/messages/:partnerId/pin                  bật/tắt ghim
 *   DELETE /api/messages/:partnerId                      xóa cuộc trò chuyện CHỈ phía mình
 *
 * Xác thực: CHỈ bằng phiên (cookie) ở Backend; chủ sở hữu luôn là auth.user.id. API GHI bắt buộc header
 * X-Union-Account-Id khớp phiên (thiếu ⇒ 400 ACCOUNT_HEADER_REQUIRED, lệch ⇒ 409 ACCOUNT_MISMATCH).
 */
import express, { type NextFunction, type Request, type Response, type Router } from 'express';
import type { AuthenticatedSession } from '../lib/session.ts';
import { ACCOUNT_HEADER, ACCOUNT_MISMATCH_CODE, ACCOUNT_MISMATCH_MESSAGE } from '../middleware/accountMatch.ts';
import { verifyMutationCsrf } from '../middleware/csrf.ts';
import type { InteractionStore } from '../interaction/interactionStore.ts';
import { SocialError } from '../social/socialStore.ts';
import { ACCOUNT_HEADER_REQUIRED_CODE } from './social.ts';
import type { RouteDeps } from './deps.ts';

const ID_MAX_LENGTH = 200;

function cleanId(raw: unknown): string {
  return typeof raw === 'string' && raw.length > 0 && raw.length <= ID_MAX_LENGTH ? raw : '';
}

function cleanTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((t): t is string => typeof t === 'string' && t.length > 0 && t.length <= 80).slice(0, 3);
}

export function createInteractionRouter({ sessions }: RouteDeps, interactions: InteractionStore): Router {
  const router = express.Router();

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

  function handler(kind: 'read' | 'write', work: (auth: AuthenticatedSession, req: Request, res: Response) => Promise<unknown>) {
    return async (req: Request, res: Response, next: NextFunction) => {
      try {
        const auth = kind === 'write' ? await requireWriteSession(req, res) : await requireSession(req, res);
        if (!auth) return;
        res.set('Cache-Control', 'no-store');
        res.json(await work(auth, req, res));
      } catch (err) {
        if (err instanceof SocialError) {
          res.status(err.status).json({ error: err.message, ...(err.code ? { code: err.code } : {}) });
          return;
        }
        next(err);
      }
    };
  }

  const write = (work: (auth: AuthenticatedSession, req: Request) => Promise<unknown>) =>
    [verifyMutationCsrf, handler('write', (auth, req) => work(auth, req))] as const;

  router.get('/api/interactions/sync', handler('read', (auth, req) => {
    const since = typeof req.query.since === 'string' ? Number(req.query.since) : 0;
    return interactions.snapshot(auth.user.id, Number.isFinite(since) && since > 0 ? Math.trunc(since) : 0);
  }));

  // ---- Lời mời ----
  router.post('/api/challenges/invites', ...write((auth, req) =>
    interactions.sendInvite(auth.user.id, cleanId(req.body?.receiverId))
  ));
  for (const action of ['accept', 'decline'] as const) {
    router.post(`/api/challenges/invites/:inviteId/${action}`, ...write((auth, req) =>
      interactions.respondInvite(auth.user.id, cleanId(req.params.inviteId), action, cleanTags(req.body?.quickTags))
    ));
  }
  router.post('/api/challenges/invites/:inviteId/cancel', ...write((auth, req) =>
    interactions.cancelInvite(auth.user.id, cleanId(req.params.inviteId))
  ));

  // ---- Phòng ----
  router.post('/api/challenges/rooms/:roomId/messages', ...write((auth, req) =>
    interactions.sendRoomMessage(auth.user.id, cleanId(req.params.roomId), req.body?.text)
  ));
  router.post('/api/challenges/rooms/:roomId/prompt', ...write((auth, req) =>
    interactions.changePrompt(auth.user.id, cleanId(req.params.roomId), Number(req.body?.promptIndex), req.body?.category, req.body?.question)
  ));
  router.post('/api/challenges/rooms/:roomId/end', ...write((auth, req) => {
    const reason = req.body?.reason === 'completed' || req.body?.reason === 'partner_left' ? req.body.reason : 'ended_early';
    return interactions.endRoom(auth.user.id, cleanId(req.params.roomId), reason);
  }));
  router.post('/api/challenges/rooms/:roomId/decision', ...write((auth, req) =>
    interactions.submitDecision(auth.user.id, cleanId(req.params.roomId), req.body?.choice)
  ));

  // ---- Thẻ mở lời ----
  router.post('/api/challenges/icebreakers', ...write((auth, req) =>
    interactions.sendIcebreaker(auth.user.id, cleanId(req.body?.receiverId), {
      question: req.body?.question,
      category: req.body?.category,
      sharedBasis: req.body?.sharedBasis,
      senderAnswer: req.body?.senderAnswer,
    })
  ));
  router.post('/api/challenges/icebreakers/:cardId/reply', ...write((auth, req) =>
    interactions.replyIcebreaker(auth.user.id, cleanId(req.params.cardId), req.body?.text)
  ));
  router.post('/api/challenges/icebreakers/:cardId/dismiss', ...write((auth, req) =>
    interactions.dismissIcebreaker(auth.user.id, cleanId(req.params.cardId))
  ));

  // ---- Báo cáo an toàn ----
  router.post('/api/safety-reports', ...write((auth, req) =>
    interactions.submitReport(auth.user.id, {
      targetId: cleanId(req.body?.targetId),
      reason: req.body?.reason,
      details: req.body?.details,
      context: req.body?.context,
    })
  ));

  // ---- Tin nhắn ----
  router.post('/api/messages/:partnerId/read', ...write((auth, req) =>
    interactions.markRead(auth.user.id, cleanId(req.params.partnerId))
  ));
  router.post('/api/messages/:partnerId', ...write((auth, req) =>
    interactions.sendMessage(auth.user.id, cleanId(req.params.partnerId), req.body?.text)
  ));
  router.put('/api/messages/:partnerId/pin', ...write((auth, req) =>
    interactions.togglePin(auth.user.id, cleanId(req.params.partnerId))
  ));
  router.delete('/api/messages/:partnerId', ...write((auth, req) =>
    interactions.deleteConversation(auth.user.id, cleanId(req.params.partnerId))
  ));

  return router;
}
