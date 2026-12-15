/**
 * B2 – Kiểm thử API xã hội trên PostgreSQL (database kiểm thử dùng riêng, xóa sạch và migrate trước khi chạy):
 * Khám phá, hồ sơ công khai, kết bạn, chặn, thông báo, presence, quyền riêng tư và header định danh.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApp, SESSION_COOKIE_NAME } from './createApp.ts';
import { createAccountStore, getStorePool } from './db.ts';
import { runMigrations, silentLogger } from './database/migrator.ts';
import { openDisposableTestDatabase } from './database/testing/testDatabase.ts';
import { HUST_COHORTS, HUST_SCHOOLS } from './lib/profileRules.ts';
import { PRESENCE_STALE_MS, SocialStore } from './social/socialStore.ts';

const PASSWORD = 'UnionPass2026';
const [SCHOOL_1, SCHOOL_2] = [...HUST_SCHOOLS];
const COHORT = [...HUST_COHORTS][0];
const AVATAR = '/src/assets/images/avatar_minh_anh_1794933122152.jpg';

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

test('B2 – hồ sơ, Khám phá, kết bạn, chặn, thông báo, presence (hai tài khoản thật, hai phiên độc lập)', async () => {
  const testDb = await openDisposableTestDatabase();
  await testDb.reset();
  await runMigrations(testDb.client, { direction: 'up', logger: silentLogger });
  const store = createAccountStore({ databaseUrl: testDb.target.connectionString });
  const { app } = await createApp({ store });
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  async function call(
    method: string,
    path: string,
    opts: { as?: Account | null; body?: unknown; header?: string | null; csrf?: boolean } = {}
  ) {
    const headers: Record<string, string> = {};
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (method !== 'GET' && opts.csrf !== false) headers['X-Requested-With'] = 'XMLHttpRequest';
    if (opts.as) {
      headers.Cookie = opts.as.cookie;
      const h = opts.header === undefined ? opts.as.id : opts.header;
      if (h !== null) headers['X-Union-Account-Id'] = h;
    }
    const res = await fetch(`${baseUrl}${path}`, { method, headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined });
    const data = (await res.json().catch(() => null)) as any;
    return { res, status: res.status, data };
  }

  async function makeUser(local: string, profile: { faculty: string; interests: string[]; name: string; bio?: string } | null): Promise<Account> {
    const email = `${local}@sis.hust.edu.vn`;
    const reg = await call('POST', '/api/auth/register', { body: { email, password: PASSWORD, confirmPassword: PASSWORD } });
    assert.equal(reg.status, 201, JSON.stringify(reg.data));
    const account: Account = { email, id: reg.data.user.id, cookie: cookieOf(reg.res) };
    if (profile) {
      const done = await call('POST', '/api/profile/complete', {
        as: account,
        body: {
          fullName: profile.name, cohort: COHORT, faculty: profile.faculty, courses: ['ITSS2'], interests: profile.interests,
          bio: profile.bio ?? 'Xin chào, mình là sinh viên HUST.', purposes: ['Tìm bạn trò chuyện'], avatar: AVATAR,
        },
      });
      assert.equal(done.status, 200, JSON.stringify(done.data));
    }
    return account;
  }

  try {
    const A = await makeUser('an.20240001', { name: 'An Nguyễn', faculty: SCHOOL_1, interests: ['Âm nhạc', 'Cầu lông', 'Lập trình'] });
    const B = await makeUser('binh.20240002', { name: 'Bình Trần', faculty: SCHOOL_1, interests: ['Âm nhạc', 'Xem phim', 'Lập trình'] });
    const C = await makeUser('chi.20240003', { name: 'Chi Lê', faculty: SCHOOL_2, interests: ['Đọc sách', 'Nhiếp ảnh', 'Du lịch'] });
    const D = await makeUser('dung.20240004', null); // chưa hoàn thiện hồ sơ

    // ---------- Xác thực & header định danh ----------
    assert.equal((await call('GET', '/api/discover')).status, 401);
    assert.equal((await call('GET', '/api/social/sync')).status, 401);
    assert.equal((await call('POST', '/api/friends/requests', { body: { receiverId: B.id }, csrf: false })).status, 403, 'thiếu header CSRF: bị từ chối');
    assert.equal((await call('POST', '/api/friends/requests', { body: { receiverId: B.id } })).status, 401, 'không có phiên ⇒ 401');
    const noHeader = await call('POST', '/api/friends/requests', { as: A, header: null, body: { receiverId: B.id } });
    assert.equal(noHeader.status, 400);
    assert.equal(noHeader.data.code, 'ACCOUNT_HEADER_REQUIRED');
    const wrongHeader = await call('POST', '/api/friends/requests', { as: A, header: B.id, body: { receiverId: B.id } });
    assert.equal(wrongHeader.status, 409);
    assert.equal(wrongHeader.data.code, 'ACCOUNT_MISMATCH');
    // Header đúng nhưng KHÔNG có phiên ⇒ vẫn 401 (header không thay xác thực).
    const headerOnly = await call('POST', '/api/friends/requests', { body: { receiverId: B.id } });
    assert.equal(headerOnly.status, 401);
    const spoof = await fetch(`${baseUrl}/api/friends/requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest', 'X-Union-Account-Id': A.id },
      body: JSON.stringify({ receiverId: B.id }),
    });
    assert.equal(spoof.status, 401);
    // Không có yêu cầu nào ở trên được ghi vào database.
    assert.equal((await call('GET', '/api/social/sync', { as: B })).data.requests.length, 0);

    // ---------- Khám phá ----------
    let disc = await call('GET', '/api/discover', { as: A });
    assert.equal(disc.status, 200);
    assert.deepEqual(disc.data.profiles.map((p: any) => p.id).sort(), [B.id, C.id].sort(), 'loại bản thân và người chưa hoàn thiện hồ sơ');
    assert.equal(disc.data.total, 2);
    const profB = disc.data.profiles.find((p: any) => p.id === B.id);
    assert.equal(profB.name, 'Bình Trần');
    assert.equal(profB.email, undefined, 'email mặc định không công khai');
    assert.match(profB.matchReason, /Chung 2 sở thích/);
    assert.equal(JSON.stringify(disc.data).includes('password'), false);

    disc = await call('GET', `/api/discover?faculty=${encodeURIComponent(SCHOOL_2)}`, { as: A });
    assert.deepEqual(disc.data.profiles.map((p: any) => p.id), [C.id]);
    assert.equal(disc.data.total, 2, 'total là số chưa lọc');
    disc = await call('GET', `/api/discover?interest=${encodeURIComponent('Âm nhạc')}`, { as: A });
    assert.deepEqual(disc.data.profiles.map((p: any) => p.id), [B.id]);
    disc = await call('GET', `/api/discover?faculty=${encodeURIComponent(SCHOOL_1)}&interest=${encodeURIComponent('Đọc sách')}`, { as: A });
    assert.equal(disc.data.profiles.length, 0);
    disc = await call('GET', `/api/discover?faculty=${encodeURIComponent('Tất cả')}&interest=${encodeURIComponent('Tất cả')}`, { as: A });
    assert.equal(disc.data.profiles.length, 2, '"Tất cả" = không lọc');
    assert.equal((await call('GET', '/api/discover?limit=1', { as: A })).data.profiles.length, 1);

    // Ẩn khỏi Khám phá (quyền riêng tư) ⇒ không xuất hiện; hồ sơ vẫn không xem được bởi người lạ.
    await call('PATCH', '/api/account/privacy', { as: C, body: { showInDiscover: false } });
    disc = await call('GET', '/api/discover', { as: A });
    assert.deepEqual(disc.data.profiles.map((p: any) => p.id), [B.id]);
    assert.equal((await call('GET', `/api/users/${C.id}`, { as: A })).status, 404);
    await call('PATCH', '/api/account/privacy', { as: C, body: { showInDiscover: true, showEmailOnProfile: true } });
    const viewC = await call('GET', `/api/users/${C.id}`, { as: A });
    assert.equal(viewC.status, 200);
    assert.equal(viewC.data.profile.email, C.email, 'bật showEmailOnProfile ⇒ có email');
    await call('PATCH', '/api/account/privacy', { as: C, body: { showEmailOnProfile: false } });

    // ---------- Xem hồ sơ ----------
    assert.equal((await call('GET', `/api/users/${D.id}`, { as: A })).status, 404, 'hồ sơ chưa hoàn thiện');
    assert.equal((await call('GET', '/api/users/khong-ton-tai', { as: A })).status, 404);
    const self = await call('GET', `/api/users/${A.id}`, { as: A });
    assert.equal(self.status, 200);
    const lookup = await call('POST', '/api/users/lookup', { as: A, body: { ids: [B.id, C.id, D.id, 'x'] } });
    assert.deepEqual(lookup.data.profiles.map((p: any) => p.id).sort(), [B.id, C.id].sort());

    // ---------- Kết bạn: gửi ----------
    assert.equal((await call('POST', '/api/friends/requests', { as: A, body: { receiverId: A.id } })).status, 400, 'tự gửi cho mình');
    assert.equal((await call('POST', '/api/friends/requests', { as: A, body: { receiverId: D.id } })).status, 404);
    assert.equal((await call('POST', '/api/friends/requests', { as: A, body: { receiverId: 'nobody' } })).status, 404);
    const sent = await call('POST', '/api/friends/requests', { as: A, body: { receiverId: B.id } });
    assert.equal(sent.status, 201);
    assert.equal(sent.data.request.status, 'pending');
    assert.equal(sent.data.request.senderId, A.id);
    const reqId = sent.data.request.id as string;
    assert.equal((await call('POST', '/api/friends/requests', { as: A, body: { receiverId: B.id } })).data.code, 'REQUEST_ALREADY_SENT');
    assert.equal((await call('POST', '/api/friends/requests', { as: B, body: { receiverId: A.id } })).data.code, 'REQUEST_RECEIVED');

    // B nhận thông báo + số chưa đọc; A không có
    let syncB = (await call('GET', '/api/social/sync', { as: B })).data;
    assert.equal(syncB.unreadCount, 1);
    assert.equal(syncB.notifications.length, 1);
    const nt = syncB.notifications[0];
    assert.equal(nt.type, 'friend_request_received');
    assert.equal(nt.read, false);
    assert.equal(nt.actorId, A.id);
    assert.deepEqual(nt.target, { kind: 'friend_requests', targetId: reqId, partnerId: A.id });
    assert.equal(syncB.requests[0].id, reqId);
    assert.equal((await call('GET', '/api/social/sync', { as: A })).data.unreadCount, 0);
    assert.ok(syncB.profileIds.includes(A.id));

    // Người thứ ba không thao tác được lời mời của người khác
    for (const act of ['accept', 'decline', 'cancel']) {
      const r = await call('POST', `/api/friends/requests/${reqId}/${act}`, { as: C });
      assert.equal(r.status, 404, `${act} bởi người ngoài cuộc`);
    }
    assert.equal((await call('POST', `/api/friends/requests/${reqId}/accept`, { as: A })).data.code, 'NOT_RECEIVER');
    assert.equal((await call('POST', `/api/friends/requests/${reqId}/cancel`, { as: B })).data.code, 'NOT_SENDER');
    assert.equal((await call('POST', `/api/friends/requests/${reqId}/accept`, { as: B, header: null })).status, 400);

    // ---------- Hủy rồi gửi lại, từ chối rồi gửi lại ----------
    const cancel = await call('POST', `/api/friends/requests/${reqId}/cancel`, { as: A });
    assert.equal(cancel.status, 200);
    assert.equal(cancel.data.snapshot.requests.find((r: any) => r.id === reqId).status, 'cancelled');
    assert.equal((await call('POST', `/api/friends/requests/${reqId}/cancel`, { as: A })).data.code, 'NOT_PENDING');
    const sent2 = await call('POST', '/api/friends/requests', { as: A, body: { receiverId: B.id } });
    assert.equal(sent2.status, 201);
    const decl = await call('POST', `/api/friends/requests/${sent2.data.request.id}/decline`, { as: B });
    assert.equal(decl.status, 200);
    let syncA = (await call('GET', '/api/social/sync', { as: A })).data;
    assert.equal(syncA.requests.find((r: any) => r.id === sent2.data.request.id).status, 'declined');
    assert.equal(syncA.friendNotices.length, 1, 'người gửi nhận thông điệp trung tính ở màn Lời mời');
    assert.equal(syncA.friendNotices[0].tone, 'neutral');
    assert.equal(syncA.notifications.length, 0, 'thông điệp từ chối không vào chuông thông báo');
    assert.deepEqual(syncA.friendPairs, []);

    // ---------- Chấp nhận ----------
    const sent3 = await call('POST', '/api/friends/requests', { as: A, body: { receiverId: B.id } });
    assert.equal(sent3.status, 201);
    const acc = await call('POST', `/api/friends/requests/${sent3.data.request.id}/accept`, { as: B });
    assert.equal(acc.status, 200);
    const pair = [A.id, B.id].sort().join('::');
    assert.deepEqual(acc.data.snapshot.friendPairs, [pair]);
    syncA = (await call('GET', '/api/social/sync', { as: A })).data;
    assert.deepEqual(syncA.friendPairs, [pair]);
    assert.ok(syncA.notifications.some((n: any) => n.type === 'friend_request_accepted' && n.target.kind === 'messages' && n.target.partnerId === B.id));
    assert.ok(syncA.unreadCount >= 1);
    assert.equal((await call('POST', '/api/friends/requests', { as: A, body: { receiverId: B.id } })).data.code, 'ALREADY_FRIENDS');
    assert.equal((await call('POST', `/api/friends/requests/${sent3.data.request.id}/accept`, { as: B })).data.code, 'NOT_PENDING', 'chấp nhận hai lần');

    // ---------- Thông báo: đọc ----------
    const accNotif = syncA.notifications.find((n: any) => n.type === 'friend_request_accepted');
    const before = syncA.unreadCount;
    const one = await call('POST', `/api/notifications/${accNotif.id}/read`, { as: A });
    assert.equal(one.status, 200);
    assert.equal(one.data.snapshot.unreadCount, before - 1);
    // người khác không đánh dấu đọc được thông báo của A
    const foreign = await call('POST', `/api/notifications/${syncA.notifications[0].id}/read`, { as: B });
    assert.equal(foreign.status, 200);
    const stillA = (await call('GET', '/api/social/sync', { as: A })).data;
    assert.equal(stillA.notifications.filter((n: any) => !n.read).length, before - 1, 'không đổi thông báo của người khác');
    const all = await call('POST', '/api/notifications/read-all', { as: A, body: { scope: 'bell' } });
    assert.equal(all.data.snapshot.unreadCount, 0);
    assert.equal(all.data.snapshot.friendNotices.some((n: any) => !n.read), true, 'scope bell không đụng thông điệp kết bạn');
    const all2 = await call('POST', '/api/notifications/read-all', { as: A, body: { scope: 'friend_notices' } });
    assert.equal(all2.data.snapshot.friendNotices.every((n: any) => n.read), true);

    // ---------- Hủy kết bạn ----------
    const unf = await call('DELETE', `/api/friends/${B.id}`, { as: A });
    assert.equal(unf.status, 200);
    assert.deepEqual(unf.data.snapshot.friendPairs, []);
    assert.equal((await call('DELETE', `/api/friends/${B.id}`, { as: A })).data.code, 'NOT_FRIENDS');
    assert.deepEqual((await call('GET', '/api/social/sync', { as: B })).data.friendPairs, []);

    // ---------- Chặn / bỏ chặn ----------
    const again = await call('POST', '/api/friends/requests', { as: A, body: { receiverId: B.id } });
    assert.equal(again.status, 201);
    const blk = await call('PUT', `/api/blocks/${B.id}`, { as: A });
    assert.equal(blk.status, 200);
    assert.deepEqual(blk.data.snapshot.blocks.map((b: any) => b.blockedId), [B.id]);
    assert.equal(blk.data.snapshot.requests.find((r: any) => r.id === again.data.request.id).status, 'cancelled', 'chặn hủy lời mời đang chờ');
    assert.equal((await call('PUT', `/api/blocks/${B.id}`, { as: A })).status, 200, 'chặn lặp lại không lỗi');
    assert.equal((await call('PUT', `/api/blocks/${A.id}`, { as: A })).status, 400);
    assert.equal((await call('PUT', '/api/blocks/nobody', { as: A })).status, 404);
    // A không thấy B trong Khám phá; B không thấy A; B không xem được hồ sơ A và không gửi được lời mời (không lộ việc bị chặn)
    assert.deepEqual((await call('GET', '/api/discover', { as: A })).data.profiles.map((p: any) => p.id), [C.id]);
    assert.deepEqual((await call('GET', '/api/discover', { as: B })).data.profiles.map((p: any) => p.id), [C.id]);
    assert.equal((await call('GET', `/api/users/${A.id}`, { as: B })).status, 404);
    assert.equal((await call('GET', `/api/users/${B.id}`, { as: A })).status, 404);
    const blockedSend = await call('POST', '/api/friends/requests', { as: B, body: { receiverId: A.id } });
    assert.equal(blockedSend.status, 404);
    assert.equal(blockedSend.data.code, 'NOT_FOUND');
    const mineSend = await call('POST', '/api/friends/requests', { as: A, body: { receiverId: B.id } });
    assert.equal(mineSend.status, 403);
    assert.equal(mineSend.data.code, 'BLOCKED_BY_ME');
    const syncBlocked = (await call('GET', '/api/social/sync', { as: B })).data;
    assert.deepEqual(syncBlocked.blocks, [], 'B không thấy mình bị chặn');
    assert.equal(syncBlocked.requests.length, 0, 'lịch sử với người đã chặn mình bị ẩn');
    assert.ok(!syncBlocked.profileIds.includes(A.id));
    assert.equal(syncBlocked.notifications.some((n: any) => n.actorId === A.id), false);
    assert.equal(syncBlocked.presence[A.id], undefined);
    assert.equal((await call('POST', '/api/users/lookup', { as: B, body: { ids: [A.id] } })).data.profiles.length, 0);
    const mineLookup = await call('POST', '/api/users/lookup', { as: A, body: { ids: [B.id] } });
    assert.deepEqual(mineLookup.data.profiles.map((p: any) => p.id), [B.id], 'người đã chặn vẫn xem được hồ sơ người bị mình chặn để bỏ chặn');
    assert.equal((await call('GET', `/api/users/${B.id}`, { as: A })).status, 404, 'nhưng không xem hồ sơ qua /api/users/:id');

    // Bỏ chặn: về "chưa kết bạn", không tự khôi phục
    const unb = await call('DELETE', `/api/blocks/${B.id}`, { as: A });
    assert.equal(unb.status, 200);
    assert.deepEqual(unb.data.snapshot.blocks, []);
    assert.deepEqual(unb.data.snapshot.friendPairs, []);
    assert.equal(unb.data.snapshot.requests.filter((r: any) => r.status === 'pending').length, 0);
    assert.equal((await call('DELETE', `/api/blocks/${B.id}`, { as: A })).status, 200, 'bỏ chặn lặp lại không lỗi');
    assert.equal((await call('POST', '/api/friends/requests', { as: A, body: { receiverId: B.id } })).status, 201);

    // Chặn một người bạn: hủy kết bạn
    const rq = (await call('GET', '/api/social/sync', { as: B })).data.requests.find((r: any) => r.status === 'pending');
    await call('POST', `/api/friends/requests/${rq.id}/accept`, { as: B });
    assert.equal((await call('GET', '/api/social/sync', { as: B })).data.friendPairs.length, 1);
    const blk2 = await call('PUT', `/api/blocks/${A.id}`, { as: B });
    assert.deepEqual(blk2.data.snapshot.friendPairs, []);
    await call('DELETE', `/api/blocks/${A.id}`, { as: B });

    // ---------- Presence ----------
    const hb = await call('POST', '/api/presence/heartbeat', { as: A });
    assert.equal(hb.data.presence.status, 'online');
    assert.equal((await call('POST', '/api/presence/heartbeat', { as: A, header: null })).status, 400);
    assert.equal((await call('PUT', '/api/presence', { as: A, body: { status: 'invisible' } })).status, 400);
    assert.equal((await call('PUT', '/api/presence', { as: A, body: { status: 'in_challenge' } })).status, 400, 'in_challenge thuộc B3');
    assert.equal((await call('PUT', '/api/presence', { as: A, body: { status: 'ready_for_chat' } })).data.presence.status, 'ready_for_chat');
    await call('POST', '/api/presence/heartbeat', { as: B });
    // C (hiện trong Khám phá) và B (hiện trong Khám phá) thấy A; người lạ ẩn khỏi Khám phá thì không lộ presence
    let pres = (await call('GET', `/api/social/sync?presenceIds=${A.id},${B.id}`, { as: C })).data.presence;
    assert.equal(pres[A.id].status, 'ready_for_chat');
    assert.equal(pres[B.id].status, 'online');
    assert.equal(pres[D.id], undefined);
    await call('PUT', '/api/presence', { as: A, body: { status: 'busy' } });
    // heartbeat không ghi đè lựa chọn của người dùng
    assert.equal((await call('POST', '/api/presence/heartbeat', { as: A })).data.presence.status, 'busy');
    pres = (await call('GET', `/api/social/sync?presenceIds=${A.id}`, { as: B })).data.presence;
    assert.equal(pres[A.id].status, 'busy');
    await call('PUT', '/api/presence', { as: A, body: { status: 'offline' } });
    assert.equal((await call('POST', '/api/presence/heartbeat', { as: A })).data.presence.status, 'offline', 'tự chọn Offline được giữ');
    pres = (await call('GET', `/api/social/sync?presenceIds=${A.id}`, { as: B })).data.presence;
    assert.equal(pres[A.id].status, 'offline');
    await call('PUT', '/api/presence', { as: A, body: { status: 'online' } });
    // Người ẩn khỏi Khám phá và không phải bạn: không lộ presence
    await call('PATCH', '/api/account/privacy', { as: C, body: { showInDiscover: false } });
    await call('POST', '/api/presence/heartbeat', { as: C });
    pres = (await call('GET', `/api/social/sync?presenceIds=${C.id}`, { as: A })).data.presence;
    assert.equal(pres[C.id], undefined);
    await call('PATCH', '/api/account/privacy', { as: C, body: { showInDiscover: true } });

    // Heartbeat quá hạn ⇒ Offline; quay lại ⇒ bắt đầu lại ở Online
    const pool = getStorePool(store)!;
    const social = new SocialStore(pool);
    const t0 = Date.now();
    await social.setPresence(A.id, 'busy', t0);
    assert.equal((await social.visiblePresence(B.id, [A.id], t0 + PRESENCE_STALE_MS - 1))[A.id].status, 'busy');
    assert.equal((await social.visiblePresence(B.id, [A.id], t0 + PRESENCE_STALE_MS + 1))[A.id].status, 'offline');
    assert.equal((await social.heartbeat(A.id, t0 + PRESENCE_STALE_MS + 5)).status, 'online');

    // ---------- Dữ liệu tồn tại sau đăng xuất / đăng nhập lại; đăng xuất ⇒ Offline ----------
    await call('POST', '/api/presence/heartbeat', { as: A });
    const pairNow = (await call('GET', '/api/social/sync', { as: A })).data;
    const logout = await call('POST', '/api/auth/logout', { as: A });
    assert.equal(logout.status, 200);
    assert.equal((await call('GET', '/api/social/sync', { as: A })).status, 401);
    pres = (await call('GET', `/api/social/sync?presenceIds=${A.id}`, { as: B })).data.presence;
    assert.equal(pres[A.id].status, 'offline', 'đăng xuất ⇒ Offline ngay');
    const relogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify({ email: A.email, password: PASSWORD }),
    });
    assert.equal(relogin.status, 200);
    const A2: Account = { ...A, cookie: cookieOf(relogin) };
    const syncAfter = (await call('GET', '/api/social/sync', { as: A2 })).data;
    assert.deepEqual(syncAfter.requests, pairNow.requests);
    assert.deepEqual(syncAfter.friendPairs, pairNow.friendPairs);
    assert.deepEqual(syncAfter.notifications, pairNow.notifications);
    assert.equal(syncAfter.unreadCount, pairNow.unreadCount);
    assert.equal((await call('POST', '/api/presence/heartbeat', { as: A2 })).data.presence.status, 'online', 'đăng nhập lại ⇒ Online');

    // ---------- Xóa tài khoản dọn dữ liệu liên quan (khóa ngoại CASCADE) ----------
    await testDb.client.query('DELETE FROM users WHERE id = $1', [B.id]);
    const counts = await testDb.client.query(
      'SELECT (SELECT COUNT(*) FROM friend_requests WHERE sender_id = $1 OR receiver_id = $1) AS r, (SELECT COUNT(*) FROM friendships WHERE user_a = $1 OR user_b = $1) AS f, (SELECT COUNT(*) FROM user_presence WHERE user_id = $1) AS p',
      [B.id]
    );
    assert.deepEqual(counts.rows[0], { r: '0', f: '0', p: '0' });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await store.close();
    await testDb.release();
  }
});

test('B2 – đồng thời: hai lời mời chéo / chấp nhận hai lần không tạo dữ liệu trùng', async () => {
  const testDb = await openDisposableTestDatabase();
  await testDb.reset();
  await runMigrations(testDb.client, { direction: 'up', logger: silentLogger });
  const store = createAccountStore({ databaseUrl: testDb.target.connectionString });
  try {
    await store.init();
    const social = new SocialStore(getStorePool(store)!);
    const mk = async (n: string) => {
      const u = await store.createUser({ id: `user-${n}`, email: `${n}@sis.hust.edu.vn`, passwordSalt: 's', passwordHash: 'h', defaultAvatar: AVATAR });
      await store.updateUserProfile(u.id, { fullName: `Người ${n}`, cohort: COHORT, faculty: SCHOOL_1, courses: ['x'], interests: ['a', 'b', 'c'], bio: 'Xin chào mọi người', purposes: ['p'], avatar: AVATAR, markCompleted: true });
      return u.id;
    };
    const [x, y] = [await mk('x1'), await mk('y1')];
    const results = await Promise.allSettled([social.sendFriendRequest(x, y), social.sendFriendRequest(y, x), social.sendFriendRequest(x, y)]);
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1, 'chỉ một lời mời đang chờ cho mỗi cặp');
    const pending = (await social.snapshot(x)).requests.filter((r) => r.status === 'pending');
    assert.equal(pending.length, 1);
    const receiver = pending[0].receiverId;
    const acc = await Promise.allSettled([social.acceptFriendRequest(receiver, pending[0].id), social.acceptFriendRequest(receiver, pending[0].id)]);
    assert.equal(acc.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal((await social.snapshot(x)).friendPairs.length, 1);
    assert.equal((await social.snapshot(x)).notifications.length + (await social.snapshot(y)).notifications.length, 2, 'mỗi sự kiện đúng một thông báo');
  } finally {
    await store.close();
    await testDb.release();
  }
});
