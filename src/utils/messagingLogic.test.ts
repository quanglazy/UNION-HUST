import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FriendshipStoreState,
  StudentProfile,
} from '../types/union';
import {
  acceptFriendRequest,
  blockUserInState,
  createInitialDemoFriendshipState,
  DEMO_ACCOUNT_PROFILES,
  getBlockRelation,
  getBlockedRecordsByViewer,
  parsePersistedDemoSnapshot,
  resolveFriendshipStatus,
  sendFriendRequest,
  serializeDemoSnapshot,
  unblockUserInState,
} from './friendshipLogic';
import {
  cancelRealtimeActivityOnBlock,
  checkCanSendInstantInvite,
  confirmEnterChallengeRoom,
  createInitialDemoRealtimeState,
  respondToInstantInvite,
  sendInstantChatInvite,
  updateUserPresence,
} from './presenceInviteLogic';
import {
  createInitialDemoMessagingState,
  deleteConversationForViewer,
  getConversationDetailForViewer,
  getVisibleConversationsForViewer,
  getVisibleMessagesForViewer,
  sanitizePersistedMessagingState,
  sendDirectMessage,
  togglePinConversation,
} from './messagingLogic';

const DEMO_A = 'demo-a';
const DEMO_B = 'demo-b';
const DEMO_C = 'demo-c';

function makeProfile(id: string, name: string): StudentProfile {
  return {
    id,
    name,
    year: 'K68',
    faculty: 'Trường Công nghệ Thông tin & Truyền thông (SoICT)',
    university: 'ĐH Bách khoa Hà Nội (HUST)',
    avatar: '/src/assets/images/avatar_minh_anh_1794933122152.jpg',
    bio: 'Sinh viên HUST mô phỏng',
    interests: ['Cầu lông', 'Cà phê Bách Khoa'],
    purposes: ['Tìm bạn học cùng'],
    matchReason: 'Cùng học tại HUST',
    isSimulated: true,
  };
}

const PROFILES: Record<string, StudentProfile> = {
  [DEMO_A]: DEMO_ACCOUNT_PROFILES['demo-a'],
  [DEMO_B]: DEMO_ACCOUNT_PROFILES['demo-b'],
  [DEMO_C]: makeProfile(DEMO_C, 'Thảo Linh (Demo C)'),
};

function makeFriendsState(
  pairs: Array<[string, string]>,
  now = 1_700_000_000_000
): FriendshipStoreState {
  let state = createInitialDemoFriendshipState(now);
  for (const [u1, u2] of pairs) {
    const sent = sendFriendRequest(
      state,
      u1,
      u2,
      PROFILES[u2]?.name || u2,
      now
    );
    assert.equal(sent.ok, true);
    state = sent.state;
    const accepted = acceptFriendRequest(
      state,
      sent.request!.id,
      u2,
      PROFILES[u2]?.name || u2,
      PROFILES[u1]?.name || u1,
      now + 10
    );
    assert.equal(accepted.ok, true);
    state = accepted.state;
  }
  return state;
}

