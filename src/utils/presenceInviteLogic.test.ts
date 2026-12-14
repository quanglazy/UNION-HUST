import test from 'node:test';
import assert from 'node:assert/strict';
import { CHALLENGE_PROMPTS } from '../data/mockData';
import {
  blockUserInState,
  createInitialDemoFriendshipState,
  DEMO_ACCOUNT_PROFILES,
  establishMutualConnectionFromChallenge,
  resolveFriendshipStatus,
} from './friendshipLogic';
import {
  appendRoomMessage,
  buildPersonalizedPromptQuestion,
  cancelInstantInvite,
  cancelRealtimeActivityOnBlock,
  CHALLENGE_DURATION_MS,
  changeRoomPrompt,
  checkCanSendInstantInvite,
  createInitialDemoRealtimeState,
  DECISION_WAIT_DURATION_MS,
  dismissOfflineIcebreakerCard,
  endActiveChallengeRoom,
  fastForwardDecisionTimeout,
  fastForwardPendingInviteExpiry,
  fastForwardRoomExpiry,
  getIncomingIcebreakerCardsForUser,
  getPresenceDisplayStatus,
  getPresenceForUser,
  getPrivateDecisionView,
  getRemainingSeconds,
  getRoomActualDurationSeconds,
  getSentIcebreakerCardsForUser,
  getSharedCourses,
  INACTIVITY_NUDGE_MS,
  INVITE_COOLDOWN_MS,
  INVITE_DURATION_MS,
  isRoomInactiveForNudge,
  pickInitialPromptIndex,
  pickNextNonRepeatingPromptIndex,
  reconcileExpiredInvitesAndRooms,
  replyToOfflineIcebreakerCard,
  respondToInstantInvite,
  sanitizePersistedRealtimeState,
  selectTopChallengeTopics,
  sendInstantChatInvite,
  sendOfflineIcebreakerCard,
  simulateRoomInactivity,
  submitRoomConnectionDecision,
  submitSafetyReport,
  toggleRoomParticipantDisconnect,
  updateUserPresence,
} from './presenceInviteLogic';

test('Đợt 7: presence is independent per Demo user; Online non-friends CAN receive 3-min invites; Offline/Busy suggest Offline Icebreaker Cards', () => {
  const now = 1_700_000_000_000;
  const notFriends = createInitialDemoFriendshipState(now);
  const rt = createInitialDemoRealtimeState(now);

  assert.equal(getPresenceDisplayStatus(getPresenceForUser('demo-a', rt)), 'online');
  assert.equal(getPresenceDisplayStatus(getPresenceForUser('demo-b', rt)), 'online');

  // 1. Non-friends who are Online CAN receive direct 3-minute invite!
  const resOnline = checkCanSendInstantInvite('demo-a', 'demo-b', notFriends, rt, 'Demo B', now);
  assert.equal(resOnline.allowed, true);

  // Updating Demo A to ready_for_chat must NOT alter Demo B
  const updatedA = updateUserPresence(rt, 'demo-a', 'ready_for_chat', 'Minh Anh (Demo A)', now + 500);
  assert.equal(getPresenceDisplayStatus(getPresenceForUser('demo-a', updatedA.state)), 'ready_for_chat');
  assert.equal(getPresenceDisplayStatus(getPresenceForUser('demo-b', updatedA.state)), 'online');

  // 2. Offline -> cannot send instant invite, CAN send Offline Icebreaker Card
  const rtOffline = updateUserPresence(rt, 'demo-b', 'offline', 'Demo B', now).state;
  const resOffline = checkCanSendInstantInvite('demo-a', 'demo-b', notFriends, rtOffline, 'Demo B', now);
  assert.equal(resOffline.allowed, false);
  assert.equal(resOffline.canSendOfflineCard, true);
  assert.match(resOffline.reason || '', /Offline/);

  // 3. Busy -> cannot send instant invite, CAN send Offline Icebreaker Card
  const rtBusy = updateUserPresence(rt, 'demo-b', 'busy', 'Demo B', now).state;
  const resBusy = checkCanSendInstantInvite('demo-a', 'demo-b', notFriends, rtBusy, 'Demo B', now);
  assert.equal(resBusy.allowed, false);
  assert.equal(resBusy.canSendOfflineCard, true);
  assert.match(resBusy.reason || '', /Đang bận/);

  // 4. Blocked -> cannot send instant invite AND CANNOT send Offline Icebreaker Card
  const blockedFs = blockUserInState(notFriends, 'demo-a', 'demo-b', now);
  const resBlocked = checkCanSendInstantInvite('demo-a', 'demo-b', blockedFs, rt, 'Demo B', now);
  assert.equal(resBlocked.allowed, false);
  assert.equal(resBlocked.canSendOfflineCard, false);
});

