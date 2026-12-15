import { ASSETS, HUST_UNIVERSITY_NAME } from '../data/mockData.ts';
import type {
  AccountPrivacySettings,
  AppNotificationItem,
  BlockRelation,
  DemoPersonaId,
  DemoProfileOverride,
  FeedPost,
  FriendBlockRecord,
  FriendNotificationRecord,
  FriendRequestRecord,
  FriendshipStatus,
  FriendshipStoreState,
  MessagingStoreState,
  RealtimeChatStoreState,
  StudentProfile,
} from '../types/union.ts';
import { sanitizeDemoFeedPosts } from './feedLogic.ts';
import { sanitizeDemoNotifications } from './notificationLogic.ts';

export const DEMO_FRIENDSHIP_STORAGE_KEY = 'union_hust_demo_friendship_v1';

export const DEMO_ACCOUNT_PROFILES: Record<DemoPersonaId, StudentProfile> = {
  'demo-a': {
    id: 'demo-a',
    name: 'Minh Anh (Demo A)',
    email: 'minhanh.demo@sis.hust.edu.vn',
    year: 'K69',
    university: HUST_UNIVERSITY_NAME,
    faculty: 'Trường Công nghệ Thông tin & Truyền thông (SoICT)',
    courses: ['ITSS2 (IT4549)', 'Cấu trúc dữ liệu & Giải thuật'],
    avatar: ASSETS.minhAnh,
    bio: 'Tài khoản mô phỏng Demo A (SoICT K69). Thích xem phim indie, nghe nhạc lo-fi và đánh cầu lông cuối tuần ở Bách khoa.',
    interests: ['Xem phim', 'Âm nhạc', 'Cầu lông', 'Lập trình'],
    purposes: ['Tìm bạn trò chuyện', 'Học nhóm cùng tiến bộ'],
    matchReason: 'Tài khoản Demo A để thử nghiệm luồng kết bạn hai chiều',
    isSimulated: true,
  },
  'demo-b': {
    id: 'demo-b',
    name: 'Quang Huy (Demo B)',
    email: 'quanghuy.demo@sis.hust.edu.vn',
    year: 'K68',
    university: HUST_UNIVERSITY_NAME,
    faculty: 'Trường Công nghệ Thông tin & Truyền thông (SoICT)',
    courses: ['ITSS2 (IT4549)', 'Tiếng Nhật chuyên ngành'],
    avatar: ASSETS.quangHuy,
    bio: 'Tài khoản mô phỏng Demo B (SoICT K68). Hay làm lab ở D9, cuối tuần rủ bạn HUST đi xem phim và ôn tiếng Nhật ở thư viện Tạ Quang Bửu.',
    interests: ['Xem phim', 'Âm nhạc', 'Lập trình', 'Học tiếng Nhật'],
    purposes: ['Tìm bạn trò chuyện', 'Học nhóm cùng tiến bộ'],
    matchReason: 'Cùng là sinh viên SoICT HUST và chung 3 sở thích',
    isSimulated: true,
  },
};

export function canonicalFriendPairKey(a: string, b: string): string {
  return a < b ? `${a}::${b}` : `${b}::${a}`;
}

export function createInitialStandardFriendshipState(
  _now = Date.now()
): FriendshipStoreState {
  // Real accounts ALWAYS start clean with zero fake friends, zero fake incoming requests,
  // and zero fake notifications. Sample interactive relations live strictly in Demo A ↔ B.
  return {
    requests: [],
    friendPairs: [],
    blocks: [],
    notifications: [],
  };
}

export function createInitialDemoFriendshipState(
  _now = Date.now()
): FriendshipStoreState {
  // Clean demo state: Demo A and Demo B start NOT friends yet, so A -> B -> Accept/Decline can be tested end-to-end.
  // Thảo Linh starts connected to neither so the random friend-only empty state can also be observed before making friends!
  return {
    requests: [],
    friendPairs: [],
    blocks: [],
    notifications: [],
  };
}

export function isBlockedBetween(
  userA: string,
  userB: string,
  blocks: FriendBlockRecord[]
): boolean {
  return blocks.some(
    (b) =>
      (b.blockerId === userA && b.blockedId === userB) ||
      (b.blockerId === userB && b.blockedId === userA)
  );
}

