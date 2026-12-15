import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyMessagingFromServer,
  applyRealtimeFromServer,
  interactionPollIntervalMs,
  nextMessageSince,
  type InteractionSnapshot,
} from './interactionLogic.ts';
import type { RealtimeChatStoreState, MessagingStoreState } from '../types/union.ts';

const emptyRealtime: RealtimeChatStoreState = {
  presenceByUserId: {}, invites: [], cooldowns: [], activeRoom: null, notices: [], icebreakerCards: [], safetyReports: [],
};
const emptyMessaging: MessagingStoreState = { messagesByPair: {}, preferencesByUser: {}, icebreakerByPair: {} };

function snapshot(partial: Partial<InteractionSnapshot> = {}): InteractionSnapshot {
  return {
    serverTime: 1_000_000,
    realtime: { invites: [], cooldowns: [], activeRoom: null, icebreakerCards: [] },
    messaging: { messages: [], preferences: {}, icebreakerByPair: {} },
    unread: {},
    profileIds: [],
    ...partial,
  };
}

test('B3.1 – mốc thời gian server được dịch sang đồng hồ máy khách (độ lệch) và giữ nguyên độ dài 03:00', () => {
  const snap = snapshot({
    realtime: {
      invites: [{ id: 'i1', senderId: 'a', receiverId: 'b', status: 'pending', createdAt: 1_000_000, expiresAt: 1_180_000, senderReadyToEnter: false, receiverReadyToEnter: false }],
      cooldowns: [{ senderId: 'a', receiverId: 'b', untilAt: 1_300_000, reason: 'declined' }],
      activeRoom: {
        id: 'r', inviteId: 'i1', participantIds: ['a', 'b'], status: 'active', startedAt: 1_000_000, endsAt: 1_180_000, promptIndex: 0,
        selectedTopics: [], usedPromptIndices: [0], discussedTopics: [], discussedQuestions: [], disconnectedUserIds: [],
        messages: [{ id: 'm', senderId: 'a', text: 'hi', remainingLabel: '03:00', createdAt: 1_000_500 }],
      },
      icebreakerCards: [],
    },
  });
  // máy khách chạy nhanh hơn server 90 giây
  const clientNow = 1_090_000;
  const next = applyRealtimeFromServer(emptyRealtime, snap, clientNow);
  assert.equal(next.invites[0].expiresAt - next.invites[0].createdAt, 180_000);
  assert.equal(next.invites[0].createdAt, clientNow, 'mốc "bây giờ" của server ↔ clientNow');
  assert.equal(next.cooldowns[0].untilAt - clientNow, 300_000);
  assert.equal(next.activeRoom!.endsAt - clientNow, 180_000);
  assert.equal(next.activeRoom!.messages[0].createdAt - clientNow, 500);
  assert.deepEqual(next.presenceByUserId, {}, 'không đụng tới presence');
});

test('B3.1 – ghép tin nhắn: loại trùng id, sắp xếp theo thời gian, giữ ghim / xóa một phía từ server', () => {
  const pair = 'a::b';
  const base: MessagingStoreState = {
    messagesByPair: { [pair]: [{ id: 'm1', pairKey: pair, senderId: 'a', receiverId: 'b', text: '1', createdAt: 10, timeLabel: '' }] },
    preferencesByUser: { b: { a: { pinned: false } } },
    icebreakerByPair: { old: 'giữ lại' },
  };
  const snap = snapshot({
    messaging: {
      messages: [
        { id: 'm1', pairKey: pair, senderId: 'a', receiverId: 'b', text: '1', createdAt: 10, timeLabel: '' },
        { id: 'm3', pairKey: pair, senderId: 'b', receiverId: 'a', text: '3', createdAt: 30, timeLabel: '' },
        { id: 'm2', pairKey: pair, senderId: 'a', receiverId: 'b', text: '2', createdAt: 20, timeLabel: '' },
      ],
      preferences: { a: { pinned: true, pinnedAt: 5, deletedBeforeAt: 15 } },
      icebreakerByPair: { [pair]: 'Chào!' },
    },
  });
  const next = applyMessagingFromServer(base, snap, 'b');
  assert.deepEqual(next.messagesByPair[pair].map((m) => m.id), ['m1', 'm2', 'm3']);
  assert.match(next.messagesByPair[pair][1].timeLabel, /^\d{2}:\d{2}$/);
  assert.deepEqual(next.preferencesByUser.b.a, { pinned: true, pinnedAt: 5, deletedBeforeAt: 15 }, 'tùy chọn do server quyết định');
  assert.equal(next.icebreakerByPair.old, 'giữ lại');
  assert.equal(next.icebreakerByPair[pair], 'Chào!');
  assert.equal(base.messagesByPair[pair].length, 1, 'không sửa state cũ');
  // gộp lần hai không nhân đôi
  assert.equal(applyMessagingFromServer(next, snap, 'b').messagesByPair[pair].length, 3);
});

test('B3.1 – chu kỳ polling: 2–3 giây khi đang dùng, giảm khi nhàn rỗi / tab ẩn; mốc since có chồng lấp', () => {
  assert.equal(interactionPollIntervalMs({ chatOpen: true, challengeActive: false, hasPendingInvite: false, visible: true }), 2500);
  assert.equal(interactionPollIntervalMs({ chatOpen: false, challengeActive: true, hasPendingInvite: false, visible: true }), 2000);
  assert.equal(interactionPollIntervalMs({ chatOpen: false, challengeActive: false, hasPendingInvite: true, visible: true }), 2000);
  assert.equal(interactionPollIntervalMs({ chatOpen: false, challengeActive: false, hasPendingInvite: false, visible: true }), 10000);
  assert.equal(interactionPollIntervalMs({ chatOpen: true, challengeActive: true, hasPendingInvite: true, visible: false }), 30000);
  assert.equal(nextMessageSince(snapshot({ serverTime: 100_000 })), 95_000);
  assert.equal(nextMessageSince(snapshot({ serverTime: 1000 })), 0);
});