test('Đợt 7: Direct Entry — A invites non-friend B -> B clicks Accept -> enters active 03:00 room IMMEDIATELY (no 60s Ready Room)', () => {
  const t0 = 1_700_000_000_000;
  const notFriends = createInitialDemoFriendshipState(t0);
  let rt = createInitialDemoRealtimeState(t0);

  // A sends direct 3-min invite to non-friend B
  const sent = sendInstantChatInvite(rt, notFriends, 'demo-a', 'demo-b', 'Quang Huy (Demo B)', t0, DEMO_ACCOUNT_PROFILES);
  assert.equal(sent.ok, true);
  assert.equal(sent.invite?.status, 'pending');
  assert.equal(sent.invite?.expiresAt, t0 + INVITE_DURATION_MS);
  rt = sent.state;

  // Duplicate invite prevented while pending
  const dup = sendInstantChatInvite(rt, notFriends, 'demo-a', 'demo-b', 'Quang Huy (Demo B)', t0 + 5000, DEMO_ACCOUNT_PROFILES);
  assert.equal(dup.ok, false);

  // Elapsed 45s -> remaining waiting time is 135s
  assert.equal(getRemainingSeconds(sent.invite!.expiresAt, t0 + 45_000), 135);

  // Shared courses & personalized prompt
  const sharedCourses = getSharedCourses(
    DEMO_ACCOUNT_PROFILES['demo-a'].courses,
    DEMO_ACCOUNT_PROFILES['demo-b'].courses
  );
  assert.ok(sharedCourses.length >= 1);
  const topics = selectTopChallengeTopics(
    DEMO_ACCOUNT_PROFILES['demo-a'].interests,
    DEMO_ACCOUNT_PROFILES['demo-b'].interests,
    [],
    3,
    DEMO_ACCOUNT_PROFILES['demo-a'].courses,
    DEMO_ACCOUNT_PROFILES['demo-b'].courses
  );
  const initIdx = pickInitialPromptIndex(CHALLENGE_PROMPTS, topics);
  const initQ = buildPersonalizedPromptQuestion(CHALLENGE_PROMPTS[initIdx], sharedCourses);

  // B accepts at t0 + 45s -> DIRECTLY creates active 03:00 room with zero Ready Room step!
  const accepted = respondToInstantInvite(
    rt,
    sent.invite!.id,
    'demo-b',
    'accept',
    'Quang Huy (Demo B)',
    'Minh Anh (Demo A)',
    t0 + 45_000,
    DEMO_ACCOUNT_PROFILES,
    {
      initialPromptCategory: CHALLENGE_PROMPTS[initIdx].category,
      initialPromptIndex: initIdx,
      initialPromptQuestion: initQ,
      selectedTopics: topics,
      sharedCourses,
      wasAlreadyFriends: false,
    }
  );
  assert.equal(accepted.ok, true);
  assert.equal(accepted.invite?.status, 'accepted');
  assert.ok(accepted.room, 'Active 3-minute room must start immediately upon Accept');
  assert.equal(accepted.invite?.roomId, accepted.room?.id);
  assert.equal(accepted.room?.startedAt, t0 + 45_000);
  assert.equal(accepted.room?.endsAt, t0 + 45_000 + CHALLENGE_DURATION_MS);
  assert.equal(getRemainingSeconds(accepted.room!.endsAt, t0 + 45_000), 180);
  assert.equal(accepted.room?.wasAlreadyFriends, false);
  assert.deepEqual(accepted.room?.sharedCourses, sharedCourses);
  assert.equal(getPresenceDisplayStatus(getPresenceForUser('demo-a', accepted.state)), 'in_challenge');
  assert.equal(getPresenceDisplayStatus(getPresenceForUser('demo-b', accepted.state)), 'in_challenge');

  // Messages + disconnect simulation + end room
  let roomState = appendRoomMessage(accepted.state, 'demo-a', 'Chào Huy!', t0 + 50_000);
  roomState = toggleRoomParticipantDisconnect(roomState, 'demo-b', 'Quang Huy (Demo B)', t0 + 55_000);
  assert.deepEqual(roomState.activeRoom?.disconnectedUserIds, ['demo-b']);

  const ended = endActiveChallengeRoom(roomState, 'demo-a', 'ended_early', t0 + 65_000);
  assert.equal(ended.activeRoom?.status, 'ended');
  assert.equal(getPresenceForUser('demo-a', ended).inChallenge, false);
  assert.equal(getPresenceForUser('demo-b', ended).inChallenge, false);
});