test('Pin and unpin conversations: pinned appear first, unpinned sorted newest-first, per-user isolated, no duplicates', () => {
  const friendshipState = makeFriendsState([
    [DEMO_A, DEMO_B],
    [DEMO_A, DEMO_C],
  ]);
  let msgState = createInitialDemoMessagingState();

  // Send older msg with B, newer msg with C
  const m1 = sendDirectMessage(msgState, friendshipState, DEMO_A, DEMO_B, 'Chào B!', 10_000);
  assert.equal(m1.ok, true);
  msgState = m1.state;

  const m2 = sendDirectMessage(msgState, friendshipState, DEMO_A, DEMO_C, 'Chào C!', 20_000);
  assert.equal(m2.ok, true);
  msgState = m2.state;

  // Before pinning: C (newest) comes before B
  const listBefore = getVisibleConversationsForViewer(
    DEMO_A,
    friendshipState,
    msgState,
    PROFILES,
    true
  );
  assert.deepEqual(
    listBefore.map((c) => c.partnerId),
    [DEMO_C, DEMO_B]
  );

  // A pins B -> B jumps to top for A, no duplicate threads
  const pinnedB = togglePinConversation(msgState, DEMO_A, DEMO_B, 30_000);
  assert.equal(pinnedB.pinned, true);
  msgState = pinnedB.state;

  const listAfterPinA = getVisibleConversationsForViewer(
    DEMO_A,
    friendshipState,
    msgState,
    PROFILES,
    true
  );
  assert.deepEqual(
    listAfterPinA.map((c) => c.partnerId),
    [DEMO_B, DEMO_C]
  );
  assert.equal(listAfterPinA[0].pinned, true);
  assert.equal(listAfterPinA[1].pinned, false);

  // Per-user isolation: B does NOT see A pinned!
  const listForB = getVisibleConversationsForViewer(
    DEMO_B,
    friendshipState,
    msgState,
    PROFILES,
    true
  );
  assert.equal(listForB.length, 1);
  assert.equal(listForB[0].partnerId, DEMO_A);
  assert.equal(listForB[0].pinned, false);

  // Pin multiple conversations: A also pins C at later timestamp -> both pinned at top, newest pin first
  const pinnedC = togglePinConversation(msgState, DEMO_A, DEMO_C, 40_000);
  assert.equal(pinnedC.pinned, true);
  msgState = pinnedC.state;

  const listBothPinned = getVisibleConversationsForViewer(
    DEMO_A,
    friendshipState,
    msgState,
    PROFILES,
    true
  );
  assert.deepEqual(
    listBothPinned.map((c) => c.partnerId),
    [DEMO_C, DEMO_B]
  );
  assert.equal(listBothPinned.every((c) => c.pinned), true);

  // Unpin C -> B stays on top (pinned), C moves below
  const unpinC = togglePinConversation(msgState, DEMO_A, DEMO_C, 50_000);
  assert.equal(unpinC.pinned, false);
  msgState = unpinC.state;

  const listAfterUnpinC = getVisibleConversationsForViewer(
    DEMO_A,
    friendshipState,
    msgState,
    PROFILES,
    true
  );
  assert.deepEqual(
    listAfterUnpinC.map((c) => c.partnerId),
    [DEMO_B, DEMO_C]
  );
  assert.equal(listAfterUnpinC[0].pinned, true);
  assert.equal(listAfterUnpinC[1].pinned, false);
});

test('Delete conversation is strictly one-sided: hides for A, preserves B history & friendship, and new msg never resurrects deleted history', () => {
  const friendshipState = makeFriendsState([[DEMO_A, DEMO_B]]);
  let msgState = createInitialDemoMessagingState();

  msgState = sendDirectMessage(msgState, friendshipState, DEMO_A, DEMO_B, 'Tin 1 trước khi xóa', 10_000).state;
  msgState = sendDirectMessage(msgState, friendshipState, DEMO_B, DEMO_A, 'Tin 2 trước khi xóa', 12_000).state;

  // Pin first, then A deletes conversation
  msgState = togglePinConversation(msgState, DEMO_A, DEMO_B, 13_000).state;
  msgState = deleteConversationForViewer(msgState, DEMO_A, DEMO_B, 15_000);

  // A's conversation list no longer shows B
  const listA = getVisibleConversationsForViewer(DEMO_A, friendshipState, msgState, PROFILES, true);
  assert.equal(listA.length, 0);

  // Re-opening chat detail for A before new message shows 0 messages (old msgs stay deleted)
  const detailA = getConversationDetailForViewer(DEMO_A, DEMO_B, friendshipState, msgState, PROFILES, true);
  assert.ok(detailA);
  assert.equal(detailA.messages.length, 0);
  assert.equal(detailA.pinned, false);

  // Friendship is NOT deleted!
  assert.equal(resolveFriendshipStatus(DEMO_A, DEMO_B, friendshipState), 'friends');

  // B STILL has full history of 2 messages!
  const listB = getVisibleConversationsForViewer(DEMO_B, friendshipState, msgState, PROFILES, true);
  assert.equal(listB.length, 1);
  assert.equal(listB[0].messages.length, 2);
  assert.equal(listB[0].messages[0].text, 'Tin 1 trước khi xóa');
  assert.equal(listB[0].messages[1].text, 'Tin 2 trước khi xóa');

  // Now B sends a brand-new message -> A sees the conversation reappear with ONLY the new message!
  const sentNew = sendDirectMessage(msgState, friendshipState, DEMO_B, DEMO_A, 'Tin mới sau khi A xóa', 14_000);
  // Note: even if clock skew passes 14_000 < 15_000, sendDirectMessage enforces monotonic > deletedBeforeAt!
  assert.equal(sentNew.ok, true);
  msgState = sentNew.state;

  const listAAfterNew = getVisibleConversationsForViewer(DEMO_A, friendshipState, msgState, PROFILES, true);
  assert.equal(listAAfterNew.length, 1);
  assert.equal(listAAfterNew[0].messages.length, 1);
  assert.equal(listAAfterNew[0].messages[0].text, 'Tin mới sau khi A xóa');

  // B now sees all 3 messages
  const listBAfterNew = getVisibleConversationsForViewer(DEMO_B, friendshipState, msgState, PROFILES, true);
  assert.equal(listBAfterNew[0].messages.length, 3);
});