export function getBlockRelation(
  viewerId: string,
  targetId: string,
  blocks: FriendBlockRecord[]
): BlockRelation {
  if (!viewerId || !targetId || viewerId === targetId) return 'none';
  if (blocks.some((b) => b.blockerId === viewerId && b.blockedId === targetId)) {
    return 'blocked_by_me';
  }
  if (blocks.some((b) => b.blockerId === targetId && b.blockedId === viewerId)) {
    return 'blocked_by_other';
  }
  return 'none';
}

export function getBlockedRecordsByViewer(
  viewerId: string,
  state: FriendshipStoreState
): FriendBlockRecord[] {
  return state.blocks
    .filter((b) => b.blockerId === viewerId)
    .sort((a, b) => b.createdAt - a.createdAt);
}

export function resolveFriendshipStatus(
  viewerId: string,
  targetId: string,
  state: FriendshipStoreState
): FriendshipStatus {
  if (!viewerId || !targetId || viewerId === targetId) {
    return 'not_friends';
  }
  if (isBlockedBetween(viewerId, targetId, state.blocks)) {
    return 'blocked';
  }
  const pairKey = canonicalFriendPairKey(viewerId, targetId);
  if (state.friendPairs.includes(pairKey)) {
    return 'friends';
  }
  const pendingOutgoing = state.requests.find(
    (r) =>
      r.status === 'pending' &&
      r.senderId === viewerId &&
      r.receiverId === targetId
  );
  if (pendingOutgoing) {
    return 'request_sent';
  }
  const pendingIncoming = state.requests.find(
    (r) =>
      r.status === 'pending' &&
      r.senderId === targetId &&
      r.receiverId === viewerId
  );
  if (pendingIncoming) {
    return 'request_received';
  }
  return 'not_friends';
}

export function findPendingRequestBetween(
  viewerId: string,
  targetId: string,
  state: FriendshipStoreState
): FriendRequestRecord | null {
  return (
    state.requests.find(
      (r) =>
        r.status === 'pending' &&
        ((r.senderId === viewerId && r.receiverId === targetId) ||
          (r.senderId === targetId && r.receiverId === viewerId))
    ) || null
  );
}

export function getReceivedFriendRequests(
  viewerId: string,
  state: FriendshipStoreState
): FriendRequestRecord[] {
  return state.requests
    .filter(
      (r) =>
        r.receiverId === viewerId &&
        r.status === 'pending' &&
        !isBlockedBetween(viewerId, r.senderId, state.blocks)
    )
    .sort((a, b) => b.createdAt - a.createdAt);
}

