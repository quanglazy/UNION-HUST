/**
 * B3.2 – Nhóm route Bảng tin + Ẩn gợi ý của người dùng thật:
 *   GET    /api/feed/sync                       bài viết (kèm bình luận, quan tâm) + danh sách gợi ý đã ẩn (polling)
 *   POST   /api/feed/posts                      { content, tag }
 *   PATCH  /api/feed/posts/:postId              { content, tag }   (chỉ tác giả)
 *   DELETE /api/feed/posts/:postId              (chỉ tác giả)
 *   PUT    /api/feed/posts/:postId/interest     bật / tắt "Quan tâm"
 *   POST   /api/feed/posts/:postId/comments     { text }
 *   DELETE /api/feed/posts/:postId/comments/:commentId   (chỉ người bình luận)
 *   PUT    /api/hidden-suggestions/:userId      "Ẩn gợi ý này"
 *
 * Chủ sở hữu luôn là phiên đăng nhập (không đọc authorId / userId từ body). Hợp đồng: docs/API_CONTRACT.md mục 10.
 */
import express, { type Router } from 'express';
import type { FeedStore } from '../feed/feedStore.ts';
import { verifyMutationCsrf } from '../middleware/csrf.ts';
import type { RouteDeps } from './deps.ts';
import { cleanId, createHandlerFactory } from './routeKit.ts';

export function createFeedRouter({ sessions }: RouteDeps, feed: FeedStore): Router {
  const router = express.Router();
  const handler = createHandlerFactory(sessions);

  router.get('/api/feed/sync', handler('read', async (auth, _req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(await feed.snapshot(auth.user.id));
  }));

  router.post('/api/feed/posts', verifyMutationCsrf, handler('write', async (auth, req, res) => {
    const id = await feed.createPost(auth.user.id, req.body?.content, req.body?.tag);
    res.status(201).json({ message: 'Đã đăng bài viết mới lên Bảng tin HUST.', post: await feed.getPost(auth.user.id, id) });
  }));

  router.patch('/api/feed/posts/:postId', verifyMutationCsrf, handler('write', async (auth, req, res) => {
    const postId = cleanId(req.params.postId);
    await feed.editPost(auth.user.id, postId, req.body?.content, req.body?.tag);
    res.json({ message: 'Đã lưu chỉnh sửa bài viết của bạn.', post: await feed.getPost(auth.user.id, postId) });
  }));

  router.delete('/api/feed/posts/:postId', verifyMutationCsrf, handler('write', async (auth, req, res) => {
    await feed.deletePost(auth.user.id, cleanId(req.params.postId));
    res.json({ message: 'Đã xóa bài viết khỏi Bảng tin.' });
  }));

  router.put('/api/feed/posts/:postId/interest', verifyMutationCsrf, handler('write', async (auth, req, res) => {
    const postId = cleanId(req.params.postId);
    const result = await feed.toggleInterest(auth.user.id, postId);
    res.json({ ...result, post: await feed.getPost(auth.user.id, postId) });
  }));

  router.post('/api/feed/posts/:postId/comments', verifyMutationCsrf, handler('write', async (auth, req, res) => {
    const postId = cleanId(req.params.postId);
    await feed.addComment(auth.user.id, postId, req.body?.text);
    res.status(201).json({ message: 'Đã gửi bình luận.', post: await feed.getPost(auth.user.id, postId) });
  }));

  router.delete('/api/feed/posts/:postId/comments/:commentId', verifyMutationCsrf, handler('write', async (auth, req, res) => {
    const postId = cleanId(req.params.postId);
    await feed.deleteComment(auth.user.id, postId, cleanId(req.params.commentId));
    res.json({ message: 'Đã xóa bình luận của bạn.', post: await feed.getPost(auth.user.id, postId) });
  }));

  router.put('/api/hidden-suggestions/:userId', verifyMutationCsrf, handler('write', async (auth, req, res) => {
    await feed.hideSuggestion(auth.user.id, cleanId(req.params.userId, 100));
    res.json({ message: 'Đã ẩn gợi ý này khỏi danh sách Khám phá.' });
  }));

  return router;
}
