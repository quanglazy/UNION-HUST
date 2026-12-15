/**
 * Nhóm route tài khoản: /api/account/*
 * xem tài khoản của chính mình, cập nhật quyền riêng tư (chỉ chủ tài khoản).
 * Mã xử lý được chuyển NGUYÊN VẸN từ server/createApp.ts (B1-T5); hợp đồng: docs/API_CONTRACT.md.
 */
import express, { type NextFunction, type Request, type Response, type Router } from 'express';
import { toPublicAccount } from '../lib/publicAccount.ts';
import { verifyMutationCsrf } from '../middleware/csrf.ts';
import type { RouteDeps } from './deps.ts';

export function createAccountRouter({ store, sessions }: RouteDeps): Router {
  const router = express.Router();

  // Protected: Account info with strict per-user ownership enforcement
  router.get('/api/account/:userId', async (req, res, next) => {
    try {
      const auth = await sessions.getAuthenticatedSession(req);
      if (!auth) {
        res.status(401).json({ error: 'Vui lòng đăng nhập để xem thông tin tài khoản.' });
        return;
      }
      const targetId = req.params.userId;
      if (targetId !== 'me' && targetId !== auth.user.id) {
        res.status(403).json({
          error: 'Bạn không có quyền xem dữ liệu riêng tư của tài khoản khác.',
        });
        return;
      }
      res.json({ user: toPublicAccount(auth.user) });
    } catch (err) {
      next(err);
    }
  });

  // Protected: Update privacy settings (strict ownership check)
  const handlePrivacyUpdate = async (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    try {
      const auth = await sessions.getAuthenticatedSession(req);
      if (!auth) {
        res
          .status(401)
          .json({ error: 'Vui lòng đăng nhập để cập nhật cài đặt quyền riêng tư.' });
        return;
      }
      const targetId = req.params.userId;
      if (targetId && targetId !== 'me' && targetId !== auth.user.id) {
        res.status(403).json({
          error: 'Bạn không có quyền chỉnh sửa cài đặt của tài khoản khác.',
        });
        return;
      }

      const showInDiscover =
        typeof req.body?.showInDiscover === 'boolean'
          ? req.body.showInDiscover
          : auth.user.privacy.showInDiscover;
      const showEmailOnProfile =
        typeof req.body?.showEmailOnProfile === 'boolean'
          ? req.body.showEmailOnProfile
          : auth.user.privacy.showEmailOnProfile;
      const allowChallengeInvites =
        typeof req.body?.allowChallengeInvites === 'boolean'
          ? req.body.allowChallengeInvites
          : auth.user.privacy.allowChallengeInvites;

      const updated = await store.updateUserPrivacy(auth.user.id, {
        showInDiscover,
        showEmailOnProfile,
        allowChallengeInvites,
      });

      res.json({
        user: updated ? toPublicAccount(updated) : toPublicAccount(auth.user),
        message: 'Đã lưu cài đặt quyền riêng tư.',
      });
    } catch (err) {
      next(err);
    }
  };

  router.patch('/api/account/privacy', verifyMutationCsrf, handlePrivacyUpdate);
  router.patch(
    '/api/account/:userId/privacy',
    verifyMutationCsrf,
    handlePrivacyUpdate
  );

  return router;
}
