/**
 * Nhóm route thử thách 3 phút: /api/challenge/*
 * hiện chỉ có route lời mời tối thiểu giữ từ bản gốc (dữ liệu mẫu, không lưu database).
 * Mã xử lý được chuyển NGUYÊN VẸN từ server/createApp.ts (B1-T5); hợp đồng: docs/API_CONTRACT.md.
 */
import express, { type Router } from 'express';
import { verifyMutationCsrf } from '../middleware/csrf.ts';
import type { RouteDeps } from './deps.ts';

export function createChallengeRouter({ store, sessions }: RouteDeps): Router {
  const router = express.Router();

  // Preserved existing Discover 3-minute challenge invite route (untouched behavior)
  const VALID_DISCOVER_IDS = new Set(['quang-huy', 'duc-minh', 'thao-linh']);
  router.post(
    '/api/challenge/invite',
    verifyMutationCsrf,
    async (req, res, next) => {
      try {
        const auth = await sessions.getAuthenticatedSession(req);
        if (!auth) {
          res.status(401).json({
            error: 'Vui lòng đăng nhập để gửi lời mời trò chuyện 3 phút.',
          });
          return;
        }

        const targetUserId =
          typeof req.body?.targetUserId === 'string'
            ? req.body.targetUserId.trim()
            : '';

        if (
          !targetUserId ||
          targetUserId === 'me' ||
          targetUserId === auth.user.id
        ) {
          res.status(400).json({
            error: 'Bạn không thể gửi lời mời trò chuyện tới chính hồ sơ của mình.',
          });
          return;
        }

        if (!VALID_DISCOVER_IDS.has(targetUserId)) {
          res.status(404).json({
            error: 'Hồ sơ này hiện không còn khả dụng.',
          });
          return;
        }

        const sentAt = Date.now();
        res.status(201).json({
          invite: {
            userId: targetUserId,
            status: 'pending',
            sentAt,
            expiresAt: sentAt + 24 * 60 * 60 * 1000,
          },
        });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
