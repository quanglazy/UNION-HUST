/**
 * B3.2 – Kiểm thử API Bảng tin, thông báo Bảng tin, ảnh (bytea) và Ẩn gợi ý trên PostgreSQL
 * (database kiểm thử dùng riêng) giữa các tài khoản thật, mỗi tài khoản một phiên độc lập.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApp, SESSION_COOKIE_NAME } from './createApp.ts';
import { createAccountStore, getStorePool } from './db.ts';
import { runMigrations, silentLogger } from './database/migrator.ts';
import { openDisposableTestDatabase } from './database/testing/testDatabase.ts';
import { HUST_COHORTS, HUST_SCHOOLS } from './lib/profileRules.ts';
import { sniffImageMime } from './media/mediaStore.ts';

const PASSWORD = 'UnionPass2026';
const [SCHOOL_1] = [...HUST_SCHOOLS];
const COHORT = [...HUST_COHORTS][0];
const PRESET = '/src/assets/images/avatar_minh_anh_1794933122152.jpg';
// 1x1 PNG / JPEG / WebP tối thiểu (chỉ cần đúng chữ ký tệp).
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('fake-png-body-1')]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('fake-jpeg-body-2')]);
const JPEG2 = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1]), Buffer.from('fake-jpeg-body-3')]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([1, 2, 3, 4]), Buffer.from('WEBPVP8 body')]);

interface Account {
  email: string;
  id: string;
  cookie: string;
}

function cookieOf(res: Response): string {
  const all = res.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`) && !c.startsWith(`${SESSION_COOKIE_NAME}=;`));
  assert.ok(all, 'phải có cookie phiên');
  return all.split(';')[0];
}

test('sniffImageMime nhận đúng chữ ký tệp, từ chối phần còn lại', () => {
  assert.equal(sniffImageMime(PNG), 'image/png');
  assert.equal(sniffImageMime(JPEG), 'image/jpeg');
  assert.equal(sniffImageMime(WEBP), 'image/webp');
  assert.equal(sniffImageMime(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null);
  assert.equal(sniffImageMime(Buffer.from('GIF89a....')), null);
  assert.equal(sniffImageMime(Buffer.alloc(0)), null);
});

test('B3.2 – Bảng tin, thông báo, ảnh và Ẩn gợi ý giữa các tài khoản thật', async () => {
  const testDb = await openDisposableTestDatabase();
  await testDb.reset();
  await runMigrations(testDb.client, { direction: 'up', logger: silentLogger });
  const store = createAccountStore({ databaseUrl: testDb.target.connectionString });
  const { app } = await createApp({ store });
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const pool = getStorePool(store)!;

  async function call(
    method: string,
    path: string,
    opts: { as?: Account | null; body?: unknown; header?: string | null; csrf?: boolean; raw?: Buffer; contentType?: string; extra?: Record<string, string> } = {}
  ) {
    const headers: Record<string, string> = { ...(opts.extra ?? {}) };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (opts.raw) headers['Content-Type'] = opts.contentType ?? 'image/jpeg';
    if (method !== 'GET' && opts.csrf !== false) headers['X-Requested-With'] = 'XMLHttpRequest';
    if (opts.as) {
      headers.Cookie = opts.as.cookie;
      const h = opts.header === undefined ? opts.as.id : opts.header;
      if (h !== null) headers['X-Union-Account-Id'] = h;
    }
    const body = opts.raw ? new Uint8Array(opts.raw) : opts.body !== undefined ? JSON.stringify(opts.body) : undefined;
    const res = await fetch(`${baseUrl}${path}`, { method, headers, body, redirect: 'manual' });
    const isJson = (res.headers.get('content-type') ?? '').includes('application/json');
    const data = isJson ? ((await res.json().catch(() => null)) as any) : null;
    return { res, status: res.status, data };
  }

  async function makeUser(local: string, name: string, extra: { discover?: boolean } = {}): Promise<Account> {
    const email = `${local}@sis.hust.edu.vn`;
    const reg = await call('POST', '/api/auth/register', { body: { email, password: PASSWORD, confirmPassword: PASSWORD } });
    assert.equal(reg.status, 201, JSON.stringify(reg.data));
    const account: Account = { email, id: reg.data.user.id, cookie: cookieOf(reg.res) };
    const done = await call('POST', '/api/profile/complete', {
      as: account,
      body: { fullName: name, cohort: COHORT, faculty: SCHOOL_1, courses: ['ITSS2'], interests: ['Âm nhạc', 'Cầu lông', 'Lập trình'], bio: 'Xin chào, mình là sinh viên HUST.', purposes: ['Tìm bạn trò chuyện'], avatar: PRESET },
    });
    assert.equal(done.status, 200, JSON.stringify(done.data));
    if (extra.discover === false) await pool.query('UPDATE users SET show_in_discover = FALSE WHERE id = $1', [account.id]);
    return account;
  }

  const feed = async (u: Account) => (await call('GET', '/api/feed/sync', { as: u })).data;
  const notifs = async (u: Account) => (await call('GET', '/api/social/sync', { as: u })).data.notifications as any[];
  const bytes = async (u: Account, url: string) => {
    const res = await fetch(`${baseUrl}${url}`, { headers: { Cookie: u.cookie }, redirect: 'manual' });
    return { status: res.status, type: res.headers.get('content-type'), body: Buffer.from(await res.arrayBuffer()), res };
  };

  try {
    const A = await makeUser('an.20240001', 'An Nguyễn');
    const B = await makeUser('binh.20240002', 'Bình Trần');
    const C = await makeUser('chi.20240003', 'Chi Lê', { discover: false });

    // ===== Quyền truy cập =====
    assert.equal((await call('GET', '/api/feed/sync')).status, 401);
    assert.equal((await call('POST', '/api/feed/posts', { body: { content: 'Tìm bạn học nhóm ITSS2 nhé', tag: 'Học nhóm' } })).status, 401);
    const noHeader = await call('POST', '/api/feed/posts', { as: A, header: null, body: { content: 'Tìm bạn học nhóm ITSS2 nhé', tag: 'Học nhóm' } });
    assert.equal(noHeader.status, 400);
    const mismatch = await call('POST', '/api/feed/posts', { as: A, header: B.id, body: { content: 'Tìm bạn học nhóm ITSS2 nhé', tag: 'Học nhóm' } });
    assert.equal(mismatch.status, 409);
    assert.equal(mismatch.data.code, 'ACCOUNT_MISMATCH');
    assert.equal((await call('POST', '/api/feed/posts', { as: A, csrf: false, body: { content: 'Tìm bạn học nhóm ITSS2 nhé', tag: 'Học nhóm' } })).status, 403);
    assert.deepEqual((await feed(A)).posts, [], 'tài khoản thật bắt đầu với Bảng tin trống (không dữ liệu mẫu)');

    // ===== Đăng bài =====
    assert.equal((await call('POST', '/api/feed/posts', { as: A, body: { content: 'ngắn', tag: 'Học nhóm' } })).status, 400);
    assert.equal((await call('POST', '/api/feed/posts', { as: A, body: { content: 'x'.repeat(501), tag: 'Học nhóm' } })).status, 400);
    assert.equal((await call('POST', '/api/feed/posts', { as: A, body: { content: 'Nội dung hợp lệ nhưng thiếu thẻ', tag: '' } })).status, 400);
    // authorId do client gửi bị bỏ qua: tác giả luôn là phiên.
    const created = await call('POST', '/api/feed/posts', { as: A, body: { content: 'Tìm bạn học nhóm ITSS2 chiều thứ Năm', tag: 'Học nhóm', authorId: B.id } });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const post = created.data.post;
    assert.equal(post.authorId, A.id);
    assert.equal(post.authorName, 'An Nguyễn');
    assert.equal(post.interestCount, 0);
    assert.deepEqual(post.comments, []);
    assert.equal((await call('POST', '/api/feed/posts', { as: A, body: { content: '  tìm bạn học nhóm itss2   chiều thứ năm ', tag: 'học nhóm' } })).status, 409, 'đăng trùng trong 60 giây');
    assert.equal((await feed(B)).posts[0].id, post.id, 'người khác thấy bài sau khi đồng bộ');

    // ===== Sửa / xóa: chỉ tác giả =====
    const denyEdit = await call('PATCH', `/api/feed/posts/${post.id}`, { as: B, body: { content: 'Chiếm quyền sửa bài người khác', tag: 'Học nhóm' } });
    assert.equal(denyEdit.status, 403);
    assert.equal((await call('DELETE', `/api/feed/posts/${post.id}`, { as: B })).status, 403);
    assert.equal((await call('PATCH', '/api/feed/posts/khong-ton-tai', { as: A, body: { content: 'Nội dung hợp lệ dài đủ', tag: 'Học nhóm' } })).status, 404);
    const edited = await call('PATCH', `/api/feed/posts/${post.id}`, { as: A, body: { content: 'Tìm bạn học nhóm ITSS2 – đã sửa giờ', tag: 'Tìm bạn cùng môn' } });
    assert.equal(edited.status, 200);
    assert.equal(edited.data.post.isEdited, true);
    assert.equal(edited.data.post.tag, 'Tìm bạn cùng môn');
    assert.ok(edited.data.post.updatedAt >= edited.data.post.createdAt);
    assert.equal((await call('PATCH', `/api/feed/posts/${post.id}`, { as: A, body: { content: 'ngắn', tag: 'Học nhóm' } })).status, 400);

    // ===== Quan tâm + thông báo =====
    const interest = await call('PUT', `/api/feed/posts/${post.id}/interest`, { as: B });
    assert.equal(interest.status, 200);
    assert.equal(interest.data.isNowInterested, true);
    assert.equal(interest.data.post.interestedByMe, true);
    assert.equal(interest.data.post.interestCount, 1);
    const aPost = (await feed(A)).posts[0];
    assert.equal(aPost.interestCount, 1, 'tác giả thấy số quan tâm');
    assert.equal(aPost.interestedByMe, false);
    assert.deepEqual(aPost.interestedByUserIds, [], 'không lộ danh sách người quan tâm');
    const interestNotif = (await notifs(A)).find((n) => n.type === 'feed_interest');
    assert.ok(interestNotif, 'tác giả nhận thông báo quan tâm');
    assert.equal(interestNotif.target.kind, 'feed_post');
    assert.equal(interestNotif.target.targetId, post.id);
    assert.equal(interestNotif.read, false);
    assert.equal((await call('GET', '/api/social/sync', { as: A })).data.unreadCount, 1, 'huy hiệu cập nhật');
    // Tắt rồi bật lại: không tạo thông báo thứ hai (dedupe) và tự quan tâm bài mình không gửi thông báo.
    assert.equal((await call('PUT', `/api/feed/posts/${post.id}/interest`, { as: B })).data.isNowInterested, false);
    assert.equal((await call('PUT', `/api/feed/posts/${post.id}/interest`, { as: B })).data.isNowInterested, true);
    assert.equal((await notifs(A)).filter((n) => n.type === 'feed_interest').length, 1);
    await call('PUT', `/api/feed/posts/${post.id}/interest`, { as: A });
    assert.equal((await notifs(A)).filter((n) => n.type === 'feed_interest').length, 1, 'tự quan tâm không báo');
    await call('PUT', `/api/feed/posts/${post.id}/interest`, { as: A });
    assert.equal((await call('PUT', '/api/feed/posts/khong-co/interest', { as: B })).status, 404);

    // ===== Bình luận + thông báo =====
    assert.equal((await call('POST', `/api/feed/posts/${post.id}/comments`, { as: B, body: { text: '   ' } })).status, 400);
    assert.equal((await call('POST', `/api/feed/posts/${post.id}/comments`, { as: B, body: { text: 'y'.repeat(281) } })).status, 400);
    assert.equal((await call('POST', '/api/feed/posts/khong-co/comments', { as: B, body: { text: 'Bình luận' } })).status, 404);
    const commented = await call('POST', `/api/feed/posts/${post.id}/comments`, { as: B, body: { text: 'Mình tham gia với!', authorId: A.id } });
    assert.equal(commented.status, 201);
    const comment = commented.data.post.comments[0];
    assert.equal(comment.authorId, B.id, 'người bình luận luôn là phiên');
    assert.equal(comment.text, 'Mình tham gia với!');
    const commentNotif = (await notifs(A)).find((n) => n.type === 'feed_comment');
    assert.ok(commentNotif);
    assert.equal(commentNotif.target.targetId, post.id);
    assert.equal(commentNotif.actorId, B.id);
    // Chỉ người bình luận được xóa bình luận.
    assert.equal((await call('DELETE', `/api/feed/posts/${post.id}/comments/${comment.id}`, { as: A })).status, 403);
    await call('POST', `/api/feed/posts/${post.id}/comments`, { as: A, body: { text: 'Chào bạn, hẹn 3 giờ nhé' } });
    assert.equal((await notifs(B)).filter((n) => n.type === 'feed_comment').length, 0, 'tác giả tự bình luận không tự báo; B không bị báo');

    // ===== Đánh dấu đã đọc + điều hướng (target) =====
    await call('POST', `/api/notifications/${commentNotif.id}/read`, { as: A, body: {} });
    assert.equal((await call('GET', '/api/social/sync', { as: A })).data.unreadCount, 1);

    // ===== Chặn: bài / bình luận / thông báo biến mất, không lộ việc bị chặn =====
    await call('PUT', `/api/blocks/${B.id}`, { as: A });
    assert.deepEqual((await feed(B)).posts, [], 'người bị chặn không thấy bài của người chặn');
    assert.equal((await call('PUT', `/api/feed/posts/${post.id}/interest`, { as: B })).status, 404, 'không quan tâm được bài của người đã chặn mình');
    assert.equal((await call('POST', `/api/feed/posts/${post.id}/comments`, { as: B, body: { text: 'Vẫn muốn bình luận' } })).status, 404);
    const aAfterBlock = (await feed(A)).posts[0];
    assert.equal(aAfterBlock.comments.filter((c: any) => c.authorId === B.id).length, 0, 'bình luận của người bị chặn bị ẩn');
    assert.equal(aAfterBlock.interestCount, 0, 'quan tâm của người bị chặn không được tính');
    assert.equal((await notifs(A)).filter((n) => n.actorId === B.id).length, 0, 'thông báo từ người bị chặn bị ẩn');
    await call('DELETE', `/api/blocks/${B.id}`, { as: A });
    assert.equal((await feed(B)).posts.length, 1, 'bỏ chặn ⇒ thấy lại');

    // ===== Xóa bình luận / xóa bài (và thông báo trỏ tới bài) =====
    assert.equal((await call('DELETE', `/api/feed/posts/${post.id}/comments/${comment.id}`, { as: B })).status, 200);
    assert.equal((await call('DELETE', `/api/feed/posts/${post.id}/comments/${comment.id}`, { as: B })).status, 404, 'xóa lần hai ⇒ 404');
    assert.equal((await notifs(A)).filter((n) => n.type === 'feed_comment').length, 0, 'xóa bình luận ⇒ xóa thông báo của nó');
    const second = await call('POST', '/api/feed/posts', { as: A, body: { content: 'Bài thứ hai để thử xóa nhé', tag: 'Thể thao' } });
    await call('PUT', `/api/feed/posts/${second.data.post.id}/interest`, { as: B });
    assert.ok((await notifs(A)).some((n) => n.target.targetId === second.data.post.id));
    assert.equal((await call('DELETE', `/api/feed/posts/${second.data.post.id}`, { as: A })).status, 200);
    assert.equal((await notifs(A)).filter((n) => n.target.targetId === second.data.post.id).length, 0, 'xóa bài ⇒ thông báo trỏ tới bài cũng bị xóa');
    assert.equal((await call('DELETE', `/api/feed/posts/${second.data.post.id}`, { as: A })).status, 404);
    assert.equal((await pool.query('SELECT COUNT(*) AS n FROM feed_interests WHERE post_id = $1', [second.data.post.id])).rows[0].n, '0', 'xóa bài ⇒ xóa tương tác (CASCADE)');

    // ===== Ẩn gợi ý: lưu database, giữ sau đăng nhập lại =====
    assert.deepEqual((await feed(A)).hiddenSuggestionIds, []);
    assert.equal((await call('PUT', `/api/hidden-suggestions/${A.id}`, { as: A })).status, 400, 'không tự ẩn mình');
    assert.equal((await call('PUT', '/api/hidden-suggestions/khong-co', { as: A })).status, 404);
    assert.equal((await call('PUT', `/api/hidden-suggestions/${B.id}`, { as: A, header: B.id })).status, 409);
    assert.equal((await call('PUT', `/api/hidden-suggestions/${B.id}`, { as: A })).status, 200);
    assert.equal((await call('PUT', `/api/hidden-suggestions/${B.id}`, { as: A })).status, 200, 'ẩn lại: idempotent');
    assert.deepEqual((await feed(A)).hiddenSuggestionIds, [B.id]);
    assert.deepEqual((await feed(B)).hiddenSuggestionIds, [], 'ẩn gợi ý là riêng từng người');
    const relog = await call('POST', '/api/auth/login', { body: { email: A.email, password: PASSWORD } });
    assert.equal(relog.status, 200);
    const A2: Account = { ...A, cookie: cookieOf(relog.res) };
    assert.deepEqual((await feed(A2)).hiddenSuggestionIds, [B.id], 'giữ sau đăng nhập lại');
    assert.equal((await feed(A2)).posts.length, 1, 'bài viết giữ sau đăng nhập lại');

    // ===== Ảnh: chỉ định dạng ảnh, chữ ký tệp, kích thước =====
    assert.equal((await call('PUT', '/api/photos/avatar', { as: A, raw: Buffer.from('<svg></svg>'), contentType: 'image/jpeg' })).status, 415, 'nội dung không phải ảnh dù khai báo jpeg');
    assert.equal((await call('PUT', '/api/photos/avatar', { as: A, raw: Buffer.alloc(0) })).status, 400);
    assert.equal((await call('PUT', '/api/photos/avatar', { as: A, body: { x: 1 } })).status, 400, 'không phải thân ảnh');
    assert.equal((await call('PUT', '/api/photos/avatar', { as: A, raw: Buffer.concat([JPEG, Buffer.alloc(401 * 1024)]) })).status, 413, 'ảnh đại diện quá lớn');
    assert.equal((await call('POST', '/api/photos/gallery', { as: A, raw: Buffer.concat([JPEG, Buffer.alloc(1100 * 1024)]) })).status, 413, 'vượt giới hạn thân yêu cầu');
    assert.equal((await call('POST', '/api/photos/gallery', { as: A, raw: Buffer.concat([JPEG, Buffer.alloc(901 * 1024)]) })).status, 413);
    assert.equal((await call('POST', '/api/photos/gallery', { as: A, raw: JPEG, header: B.id })).status, 409, 'lệch tài khoản');
    assert.equal((await call('POST', '/api/photos/gallery', { raw: JPEG })).status, 401);
    assert.equal((await call('POST', '/api/photos/gallery', { as: A, raw: JPEG, csrf: false })).status, 403);

    // ===== Ảnh đại diện =====
    const av = await call('PUT', '/api/photos/avatar', { as: A, raw: PNG, contentType: 'image/png', extra: { 'X-File-Name': encodeURIComponent('ảnh đại diện.png') } });
    assert.equal(av.status, 201, JSON.stringify(av.data));
    assert.match(av.data.url, /^\/api\/photos\/ph-/);
    // Đặt làm ảnh hồ sơ: chỉ ảnh đại diện CỦA CHÍNH MÌNH.
    const stolen = await call('PATCH', '/api/profile', { as: B, body: { avatar: av.data.url } });
    assert.equal(stolen.status, 400, 'không dùng ảnh đại diện của người khác');
    const setAvatar = await call('PATCH', '/api/profile', { as: A, body: { avatar: av.data.url } });
    assert.equal(setAvatar.status, 200, JSON.stringify(setAvatar.data));
    assert.equal(setAvatar.data.user.profile.avatar, av.data.url);
    assert.equal((await call('PATCH', '/api/profile', { as: A, body: { bio: 'Giới thiệu mới đủ dài rồi nhé' } })).data.user.profile.avatar, av.data.url, 'lưu hồ sơ không đổi ảnh vẫn giữ ảnh');
    const avBytes = await bytes(A, av.data.url);
    assert.equal(avBytes.status, 200);
    assert.equal(avBytes.type, 'image/png');
    assert.ok(avBytes.body.equals(PNG), 'nội dung ảnh nguyên vẹn');
    assert.equal(avBytes.res.headers.get('x-content-type-options'), 'nosniff');
    const etag = avBytes.res.headers.get('etag')!;
    const again = await fetch(`${baseUrl}${av.data.url}`, { headers: { Cookie: A.cookie, 'If-None-Match': etag } });
    assert.equal(again.status, 304, 'xác nhận lại bằng ETag');
    // Người khác (không bị chặn) xem được ảnh đại diện; không đăng nhập thì không.
    assert.equal((await bytes(B, av.data.url)).status, 200);
    assert.equal((await fetch(`${baseUrl}${av.data.url}`)).status, 401);
    // Hồ sơ công khai trả địa chỉ ảnh, không trả Base64.
    const profileOfA = (await call('GET', `/api/users/${A.id}`, { as: B })).data.profile;
    assert.equal(profileOfA.avatar, av.data.url);
    assert.ok(!JSON.stringify(profileOfA).includes('base64'));
    // Tải ảnh đại diện mới: ảnh cũ không còn được dùng bị dọn, ảnh đang dùng vẫn còn tới khi hồ sơ đổi.
    const av2 = await call('PUT', '/api/photos/avatar', { as: A, raw: JPEG });
    assert.equal(av2.status, 201);
    assert.equal((await pool.query("SELECT COUNT(*) AS n FROM user_photos WHERE user_id = $1 AND role = 'avatar'", [A.id])).rows[0].n, '2');
    assert.equal((await bytes(A, av.data.url)).status, 200, 'ảnh đang dùng vẫn còn trước khi lưu hồ sơ');

    // ===== Ảnh đại diện cũ dạng data URL: giữ nguyên dữ liệu, trả qua API ảnh =====
    const legacy = `data:image/png;base64,${PNG.toString('base64')}`;
    await pool.query('UPDATE users SET avatar = $2 WHERE id = $1', [B.id, legacy]);
    const profileOfB = (await call('GET', `/api/users/${B.id}`, { as: A })).data.profile;
    assert.equal(profileOfB.avatar, `/api/avatars/${B.id}`, 'không trả Base64 hàng loạt');
    const discoverJson = JSON.stringify((await call('GET', '/api/discover', { as: A })).data);
    assert.ok(!discoverJson.includes('base64'), 'Khám phá không chứa Base64');
    const legacyBytes = await bytes(A, `/api/avatars/${B.id}`);
    assert.equal(legacyBytes.status, 200);
    assert.equal(legacyBytes.type, 'image/png');
    assert.ok(legacyBytes.body.equals(PNG));
    assert.equal((await pool.query('SELECT avatar FROM users WHERE id = $1', [B.id])).rows[0].avatar, legacy, 'dữ liệu cũ không bị sửa');
    const feedAvatars = JSON.stringify(await feed(A));
    assert.ok(!feedAvatars.includes('base64'));
    await pool.query('UPDATE users SET avatar = $2 WHERE id = $1', [B.id, PRESET]);
    const presetRedirect = await fetch(`${baseUrl}/api/avatars/${B.id}`, { headers: { Cookie: A.cookie }, redirect: 'manual' });
    assert.equal(presetRedirect.status, 302);
    assert.equal(presetRedirect.headers.get('location'), PRESET);

    // ===== Thư viện ảnh =====
    assert.deepEqual((await call('GET', '/api/photos/mine', { as: A })).data.gallery, []);
    const g1 = await call('POST', '/api/photos/gallery', { as: A, raw: JPEG, extra: { 'X-File-Name': encodeURIComponent('a.jpg'), 'X-Client-Key': 'real:A::gal::1' } });
    assert.equal(g1.status, 201, JSON.stringify(g1.data));
    const g1again = await call('POST', '/api/photos/gallery', { as: A, raw: JPEG2, extra: { 'X-Client-Key': 'real:A::gal::1' } });
    assert.equal(g1again.status, 200, 'cùng khóa client ⇒ không nhân đôi');
    assert.equal(g1again.data.created, false);
    assert.equal(g1again.data.photo.id, g1.data.photo.id);
    const g2 = await call('POST', '/api/photos/gallery', { as: A, raw: WEBP, contentType: 'image/webp' });
    const g3 = await call('POST', '/api/photos/gallery', { as: A, raw: PNG, contentType: 'image/png' });
    assert.deepEqual([g1.data.photo.order, g2.data.photo.order, g3.data.photo.order], [0, 1, 2]);
    // Hồ sơ của chính mình thấy đủ; người khác thấy theo cài đặt hiện công khai.
    const mine = (await call('GET', '/api/photos/mine', { as: A })).data;
    assert.equal(mine.gallery.length, 3);
    assert.equal(mine.showGalleryPublic, true);
    const galleryViewedByB = (await call('GET', `/api/users/${A.id}`, { as: B })).data.profile.galleryPhotos;
    assert.equal(galleryViewedByB.length, 3);
    assert.ok(!JSON.stringify(galleryViewedByB).includes('base64'));
    assert.ok((await bytes(B, galleryViewedByB[0].url)).body.equals(JPEG), 'người khác xem được ảnh từ trình duyệt khác');
    assert.ok((await call('GET', '/api/discover', { as: B })).data.profiles.find((p: any) => p.id === A.id).galleryPhotos.length === 3);

    // Đổi thứ tự (phải đủ và đúng ảnh của mình).
    assert.equal((await call('PUT', '/api/photos/gallery/order', { as: A, body: { ids: [g1.data.photo.id] } })).status, 400);
    assert.equal((await call('PUT', '/api/photos/gallery/order', { as: B, body: { ids: [g1.data.photo.id, g2.data.photo.id, g3.data.photo.id] } })).status, 400);
    const reordered = await call('PUT', '/api/photos/gallery/order', { as: A, body: { ids: [g3.data.photo.id, g1.data.photo.id, g2.data.photo.id] } });
    assert.equal(reordered.status, 200);
    assert.deepEqual(reordered.data.gallery.map((p: any) => p.id), [g3.data.photo.id, g1.data.photo.id, g2.data.photo.id]);

    // Quyền riêng tư: tắt hiện công khai ⇒ người khác 404 (cả URL cũ), chủ vẫn xem được.
    assert.equal((await call('PUT', '/api/photos/settings', { as: A, body: { showGalleryPublic: 'yes' } })).status, 400);
    assert.equal((await call('PUT', '/api/photos/settings', { as: A, body: { showGalleryPublic: false } })).data.showGalleryPublic, false);
    assert.equal((await bytes(B, galleryViewedByB[0].url)).status, 404, 'tắt công khai ⇒ người khác không xem được');
    assert.equal((await call('GET', `/api/users/${A.id}`, { as: B })).data.profile.galleryPhotos, undefined);
    assert.equal((await bytes(A, galleryViewedByB[0].url)).status, 200, 'chủ ảnh vẫn xem được');
    await call('PUT', '/api/photos/settings', { as: A, body: { showGalleryPublic: true } });
    assert.equal((await bytes(B, galleryViewedByB[0].url)).status, 200);

    // Hồ sơ ẩn khỏi Khám phá ⇒ người lạ không xem được thư viện; ảnh đại diện vẫn hiển thị trong Bảng tin.
    const cg = await call('POST', '/api/photos/gallery', { as: C, raw: JPEG });
    assert.equal((await bytes(A, `/api/photos/${cg.data.photo.id}`)).status, 404, 'hồ sơ ẩn Khám phá, không là bạn');
    const cAvatar = await call('PUT', '/api/photos/avatar', { as: C, raw: JPEG2 });
    assert.equal((await bytes(A, cAvatar.data.url)).status, 200, 'ảnh đại diện không phụ thuộc Khám phá');

    // Chặn: ảnh của nhau (cả hai chiều) trả 404.
    await call('PUT', `/api/blocks/${A.id}`, { as: B });
    assert.equal((await bytes(B, galleryViewedByB[0].url)).status, 404, 'người bị chặn ⇒ 404');
    assert.equal((await bytes(A, `/api/avatars/${B.id}`)).status, 404, 'người chặn mình ⇒ 404 chung');
    assert.equal((await bytes(B, av.data.url)).status, 404);
    await call('DELETE', `/api/blocks/${A.id}`, { as: B });
    assert.equal((await bytes(B, av.data.url)).status, 200);

    // Chủ sở hữu: người khác không xóa được ảnh của mình; thư viện tối đa 8.
    assert.equal((await call('DELETE', `/api/photos/gallery/${g1.data.photo.id}`, { as: B })).status, 404);
    for (let i = 0; i < 5; i += 1) {
      assert.equal((await call('POST', '/api/photos/gallery', { as: A, raw: Buffer.concat([JPEG, Buffer.from(String(i))]) })).status, 201);
    }
    const full = await call('POST', '/api/photos/gallery', { as: A, raw: JPEG });
    assert.equal(full.status, 400);
    assert.equal(full.data.code, 'GALLERY_FULL');
    const del = await call('DELETE', `/api/photos/gallery/${g3.data.photo.id}`, { as: A });
    assert.equal(del.status, 200);
    assert.deepEqual(del.data.gallery.map((p: any) => p.order), [0, 1, 2, 3, 4, 5, 6], 'đánh số lại liên tục');
    assert.equal((await bytes(A, g3.data.photo.url)).status, 404, 'ảnh đã xóa');

    // ===== B4: ảnh đã xóa không bị khôi phục từ IndexedDB cũ (cùng khóa client) =====
    assert.equal((await call('DELETE', `/api/photos/gallery/${g1.data.photo.id}`, { as: A })).status, 200);
    const resurrect = await call('POST', '/api/photos/gallery', { as: A, raw: JPEG, extra: { 'X-Client-Key': 'real:A::gal::1' } });
    assert.equal(resurrect.status, 200);
    assert.equal(resurrect.data.created, false);
    assert.equal(resurrect.data.photo, null);
    assert.ok(!(await call('GET', '/api/photos/mine', { as: A })).data.gallery.some((p: any) => p.clientKey === 'real:A::gal::1'), 'ảnh đã xóa không quay lại');
    const other = await call('POST', '/api/photos/gallery', { as: B, raw: JPEG, extra: { 'X-Client-Key': 'real:A::gal::1' } });
    assert.equal(other.status, 201, 'dấu vết xóa chỉ áp dụng cho đúng chủ ảnh');

    // ===== Xóa tài khoản dữ liệu (CASCADE) không để lại ảnh mồ côi =====
    await pool.query('DELETE FROM users WHERE id = $1', [C.id]);
    assert.equal((await pool.query('SELECT COUNT(*) AS n FROM user_photos WHERE user_id = $1', [C.id])).rows[0].n, '0');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await store.close();
    await testDb.release();
  }
});
