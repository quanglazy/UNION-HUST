import assert from 'node:assert/strict';
import test from 'node:test';
import {
  FriendshipStoreState,
  RealtimeChatStoreState,
  StudentProfile,
  UserPresenceRecord,
} from '../types/union';
import {
  MAX_QUICK_CHALLENGE_TOPICS,
  normalizeQuickChallengeTopics,
  selectRandomChallengeMatch,
  toggleQuickChallengeTopic,
} from './challengeMatchLogic';

function makeProfile(
  id: string,
  overrides: Partial<StudentProfile> = {}
): StudentProfile {
  return {
    id,
    name: `Sinh viên ${id}`,
    university: 'Đại học Bách khoa Hà Nội (HUST)',
    faculty: 'Trường CNTT&TT (SoICT)',
    year: 'K68',
    avatar: '',
    bio: 'Sinh viên HUST',
    interests: ['Xem phim'],
    courses: ['Giải tích I'],
    purposes: ['Kết bạn mới'],
    matchReason: 'Cùng học tại HUST',
    ...overrides,
  };
}

function makePresence(
  userId: string,
  preset: 'online' | 'ready' | 'offline' | 'busy' | 'in_challenge' = 'ready'
): UserPresenceRecord {
  return {
    userId,
    online: preset !== 'offline',
    readyForChat: preset === 'ready',
    busy: preset === 'busy',
    inChallenge: preset === 'in_challenge',
    updatedAt: Date.now(),
  };
}

const emptyFriendshipState: FriendshipStoreState = {
  requests: [],
  friendPairs: [],
  blocks: [],
  notifications: [],
};

const emptyRealtimeState: RealtimeChatStoreState = {
  presenceByUserId: {},
  invites: [],
  activeRoom: null,
  cooldowns: [],
  notices: [],
  icebreakerCards: [],
  safetyReports: [],
};

test('normalizeQuickChallengeTopics deduplicates, trims, and caps at max 3 without mutating input', () => {
  const fullProfileInterests = [
    'Xem phim',
    'Âm nhạc',
    'Cầu lông',
    'Chạy bộ',
    'Đọc sách',
  ];
  const normalized = normalizeQuickChallengeTopics([
    '  Xem phim ',
    'Xem phim',
    'Âm nhạc',
    '',
    'Cầu lông',
    'Chạy bộ',
  ]);
  assert.deepEqual(normalized, ['Xem phim', 'Âm nhạc', 'Cầu lông']);
  assert.equal(normalized.length, MAX_QUICK_CHALLENGE_TOPICS);
  assert.equal(fullProfileInterests.length, 5);
});

test('toggleQuickChallengeTopic enforces max 3 topics and permits deselecting', () => {
  const step1 = toggleQuickChallengeTopic(['Xem phim', 'Âm nhạc'], 'Cầu lông');
  assert.equal(step1.limitReached, false);
  assert.deepEqual(step1.next, ['Xem phim', 'Âm nhạc', 'Cầu lông']);

  const step2 = toggleQuickChallengeTopic(step1.next, 'Chạy bộ');
  assert.equal(step2.limitReached, true);
  assert.deepEqual(step2.next, ['Xem phim', 'Âm nhạc', 'Cầu lông']);

  const step3 = toggleQuickChallengeTopic(step2.next, 'Âm nhạc');
  assert.equal(step3.limitReached, false);
  assert.deepEqual(step3.next, ['Xem phim', 'Cầu lông']);
});

test('selectRandomChallengeMatch excludes self, blocked (both ways), hidden, invite-disabled, and in-challenge users', () => {
  const viewer = makeProfile('me', {
    interests: ['Âm nhạc'],
    courses: ['IT3011'],
  });
  const candidates = [
    viewer,
    makeProfile('blocked-by-me', { interests: ['Âm nhạc'], courses: ['IT3011'] }),
    makeProfile('blocked-me', { interests: ['Âm nhạc'], courses: ['IT3011'] }),
    makeProfile('hidden-user', { interests: ['Âm nhạc'], courses: ['IT3011'] }),
    makeProfile('invites-off', { interests: ['Âm nhạc'], courses: ['IT3011'] }),
    makeProfile('in-room', { interests: ['Âm nhạc'], courses: ['IT3011'] }),
    makeProfile('valid-user', {
      interests: ['Nhiếp ảnh'],
      courses: ['Vật lý đại cương I'],
      faculty: 'Trường Cơ khí (SME)',
    }),
  ];

  const friendshipState: FriendshipStoreState = {
    ...emptyFriendshipState,
    blocks: [
      { blockerId: 'me', blockedId: 'blocked-by-me', createdAt: 1700000000000 },
      { blockerId: 'blocked-me', blockedId: 'me', createdAt: 1700000000000 },
    ],
  };

  const result = selectRandomChallengeMatch({
    viewer,
    candidates,
    friendshipState,
    realtimeState: emptyRealtimeState,
    hiddenIds: ['hidden-user'],
    quickTopics: ['Âm nhạc'],
    getPresence: (id) =>
      id === 'in-room' ? makePresence(id, 'in_challenge') : makePresence(id, 'ready'),
    isAllowedToReceiveInvite: (id) => id !== 'invites-off',
  });

  assert.equal(result.eligibleCount, 1);
  assert.equal(result.partner?.id, 'valid-user');
  assert.equal(result.hadCommonGround, false);
  assert.ok(result.matchSummary.includes('ngẫu nhiên'));
});

