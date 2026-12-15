/**
 * B2 – Chuyển dữ liệu xã hội từ Backend (PostgreSQL) sang các kiểu mà giao diện hiện có đang dùng
 * (FriendshipStoreState, AppNotificationItem, UserPresenceRecord, StudentProfile). Hàm thuần, có kiểm thử.
 * Chỉ dùng cho tài khoản THẬT; Demo A ↔ B vẫn dùng logic cục bộ.
 */
import type {
  AppNotificationItem,
  FriendshipStoreState,
  StudentProfile,
  UserPresenceRecord,
} from '../types/union';
import type { PresencePreset } from './presenceInviteLogic';
import { createUserPresence } from './presenceInviteLogic';

export type ServerPresenceStatus = 'offline' | 'online' | 'ready_for_chat' | 'busy';

export interface ServerProfile {
  id: string;
  name: string;
  email?: string;
  year: string;
  university: string;
  faculty: string;
  courses: string[];
  avatar: string;
  bio: string;
  interests: string[];
  purposes: string[];
  matchReason: string;
}

export type ServerDiscoverProfile = ServerProfile & {
  presence: { status: ServerPresenceStatus; updatedAt: number };
};

export interface SocialSnapshot {
  serverTime: number;
  requests: FriendshipStoreState['requests'];
  friendPairs: string[];
  blocks: FriendshipStoreState['blocks'];
  notifications: AppNotificationItem[];
  friendNotices: FriendshipStoreState['notifications'];
  unreadCount: number;
  presence: Record<string, { status: ServerPresenceStatus; updatedAt: number }>;
  profileIds: string[];
}

/** Loại thông báo do Backend sở hữu; các loại khác (tin nhắn, bảng tin, thử thách…) vẫn là state cục bộ tới B3. */
export const SERVER_NOTIFICATION_TYPES: ReadonlySet<string> = new Set([
  'friend_request_received',
  'friend_request_accepted',
]);

export function friendshipStateFromSnapshot(snapshot: SocialSnapshot): FriendshipStoreState {
  return {
    requests: snapshot.requests,
    friendPairs: snapshot.friendPairs,
    blocks: snapshot.blocks,
    notifications: snapshot.friendNotices,
  };
}

export function serverProfileToStudentProfile(p: ServerProfile): StudentProfile {
  return {
    id: p.id,
    name: p.name,
    ...(p.email ? { email: p.email } : {}),
    year: p.year,
    university: p.university,
    faculty: p.faculty,
    courses: p.courses,
    avatar: p.avatar,
    bio: p.bio,
    interests: p.interests,
    purposes: p.purposes,
    matchReason: p.matchReason,
    isSimulated: false,
  };
}

export function presenceFromServer(
  userId: string,
  status: ServerPresenceStatus,
  updatedAt: number
): UserPresenceRecord {
  return createUserPresence(
    userId,
    {
      online: status !== 'offline',
      readyForChat: status === 'ready_for_chat',
      busy: status === 'busy',
      isSimulated: false,
      updatedAt,
    },
    updatedAt
  );
}

/** Gộp presence từ Backend vào bản đồ presence hiện có (không xóa các id Backend không trả về). */
export function mergeServerPresence(
  current: Record<string, UserPresenceRecord>,
  serverPresence: SocialSnapshot['presence']
): Record<string, UserPresenceRecord> {
  const next = { ...current };
  for (const [id, p] of Object.entries(serverPresence)) {
    const existing = current[id];
    // Giữ inChallenge cục bộ (Thử thách 3 phút chưa có Backend – B3).
    const record = presenceFromServer(id, p.status, p.updatedAt);
    next[id] = existing?.inChallenge && record.online ? { ...record, inChallenge: true, busy: false, readyForChat: false } : record;
  }
  return next;
}

export function presetToServerStatus(preset: PresencePreset): ServerPresenceStatus {
  return preset;
}

/** Thông báo do Backend sở hữu thay thế bản cục bộ cùng loại; thông báo cục bộ loại khác được giữ nguyên. */
export function mergeServerNotifications(
  local: AppNotificationItem[],
  server: AppNotificationItem[],
  limit = 60
): AppNotificationItem[] {
  const keepLocal = local.filter((n) => !SERVER_NOTIFICATION_TYPES.has(n.type));
  return [...server.filter((n) => SERVER_NOTIFICATION_TYPES.has(n.type)), ...keepLocal]
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, limit);
}

/** Id hồ sơ cần tải thêm (chưa có trong bộ nhớ đệm, không phải bản thân). */
export function missingProfileIds(
  wanted: string[],
  known: Record<string, unknown>,
  viewerId: string
): string[] {
  return [...new Set(wanted)].filter((id) => id && id !== viewerId && !known[id]);
}