test('B declines -> neutral notice + 5-minute cooldown; A cancels -> closes both sides without cooldown', () => {
  const t0 = 1_700_000_000_000;
  const notFriends = createInitialDemoFriendshipState(t0);
  const rt = createInitialDemoRealtimeState(t0);

  // Test A cancels before B replies
  const sent1 = sendInstantChatInvite(rt, notFriends, 'demo-a', 'demo-b', 'Demo B', t0);
  assert.equal(sent1.ok, true);
  const cancelled = cancelInstantInvite(sent1.state, sent1.invite!.id, 'demo-a', 'Demo B', 'Demo A', t0 + 5000);
  assert.equal(cancelled.ok, true);
  assert.equal(cancelled.invite?.status, 'cancelled');

  // After cancel, A can invite again (cancel does NOT apply declined/expired cooldown)
  const sent2 = sendInstantChatInvite(cancelled.state, notFriends, 'demo-a', 'demo-b', 'Demo B', t0 + 10_000);
  assert.equal(sent2.ok, true);

  // B declines -> triggers 5-minute cooldown
  const declined = respondToInstantInvite(
    sent2.state,
    sent2.invite!.id,
    'demo-b',
    'decline',
    'Demo B',
    'Demo A',
    t0 + 20_000
  );
  assert.equal(declined.ok, true);
  assert.equal(declined.invite?.status, 'declined');
  assert.equal(declined.state.activeRoom, null);

  // Immediate re-invite blocked during 5-minute cooldown
  const blocked = sendInstantChatInvite(declined.state, notFriends, 'demo-a', 'demo-b', 'Demo B', t0 + 25_000);
  assert.equal(blocked.ok, false);
  assert.match(blocked.error || '', /04:55/);

  // After 5 minutes -> allowed again
  const allowedAfterCooldown = sendInstantChatInvite(
    declined.state,
    notFriends,
    'demo-a',
    'demo-b',
    'Demo B',
    t0 + 20_000 + INVITE_COOLDOWN_MS + 1000
  );
  assert.equal(allowedAfterCooldown.ok, true);
});

test('invite auto-expires after 03:00, cannot be accepted once expired, and B going Offline cancels pending invite', () => {
  const t0 = 1_700_000_000_000;
  const notFriends = createInitialDemoFriendshipState(t0);
  const rt = createInitialDemoRealtimeState(t0);

  // Case 1: B switches Offline while invite is pending -> cancels invite on both sides
  const sent1 = sendInstantChatInvite(rt, notFriends, 'demo-a', 'demo-b', 'Demo B', t0, DEMO_ACCOUNT_PROFILES);
  assert.equal(sent1.ok, true);
  const bWentOffline = updateUserPresence(sent1.state, 'demo-b', 'offline', 'Demo B', t0 + 10_000, DEMO_ACCOUNT_PROFILES);
  const invAfterOff = bWentOffline.state.invites.find((i) => i.id === sent1.invite!.id);
  assert.equal(invAfterOff?.status, 'cancelled');
  assert.equal(invAfterOff?.cancelReason, 'receiver_unavailable');

  // Case 2: Expiry after 3 minutes -> cannot be accepted, persists across serialization
  const rtOnlineAgain = updateUserPresence(bWentOffline.state, 'demo-b', 'online', 'Demo B', t0 + 20_000).state;
  const sent2 = sendInstantChatInvite(rtOnlineAgain, notFriends, 'demo-a', 'demo-b', 'Demo B', t0 + 20_000, DEMO_ACCOUNT_PROFILES);
  assert.equal(sent2.ok, true);

  // Persist & hydrate mid-countdown -> preserves exact expiresAt without resetting
  const hydrated = sanitizePersistedRealtimeState(JSON.parse(JSON.stringify(sent2.state)), t0 + 90_000);
  const hydratedInv = hydrated.invites.find((i) => i.id === sent2.invite!.id)!;
  assert.equal(getRemainingSeconds(hydratedInv.expiresAt, t0 + 90_000), 110);

  // Reach 03:00 -> status becomes expired
  const expiredState = reconcileExpiredInvitesAndRooms(hydrated, t0 + 20_000 + INVITE_DURATION_MS + 100, DEMO_ACCOUNT_PROFILES);
  assert.equal(expiredState.invites.find((i) => i.id === sent2.invite!.id)?.status, 'expired');

  // Attempt to accept expired invite MUST fail
  const lateAccept = respondToInstantInvite(
    expiredState,
    sent2.invite!.id,
    'demo-b',
    'accept',
    'Demo B',
    'Demo A',
    t0 + 20_000 + INVITE_DURATION_MS + 5000
  );
  assert.equal(lateAccept.ok, false);
  assert.match(lateAccept.error || '', /hết hạn/);

  // Fast-forward demo helper expires immediately
  const sent3 = sendInstantChatInvite(rtOnlineAgain, notFriends, 'demo-a', 'demo-b', 'Demo B', t0 + 500_000, DEMO_ACCOUNT_PROFILES);
  const ffState = fastForwardPendingInviteExpiry(sent3.state, sent3.invite!.id, t0 + 505_000, DEMO_ACCOUNT_PROFILES);
  assert.equal(ffState.invites.find((i) => i.id === sent3.invite!.id)?.status, 'expired');
});