test('selectRandomChallengeMatch prioritizes shared quick topics & courses over generic candidates', () => {
  const viewer = makeProfile('me', {
    interests: ['Xem phim', 'Cầu lông'],
    courses: ['Giải tích I', 'IT3011'],
  });
  const generic = makeProfile('u-generic', {
    faculty: 'Trường Kinh tế (SEM)',
    interests: ['Đọc sách'],
    courses: ['Kinh tế vi mô'],
  });
  const sharedCourseOnly = makeProfile('u-course', {
    faculty: 'Trường Điện - Điện tử (SEEE)',
    interests: ['Đọc sách'],
    courses: ['IT3011'],
  });
  const sharedTopicAndCourse = makeProfile('u-best', {
    faculty: 'Trường CNTT&TT (SoICT)',
    interests: ['Cầu lông', 'Xem phim'],
    courses: ['IT3011'],
  });

  const result = selectRandomChallengeMatch({
    viewer,
    candidates: [generic, sharedCourseOnly, sharedTopicAndCourse],
    friendshipState: emptyFriendshipState,
    realtimeState: emptyRealtimeState,
    hiddenIds: [],
    quickTopics: ['Cầu lông'],
    getPresence: (id) => makePresence(id, 'ready'),
    isAllowedToReceiveInvite: () => true,
  });

  assert.equal(result.partner?.id, 'u-best');
  assert.equal(result.hadCommonGround, true);
  assert.deepEqual(result.sharedQuickTopics, ['Cầu lông']);
  assert.deepEqual(result.sharedCourses, ['IT3011']);
  assert.ok(result.matchSummary.includes('Cầu lông'));
});

test('selectRandomChallengeMatch prefers Online/Ready tier over Offline candidates and supports reroll', () => {
  const viewer = makeProfile('me', {
    interests: ['Âm nhạc'],
    courses: ['Giải tích I'],
  });
  const offlineBest = makeProfile('u-offline', {
    interests: ['Âm nhạc'],
    courses: ['Giải tích I'],
  });
  const onlineA = makeProfile('u-online-a', {
    interests: ['Đọc sách'],
    courses: ['Đại số'],
  });
  const onlineB = makeProfile('u-online-b', {
    interests: ['Đọc sách'],
    courses: ['Đại số'],
  });

  const first = selectRandomChallengeMatch({
    viewer,
    candidates: [offlineBest, onlineA],
    friendshipState: emptyFriendshipState,
    realtimeState: emptyRealtimeState,
    hiddenIds: [],
    quickTopics: ['Âm nhạc'],
    getPresence: (id) =>
      id === 'u-offline' ? makePresence(id, 'offline') : makePresence(id, 'online'),
    isAllowedToReceiveInvite: () => true,
  });
  assert.equal(first.partner?.id, 'u-online-a');

  const rerolled = selectRandomChallengeMatch({
    viewer,
    candidates: [onlineA, onlineB],
    friendshipState: emptyFriendshipState,
    realtimeState: emptyRealtimeState,
    hiddenIds: [],
    quickTopics: ['Âm nhạc'],
    getPresence: (id) => makePresence(id, 'ready'),
    isAllowedToReceiveInvite: () => true,
    excludePartnerId: 'u-online-a',
  });
  assert.equal(rerolled.partner?.id, 'u-online-b');
});

test('selectRandomChallengeMatch returns null partner when no eligible candidates exist', () => {
  const viewer = makeProfile('me');
  const result = selectRandomChallengeMatch({
    viewer,
    candidates: [viewer, makeProfile('hidden-1')],
    friendshipState: emptyFriendshipState,
    realtimeState: emptyRealtimeState,
    hiddenIds: ['hidden-1'],
    quickTopics: ['Xem phim'],
    getPresence: (id) => makePresence(id, 'ready'),
    isAllowedToReceiveInvite: () => true,
  });

  assert.equal(result.partner, null);
  assert.equal(result.eligibleCount, 0);
  assert.equal(result.matchSummary, '');
});
