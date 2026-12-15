import test from 'node:test';
import assert from 'node:assert/strict';
import { fitWithin, serverPhotoToItem } from './mediaApi.ts';
import { planLocalGalleryMigration, runLocalGalleryMigration } from './mediaMigration.ts';
import { serverProfileToStudentProfile, type ServerProfile } from './socialLogic.ts';
import type { StoredPhotoRecord } from './profileGalleryStorage.ts';

const rec = (id: string, ownerKey: string, role: 'avatar' | 'gallery', order: number): StoredPhotoRecord => ({
  id,
  ownerKey,
  role,
  blob: new Blob(['x']),
  fileName: `${id}.jpg`,
  mimeType: 'image/jpeg',
  sizeBytes: 1,
  order,
  createdAt: order,
});

test('planLocalGalleryMigration: chỉ ảnh thư viện của đúng chủ, chưa có trên server, giữ thứ tự', () => {
  const owner = 'real:u-1';
  const records = [
    rec('real:u-1::gal::b', owner, 'gallery', 1),
    rec('real:u-1::avatar', owner, 'avatar', -1),
    rec('real:u-1::gal::a', owner, 'gallery', 0),
    rec('real:u-2::gal::x', 'real:u-2', 'gallery', 0),
    rec('demo:demo-a::gal::d', 'demo:demo-a', 'gallery', 0),
    rec('real:u-1::gal::done', owner, 'gallery', 2),
  ];
  const plan = planLocalGalleryMigration(records, owner, new Set(['real:u-1::gal::done']));
  assert.deepEqual(plan.map((p) => p.clientKey), ['real:u-1::gal::a', 'real:u-1::gal::b']);
  assert.deepEqual(planLocalGalleryMigration(records, owner, new Set(records.map((r) => r.id))), [], 'chạy lại khi đã đủ ⇒ không làm gì');
});

test('runLocalGalleryMigration: đếm thành công / lỗi, dừng khi thư viện đầy hoặc đổi tài khoản, không ném lỗi', async () => {
  const items = ['a', 'b', 'c'].map((k) => ({ record: rec(k, 'real:u', 'gallery', 0), clientKey: k }));
  const ok = await runLocalGalleryMigration(items, async () => undefined);
  assert.deepEqual(ok, { uploaded: 3, failed: 0, galleryFull: false });

  const partial = await runLocalGalleryMigration(items, async ({ clientKey }) => {
    if (clientKey === 'b') throw new Error('mạng lỗi');
  });
  assert.deepEqual(partial, { uploaded: 2, failed: 1, galleryFull: false }, 'ảnh lỗi không chặn ảnh khác');

  const full = await runLocalGalleryMigration(items, async ({ clientKey }) => {
    if (clientKey === 'b') throw Object.assign(new Error('đầy'), { code: 'GALLERY_FULL' });
  });
  assert.deepEqual(full, { uploaded: 1, failed: 0, galleryFull: true });

  let calls = 0;
  const switched = await runLocalGalleryMigration(items, async () => undefined, () => ++calls <= 1);
  assert.equal(switched.uploaded, 1, 'đổi tài khoản giữa chừng ⇒ dừng ngay');
});

test('fitWithin giữ tỉ lệ, không phóng to', () => {
  assert.deepEqual(fitWithin(4000, 2000, 1000), { width: 1000, height: 500 });
  assert.deepEqual(fitWithin(300, 200, 1000), { width: 300, height: 200 });
  assert.deepEqual(fitWithin(0, 0, 512), { width: 1, height: 1 });
});

test('serverProfileToStudentProfile: ảnh thư viện công khai dùng địa chỉ API ảnh, không có thì không thêm trường', () => {
  const base: ServerProfile = {
    id: 'u-2', name: 'B', year: 'K68', university: 'HUST', faculty: 'F', courses: [], avatar: '/api/avatars/u-2',
    bio: '', interests: [], purposes: [], matchReason: '',
  };
  assert.equal('galleryPhotos' in serverProfileToStudentProfile(base), false);
  const withGallery = serverProfileToStudentProfile({
    ...base,
    galleryPhotos: [{ id: 'ph-1', url: '/api/photos/ph-1', fileName: 'a.jpg', mimeType: 'image/jpeg', sizeBytes: 5, order: 0, createdAt: 1 }],
  });
  assert.equal(withGallery.galleryPhotos?.[0].url, '/api/photos/ph-1');
  assert.equal(withGallery.showGalleryOnPublicProfile, true);
  assert.equal(serverPhotoToItem({ id: 'p', url: '/api/photos/p', fileName: 'f', mimeType: 'image/png', sizeBytes: 1, order: 2, createdAt: 3 }).isLocalOnly, false);
});
