/**
 * B3.2 – Nhóm route ảnh (API ảnh riêng, ảnh nằm trong PostgreSQL – bytea):
 *   GET    /api/photos/mine                     thư viện của mình + cài đặt hiện công khai
 *   GET    /api/photos/:photoId                 nội dung ảnh (kiểm tra quyền xem; 404 chung nếu không đủ quyền)
 *   GET    /api/avatars/:userId                 ảnh đại diện (ảnh cũ dạng data URL được trả như tệp ảnh)
 *   PUT    /api/photos/avatar                   thân yêu cầu = bytes ảnh đã nén (image/jpeg|png|webp) ⇒ { id, url }
 *   POST   /api/photos/gallery                  thân = bytes ảnh; header X-File-Name, X-Client-Key (tùy chọn)
 *   PUT    /api/photos/gallery/order            { ids: [...] }
 *   DELETE /api/photos/gallery/:photoId
 *   PUT    /api/photos/settings                 { showGalleryPublic: boolean }
 *
 * Mỗi yêu cầu tải lên chỉ một ảnh ≤ 1 MB (thực tế ≤ 900 KB) ⇒ dưới giới hạn 4,5 MB của Vercel; không dùng Base64.
 * Hợp đồng: docs/API_CONTRACT.md mục 10.
 */
import express, { type Request, type Response, type Router } from 'express';
import { verifyMutationCsrf } from '../middleware/csrf.ts';
import { type MediaStore, sniffImageMime } from '../media/mediaStore.ts';
import { SocialError } from '../social/socialStore.ts';
import type { RouteDeps } from './deps.ts';
import { hashToken } from '../lib/credentials.ts';
import { readSessionTokens } from '../lib/session.ts';
import { cleanId, createHandlerFactory } from './routeKit.ts';

const RAW_IMAGE_BODY = express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '1mb' });

function decodeHeader(req: Request, name: string, max: number): string | undefined {
  const raw = req.get(name);
  if (!raw) return undefined;
  try {
    return decodeURIComponent(raw).slice(0, max);
  } catch {
    return undefined;
  }
}

function sendImage(req: Request, res: Response, etag: string, mimeType: string | undefined, data: Buffer | null) {
  if (!data) {
    res.status(404).json({ error: 'Ảnh này hiện không còn khả dụng.', code: 'NOT_FOUND' });
    return;
  }
  res.set({
    'Content-Type': mimeType ?? sniffImageMime(data) ?? 'application/octet-stream',
    'Content-Length': String(data.length),
    ETag: etag,
    // Ảnh phụ thuộc quyền xem: chỉ bộ nhớ đệm riêng của trình duyệt và luôn xác nhận lại (304) trước khi dùng.
    'Cache-Control': 'private, no-cache',
    'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': 'inline',
  });
  res.send(data);
}

export function createMediaRouter({ sessions }: RouteDeps, media: MediaStore): Router {
  const router = express.Router();
  const handler = createHandlerFactory(sessions);
  const notModified = (req: Request, etag: string) => req.get('If-None-Match') === etag;

  router.get('/api/photos/mine', handler('read', async (auth, _req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(await media.myMedia(auth.user.id));
  }));

  // Đường nhanh: phiên + quyền xem + dữ liệu ảnh trong MỘT truy vấn (1 vòng tới database thay vì 4).
  // Không bỏ kiểm tra nào: phiên không hợp lệ ⇒ 401; không tồn tại / không đủ quyền / bị chặn ⇒ 404 chung.
  // ETag = id ảnh (không đổi); If-None-Match khớp ⇒ 304 và KHÔNG đọc dữ liệu ảnh.
  router.get('/api/photos/:photoId', async (req, res, next) => {
    try {
      const photoId = cleanId(req.params.photoId);
      const etag = `"${photoId}"`;
      const wantData = req.get('If-None-Match') !== etag;
      const served = await media.servePhotoForSession(readSessionTokens(req).map(hashToken), photoId, wantData);
      if (served.kind === 'unauthenticated') {
        res.status(401).json({ error: 'Vui lòng đăng nhập để sử dụng tính năng này.' });
        return;
      }
      if (served.kind === 'not_found') {
        res.status(404).json({ error: 'Ảnh này hiện không còn khả dụng.', code: 'NOT_FOUND' });
        return;
      }
      if (!wantData) {
        res.status(304).set({ ETag: served.etag, 'Cache-Control': 'private, no-cache' }).end();
        return;
      }
      sendImage(req, res, served.etag, served.mimeType, served.data);
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/avatars/:userId', handler('read', async (auth, req, res) => {
    const served = await media.serveAvatarOf(auth.user.id, cleanId(req.params.userId, 100));
    if (!served) throw new SocialError(404, 'Ảnh này hiện không còn khả dụng.', 'NOT_FOUND');
    if (served.redirectTo) {
      res.set('Cache-Control', 'private, no-cache');
      res.redirect(302, served.redirectTo);
      return;
    }
    if (served.etag && notModified(req, served.etag)) {
      res.status(304).set({ ETag: served.etag, 'Cache-Control': 'private, no-cache' }).end();
      return;
    }
    sendImage(req, res, served.etag ?? '', undefined, served.load ? await served.load() : null);
  }));

  router.put('/api/photos/avatar', RAW_IMAGE_BODY, verifyMutationCsrf, handler('write', async (auth, req, res) => {
    const saved = await media.saveAvatar(auth.user.id, req.body, decodeHeader(req, 'X-File-Name', 120));
    res.status(201).json(saved);
  }));

  router.post('/api/photos/gallery', RAW_IMAGE_BODY, verifyMutationCsrf, handler('write', async (auth, req, res) => {
    const result = await media.addGalleryPhoto(auth.user.id, req.body, {
      fileName: decodeHeader(req, 'X-File-Name', 120),
      clientKey: decodeHeader(req, 'X-Client-Key', 200),
    });
    res.status(result.created ? 201 : 200).json(result);
  }));

  router.put('/api/photos/gallery/order', verifyMutationCsrf, handler('write', async (auth, req, res) => {
    const ids: unknown = req.body?.ids;
    if (!Array.isArray(ids) || ids.length > 50 || !ids.every((id) => typeof id === 'string' && id.length <= 200)) {
      throw new SocialError(400, 'Danh sách ảnh cần sắp xếp không hợp lệ.', 'VALIDATION');
    }
    await media.reorderGallery(auth.user.id, ids as string[]);
    res.json(await media.myMedia(auth.user.id));
  }));

  router.delete('/api/photos/gallery/:photoId', verifyMutationCsrf, handler('write', async (auth, req, res) => {
    await media.deleteGalleryPhoto(auth.user.id, cleanId(req.params.photoId));
    res.json(await media.myMedia(auth.user.id));
  }));

  router.put('/api/photos/settings', verifyMutationCsrf, handler('write', async (auth, req, res) => {
    if (typeof req.body?.showGalleryPublic !== 'boolean') {
      throw new SocialError(400, 'Giá trị cài đặt không hợp lệ.', 'VALIDATION');
    }
    await media.setShowGalleryPublic(auth.user.id, req.body.showGalleryPublic);
    res.json(await media.myMedia(auth.user.id));
  }));

  return router;
}