test('Blocking user locks messaging both ways, preserves read-only history, hides blocker identity from blocked user, and ends active 3-min room', () => {
  const t0 = 1_700_000_000_000;
  let friendshipState = makeFriendsState([[DEMO_A, DEMO_B]], t0);
  let msgState = createInitialDemoMessagingState();
  let rtState = createInitialDemoRealtimeState(t0);

  // Exchange messages before block
  msgState = sendDirectMessage(msgState, friendshipState, DEMO_A, DEMO_B, 'Chào cậu nhé', t0 + 1000).state;
  msgState = sendDirectMessage(msgState, friendshipState, DEMO_B, DEMO_A, 'Chào cậu!', t0 + 2000).state;

  // Start an active 3-min challenge room between A and B
  rtState = updateUserPresence(rtState, DEMO_A, 'ready_for_chat', PROFILES[DEMO_A].name, t0 + 3000).state;
  rtState = updateUserPresence(rtState, DEMO_B, 'ready_for_chat', PROFILES[DEMO_B].name, t0 + 3000).state;

  const invRes = sendInstantChatInvite(
    rtState,
    friendshipState,
    DEMO_A,
    DEMO_B,
    PROFILES[DEMO_B].name,
    t0 + 4000,
    PROFILES
  );
  assert.equal(invRes.ok, true);
  rtState = invRes.state;

  const accRes = respondToInstantInvite(
    rtState,
    invRes.invite!.id,
    DEMO_B,
    'accept',
    PROFILES[DEMO_B].name,
    PROFILES[DEMO_A].name,
    t0 + 5000,
    PROFILES
  );
  assert.equal(accRes.ok, true);
  rtState = accRes.state;

  const bEnter = confirmEnterChallengeRoom(rtState, invRes.invite!.id, DEMO_B, 'Điểm chung', ['Cầu lông'], t0 + 6000);
  assert.equal(bEnter.ok, true);
  rtState = bEnter.state;

  const aEnter = confirmEnterChallengeRoom(rtState, invRes.invite!.id, DEMO_A, 'Điểm chung', ['Cầu lông'], t0 + 7000);
  assert.equal(aEnter.ok, true);
  rtState = aEnter.state;
  assert.equal(rtState.activeRoom?.status, 'active');

  // Now A blocks B!
  friendshipState = blockUserInState(friendshipState, DEMO_A, DEMO_B, t0 + 10_000);
  rtState = cancelRealtimeActivityOnBlock(rtState, DEMO_A, DEMO_B, t0 + 10_000);

  // 1. Relationship is blocked, directional helper distinguishes blocker vs blocked
  assert.equal(resolveFriendshipStatus(DEMO_A, DEMO_B, friendshipState), 'blocked');
  assert.equal(resolveFriendshipStatus(DEMO_B, DEMO_A, friendshipState), 'blocked');
  assert.equal(getBlockRelation(DEMO_A, DEMO_B, friendshipState.blocks), 'blocked_by_me');
  assert.equal(getBlockRelation(DEMO_B, DEMO_A, friendshipState.blocks), 'blocked_by_other');

  // 2. Active 3-minute room is cleanly ended with endedReason='blocked' and inChallenge reset
  assert.equal(rtState.activeRoom?.status, 'ended');
  assert.equal(rtState.activeRoom?.endedReason, 'blocked');
  assert.equal(rtState.presenceByUserId[DEMO_A].inChallenge, false);
  assert.equal(rtState.presenceByUserId[DEMO_B].inChallenge, false);

  // 3. Old chat history is NOT auto-deleted for either A or B (read-only view!)
  assert.equal(getVisibleMessagesForViewer(msgState, DEMO_A, DEMO_B).length, 2);
  assert.equal(getVisibleMessagesForViewer(msgState, DEMO_B, DEMO_A).length, 2);

  // 4. Both sides are blocked from sending messages (A gets explicit copy, B gets neutral copy!)
  const sendByA = sendDirectMessage(msgState, friendshipState, DEMO_A, DEMO_B, 'Thử gửi từ A', t0 + 11_000);
  assert.equal(sendByA.ok, false);
  assert.match(sendByA.error || '', /Bạn đã chặn/);

  const sendByB = sendDirectMessage(msgState, friendshipState, DEMO_B, DEMO_A, 'Thử gửi từ B', t0 + 12_000);
  assert.equal(sendByB.ok, false);
  assert.equal(sendByB.error, 'Hiện không thể liên hệ hoặc gửi tin nhắn cho tài khoản này.');
  assert.doesNotMatch(sendByB.error || '', /chặn bạn|bị chặn/i);

  // 5. Friend requests and 3-min challenge invites are blocked from both sides (neutral for B)
  const frFromB = sendFriendRequest(friendshipState, DEMO_B, DEMO_A, PROFILES[DEMO_A].name, t0 + 13_000);
  assert.equal(frFromB.ok, false);
  assert.doesNotMatch(frFromB.error || '', /chặn bạn|bị chặn/i);

  const inviteFromB = checkCanSendInstantInvite(
    DEMO_B,
    DEMO_A,
    friendshipState,
    rtState,
    PROFILES[DEMO_A].name,
    t0 + 13_000
  );
  assert.equal(inviteFromB.allowed, false);
  assert.equal(
    inviteFromB.reason,
    'Hiện không thể gửi lời mời trò chuyện tới tài khoản này.'
  );
  assert.doesNotMatch(inviteFromB.reason || '', /chặn bạn|bị chặn/i);

  // 6. Settings blocked list shows B ONLY for A, NOT for B
  assert.equal(getBlockedRecordsByViewer(DEMO_A, friendshipState).length, 1);
  assert.equal(getBlockedRecordsByViewer(DEMO_B, friendshipState).length, 0);
});