test('Đợt 7: Offline Icebreaker Cards — send when Offline, reply when returning, dismiss, persist, and cancel on block', () => {
  const t0 = 1_700_000_000_000;
  const notFriends = createInitialDemoFriendshipState(t0);
  let rt = createInitialDemoRealtimeState(t0);
  rt = updateUserPresence(rt, 'demo-b', 'offline', 'Quang Huy (Demo B)', t0).state;

  // Empty answer rejected
  const emptyRes = sendOfflineIcebreakerCard(
    rt,
    notFriends,
    {
      senderId: 'demo-a',
      receiverId: 'demo-b',
      senderName: 'Minh Anh (Demo A)',
      receiverName: 'Quang Huy (Demo B)',
      category: 'Môn học chung HUST',
      question: 'Bạn thấy môn Giải tích 1 học thế nào?',
      senderAnswer: '   ',
    },
    t0 + 1_000
  );
  assert.equal(emptyRes.ok, false);

  // Valid send when B is Offline
  const sent = sendOfflineIcebreakerCard(
    rt,
    notFriends,
    {
      senderId: 'demo-a',
      receiverId: 'demo-b',
      senderName: 'Minh Anh (Demo A)',
      receiverName: 'Quang Huy (Demo B)',
      category: 'Môn học chung HUST',
      question: 'Bạn thấy môn Giải tích 1 học thế nào?',
      senderAnswer: 'Mình vừa qua phần tích phân, hơi căng nhưng vui!',
    },
    t0 + 2_000
  );
  assert.equal(sent.ok, true);
  assert.ok(sent.card);
  assert.equal(getIncomingIcebreakerCardsForUser('demo-b', sent.state, notFriends).length, 1);
  assert.equal(getSentIcebreakerCardsForUser('demo-a', sent.state, notFriends).length, 1);
  // B's presence MUST NOT be faked to Online
  assert.equal(getPresenceDisplayStatus(getPresenceForUser('demo-b', sent.state)), 'offline');

  // Persists across reload
  const reloaded = sanitizePersistedRealtimeState(JSON.parse(JSON.stringify(sent.state)), t0 + 3_000);
  assert.equal(getIncomingIcebreakerCardsForUser('demo-b', reloaded, notFriends).length, 1);

  // B returns and replies
  const replied = replyToOfflineIcebreakerCard(
    reloaded,
    notFriends,
    sent.card!.id,
    'demo-b',
    'Quang Huy (Demo B)',
    'Mình cũng vậy, hôm nào ôn chung thư viện Tạ Quang Bửu nhé!',
    t0 + 10_000
  );
  assert.equal(replied.ok, true);
  assert.equal(replied.card?.status, 'replied');
  assert.equal(replied.card?.receiverReply, 'Mình cũng vậy, hôm nào ôn chung thư viện Tạ Quang Bửu nhé!');

  // Blocking cancels/dismisses cards and blocks sending new ones
  const afterBlockRt = cancelRealtimeActivityOnBlock(replied.state, 'demo-a', 'demo-b', t0 + 12_000);
  const blockedFs = blockUserInState(notFriends, 'demo-a', 'demo-b', t0 + 12_000);
  assert.equal(getIncomingIcebreakerCardsForUser('demo-b', afterBlockRt, blockedFs).length, 0);
  const blockedSend = sendOfflineIcebreakerCard(
    afterBlockRt,
    blockedFs,
    {
      senderId: 'demo-a',
      receiverId: 'demo-b',
      senderName: 'Minh Anh',
      receiverName: 'Quang Huy',
      category: 'Phim',
      question: 'Phim gần đây?',
      senderAnswer: 'Your Name',
    },
    t0 + 13_000
  );
  assert.equal(blockedSend.ok, false);

  // Dismiss helper works cleanly
  const dismissed = dismissOfflineIcebreakerCard(sent.state, sent.card!.id, 'demo-b');
  assert.equal(getIncomingIcebreakerCardsForUser('demo-b', dismissed, notFriends).length, 0);
});