export function getSentFriendRequests(
  viewerId: string,
  state: FriendshipStoreState
): FriendRequestRecord[] {
  return state.requests
    .filter(
      (r) =>
        r.senderId === viewerId &&
        !isBlockedBetween(viewerId, r.receiverId, state.blocks)
    )
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export function getFriendIdsForUser(
  viewerId: string,
  state: FriendshipStoreState
): string[] {
  const result: string[] = [];
  for (const pair of state.friendPairs) {
    const [a, b] = pair.split('::');
    if (!a || !b) continue;
    const other = a === viewerId ? b : b === viewerId ? a : null;
    if (other && !isBlockedBetween(viewerId, other, state.blocks)) {
      result.push(other);
    }
  }
  return result;
}

export function canStartThreeMinuteChallenge(
  viewerId: string,
  targetId: string,
  state: FriendshipStoreState
): boolean {
  if (!viewerId || !targetId || viewerId === targetId) return false;
  return !isBlockedBetween(viewerId, targetId, state.blocks);
}

export function canOpenDirectChatWith(
  viewerId: string,
  targetId: string,
  state: FriendshipStoreState
): boolean {
  if (!viewerId || !targetId || viewerId === targetId) return false;
  return resolveFriendshipStatus(viewerId, targetId, state) === 'friends';
}

export function getEligibleRandomChallengeFriends(
  viewerId: string,
  allProfiles: StudentProfile[],
  state: FriendshipStoreState,
  hiddenIds: string[] = []
): StudentProfile[] {
  const hiddenSet = new Set(hiddenIds);
  return allProfiles.filter(
    (p) =>
      p.id !== viewerId &&
      !hiddenSet.has(p.id) &&
      canStartThreeMinuteChallenge(viewerId, p.id, state)
  );
}

export function pickRandomFriendForChallenge(
  viewerId: string,
  allProfiles: StudentProfile[],
  state: FriendshipStoreState,
  hiddenIds: string[] = [],
  excludePartnerId?: string | null,
  randomValue = Math.random()
): StudentProfile | null {
  const eligible = getEligibleRandomChallengeFriends(
    viewerId,
    allProfiles,
    state,
    hiddenIds
  );
  if (eligible.length === 0) return null;
  if (eligible.length === 1) return eligible[0];

  const pool = excludePartnerId
    ? eligible.filter((p) => p.id !== excludePartnerId)
    : eligible;
  const finalPool = pool.length > 0 ? pool : eligible;
  const clamped = Math.min(0.999999, Math.max(0, randomValue));
  return finalPool[Math.floor(clamped * finalPool.length)];
}

export interface FriendshipActionResult {
  ok: boolean;
  state: FriendshipStoreState;
  error?: string;
  message?: string;
  request?: FriendRequestRecord;
}

export function sendFriendRequest(
  state: FriendshipStoreState,
  senderId: string,
  receiverId: string,
  receiverName: string,
  now = Date.now()
): FriendshipActionResult {
  if (!senderId || !receiverId) {
    return {
      ok: false,
      state,
      error: 'Không xác định được người nhận lời mời kết bạn.',
    };
  }
  if (senderId === receiverId) {
    return {
      ok: false,
      state,
      error: 'Bạn không thể gửi lời mời kết bạn tới chính mình.',
    };
  }
  const blockRel = getBlockRelation(senderId, receiverId, state.blocks);
  if (blockRel === 'blocked_by_me') {
    return {
      ok: false,
      state,
      error:
        'Bạn đã chặn người dùng này. Hãy bỏ chặn trong Cài đặt nếu muốn gửi lời mời kết bạn lại.',
    };
  }
  if (blockRel === 'blocked_by_other') {
    return {
      ok: false,
      state,
      error: 'Hiện không thể gửi lời mời kết bạn tới tài khoản này.',
    };
  }
  const status = resolveFriendshipStatus(senderId, receiverId, state);
  if (status === 'friends') {
    return {
      ok: false,
      state,
      error: `Bạn và ${receiverName} đã là bạn bè trên UNION HUST.`,
    };
  }
  if (status === 'request_sent') {
    return {
      ok: false,
      state,
      error: `Bạn đã gửi lời mời kết bạn tới ${receiverName} và đang chờ chấp nhận.`,
    };
  }
  if (status === 'request_received') {
    return {
      ok: false,
      state,
      error: `${receiverName} đã gửi lời mời kết bạn cho bạn. Hãy chọn Chấp nhận để kết nối ngay.`,
    };
  }

  const newRequest: FriendRequestRecord = {
    id: `fr-${senderId}-${receiverId}-${now}`,
    senderId,
    receiverId,
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };

  return {
    ok: true,
    request: newRequest,
    message: `Đã gửi lời mời kết bạn tới ${receiverName}.`,
    state: {
      ...state,
      requests: [newRequest, ...state.requests],
    },
  };
}

export function acceptFriendRequest(
  state: FriendshipStoreState,
  requestId: string,
  actorId: string,
  actorName: string,
  senderName: string,
  now = Date.now()
): FriendshipActionResult {
  const req = state.requests.find((r) => r.id === requestId);
  if (!req || req.status !== 'pending') {
    return {
      ok: false,
      state,
      error: 'Lời mời kết bạn này không còn ở trạng thái chờ xử lý.',
    };
  }
  if (req.receiverId !== actorId) {
    return {
      ok: false,
      state,
      error: 'Chỉ người nhận mới có thể chấp nhận lời mời kết bạn này.',
    };
  }
  if (isBlockedBetween(req.senderId, req.receiverId, state.blocks)) {
    return {
      ok: false,
      state,
      error: 'Không thể chấp nhận lời mời vì một trong hai bên đã chặn nhau.',
    };
  }

  const pairKey = canonicalFriendPairKey(req.senderId, req.receiverId);
  const nextPairs = state.friendPairs.includes(pairKey)
    ? state.friendPairs
    : [pairKey, ...state.friendPairs];

  const senderNotification: FriendNotificationRecord = {
    id: `notif-acc-${requestId}-${now}`,
    recipientId: req.senderId,
    tone: 'success',
    text: `${actorName} đã chấp nhận lời mời kết bạn! Hai bạn đã mở khóa Nhắn tin và Thử thách 3 phút.`,
    createdAt: now,
    read: false,
  };

  return {
    ok: true,
    message: `Bạn và ${senderName} đã trở thành bạn bè! Đã mở khóa Nhắn tin và Thử thách 3 phút.`,
    state: {
      ...state,
      requests: state.requests.map((r) =>
        r.id === requestId ? { ...r, status: 'accepted', updatedAt: now } : r
      ),
      friendPairs: nextPairs,
      notifications: [senderNotification, ...state.notifications],
    },
  };
}

export function declineFriendRequest(
  state: FriendshipStoreState,
  requestId: string,
  actorId: string,
  actorName: string,
  senderName: string,
  now = Date.now()
): FriendshipActionResult {
  const req = state.requests.find((r) => r.id === requestId);
  if (!req || req.status !== 'pending') {
    return {
      ok: false,
      state,
      error: 'Lời mời kết bạn này không còn ở trạng thái chờ xử lý.',
    };
  }
  if (req.receiverId !== actorId) {
    return {
      ok: false,
      state,
      error: 'Chỉ người nhận mới có thể từ chối lời mời kết bạn này.',
    };
  }

  const senderNotification: FriendNotificationRecord = {
    id: `notif-dec-${requestId}-${now}`,
    recipientId: req.senderId,
    tone: 'neutral',
    text: `Lời mời kết bạn gửi tới ${actorName} hiện đã khép lại. Bạn có thể thoải mái khám phá các sinh viên HUST khác.`,
    createdAt: now,
    read: false,
  };

  return {
    ok: true,
    message: `Đã từ chối lời mời kết bạn của ${senderName}.`,
    state: {
      ...state,
      requests: state.requests.map((r) =>
        r.id === requestId ? { ...r, status: 'declined', updatedAt: now } : r
      ),
      notifications: [senderNotification, ...state.notifications],
    },
  };
}

export function cancelFriendRequest(
  state: FriendshipStoreState,
  requestId: string,
  actorId: string,
  receiverName: string,
  now = Date.now()
): FriendshipActionResult {
  const req = state.requests.find((r) => r.id === requestId);
  if (!req || req.status !== 'pending') {
    return {
      ok: false,
      state,
      error: 'Lời mời này đã được xử lý hoặc đã hủy trước đó.',
    };
  }
  if (req.senderId !== actorId) {
    return {
      ok: false,
      state,
      error: 'Chỉ người gửi mới có thể hủy lời mời kết bạn này.',
    };
  }

  return {
    ok: true,
    message: `Đã hủy lời mời kết bạn đã gửi tới ${receiverName}.`,
    state: {
      ...state,
      requests: state.requests.map((r) =>
        r.id === requestId ? { ...r, status: 'cancelled', updatedAt: now } : r
      ),
    },
  };
}

export function establishMutualConnectionFromChallenge(
  state: FriendshipStoreState,
  userA: string,
  userB: string,
  nameA: string,
  nameB: string,
  now = Date.now()
): {
  ok: boolean;
  alreadyFriends: boolean;
  state: FriendshipStoreState;
  error?: string;
} {
  if (!userA || !userB || userA === userB) {
    return { ok: false, alreadyFriends: false, state, error: 'Thông tin kết nối không hợp lệ.' };
  }
  if (isBlockedBetween(userA, userB, state.blocks)) {
    return {
      ok: false,
      alreadyFriends: false,
      state,
      error: 'Không thể kết nối vì một trong hai bên đã chặn nhau.',
    };
  }
  const pairKey = canonicalFriendPairKey(userA, userB);
  const alreadyFriends = state.friendPairs.includes(pairKey);
  const nextPairs = alreadyFriends ? state.friendPairs : [pairKey, ...state.friendPairs];

  const nextRequests = state.requests.map((r) =>
    r.status === 'pending' &&
    ((r.senderId === userA && r.receiverId === userB) ||
      (r.senderId === userB && r.receiverId === userA))
      ? { ...r, status: 'accepted' as const, updatedAt: now }
      : r
  );

  const newNotifications: FriendNotificationRecord[] = alreadyFriends
    ? []
    : [
        {
          id: `notif-chal-conn-${userA}-${userB}-${now}`,
          recipientId: userA,
          tone: 'success',
          text: `Bạn và ${nameB} cùng chọn tiếp tục kết nối sau Thử thách 3 phút! Đã mở khóa Nhắn tin.`,
          createdAt: now,
          read: false,
        },
        {
          id: `notif-chal-conn-${userB}-${userA}-${now}`,
          recipientId: userB,
          tone: 'success',
          text: `Bạn và ${nameA} cùng chọn tiếp tục kết nối sau Thử thách 3 phút! Đã mở khóa Nhắn tin.`,
          createdAt: now,
          read: false,
        },
      ];

  return {
    ok: true,
    alreadyFriends,
    state: {
      ...state,
      requests: nextRequests,
      friendPairs: nextPairs,
      notifications:
        newNotifications.length > 0
          ? [...newNotifications, ...state.notifications]
          : state.notifications,
    },
  };
}

export function blockUserInState(
  state: FriendshipStoreState,
  blockerId: string,
  blockedId: string,
  now = Date.now()
): FriendshipStoreState {
  if (!blockerId || !blockedId || blockerId === blockedId) return state;
  const pairKey = canonicalFriendPairKey(blockerId, blockedId);
  const alreadyBlocked = state.blocks.some(
    (b) => b.blockerId === blockerId && b.blockedId === blockedId
  );

  return {
    ...state,
    friendPairs: state.friendPairs.filter((p) => p !== pairKey),
    requests: state.requests.map((r) =>
      r.status === 'pending' &&
      ((r.senderId === blockerId && r.receiverId === blockedId) ||
        (r.senderId === blockedId && r.receiverId === blockerId))
        ? { ...r, status: 'cancelled', updatedAt: now }
        : r
    ),
    blocks: alreadyBlocked
      ? state.blocks
      : [...state.blocks, { blockerId, blockedId, createdAt: now }],
  };
}

export function unblockUserInState(
  state: FriendshipStoreState,
  blockerId: string,
  blockedId: string
): FriendshipStoreState {
  if (!blockerId || !blockedId || blockerId === blockedId) return state;
  // Removing a block strictly leaves the pair as not_friends (NEVER auto-restores friendship or cancelled requests).
  return {
    ...state,
    blocks: state.blocks.filter(
      (b) => !(b.blockerId === blockerId && b.blockedId === blockedId)
    ),
  };
}

export function markNotificationsReadForUser(
  state: FriendshipStoreState,
  recipientId: string
): FriendshipStoreState {
  return {
    ...state,
    notifications: state.notifications.map((n) =>
      n.recipientId === recipientId ? { ...n, read: true } : n
    ),
  };
}

export function formatRequestTimestamp(
  timestamp: number,
  now = Date.now()
): string {
  const diffSec = Math.max(0, Math.floor((now - timestamp) / 1000));
  if (diffSec < 60) return 'Vừa xong';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours} giờ trước`;

  const date = new Date(timestamp);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())} · ${pad(date.getDate())}/${pad(date.getMonth() + 1)}`;
}

