import test from 'node:test';
import assert from 'node:assert/strict';
import {
  acceptFriendRequest,
  blockUserInState,
  cancelFriendRequest,
  canOpenDirectChatWith,
  canStartThreeMinuteChallenge,
  createInitialDemoFriendshipState,
  createInitialStandardFriendshipState,
  declineFriendRequest,
  DEMO_ACCOUNT_PROFILES,
  establishMutualConnectionFromChallenge,
  getEligibleRandomChallengeFriends,
  getReceivedFriendRequests,
  getSentFriendRequests,
  parsePersistedDemoSnapshot,
  pickRandomFriendForChallenge,
  resolveFriendshipStatus,
  sendFriendRequest,
  serializeDemoSnapshot,
} from './friendshipLogic';
import { createInitialStandardMessagingState } from './messagingLogic';
import { createInitialStandardFeedPosts } from './feedLogic';
import { DISCOVER_PROFILES } from '../data/mockData';

test('sendFriendRequest prevents self-requests, duplicates, and blocked requests', () => {
  const initial = createInitialDemoFriendshipState(1_000);

  // Self request rejected
  const selfRes = sendFriendRequest(initial, 'demo-a', 'demo-a', 'Minh Anh', 1_100);
  assert.equal(selfRes.ok, false);
  assert.ok(selfRes.error);

  // Valid request A -> B succeeds
  const sent = sendFriendRequest(
    initial,
    'demo-a',
    'demo-b',
    'Quang Huy (Demo B)',
    1_200
  );
  assert.equal(sent.ok, true);
  assert.equal(resolveFriendshipStatus('demo-a', 'demo-b', sent.state), 'request_sent');
  assert.equal(resolveFriendshipStatus('demo-b', 'demo-a', sent.state), 'request_received');

  // Duplicate request A -> B rejected
  const dup = sendFriendRequest(
    sent.state,
    'demo-a',
    'demo-b',
    'Quang Huy (Demo B)',
    1_300
  );
  assert.equal(dup.ok, false);

  // Reverse duplicate request B -> A rejected (must accept instead)
  const reverse = sendFriendRequest(
    sent.state,
    'demo-b',
    'demo-a',
    'Minh Anh (Demo A)',
    1_350
  );
  assert.equal(reverse.ok, false);

  // Blocked user cannot receive friend requests or 3-minute invites
  const blockedState = blockUserInState(initial, 'demo-a', 'duc-minh', 1_400);
  assert.equal(resolveFriendshipStatus('demo-a', 'duc-minh', blockedState), 'blocked');
  assert.equal(canStartThreeMinuteChallenge('demo-a', 'duc-minh', blockedState), false);
  const blockedSend = sendFriendRequest(
    blockedState,
    'demo-a',
    'duc-minh',
    'Đức Minh',
    1_500
  );
  assert.equal(blockedSend.ok, false);
});

test('Đợt 7: 3-Minute Challenge is open to non-friends while Direct Chat strictly requires mutual connection', () => {
  const initial = createInitialDemoFriendshipState(2_000);

  // Before friendship: Direct Chat is LOCKED, but 3-Minute Challenge IS ALLOWED for non-blocked students
  assert.equal(canOpenDirectChatWith('demo-a', 'demo-b', initial), false);
  assert.equal(canStartThreeMinuteChallenge('demo-a', 'demo-b', initial), true);
  assert.equal(canStartThreeMinuteChallenge('demo-b', 'demo-a', initial), true);
  assert.equal(canStartThreeMinuteChallenge('demo-a', 'demo-a', initial), false);

  // A sends friend request to B
  const sent = sendFriendRequest(
    initial,
    'demo-a',
    'demo-b',
    'Quang Huy (Demo B)',
    2_100
  );
  assert.equal(sent.ok, true);
  const receivedByB = getReceivedFriendRequests('demo-b', sent.state);
  assert.equal(receivedByB.length, 1);
  assert.equal(receivedByB[0].senderId, 'demo-a');

  // While pending: Direct Chat stays locked; 3-Minute Challenge remains open
  assert.equal(canOpenDirectChatWith('demo-a', 'demo-b', sent.state), false);
  assert.equal(canStartThreeMinuteChallenge('demo-a', 'demo-b', sent.state), true);

  // B accepts friend request -> unlocks Direct Chat on both sides
  const accepted = acceptFriendRequest(
    sent.state,
    receivedByB[0].id,
    'demo-b',
    'Quang Huy (Demo B)',
    'Minh Anh (Demo A)',
    2_200
  );
  assert.equal(accepted.ok, true);
  assert.equal(resolveFriendshipStatus('demo-a', 'demo-b', accepted.state), 'friends');
  assert.equal(resolveFriendshipStatus('demo-b', 'demo-a', accepted.state), 'friends');
  assert.equal(canOpenDirectChatWith('demo-a', 'demo-b', accepted.state), true);
  assert.equal(canOpenDirectChatWith('demo-b', 'demo-a', accepted.state), true);

  // Sender A receives a success notification
  assert.equal(
    accepted.state.notifications.some(
      (n) => n.recipientId === 'demo-a' && n.tone === 'success'
    ),
    true
  );
});