test('Đợt 7: Private Mutual Connection Decision — zero leakage on 1-sided/pass, auto-connect only when BOTH choose connect', () => {
  const t0 = 1_700_000_000_000;
  const notFriends = createInitialDemoFriendshipState(t0);
  const rt = createInitialDemoRealtimeState(t0);

  const sent = sendInstantChatInvite(rt, notFriends, 'demo-a', 'demo-b', 'Demo B', t0, DEMO_ACCOUNT_PROFILES);
  const acc = respondToInstantInvite(
    sent.state,
    sent.invite!.id,
    'demo-b',
    'accept',
    'Demo B',
    'Demo A',
    t0 + 1_000,
    DEMO_ACCOUNT_PROFILES,
    {
      initialPromptCategory: 'Điểm chung',
      initialPromptIndex: 0,
      initialPromptQuestion: CHALLENGE_PROMPTS[0].question,
      selectedTopics: ['Xem phim'],
      wasAlreadyFriends: false,
    }
  );
  const ended = endActiveChallengeRoom(acc.state, 'demo-a', 'ended_early', t0 + 60_000);

  // Initially both see 'undecided' within 3-minute decision window
  assert.equal(getPrivateDecisionView(ended.activeRoom, 'demo-a', t0 + 61_000).outcome, 'undecided');
  assert.equal(getPrivateDecisionView(ended.activeRoom, 'demo-b', t0 + 61_000).outcome, 'undecided');

  // Case A: A chooses 'connect', B has not decided yet -> A sees 'waiting_privately', B STILL sees 'undecided' (zero leak!)
  const aConnect = submitRoomConnectionDecision(ended, notFriends, 'demo-a', 'connect', t0 + 65_000);
  assert.equal(aConnect.ok, true);
  assert.equal(aConnect.mutualJustFormed, false);
  assert.equal(aConnect.closedWithoutConsensusJustNow, false);
  assert.equal(getPrivateDecisionView(aConnect.state.activeRoom, 'demo-a', t0 + 66_000).outcome, 'waiting_privately');
  assert.equal(getPrivateDecisionView(aConnect.state.activeRoom, 'demo-b', t0 + 66_000).outcome, 'undecided');

  // Case B (1-sided): B chooses 'pass' -> BOTH see 'closed_politely' (NEVER leaks B declined!), mutualJustFormed === false
  const bPass = submitRoomConnectionDecision(aConnect.state, notFriends, 'demo-b', 'pass', t0 + 70_000);
  assert.equal(bPass.ok, true);
  assert.equal(bPass.mutualJustFormed, false);
  assert.equal(bPass.closedWithoutConsensusJustNow, true);
  assert.equal(getPrivateDecisionView(bPass.state.activeRoom, 'demo-a', t0 + 71_000).outcome, 'closed_politely');
  assert.equal(getPrivateDecisionView(bPass.state.activeRoom, 'demo-b', t0 + 71_000).outcome, 'closed_politely');

  // Case C (Mutual): From the waiting state where A chose 'connect', B also chooses 'connect' -> mutualJustFormed === true!
  const bConnect = submitRoomConnectionDecision(aConnect.state, notFriends, 'demo-b', 'connect', t0 + 72_000);
  assert.equal(bConnect.ok, true);
  assert.equal(bConnect.mutualJustFormed, true);
  assert.equal(bConnect.closedWithoutConsensusJustNow, false);
  assert.equal(bConnect.partnerId, 'demo-a');
  assert.equal(getPrivateDecisionView(bConnect.state.activeRoom, 'demo-a', t0 + 73_000).outcome, 'mutual_connected');
  assert.equal(getPrivateDecisionView(bConnect.state.activeRoom, 'demo-b', t0 + 73_000).outcome, 'mutual_connected');

  // Auto-connect in friendship store unlocks friendship on both sides
  const updatedFsRes = establishMutualConnectionFromChallenge(
    notFriends,
    'demo-b',
    'demo-a',
    'Demo B',
    'Demo A',
    t0 + 72_000
  );
  assert.equal(resolveFriendshipStatus('demo-a', 'demo-b', updatedFsRes.state), 'friends');

  // Reload preserves connectionDecisions, decisionFinalOutcome and mutualConnectedAt even far later
  const reloaded = sanitizePersistedRealtimeState(JSON.parse(JSON.stringify(bConnect.state)), t0 + 80_000);
  assert.equal(getPrivateDecisionView(reloaded.activeRoom, 'demo-a', t0 + 999_999).outcome, 'mutual_connected');
  assert.equal(getPrivateDecisionView(reloaded.activeRoom, 'demo-b', t0 + 999_999).outcome, 'mutual_connected');
});