export interface PersistedDemoSnapshot {
  enabled: boolean;
  activePersona: DemoPersonaId;
  state: FriendshipStoreState;
  realtime?: RealtimeChatStoreState;
  messaging?: MessagingStoreState;
  demoProfiles?: Partial<Record<DemoPersonaId, DemoProfileOverride>>;
  feedPosts?: FeedPost[];
  appNotifications?: AppNotificationItem[];
}

function sanitizeDemoProfileOverride(
  raw: unknown
): DemoProfileOverride | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Partial<DemoProfileOverride>;
  if (
    typeof obj.name !== 'string' ||
    typeof obj.year !== 'string' ||
    typeof obj.faculty !== 'string' ||
    typeof obj.bio !== 'string'
  ) {
    return undefined;
  }
  const courses = Array.isArray(obj.courses)
    ? obj.courses
        .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
        .slice(0, 10)
    : [];
  const interests = Array.isArray(obj.interests)
    ? obj.interests.filter((i): i is string => typeof i === 'string')
    : [];
  const purposes = Array.isArray(obj.purposes)
    ? obj.purposes.filter((p): p is string => typeof p === 'string')
    : [];

  // Strictly block storing base64 data URLs inside localStorage metadata
  const avatarPreset =
    typeof obj.avatarPreset === 'string' &&
    obj.avatarPreset.startsWith('/src/assets/')
      ? obj.avatarPreset
      : undefined;

  let privacy: Partial<AccountPrivacySettings> | undefined;
  if (obj.privacy && typeof obj.privacy === 'object') {
    const rawPriv = obj.privacy as Partial<AccountPrivacySettings>;
    privacy = {
      ...(typeof rawPriv.showInDiscover === 'boolean'
        ? { showInDiscover: rawPriv.showInDiscover }
        : {}),
      ...(typeof rawPriv.showEmailOnProfile === 'boolean'
        ? { showEmailOnProfile: rawPriv.showEmailOnProfile }
        : {}),
      ...(typeof rawPriv.allowChallengeInvites === 'boolean'
        ? { allowChallengeInvites: rawPriv.allowChallengeInvites }
        : {}),
    };
  }

  return {
    name: obj.name.trim().slice(0, 80),
    year: obj.year.trim().slice(0, 40),
    faculty: obj.faculty.trim().slice(0, 120),
    courses,
    bio: obj.bio.trim().slice(0, 280),
    interests,
    purposes,
    avatarPreset,
    hasCustomAvatarBlob: Boolean(obj.hasCustomAvatarBlob),
    showGalleryOnPublicProfile:
      typeof obj.showGalleryOnPublicProfile === 'boolean'
        ? obj.showGalleryOnPublicProfile
        : true,
    ...(privacy && Object.keys(privacy).length > 0 ? { privacy } : {}),
    updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : Date.now(),
  };
}

