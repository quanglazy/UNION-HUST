import test from 'node:test';
import assert from 'node:assert/strict';
import type { AppNotificationItem, UserPresenceRecord } from '../types/union';
import { getPresenceDisplayStatus } from './presenceInviteLogic';
import {
  friendshipStateFromSnapshot,
  mergeServerNotifications,
  mergeServerPresence,
  missingProfileIds,
  presenceFromServer,
  SERVER_NOTIFICATION_TYPES,
  serverProfileToStudentProfile,
  type SocialSnapshot,
} from './socialLogic';

const notif = (id: string, type: AppNotificationItem['type'], createdAt: number): AppNotificationItem => ({
  id, dedupeKey: id, recipientId: 'u1', type, title: 't', body: 'b', tone: 'info', createdAt, read: false,
  target: { kind: 'friend_requests' },
});

test('presence từ Backend ánh xạ đúng quy tắc hiển thị hiện tại', () => {
  assert.equal(getPresenceDisplayStatus(presenceFromServer('a', 'offline', 1)), 'offline');
  assert.equal(getPresenceDisplayStatus(presenceFromServer('a', 'online', 1)), 'online');
  assert.equal(getPresenceDisplayStatus(presenceFromServer('a', 'ready_for_chat', 1)), 'ready_for_chat');
  assert.equal(getPresenceDisplayStatus(presenceFromServer('a', 'busy', 1)), 'busy');
  assert.equal(presenceFromServer('a', 'online', 1).isSimulated, false);
});

test('mergeServerPresence giữ id không được Backend trả về và giữ inChallenge cục bộ', () => {
  const current: Record<string, UserPresenceRecord> = {
    keep: presenceFromServer('keep', 'online', 1),
    a: { ...presenceFromServer('a', 'online', 1), inChallenge: true },
  };
  const next = mergeServerPresence(current, { a: { status: 'ready_for_chat', updatedAt: 5 }, b: { status: 'busy', updatedAt: 6 } });
  assert.equal(next.keep, current.keep);
  assert.equal(next.a.inChallenge, true);
  assert.equal(next.a.readyForChat, false);
  assert.equal(getPresenceDisplayStatus(next.b), 'busy');
  const off = mergeServerPresence(current, { a: { status: 'offline', updatedAt: 9 } });
  assert.equal(getPresenceDisplayStatus(off.a), 'offline');
});

test('mergeServerNotifications: Backend sở hữu loại kết bạn, giữ thông báo cục bộ loại khác, sắp mới → cũ', () => {
  const local = [notif('l1', 'friend_request_received', 10), notif('l2', 'local_only_type' as AppNotificationItem['type'], 20)];
  const server = [notif('s1', 'friend_request_received', 30), notif('s2', 'friend_request_accepted', 5)];
  const merged = mergeServerNotifications(local, server);
  assert.deepEqual(merged.map((n) => n.id), ['s1', 'l2', 's2']);
  assert.deepEqual(mergeServerNotifications(merged, []).map((n) => n.id), ['l2'], 'Backend không còn ⇒ bỏ bản kết bạn cục bộ cũ');
  assert.equal(mergeServerNotifications(local, server, 2).length, 2);
});

test('friendshipStateFromSnapshot và serverProfileToStudentProfile', () => {
  const snap = {
    serverTime: 1, requests: [], friendPairs: ['a::b'], blocks: [], notifications: [], friendNotices: [], unreadCount: 0, presence: {}, profileIds: [],
  } satisfies SocialSnapshot;
  assert.deepEqual(friendshipStateFromSnapshot(snap), { requests: [], friendPairs: ['a::b'], blocks: [], notifications: [] });
  const p = serverProfileToStudentProfile({
    id: 'u2', name: 'B', year: 'K69', university: 'HUST', faculty: 'F', courses: [], avatar: 'x', bio: 'b', interests: ['i'], purposes: [], matchReason: 'm',
  });
  assert.equal(p.isSimulated, false);
  assert.equal(p.email, undefined, 'không có email nếu chủ tài khoản không công khai');
});

test('missingProfileIds bỏ id đã có, trùng và bản thân', () => {
  assert.deepEqual(missingProfileIds(['me', 'a', 'a', 'b', ''], { b: {} }, 'me'), ['a']);
});

test('B3.1 – mergeServerPresence(trust): Backend quyết định "đang thử thách"; thông báo thử thách / tin nhắn thuộc Backend', () => {
  const current: Record<string, UserPresenceRecord> = {
    a: { ...presenceFromServer('a', 'online', 1), inChallenge: true },
  };
  const next = mergeServerPresence(
    current,
    { a: { status: 'ready_for_chat', updatedAt: 5 }, b: { status: 'online', updatedAt: 6, inChallenge: true } },
    true
  );
  assert.equal(next.a.inChallenge, false, 'Backend không báo ⇒ đã rời phòng');
  assert.equal(next.a.readyForChat, true);
  assert.equal(getPresenceDisplayStatus(next.b), 'in_challenge');
  for (const type of ['challenge_invite_received', 'challenge_invite_result', 'icebreaker_received', 'icebreaker_replied', 'challenge_mutual_connected', 'challenge_decision_closed', 'direct_message_received']) {
    assert.ok(SERVER_NOTIFICATION_TYPES.has(type), type);
  }
  for (const type of ['feed_comment', 'feed_interest']) {
    assert.ok(SERVER_NOTIFICATION_TYPES.has(type), type + ' do Backend sở hữu (B3.2)');
  }
});