test('Đợt 7 Active Room & Safety: non-repeating prompt change without timer reset, A-B messaging, 30s inactivity, safety report, exact duration', () => {
  const t0 = 1_700_000_000_000;
  const notFriends = createInitialDemoFriendshipState(t0);
  const rt = createInitialDemoRealtimeState(t0);

  const topics = selectTopChallengeTopics(['Xem phim', 'Âm nhạc', 'Cầu lông'], ['Âm nhạc', 'Lập trình', 'Xem phim'], ['Đọc sách'], 3);
  assert.deepEqual(topics, ['Âm nhạc', 'Xem phim', 'Đọc sách']);

  const initialIdx = pickInitialPromptIndex(CHALLENGE_PROMPTS, topics);
  const initialPrompt = CHALLENGE_PROMPTS[initialIdx];

  const sent = sendInstantChatInvite(rt, notFriends, 'demo-a', 'demo-b', 'Demo B', t0, DEMO_ACCOUNT_PROFILES);
  const acc = respondToInstantInvite(
    sent.state,
    sent.invite!.id,
    'demo-b',
    'accept',
    'Demo B',
    'Demo A',
    t0 + 1_000,
    DEMO_ACCOUNT_PROFILES,
    {
      initialPromptCategory: initialPrompt.category,
      initialPromptIndex: initialIdx,
      initialPromptQuestion: initialPrompt.question,
      selectedTopics: topics,
      wasAlreadyFriends: false,
    }
  );
  assert.ok(acc.room);
  let roomState = acc.state;
  const originalStartedAt = roomState.activeRoom!.startedAt;
  const originalEndsAt = roomState.activeRoom!.endsAt;

  // Before 30s -> NOT inactive; at 30s -> inactive nudge triggers
  assert.equal(isRoomInactiveForNudge(roomState.activeRoom, originalStartedAt + 10_000), false);
  assert.equal(isRoomInactiveForNudge(roomState.activeRoom, originalStartedAt + INACTIVITY_NUDGE_MS), true);

  // Demo simulate inactivity helper works immediately
  const simInactive = simulateRoomInactivity(roomState, originalStartedAt + 5_000);
  assert.equal(isRoomInactiveForNudge(simInactive.activeRoom, originalStartedAt + 5_000), true);

  // Empty & rapid duplicate messages blocked; A <-> B exchange works
  roomState = appendRoomMessage(simInactive, 'demo-a', '   ', originalStartedAt + 6_000);
  assert.equal(roomState.activeRoom!.messages.filter((m) => m.senderId !== 'system').length, 0);

  roomState = appendRoomMessage(roomState, 'demo-a', 'Chào Huy nhé!', originalStartedAt + 6_000);
  assert.equal(isRoomInactiveForNudge(roomState.activeRoom, originalStartedAt + 6_500), false);
  assert.equal(roomState.activeRoom!.messages.filter((m) => m.senderId !== 'system').length, 1);

  roomState = appendRoomMessage(roomState, 'demo-a', 'Chào Huy nhé!', originalStartedAt + 6_500);
  assert.equal(roomState.activeRoom!.messages.filter((m) => m.senderId !== 'system').length, 1);

  roomState = appendRoomMessage(roomState, 'demo-b', 'Chào Minh Anh, mình thích phim Ghibli lắm!', originalStartedAt + 12_000);
  assert.equal(roomState.activeRoom!.messages.filter((m) => m.senderId !== 'system').length, 2);

  // Changing question cycles through ALL prompts without repeating & NEVER resets startedAt/endsAt
  const seenIndices = new Set<number>([roomState.activeRoom!.promptIndex]);
  for (let i = 1; i < CHALLENGE_PROMPTS.length; i++) {
    const nextIdx = pickNextNonRepeatingPromptIndex(
      CHALLENGE_PROMPTS,
      roomState.activeRoom!.promptIndex,
      roomState.activeRoom!.usedPromptIndices,
      roomState.activeRoom!.selectedTopics
    );
    assert.equal(seenIndices.has(nextIdx), false, `Prompt index ${nextIdx} should not repeat before cycling all prompts`);
    seenIndices.add(nextIdx);
    const p = CHALLENGE_PROMPTS[nextIdx];
    roomState = changeRoomPrompt(roomState, nextIdx, p.category, p.question, originalStartedAt + 15_000 + i * 1000);
  }
  assert.equal(seenIndices.size, CHALLENGE_PROMPTS.length);
  assert.equal(roomState.activeRoom!.startedAt, originalStartedAt);
  assert.equal(roomState.activeRoom!.endsAt, originalEndsAt);

  // Safety report records cleanly & persists across reload
  const reported = submitSafetyReport(
    roomState,
    {
      reporterId: 'demo-a',
      targetId: 'demo-b',
      reason: 'Ngôn từ không phù hợp',
      details: 'Kiểm thử tính năng báo cáo trong phòng 3 phút',
      context: 'challenge_room',
    },
    originalStartedAt + 35_000
  );
  assert.equal(reported.ok, true);
  assert.equal(reported.state.safetyReports.length, 1);

  const reloaded = sanitizePersistedRealtimeState(JSON.parse(JSON.stringify(reported.state)), originalStartedAt + 40_000);
  assert.equal(reloaded.safetyReports.length, 1);
  assert.equal(reloaded.activeRoom?.endsAt, originalEndsAt);

  // Early end computes exact chatted duration & blocks post-end messages
  const endedEarly = endActiveChallengeRoom(reloaded, 'demo-a', 'ended_early', originalStartedAt + 75_000);
  assert.equal(endedEarly.activeRoom?.status, 'ended');
  assert.equal(getRoomActualDurationSeconds(endedEarly.activeRoom!, originalStartedAt + 90_000), 75);
  const blockedPostEnd = appendRoomMessage(endedEarly, 'demo-b', 'Tin nhắn sau khi đóng phòng', originalStartedAt + 76_000);
  assert.equal(blockedPostEnd.activeRoom?.messages.length, endedEarly.activeRoom?.messages.length);

  // Natural expiry ends room exactly once and computes full 180s duration
  const ffExpired = fastForwardRoomExpiry(reloaded, originalStartedAt + 50_000, DEMO_ACCOUNT_PROFILES);
  assert.equal(ffExpired.activeRoom?.status, 'ended');
  assert.equal(ffExpired.activeRoom?.endedReason, 'completed');
  assert.equal(getRoomActualDurationSeconds(ffExpired.activeRoom!, originalStartedAt + 60_000), 180);
  const reconciledAgain = reconcileExpiredInvitesAndRooms(ffExpired, originalStartedAt + 65_000, DEMO_ACCOUNT_PROFILES);
  assert.equal(reconciledAgain, ffExpired);
});