function sanitizeDemoProfilesMap(
  raw: unknown
): Partial<Record<DemoPersonaId, DemoProfileOverride>> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const record = raw as Record<string, unknown>;
  const out: Partial<Record<DemoPersonaId, DemoProfileOverride>> = {};
  const a = sanitizeDemoProfileOverride(record['demo-a']);
  const b = sanitizeDemoProfileOverride(record['demo-b']);
  if (a) out['demo-a'] = a;
  if (b) out['demo-b'] = b;
  return Object.keys(out).length > 0 ? out : undefined;
}

export function parsePersistedDemoSnapshot(
  raw: string | null
): PersistedDemoSnapshot | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PersistedDemoSnapshot>;
    if (!parsed || typeof parsed !== 'object') return null;
    const activePersona: DemoPersonaId =
      parsed.activePersona === 'demo-b' ? 'demo-b' : 'demo-a';
    const enabled = Boolean(parsed.enabled);
    const rawState = parsed.state;
    if (!rawState || typeof rawState !== 'object') return null;

    const requests: FriendRequestRecord[] = Array.isArray(rawState.requests)
      ? rawState.requests.filter(
          (r): r is FriendRequestRecord =>
            Boolean(r) &&
            typeof r.id === 'string' &&
            typeof r.senderId === 'string' &&
            typeof r.receiverId === 'string' &&
            ['pending', 'accepted', 'declined', 'cancelled'].includes(
              r.status
            ) &&
            typeof r.createdAt === 'number' &&
            typeof r.updatedAt === 'number'
        )
      : [];

    const friendPairs: string[] = Array.isArray(rawState.friendPairs)
      ? rawState.friendPairs.filter((p): p is string => typeof p === 'string')
      : [];

    const blocks: FriendBlockRecord[] = Array.isArray(rawState.blocks)
      ? rawState.blocks.filter(
          (b): b is FriendBlockRecord =>
            Boolean(b) &&
            typeof b.blockerId === 'string' &&
            typeof b.blockedId === 'string' &&
            typeof b.createdAt === 'number'
        )
      : [];

    const notifications: FriendNotificationRecord[] = Array.isArray(
      rawState.notifications
    )
      ? rawState.notifications.filter(
          (n): n is FriendNotificationRecord =>
            Boolean(n) &&
            typeof n.id === 'string' &&
            typeof n.recipientId === 'string' &&
            typeof n.text === 'string' &&
            (n.tone === 'success' || n.tone === 'neutral') &&
            typeof n.createdAt === 'number'
        )
      : [];

    return {
      enabled,
      activePersona,
      state: {
        requests,
        friendPairs,
        blocks,
        notifications,
      },
      realtime:
        parsed.realtime && typeof parsed.realtime === 'object'
          ? parsed.realtime
          : undefined,
      messaging:
        parsed.messaging && typeof parsed.messaging === 'object'
          ? parsed.messaging
          : undefined,
      demoProfiles: sanitizeDemoProfilesMap(parsed.demoProfiles),
      feedPosts: sanitizeDemoFeedPosts(parsed.feedPosts),
      appNotifications: sanitizeDemoNotifications(parsed.appNotifications),
    };
  } catch {
    return null;
  }
}