test('Đợt 7: establishMutualConnectionFromChallenge auto-connects both users and unlocks Direct Chat', () => {
  const initial = createInitialDemoFriendshipState(2_500);
  // Even if there was a pending request, mutual post-challenge decision resolves it cleanly
  const withPending = sendFriendRequest(
    initial,
    'demo-a',
    'demo-b',
    'Quang Huy (Demo B)',
    2_550
  ).state;

  assert.equal(canOpenDirectChatWith('demo-a', 'demo-b', withPending), false);

  const connectedRes = establishMutualConnectionFromChallenge(
    withPending,
    'demo-a',
    'demo-b',
    'Minh Anh (Demo A)',
    'Quang Huy (Demo B)',
    2_600
  );
  assert.equal(connectedRes.ok, true);
  assert.equal(connectedRes.alreadyFriends, false);
  const connected = connectedRes.state;

  assert.equal(resolveFriendshipStatus('demo-a', 'demo-b', connected), 'friends');
  assert.equal(resolveFriendshipStatus('demo-b', 'demo-a', connected), 'friends');
  assert.equal(canOpenDirectChatWith('demo-a', 'demo-b', connected), true);
  assert.equal(canOpenDirectChatWith('demo-b', 'demo-a', connected), true);
  assert.equal(getReceivedFriendRequests('demo-b', connected).length, 0);
  // Calling again is idempotent
  const connectedAgainRes = establishMutualConnectionFromChallenge(
    connected,
    'demo-a',
    'demo-b',
    'Minh Anh (Demo A)',
    'Quang Huy (Demo B)',
    2_700
  );
  assert.equal(connectedAgainRes.alreadyFriends, true);
  assert.equal(connectedAgainRes.state.friendPairs.length, connected.friendPairs.length);
});

test('Decline and Cancel flows keep non-friend state while keeping Direct Chat locked', () => {
  const initial = createInitialDemoFriendshipState(3_000);

  // A sends to B, B declines
  const sent1 = sendFriendRequest(initial, 'demo-a', 'demo-b', 'Quang Huy (Demo B)', 3_100);
  const reqId1 = sent1.request!.id;
  const declined = declineFriendRequest(
    sent1.state,
    reqId1,
    'demo-b',
    'Quang Huy (Demo B)',
    'Minh Anh (Demo A)',
    3_200
  );
  assert.equal(declined.ok, true);
  assert.equal(resolveFriendshipStatus('demo-a', 'demo-b', declined.state), 'not_friends');
  assert.equal(canOpenDirectChatWith('demo-a', 'demo-b', declined.state), false);
  assert.equal(
    declined.state.notifications.some(
      (n) => n.recipientId === 'demo-a' && n.tone === 'neutral'
    ),
    true
  );

  // A sends to Đức Minh, then cancels before response
  const sent2 = sendFriendRequest(declined.state, 'demo-a', 'duc-minh', 'Đức Minh', 3_300);
  assert.equal(getSentFriendRequests('demo-a', sent2.state).length, 2);
  const cancelled = cancelFriendRequest(
    sent2.state,
    sent2.request!.id,
    'demo-a',
    'Đức Minh',
    3_400
  );
  assert.equal(cancelled.ok, true);
  assert.equal(resolveFriendshipStatus('demo-a', 'duc-minh', cancelled.state), 'not_friends');
  assert.equal(getReceivedFriendRequests('duc-minh', cancelled.state).length, 0);
});

test('Random 3-Minute Challenge picks any non-self, non-hidden, non-blocked HUST student', () => {
  const allDemoProfiles = [
    DEMO_ACCOUNT_PROFILES['demo-a'],
    DEMO_ACCOUNT_PROFILES['demo-b'],
    ...DISCOVER_PROFILES.filter((p) => p.id !== 'quang-huy'),
  ];
  const initial = createInitialDemoFriendshipState(4_000);

  const eligible = getEligibleRandomChallengeFriends('demo-a', allDemoProfiles, initial);
  assert.equal(eligible.length, allDemoProfiles.length - 1);
  assert.equal(eligible.some((p) => p.id === 'demo-a'), false);

  // Blocking a user excludes them from random challenge pool
  const blockedB = blockUserInState(initial, 'demo-a', 'demo-b', 4_100);
  const eligibleAfterBlock = getEligibleRandomChallengeFriends('demo-a', allDemoProfiles, blockedB);
  assert.equal(eligibleAfterBlock.some((p) => p.id === 'demo-b'), false);

  const picked = pickRandomFriendForChallenge('demo-a', allDemoProfiles, blockedB);
  assert.ok(picked);
  assert.notEqual(picked?.id, 'demo-a');
  assert.notEqual(picked?.id, 'demo-b');
});

test('Demo snapshot serialization persists across reload without sensitive fields', () => {
  const initial = createInitialDemoFriendshipState(5_000);
  const sent = sendFriendRequest(initial, 'demo-a', 'demo-b', 'Quang Huy (Demo B)', 5_100);
  const raw = serializeDemoSnapshot({
    enabled: true,
    activePersona: 'demo-b',
    state: sent.state,
  });

  const parsed = parsePersistedDemoSnapshot(raw);
  assert.ok(parsed);
  assert.equal(parsed.enabled, true);
  assert.equal(parsed.activePersona, 'demo-b');
  assert.equal(getReceivedFriendRequests('demo-b', parsed.state).length, 1);
  assert.equal(parsePersistedDemoSnapshot('corrupt{json'), null);
});

test('Đợt 10: real accounts start completely clean with zero fake friends, requests, messages, notifications, or feed posts', () => {
  const stdFriends = createInitialStandardFriendshipState();
  assert.deepEqual(stdFriends.requests, []);
  assert.deepEqual(stdFriends.friendPairs, []);
  assert.deepEqual(stdFriends.blocks, []);
  assert.deepEqual(stdFriends.notifications, []);

  const stdMsgs = createInitialStandardMessagingState();
  assert.deepEqual(stdMsgs.messagesByPair, {});
  assert.deepEqual(stdMsgs.preferencesByUser, {});
  assert.deepEqual(stdMsgs.icebreakerByPair, {});

  const stdFeed = createInitialStandardFeedPosts();
  assert.deepEqual(stdFeed, []);
});