test('Đợt 8: turning off allowChallengeInvites privacy blocks 3-minute challenge invites', () => {
  const t0 = 1_700_000_000_000;
  const friendship = createInitialDemoFriendshipState(t0);
  const rt = createInitialDemoRealtimeState(t0);

  const eligibility = checkCanSendInstantInvite(
    'demo-a',
    'demo-b',
    friendship,
    rt,
    'Quang Huy',
    t0,
    { targetAllowsChallengeInvites: false }
  );
  assert.equal(eligibility.allowed, false);
  assert.equal(eligibility.canSendOfflineCard, false);
  assert.match(eligibility.reason || '', /tạm tắt nhận lời mời/i);

  const attempt = sendInstantChatInvite(
    rt,
    friendship,
    'demo-a',
    'demo-b',
    'Quang Huy',
    t0,
    DEMO_ACCOUNT_PROFILES,
    { targetAllowsChallengeInvites: false }
  );
  assert.equal(attempt.ok, false);
  assert.match(attempt.error || '', /tạm tắt nhận lời mời/i);
});

test('Đợt 10.1: Post-challenge decision matrix (A pass + B connect, both pass, 3-minute timeout, zero leakage, reload persistence)', () => {
  const t0 = 1_700_000_000_000;
  const notFriends = createInitialDemoFriendshipState(t0);
  const rt = createInitialDemoRealtimeState(t0);

  const sent = sendInstantChatInvite(rt, notFriends, 'demo-a', 'demo-b', 'Demo B', t0, DEMO_ACCOUNT_PROFILES);
  const acc = respondToInstantInvite(
    sent.state,
    sent.invite!.id,
    'demo-b',
    'accept',
    'Demo B',
    'Demo A',
    t0 + 1_000,
    DEMO_ACCOUNT_PROFILES,
    {
      initialPromptCategory: 'Điểm chung',
      initialPromptIndex: 0,
      initialPromptQuestion: CHALLENGE_PROMPTS[0].question,
      selectedTopics: ['Xem phim'],
      wasAlreadyFriends: false,
    }
  );
  const endedAt = t0 + 60_000;
  const ended = endActiveChallengeRoom(acc.state, 'demo-a', 'ended_early', endedAt);
  assert.equal(ended.activeRoom?.decisionExpiresAt, endedAt + DECISION_WAIT_DURATION_MS);

  // 1. A chooses 'pass' first -> A MUST wait ('waiting_privately'), B MUST still see 'undecided' (zero leakage!)
  const aPass = submitRoomConnectionDecision(ended, notFriends, 'demo-a', 'pass', endedAt + 5_000);
  assert.equal(aPass.ok, true);
  assert.equal(aPass.mutualJustFormed, false);
  assert.equal(aPass.closedWithoutConsensusJustNow, false);
  assert.equal(getPrivateDecisionView(aPass.state.activeRoom, 'demo-a', endedAt + 6_000).outcome, 'waiting_privately');
  assert.equal(getPrivateDecisionView(aPass.state.activeRoom, 'demo-b', endedAt + 6_000).outcome, 'undecided');

  // 2. B then chooses 'connect' -> BOTH immediately finalize as 'closed_politely', NO friendship formed
  const bConnectAfterAPass = submitRoomConnectionDecision(aPass.state, notFriends, 'demo-b', 'connect', endedAt + 12_000);
  assert.equal(bConnectAfterAPass.ok, true);
  assert.equal(bConnectAfterAPass.mutualJustFormed, false);
  assert.equal(bConnectAfterAPass.closedWithoutConsensusJustNow, true);
  assert.equal(bConnectAfterAPass.state.activeRoom?.decisionFinalOutcome, 'closed_politely');
  assert.equal(getPrivateDecisionView(bConnectAfterAPass.state.activeRoom, 'demo-a', endedAt + 13_000).outcome, 'closed_politely');
  assert.equal(getPrivateDecisionView(bConnectAfterAPass.state.activeRoom, 'demo-b', endedAt + 13_000).outcome, 'closed_politely');
  // Even after 3-minute window passes, finalized 'closed_politely' stays 'closed_politely' (never turns into 'timed_out')
  assert.equal(
    getPrivateDecisionView(bConnectAfterAPass.state.activeRoom, 'demo-a', endedAt + DECISION_WAIT_DURATION_MS + 60_000).outcome,
    'closed_politely'
  );
  // Reload preserves closed_politely cleanly
  const reloadedClosed = sanitizePersistedRealtimeState(
    JSON.parse(JSON.stringify(bConnectAfterAPass.state)),
    endedAt + 20_000
  );
  assert.equal(reloadedClosed.activeRoom?.decisionFinalOutcome, 'closed_politely');
  assert.equal(getPrivateDecisionView(reloadedClosed.activeRoom, 'demo-a', endedAt + 20_000).outcome, 'closed_politely');

  // 3. Both choose 'pass' -> BOTH finalize as 'closed_politely'
  const bPassAfterAPass = submitRoomConnectionDecision(aPass.state, notFriends, 'demo-b', 'pass', endedAt + 14_000);
  assert.equal(bPassAfterAPass.ok, true);
  assert.equal(bPassAfterAPass.mutualJustFormed, false);
  assert.equal(bPassAfterAPass.closedWithoutConsensusJustNow, true);
  assert.equal(getPrivateDecisionView(bPassAfterAPass.state.activeRoom, 'demo-a', endedAt + 15_000).outcome, 'closed_politely');
  assert.equal(getPrivateDecisionView(bPassAfterAPass.state.activeRoom, 'demo-b', endedAt + 15_000).outcome, 'closed_politely');

  // 4. Timeout after 3 minutes when only A chose 'connect' and B did NOT respond
  const aConnect = submitRoomConnectionDecision(ended, notFriends, 'demo-a', 'connect', endedAt + 5_000);
  const timedOutByReconcile = reconcileExpiredInvitesAndRooms(
    aConnect.state,
    endedAt + DECISION_WAIT_DURATION_MS,
    DEMO_ACCOUNT_PROFILES
  );
  assert.equal(timedOutByReconcile.activeRoom?.decisionFinalOutcome, 'timed_out');
  assert.equal(getPrivateDecisionView(timedOutByReconcile.activeRoom, 'demo-a', endedAt + DECISION_WAIT_DURATION_MS + 1_000).outcome, 'timed_out');
  assert.equal(getPrivateDecisionView(timedOutByReconcile.activeRoom, 'demo-b', endedAt + DECISION_WAIT_DURATION_MS + 1_000).outcome, 'timed_out');

  // Late submission by B after timeout MUST be rejected and NEVER form friendship
  const lateB = submitRoomConnectionDecision(
    timedOutByReconcile,
    notFriends,
    'demo-b',
    'connect',
    endedAt + DECISION_WAIT_DURATION_MS + 5_000
  );
  assert.equal(lateB.ok, false);
  assert.equal(lateB.mutualJustFormed, false);
  assert.equal(lateB.view?.outcome, 'timed_out');
  assert.equal(resolveFriendshipStatus('demo-a', 'demo-b', notFriends), 'not_friends');

  // 5. Demo fast-forward helper cleanly finalizes timeout when nobody responded yet
  const ffTimeout = fastForwardDecisionTimeout(ended, endedAt + 10_000, DEMO_ACCOUNT_PROFILES);
  assert.equal(ffTimeout.activeRoom?.decisionFinalOutcome, 'timed_out');
  const reloadedTimeout = sanitizePersistedRealtimeState(
    JSON.parse(JSON.stringify(ffTimeout)),
    endedAt + 15_000
  );
  assert.equal(reloadedTimeout.activeRoom?.decisionFinalOutcome, 'timed_out');
  assert.equal(getPrivateDecisionView(reloadedTimeout.activeRoom, 'demo-a', endedAt + 15_000).outcome, 'timed_out');
  assert.equal(getPrivateDecisionView(reloadedTimeout.activeRoom, 'demo-b', endedAt + 15_000).outcome, 'timed_out');
});