test('Unblocking user resets status to not_friends (never auto-restores friendship) and allows fresh friend request', () => {
  const t0 = 1_700_000_000_000;
  let friendshipState = makeFriendsState([[DEMO_A, DEMO_B]], t0);
  friendshipState = blockUserInState(friendshipState, DEMO_A, DEMO_B, t0 + 70_000);
  assert.equal(resolveFriendshipStatus(DEMO_A, DEMO_B, friendshipState), 'blocked');

  // Unblock by A
  friendshipState = unblockUserInState(friendshipState, DEMO_A, DEMO_B);

  assert.equal(getBlockRelation(DEMO_A, DEMO_B, friendshipState.blocks), 'none');
  assert.equal(resolveFriendshipStatus(DEMO_A, DEMO_B, friendshipState), 'not_friends');
  assert.equal(resolveFriendshipStatus(DEMO_B, DEMO_A, friendshipState), 'not_friends');
  assert.equal(getBlockedRecordsByViewer(DEMO_A, friendshipState).length, 0);

  // Messaging still blocked while not_friends
  const msgState = createInitialDemoMessagingState();
  const tryChat = sendDirectMessage(msgState, friendshipState, DEMO_A, DEMO_B, 'Nhắn thử khi chưa kết bạn', t0 + 75_000);
  assert.equal(tryChat.ok, false);

  // Fresh friend request works from B -> A and A can accept!
  const frRes = sendFriendRequest(friendshipState, DEMO_B, DEMO_A, PROFILES[DEMO_A].name, t0 + 80_000);
  assert.equal(frRes.ok, true);
  const accRes = acceptFriendRequest(
    frRes.state,
    frRes.request!.id,
    DEMO_A,
    PROFILES[DEMO_A].name,
    PROFILES[DEMO_B].name,
    t0 + 81_000
  );
  assert.equal(accRes.ok, true);
  assert.equal(resolveFriendshipStatus(DEMO_A, DEMO_B, accRes.state), 'friends');
});

test('Demo persistence snapshot preserves messages, pins, deletes, and blocks across reload', () => {
  const t0 = 1_700_000_000_000;
  const friendshipState = makeFriendsState([[DEMO_A, DEMO_B]], t0);
  let msgState = createInitialDemoMessagingState();
  msgState = sendDirectMessage(msgState, friendshipState, DEMO_A, DEMO_B, 'Tin nhắn bền vững', t0 + 90_000).state;
  msgState = togglePinConversation(msgState, DEMO_A, DEMO_B, t0 + 91_000).state;
  msgState = deleteConversationForViewer(msgState, DEMO_B, DEMO_A, t0 + 92_000);

  const rawJson = serializeDemoSnapshot({
    enabled: true,
    activePersona: 'demo-a',
    state: friendshipState,
    realtime: createInitialDemoRealtimeState(t0 + 90_000),
    messaging: msgState,
  });

  const parsed = parsePersistedDemoSnapshot(rawJson);
  assert.ok(parsed);
  const restoredMsg = sanitizePersistedMessagingState(parsed.messaging);

  // A still sees pinned conversation + 1 message
  const listA = getVisibleConversationsForViewer(DEMO_A, parsed.state, restoredMsg, PROFILES, true);
  assert.equal(listA.length, 1);
  assert.equal(listA[0].pinned, true);
  assert.equal(listA[0].messages[0].text, 'Tin nhắn bền vững');

  // B still has deleted view (0 conversations)
  const listB = getVisibleConversationsForViewer(DEMO_B, parsed.state, restoredMsg, PROFILES, true);
  assert.equal(listB.length, 0);
});
