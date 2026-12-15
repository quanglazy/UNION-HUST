/**
 * B3.1 – Kiểm thử API tương tác trực tiếp trên PostgreSQL (database kiểm thử dùng riêng):
 * Thử thách 3 phút (lời mời, phòng, hết hạn, quyết định kết nối riêng tư, thẻ mở lời, chặn) và Tin nhắn
 * (điều kiện kết bạn, lịch sử, đã đọc, ghim, xóa một phía, chặn) giữa các tài khoản thật, hai phiên độc lập.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApp, SESSION_COOKIE_NAME } from './createApp.ts';
import { createAccountStore, getStorePool } from './db.ts';
import { runMigrations, silentLogger } from './database/migrator.ts';
import { openDisposableTestDatabase } from './database/testing/testDatabase.ts';
import { HUST_COHORTS, HUST_SCHOOLS } from './lib/profileRules.ts';
import { InteractionStore } from './interaction/interactionStore.ts';

const PASSWORD = 'UnionPass2026';
const [SCHOOL_1] = [...HUST_SCHOOLS];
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

test('B3.1 – Thử thách 3 phút và Tin nhắn giữa các tài khoản thật', async () => {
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

  async function makeUser(local: string, name: string, interests: string[]): Promise<Account> {
    const email = `${local}@sis.hust.edu.vn`;
    const reg = await call('POST', '/api/auth/register', { body: { email, password: PASSWORD, confirmPassword: PASSWORD } });
    assert.equal(reg.status, 201, JSON.stringify(reg.data));
    const account: Account = { email, id: reg.data.user.id, cookie: cookieOf(reg.res) };
    const done = await call('POST', '/api/profile/complete', {
      as: account,
      body: { fullName: name, cohort: COHORT, faculty: SCHOOL_1, courses: ['ITSS2'], interests, bio: 'Xin chào, mình là sinh viên HUST.', purposes: ['Tìm bạn trò chuyện'], avatar: AVATAR },
    });
    assert.equal(done.status, 200, JSON.stringify(done.data));
    return account;
  }

  const setPresence = (u: Account, status: string) => call('PUT', '/api/presence', { as: u, body: { status } });
  const sync = (u: Account, since = 0) => call('GET', `/api/interactions/sync?since=${since}`, { as: u });
  const sendInvite = (from: Account, to: Account) => call('POST', '/api/challenges/invites', { as: from, body: { receiverId: to.id } });
  const notifs = async (u: Account) => (await call('GET', '/api/social/sync', { as: u })).data.notifications as any[];

  try {
    const A = await makeUser('an.20240001', 'An Nguyễn', ['Âm nhạc', 'Cầu lông', 'Lập trình']);
    const B = await makeUser('binh.20240002', 'Bình Trần', ['Âm nhạc', 'Lập trình', 'Du lịch']);
    const C = await makeUser('chi.20240003', 'Chi Lê', ['Đọc sách', 'Game', 'Anime']);

    // ----- Quyền truy cập -----
    assert.equal((await call('GET', '/api/interactions/sync')).status, 401, 'không có phiên ⇒ 401');
    assert.equal((await call('POST', '/api/challenges/invites', { body: { receiverId: B.id } })).status, 401);
    assert.equal((await call('POST', '/api/challenges/invites', { as: A, header: null, body: { receiverId: B.id } })).status, 400, 'thiếu header định danh');
    const mismatch = await call('POST', '/api/challenges/invites', { as: A, header: B.id, body: { receiverId: B.id } });
    assert.equal(mismatch.status, 409);
    assert.equal(mismatch.data.code, 'ACCOUNT_MISMATCH');
    assert.equal((await call('POST', '/api/challenges/invites', { as: A, csrf: false, body: { receiverId: B.id } })).status, 403, 'thiếu CSRF');
    assert.equal((await sendInvite(A, A)).status, 400, 'không tự mời chính mình');
    assert.equal((await sync(A)).data.realtime.invites.length, 0);

    // ----- Lời mời: người nhận Offline ⇒ không gửi được (chuyển sang thẻ mở lời) -----
    const offline = await sendInvite(A, B);
    assert.equal(offline.status, 409);
    assert.match(offline.data.error, /Offline/);

    // ----- Gửi lời mời giữa người lạ (không cần kết bạn) -----
    await setPresence(A, 'online');
    await setPresence(B, 'online');
    const sent = await sendInvite(A, B);
    assert.equal(sent.status, 200, JSON.stringify(sent.data));
    const invite = sent.data.invite;
    assert.equal(invite.status, 'pending');
    assert.equal(invite.expiresAt - invite.createdAt, 3 * 60 * 1000, 'hạn lời mời 03:00 do Backend quyết định');
    const bSync = await sync(B);
    assert.equal(bSync.data.realtime.invites[0].id, invite.id, 'người nhận thấy lời mời sau khi đồng bộ');
    assert.ok((await notifs(B)).some((n) => n.type === 'challenge_invite_received' && n.target.targetId === invite.id), 'thông báo cho người nhận');
    assert.equal((await sendInvite(A, C)).status, 409, 'đang có lời mời chờ ⇒ không gửi thêm');
    assert.equal((await sync(C)).data.realtime.invites.length, 0, 'người thứ ba không thấy lời mời');
    assert.equal((await call('POST', `/api/challenges/invites/${invite.id}/accept`, { as: C, body: {} })).status, 404, 'người không liên quan: 404');
    assert.equal((await call('POST', `/api/challenges/invites/${invite.id}/accept`, { as: A, body: {} })).status, 409, 'người gửi không thể tự chấp nhận');

    // ----- Hủy bởi người gửi -----
    const cancelled = await call('POST', `/api/challenges/invites/${invite.id}/cancel`, { as: A, body: {} });
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.data.snapshot.realtime.invites[0].status, 'cancelled');
    assert.equal((await call('POST', `/api/challenges/invites/${invite.id}/accept`, { as: B, body: {} })).status, 409, 'đã hủy ⇒ không chấp nhận được');

    // ----- Từ chối ⇒ thời gian chờ 5 phút -----
    const inv2 = (await sendInvite(A, B)).data.invite;
    const declined = await call('POST', `/api/challenges/invites/${inv2.id}/decline`, { as: B, body: {} });
    assert.equal(declined.status, 200);
    assert.equal((await sync(A)).data.realtime.invites[0].status, 'declined');
    const cooldown = await sendInvite(A, B);
    assert.equal(cooldown.status, 409);
    assert.match(cooldown.data.error, /sau/);
    assert.equal((await sync(A)).data.realtime.cooldowns.length, 1);
    await pool.query('DELETE FROM challenge_cooldowns');

    // ----- Hết hạn do Backend xử lý (kể cả khi không ai thao tác) -----
    const inv3 = (await sendInvite(A, B)).data.invite;
    await pool.query(
      `UPDATE challenge_invites SET expires_at = $2, data = jsonb_set(data, '{expiresAt}', to_jsonb($2::bigint)) WHERE id = $1`,
      [inv3.id, Date.now() - 1000]
    );
    const lateAccept = await call('POST', `/api/challenges/invites/${inv3.id}/accept`, { as: B, body: {} });
    assert.equal(lateAccept.status, 409);
    assert.match(lateAccept.data.error, /hết hạn/);
    const afterExpire = (await sync(A)).data.realtime;
    assert.equal(afterExpire.invites.find((i: any) => i.id === inv3.id).status, 'expired');
    assert.equal(afterExpire.cooldowns.length, 1, 'hết hạn ⇒ thời gian chờ');
    assert.ok((await notifs(A)).some((n) => n.dedupeKey === `challenge-invite-expired-sender:${inv3.id}`));
    await pool.query('DELETE FROM challenge_cooldowns');

    // ----- Chấp nhận ⇒ vào thẳng phòng 3 phút (không có phòng chuẩn bị) -----
    const inv4 = (await sendInvite(A, B)).data.invite;
    const accepted = await call('POST', `/api/challenges/invites/${inv4.id}/accept`, { as: B, body: { quickTags: ['Âm nhạc'] } });
    assert.equal(accepted.status, 200, JSON.stringify(accepted.data));
    const room = accepted.data.snapshot.realtime.activeRoom;
    assert.equal(room.status, 'active');
    assert.equal(room.endsAt - room.startedAt, 3 * 60 * 1000, 'phòng đúng 03:00');
    assert.equal(room.wasAlreadyFriends, false);
    assert.ok(room.messages[0].text.includes('Phòng trò chuyện 3 phút'));
    assert.equal((await sync(A)).data.realtime.activeRoom.id, room.id, 'người gửi cũng thấy phòng');
    assert.equal(room.participantIds.includes(A.id) && room.participantIds.includes(B.id), true);
    assert.ok((await notifs(A)).some((n) => n.dedupeKey === `challenge-invite-accepted:${inv4.id}`));
    // Presence: cả hai "đang thử thách"
    const pres = (await call('GET', '/api/social/sync', { as: C })).data;
    void pres;
    assert.equal((await sendInvite(C, A)).status, 409, 'A đang trong phòng: C không mời được (gợi ý thẻ mở lời)');
    // Người ngoài không vào được phòng
    assert.equal((await call('POST', `/api/challenges/rooms/${room.id}/messages`, { as: C, body: { text: 'xin chào' } })).status, 404);

    // ----- Trò chuyện trong phòng -----
    assert.equal((await call('POST', `/api/challenges/rooms/${room.id}/messages`, { as: A, body: { text: '   ' } })).status, 400);
    assert.equal((await call('POST', `/api/challenges/rooms/${room.id}/messages`, { as: A, body: { text: 'Chào Bình!' } })).status, 200);
    await call('POST', `/api/challenges/rooms/${room.id}/messages`, { as: B, body: { text: 'Chào An, bạn thích nhạc gì?' } });
    const roomMsgs = (await sync(A)).data.realtime.activeRoom.messages.filter((m: any) => m.senderId !== 'system');
    assert.deepEqual(roomMsgs.map((m: any) => m.text), ['Chào Bình!', 'Chào An, bạn thích nhạc gì?']);

    // ----- Kết thúc sớm ⇒ cửa sổ quyết định 03:00, riêng tư -----
    const ended = await call('POST', `/api/challenges/rooms/${room.id}/end`, { as: A, body: { reason: 'ended_early' } });
    assert.equal(ended.status, 200);
    const endedRoom = ended.data.snapshot.realtime.activeRoom;
    assert.equal(endedRoom.status, 'ended');
    assert.equal(endedRoom.decisionExpiresAt - endedRoom.endedAt, 3 * 60 * 1000);
    assert.equal((await call('POST', `/api/challenges/rooms/${room.id}/messages`, { as: B, body: { text: 'muộn rồi' } })).status, 409, 'phòng đã đóng');
    assert.equal((await call('POST', `/api/challenges/rooms/${room.id}/decision`, { as: A, body: { choice: 'maybe' } })).status, 400);
    assert.equal((await call('POST', `/api/challenges/rooms/${room.id}/decision`, { as: C, body: { choice: 'connect' } })).status, 404);

    const aDecision = await call('POST', `/api/challenges/rooms/${room.id}/decision`, { as: A, body: { choice: 'connect' } });
    assert.equal(aDecision.status, 200);
    assert.equal(aDecision.data.mutualJustFormed, false);
    // Quyết định của A tuyệt đối không lộ cho B
    const bView = (await sync(B)).data.realtime.activeRoom;
    assert.deepEqual(bView.connectionDecisions, {}, 'B không thấy quyết định của A');
    assert.equal(JSON.stringify(bView).includes('"connect"'), false);
    const friendsBefore = (await call('GET', '/api/social/sync', { as: A })).data.friendPairs;
    assert.equal(friendsBefore.length, 0, 'chưa đủ hai chiều ⇒ chưa là bạn bè');
    assert.equal((await call('POST', `/api/messages/${B.id}`, { as: A, body: { text: 'hi' } })).status, 403, 'chưa là bạn ⇒ chưa nhắn tin được');

    // Hai chiều "connect" ⇒ bạn bè + mở khóa nhắn tin
    const bDecision = await call('POST', `/api/challenges/rooms/${room.id}/decision`, { as: B, body: { choice: 'connect' } });
    assert.equal(bDecision.data.mutualJustFormed, true);
    assert.equal((await call('GET', '/api/social/sync', { as: A })).data.friendPairs.length, 1);
    assert.equal((await call('GET', '/api/social/sync', { as: B })).data.friendPairs.length, 1);
    assert.ok((await notifs(A)).some((n) => n.type === 'challenge_mutual_connected'));
    assert.ok((await notifs(B)).some((n) => n.type === 'challenge_mutual_connected'));
    assert.ok(Object.values((await sync(A)).data.messaging.icebreakerByPair).length === 1);
    // Lặp lại (idempotent), không nhân đôi thông báo
    assert.equal((await call('POST', `/api/challenges/rooms/${room.id}/decision`, { as: B, body: { choice: 'connect' } })).status, 200);
    assert.equal((await notifs(B)).filter((n) => n.type === 'challenge_mutual_connected').length, 1);

    // ----- Tin nhắn giữa bạn bè -----
    assert.equal((await call('POST', `/api/messages/${B.id}`, { as: A, body: { text: '   ' } })).status, 400);
    assert.equal((await call('POST', `/api/messages/${B.id}`, { as: A, body: { text: 'x'.repeat(2001) } })).status, 400);
    const m1 = await call('POST', `/api/messages/${B.id}`, { as: A, body: { text: 'Chào bạn mới!' } });
    assert.equal(m1.status, 200, JSON.stringify(m1.data));
    const m2 = await call('POST', `/api/messages/${B.id}`, { as: A, body: { text: 'Cuối tuần đi chơi cầu lông không?' } });
    assert.ok(m2.data.sent.createdAt > m1.data.sent.createdAt, 'thời gian tăng dần');
    const bMsgs = await sync(B);
    assert.deepEqual(bMsgs.data.messaging.messages.map((m: any) => m.text), ['Chào bạn mới!', 'Cuối tuần đi chơi cầu lông không?']);
    assert.equal(bMsgs.data.unread[A.id], 2, 'B có 2 tin chưa đọc');
    assert.equal((await sync(A)).data.unread[B.id] ?? 0, 0);
    assert.ok((await notifs(B)).filter((n) => n.type === 'direct_message_received').length >= 2, 'thông báo tin nhắn');
    // Đồng bộ gia tăng
    const delta = await sync(B, m1.data.sent.createdAt);
    assert.deepEqual(delta.data.messaging.messages.map((m: any) => m.text), ['Cuối tuần đi chơi cầu lông không?']);
    // Đã đọc
    const read = await call('POST', `/api/messages/${A.id}/read`, { as: B, body: {} });
    assert.equal(read.status, 200);
    assert.equal(read.data.snapshot.unread[A.id] ?? 0, 0);
    assert.equal((await notifs(B)).filter((n) => n.type === 'direct_message_received' && !n.read).length, 0, 'thông báo tin nhắn đã đọc');
    // Người ngoài không thấy / không nhắn được
    assert.equal((await sync(C)).data.messaging.messages.length, 0);
    assert.equal((await call('POST', `/api/messages/${A.id}`, { as: C, body: { text: 'chen ngang' } })).status, 403);
    // Ghim (mỗi người riêng) và xóa một phía
    const pin = await call('PUT', `/api/messages/${A.id}/pin`, { as: B, body: {} });
    assert.equal(pin.data.pinned, true);
    assert.equal(pin.data.snapshot.messaging.preferences[A.id].pinned, true);
    assert.equal((await sync(A)).data.messaging.preferences[B.id], undefined, 'ghim của B không ảnh hưởng A');
    assert.equal((await call('PUT', `/api/messages/${A.id}/pin`, { as: B, body: {} })).data.pinned, false, 'bật/tắt');
    const del = await call('DELETE', `/api/messages/${A.id}`, { as: B });
    assert.equal(del.status, 200);
    const delPref = del.data.snapshot.messaging.preferences[A.id];
    assert.ok(delPref.deletedBeforeAt >= m2.data.sent.createdAt);
    assert.equal(delPref.pinned, false);
    assert.equal((await sync(A)).data.messaging.messages.length, 2, 'A vẫn giữ lịch sử');
    const m3 = await call('POST', `/api/messages/${A.id}`, { as: B, body: { text: 'Đi chứ!' } });
    assert.ok(m3.data.sent.createdAt > delPref.deletedBeforeAt, 'tin mới hiện lại cuộc trò chuyện nhưng không khôi phục tin cũ');

    // ----- Hủy kết bạn: nhắn tin bị khóa, lịch sử còn -----
    assert.equal((await call('DELETE', `/api/friends/${B.id}`, { as: A })).status, 200);
    const afterUnfriend = await call('POST', `/api/messages/${B.id}`, { as: A, body: { text: 'còn không?' } });
    assert.equal(afterUnfriend.status, 403);
    assert.match(afterUnfriend.data.error, /kết bạn/);
    assert.ok((await sync(A)).data.messaging.messages.length >= 3, 'lịch sử vẫn còn');

    // ----- Phòng giữa người đã là bạn: không có quyết định kết nối -----
    await call('POST', '/api/friends/requests', { as: A, body: { receiverId: B.id } });
    const reqId = (await call('GET', '/api/social/sync', { as: B })).data.requests.find((r: any) => r.status === 'pending').id;
    await call('POST', `/api/friends/requests/${reqId}/accept`, { as: B, body: {} });
    const inv5 = (await sendInvite(B, A)).data.invite;
    const acc5 = await call('POST', `/api/challenges/invites/${inv5.id}/accept`, { as: A, body: {} });
    assert.equal(acc5.data.snapshot.realtime.activeRoom.wasAlreadyFriends, true);
    // Hết giờ do Backend: ép mốc kết thúc về quá khứ ⇒ phòng tự kết thúc, người chơi tự thoát trạng thái "đang thử thách"
    await pool.query(
      `UPDATE challenge_rooms SET ends_at = $2, data = jsonb_set(data, '{endsAt}', to_jsonb($2::bigint)) WHERE id = $1`,
      [acc5.data.snapshot.realtime.activeRoom.id, Date.now() - 1000]
    );
    const afterTime = (await sync(B)).data.realtime.activeRoom;
    assert.equal(afterTime.status, 'ended');
    assert.equal(afterTime.endedReason, 'completed');
    assert.equal(afterTime.decisionExpiresAt, undefined, 'đã là bạn ⇒ không cần quyết định');

    // ----- Hết hạn quyết định ⇒ đóng nhẹ nhàng, không thành bạn -----
    await call('DELETE', `/api/friends/${B.id}`, { as: A });
    const inv6 = (await sendInvite(A, B)).data.invite;
    const acc6 = await call('POST', `/api/challenges/invites/${inv6.id}/accept`, { as: B, body: {} });
    const room6 = acc6.data.snapshot.realtime.activeRoom;
    await call('POST', `/api/challenges/rooms/${room6.id}/end`, { as: B, body: { reason: 'ended_early' } });
    await call('POST', `/api/challenges/rooms/${room6.id}/decision`, { as: B, body: { choice: 'connect' } });
    await pool.query(
      `UPDATE challenge_rooms SET data = jsonb_set(data, '{decisionExpiresAt}', to_jsonb($2::bigint)) WHERE id = $1`,
      [room6.id, Date.now() - 1000]
    );
    const timed = (await sync(A)).data.realtime.activeRoom;
    assert.equal(timed.decisionFinalOutcome, 'timed_out');
    assert.equal((await call('GET', '/api/social/sync', { as: A })).data.friendPairs.length, 0);
    assert.ok((await notifs(A)).some((n) => n.type === 'challenge_decision_closed' && n.target.targetId === room6.id));
    const lateDecision = await call('POST', `/api/challenges/rooms/${room6.id}/decision`, { as: A, body: { choice: 'connect' } });
    assert.equal(lateDecision.data.timedOut, true, 'quyết định muộn bị từ chối');
    assert.equal((await call('GET', '/api/social/sync', { as: A })).data.friendPairs.length, 0);

    // ----- Một bên "pass" ⇒ khép lại nhẹ nhàng, không lộ ai từ chối -----
    const inv7 = (await sendInvite(A, B)).data.invite;
    const room7 = (await call('POST', `/api/challenges/invites/${inv7.id}/accept`, { as: B, body: {} })).data.snapshot.realtime.activeRoom;
    await call('POST', `/api/challenges/rooms/${room7.id}/end`, { as: A, body: { reason: 'ended_early' } });
    await call('POST', `/api/challenges/rooms/${room7.id}/decision`, { as: A, body: { choice: 'pass' } });
    const closed = await call('POST', `/api/challenges/rooms/${room7.id}/decision`, { as: B, body: { choice: 'connect' } });
    assert.equal(closed.data.closedWithoutConsensusJustNow, true);
    const aClosed = (await sync(A)).data.realtime.activeRoom;
    assert.equal(aClosed.decisionFinalOutcome, 'closed_politely');
    assert.deepEqual(Object.keys(aClosed.connectionDecisions), [A.id], 'chỉ thấy lựa chọn của chính mình');
    assert.equal((await call('GET', '/api/social/sync', { as: B })).data.friendPairs.length, 0);

    // ----- Thẻ mở lời khi đối phương offline -----
    await setPresence(C, 'offline');
    const card = await call('POST', '/api/challenges/icebreakers', {
      as: A,
      body: { receiverId: C.id, question: 'Bạn thích gì?', category: 'Sở thích', senderAnswer: 'Mình thích nhạc.' },
    });
    assert.equal(card.status, 200, JSON.stringify(card.data));
    const cardId = card.data.snapshot.realtime.icebreakerCards[0].id;
    assert.equal((await sync(C)).data.realtime.icebreakerCards[0].id, cardId);
    assert.ok((await notifs(C)).some((n) => n.type === 'icebreaker_received'));
    assert.equal((await call('POST', `/api/challenges/icebreakers/${cardId}/reply`, { as: A, body: { text: 'tự trả lời' } })).status, 409, 'chỉ người nhận được trả lời');
    assert.equal((await call('POST', `/api/challenges/icebreakers/${cardId}/reply`, { as: C, body: { text: 'Mình thích đọc sách.' } })).status, 200);
    assert.ok((await notifs(A)).some((n) => n.type === 'icebreaker_replied'));

    // ----- Báo cáo an toàn -----
    assert.equal((await call('POST', '/api/safety-reports', { as: A, body: { targetId: C.id, reason: '', context: 'profile' } })).status, 400);
    assert.equal((await call('POST', '/api/safety-reports', { as: A, body: { targetId: C.id, reason: 'Spam', context: 'profile' } })).status, 200);
    assert.equal((await pool.query('SELECT 1 FROM safety_reports')).rowCount, 1);

    // ----- Chặn: hủy lời mời / kết thúc phòng đang diễn ra, khóa nhắn tin và thẻ -----
    await setPresence(A, 'online');
    await setPresence(B, 'online');
    await call('POST', '/api/friends/requests', { as: A, body: { receiverId: B.id } });
    const reqId2 = (await call('GET', '/api/social/sync', { as: B })).data.requests.find((r: any) => r.status === 'pending').id;
    await call('POST', `/api/friends/requests/${reqId2}/accept`, { as: B, body: {} });
    const inv8 = (await sendInvite(A, B)).data.invite;
    const room8 = (await call('POST', `/api/challenges/invites/${inv8.id}/accept`, { as: B, body: {} })).data.snapshot.realtime.activeRoom;
    assert.equal(room8.status, 'active');
    const blocked = await call('PUT', `/api/blocks/${B.id}`, { as: A, body: {} });
    assert.equal(blocked.status, 200);
    const afterBlock = (await sync(A)).data.realtime.activeRoom;
    assert.equal(afterBlock.status, 'ended');
    assert.equal(afterBlock.endedReason, 'blocked');
    assert.equal((await call('POST', `/api/messages/${B.id}`, { as: A, body: { text: 'x' } })).status, 403, 'người chặn không nhắn được');
    const blockedSend = await call('POST', `/api/messages/${A.id}`, { as: B, body: { text: 'x' } });
    assert.equal(blockedSend.status, 403, 'người bị chặn không nhắn được');
    assert.match(blockedSend.data.error, /không thể liên hệ/i);
    assert.equal((await sendInvite(B, A)).status, 409);
    assert.equal((await sendInvite(A, B)).status, 409);
    assert.equal(
      (await call('POST', '/api/challenges/icebreakers', { as: B, body: { receiverId: A.id, question: 'q', category: 'c', senderAnswer: 'câu trả lời' } })).status,
      409
    );
    assert.equal((await call('POST', `/api/challenges/rooms/${room8.id}/decision`, { as: A, body: { choice: 'connect' } })).status, 409, 'phòng bị chặn: không quyết định kết nối');
    // B không thấy dữ liệu phòng bị chặn
    assert.equal((await sync(B)).data.realtime.activeRoom, null, 'người bị chặn không thấy phòng (không lộ việc bị chặn)');

    // ----- Dữ liệu còn nguyên sau "F5" (kho mới, cùng database) -----
    const fresh = new InteractionStore(pool);
    const persisted = await fresh.snapshot(A.id);
    assert.ok(persisted.realtime.invites.length >= 5);
    assert.ok(persisted.messaging.messages.length >= 3);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await store.close();
    await testDb.release();
  }
});

test('B3.1 – đồng thời: hai lời mời chéo và chấp nhận hai lần không tạo dữ liệu trùng', async () => {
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

  async function call(method: string, path: string, as?: Account, body?: unknown) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (method !== 'GET') headers['X-Requested-With'] = 'XMLHttpRequest';
    if (as) {
      headers.Cookie = as.cookie;
      headers['X-Union-Account-Id'] = as.id;
    }
    const res = await fetch(`${baseUrl}${path}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    return { status: res.status, data: (await res.json().catch(() => null)) as any, res };
  }
  async function makeUser(local: string, name: string): Promise<Account> {
    const reg = await call('POST', '/api/auth/register', undefined, { email: `${local}@sis.hust.edu.vn`, password: PASSWORD, confirmPassword: PASSWORD });
    const a: Account = { email: `${local}@sis.hust.edu.vn`, id: reg.data.user.id, cookie: cookieOf(reg.res) };
    await call('POST', '/api/profile/complete', a, { fullName: name, cohort: COHORT, faculty: SCHOOL_1, courses: ['ITSS2'], interests: ['Âm nhạc', 'Cầu lông', 'Lập trình'], bio: 'Xin chào, mình là sinh viên HUST.', purposes: ['Tìm bạn trò chuyện'], avatar: AVATAR });
    await call('PUT', '/api/presence', a, { status: 'online' });
    return a;
  }

  try {
    const A = await makeUser('dung.20240011', 'Dũng');
    const B = await makeUser('em.20240012', 'Em');
    const results = await Promise.all([
      call('POST', '/api/challenges/invites', A, { receiverId: B.id }),
      call('POST', '/api/challenges/invites', B, { receiverId: A.id }),
    ]);
    assert.equal(results.filter((r) => r.status === 200).length, 1, 'chỉ một lời mời chéo được tạo');
    assert.equal((await pool.query("SELECT 1 FROM challenge_invites WHERE status = 'pending'")).rowCount, 1);

    const winner = results[0].status === 200 ? results[0] : results[1];
    const receiver = results[0].status === 200 ? B : A;
    const accepts = await Promise.all([
      call('POST', `/api/challenges/invites/${winner.data.invite.id}/accept`, receiver, {}),
      call('POST', `/api/challenges/invites/${winner.data.invite.id}/accept`, receiver, {}),
    ]);
    assert.equal(accepts.filter((r) => r.status === 200).length, 1, 'chỉ một lần chấp nhận thành công');
    assert.equal((await pool.query('SELECT 1 FROM challenge_rooms')).rowCount, 1, 'chỉ một phòng');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await store.close();
    await testDb.release();
  }
});
