/**
 * Đường nhanh GET /api/photos/:id – 1 truy vấn cho cả phiên + quyền + dữ liệu; 304 không đọc bytea.
 * Chỉ chạy trên database kiểm thử.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import pg from 'pg';
import { createApp, SESSION_COOKIE_NAME } from './createApp.ts';
import { createAccountStore } from './db.ts';
import { runMigrations, silentLogger } from './database/migrator.ts';
import { openDisposableTestDatabase } from './database/testing/testDatabase.ts';
import { HUST_COHORTS, HUST_SCHOOLS } from './lib/profileRules.ts';

const PASSWORD = 'UnionPass2026';
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([1, 2, 3, 4]), Buffer.from('WEBPVP8 body-of-avatar')]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('gallery-jpeg-body')]);

test('GET /api/photos/:id: 200, 304 (không đọc dữ liệu), 401, 404, chặn, thư viện riêng tư, phiên hết hạn; số truy vấn', async () => {
  const testDb = await openDisposableTestDatabase();
  await testDb.reset();
  await runMigrations(testDb.client, { direction: 'up', logger: silentLogger });
  const store = createAccountStore({ databaseUrl: testDb.target.connectionString });
  const { app } = await createApp({ store });
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const db = testDb.client;

  // Đếm truy vấn của pool ứng dụng (không tính kết nối kiểm thử `db`).
  let queries: string[] = [];
  const orig = pg.Pool.prototype.query as (...a: unknown[]) => unknown;
  (pg.Pool.prototype as unknown as { query: (...a: unknown[]) => unknown }).query = function (this: unknown, ...a: unknown[]) {
    queries.push(typeof a[0] === 'string' ? a[0] : '');
    return orig.apply(this, a);
  };

  interface Acc { id: string; cookie: string }
  const cookieOf = (res: Response) => res.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`) && !c.startsWith(`${SESSION_COOKIE_NAME}=;`))!.split(';')[0];
  async function make(local: string): Promise<Acc> {
    const reg = await fetch(`${baseUrl}/api/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' }, body: JSON.stringify({ email: `${local}@sis.hust.edu.vn`, password: PASSWORD, confirmPassword: PASSWORD }) });
    const acc = { id: ((await reg.json()) as any).user.id as string, cookie: cookieOf(reg) };
    const done = await fetch(`${baseUrl}/api/profile/complete`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest', Cookie: acc.cookie, 'X-Union-Account-Id': acc.id }, body: JSON.stringify({ fullName: `Người ${local}`, cohort: [...HUST_COHORTS][0], faculty: [...HUST_SCHOOLS][0], courses: ['ITSS2'], interests: ['Âm nhạc', 'Cầu lông', 'Lập trình'], bio: 'Xin chào, mình là sinh viên HUST.', purposes: ['Tìm bạn trò chuyện'], avatar: '/src/assets/images/avatar_minh_anh_1794933122152.jpg' }) });
    assert.equal(done.status, 200);
    return acc;
  }
  const write = (method: string, path: string, a: Acc, body?: Buffer | object, ct = 'image/webp') =>
    fetch(`${baseUrl}${path}`, { method, headers: { 'X-Requested-With': 'XMLHttpRequest', Cookie: a.cookie, 'X-Union-Account-Id': a.id, 'Content-Type': Buffer.isBuffer(body) ? ct : 'application/json' }, body: Buffer.isBuffer(body) ? new Uint8Array(body) : body ? JSON.stringify(body) : undefined });
  const get = (path: string, a: Acc | null, extra: Record<string, string> = {}) => fetch(`${baseUrl}${path}`, { headers: { ...(a ? { Cookie: a.cookie } : {}), ...extra } });

  try {
    const A = await make('a.owner');
    const B = await make('b.viewer');
    const C = await make('c.blocked');
    const avatar = (await (await write('PUT', '/api/photos/avatar', A, WEBP)).json()) as any;
    const gallery = (await (await write('POST', '/api/photos/gallery', A, JPEG, 'image/jpeg')).json()) as any;
    const avatarUrl = avatar.url as string;
    const galleryUrl = `/api/photos/${gallery.photo.id}`;
    const etag = `"${avatar.id}"`;

    // 200: người khác xem ảnh đại diện – đúng bytes, ETag và Cache-Control giữ nguyên; MỘT truy vấn.
    queries = [];
    const ok = await get(avatarUrl, B);
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get('etag'), etag);
    assert.equal(ok.headers.get('cache-control'), 'private, no-cache');
    assert.equal(ok.headers.get('content-type'), 'image/webp');
    assert.equal(ok.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(Buffer.from(await ok.arrayBuffer()).equals(WEBP));
    assert.equal(queries.length, 1, `200 phải đúng 1 truy vấn, thực tế: ${queries.length}`);

    // 304: If-None-Match khớp ⇒ 1 truy vấn và KHÔNG đọc dữ liệu ảnh (không có cột data trong kết quả).
    queries = [];
    const nm = await get(avatarUrl, B, { 'If-None-Match': etag });
    assert.equal(nm.status, 304);
    assert.equal(nm.headers.get('etag'), etag);
    assert.equal(nm.headers.get('cache-control'), 'private, no-cache');
    assert.equal((await nm.arrayBuffer()).byteLength, 0);
    assert.equal(queries.length, 1);
    // ETag không khớp ⇒ vẫn 200 đầy đủ.
    assert.equal((await get(avatarUrl, B, { 'If-None-Match': '"khac"' })).status, 200);

    // 304 vẫn kiểm tra quyền: người bị chặn gửi đúng ETag ⇒ 404, không phải 304.
    assert.equal((await write('PUT', `/api/blocks/${C.id}`, A)).status, 200);
    assert.equal((await get(avatarUrl, C)).status, 404);
    assert.equal((await get(avatarUrl, C, { 'If-None-Match': etag })).status, 404);
    // Chủ ảnh luôn xem được ảnh của mình dù đã chặn người khác.
    assert.equal((await get(avatarUrl, A)).status, 200);
    assert.equal((await write('DELETE', `/api/blocks/${C.id}`, A)).status, 200);
    assert.equal((await get(avatarUrl, C)).status, 200);

    // 401: không cookie, cookie sai, phiên hết hạn.
    assert.equal((await get(avatarUrl, null)).status, 401);
    assert.equal((await get(avatarUrl, null, { Cookie: `${SESSION_COOKIE_NAME}=khong-ton-tai` })).status, 401);
    assert.equal((await get(avatarUrl, null, { Cookie: `${SESSION_COOKIE_NAME}=khong-ton-tai`, 'If-None-Match': etag })).status, 401);
    await db.query('UPDATE sessions SET expires_at = $1 WHERE user_id = $2', [Date.now() - 1000, B.id]);
    assert.equal((await get(avatarUrl, B)).status, 401, 'phiên hết hạn');
    assert.equal((await get(avatarUrl, B, { 'If-None-Match': etag })).status, 401);

    // 404: ảnh không tồn tại (kể cả khi gửi ETag); thư viện riêng tư ⇒ 404 cho người khác, chủ vẫn xem được.
    assert.equal((await get('/api/photos/ph-khong-ton-tai', C)).status, 404);
    assert.equal((await get('/api/photos/ph-khong-ton-tai', C, { 'If-None-Match': '"ph-khong-ton-tai"' })).status, 404);
    assert.equal((await get(galleryUrl, C)).status, 200, 'thư viện công khai mặc định');
    assert.equal((await write('PUT', '/api/photos/settings', A, { showGalleryPublic: false })).status, 200);
    assert.equal((await get(galleryUrl, C)).status, 404);
    assert.equal((await get(galleryUrl, C, { 'If-None-Match': `"${gallery.photo.id}"` })).status, 404);
    assert.equal((await get(galleryUrl, A)).status, 200);

    // Ảnh bị xóa ⇒ 404 ngay cả với ETag cũ.
    assert.equal((await write('DELETE', `/api/photos/gallery/${gallery.photo.id}`, A)).status, 200);
    assert.equal((await get(galleryUrl, A, { 'If-None-Match': `"${gallery.photo.id}"` })).status, 404);
  } finally {
    (pg.Pool.prototype as unknown as { query: unknown }).query = orig;
    await new Promise((r) => server.close(r));
    await testDb.release();
  }
});