export function serializeDemoSnapshot(snapshot: PersistedDemoSnapshot): string {
  // Strictly stores ONLY non-sensitive local demo metadata (zero passwords, tokens, real account records, or base64 blobs)
  return JSON.stringify({
    enabled: snapshot.enabled,
    activePersona: snapshot.activePersona,
    state: snapshot.state,
    realtime: snapshot.realtime,
    messaging: snapshot.messaging,
    demoProfiles: sanitizeDemoProfilesMap(snapshot.demoProfiles),
    feedPosts: sanitizeDemoFeedPosts(snapshot.feedPosts),
    appNotifications: sanitizeDemoNotifications(snapshot.appNotifications),
  });
}

export interface FriendshipStatusLabelMeta {
  label: string;
  helperText: string;
  tone: 'neutral' | 'pending' | 'received' | 'friends' | 'blocked';
}

export function getFriendshipStatusMeta(
  status: FriendshipStatus,
  partnerName: string
): FriendshipStatusLabelMeta {
  switch (status) {
    case 'friends':
      return {
        label: 'Đã kết bạn',
        helperText: `Bạn và ${partnerName} đã là bạn bè trên UNION HUST. Đã mở khóa Nhắn tin và Thử thách 3 phút.`,
        tone: 'friends',
      };
    case 'request_sent':
      return {
        label: 'Đang chờ chấp nhận',
        helperText: `Đã gửi lời mời kết bạn tới ${partnerName}. Lời mời thông thường không cần đối phương online và không tự hết hạn sau 3 phút.`,
        tone: 'pending',
      };
    case 'request_received':
      return {
        label: 'Đã gửi lời mời cho bạn',
        helperText: `${partnerName} muốn kết bạn với bạn. Chấp nhận để mở khóa Nhắn tin, hoặc bắt đầu Thử thách 3 phút làm quen ngay.`,
        tone: 'received',
      };
    case 'blocked':
      return {
        label: 'Đã chặn',
        helperText: `Bạn không thể gửi lời mời kết bạn, thẻ mở lời hoặc trò chuyện 3 phút với hồ sơ đang bị chặn.`,
        tone: 'blocked',
      };
    case 'not_friends':
    default:
      return {
        label: 'Chưa kết bạn',
        helperText: `Bạn có thể mời ${partnerName} trò chuyện 3 phút ngay để làm quen (không cần kết bạn trước). Nhắn tin 1-1 sẽ mở khóa khi cả hai đồng ý kết nối.`,
        tone: 'neutral',
      };
  }
}
