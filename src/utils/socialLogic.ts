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
import { type ServerPhoto, serverPhotoToItem } from './mediaApi';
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
  /** B3.2: thư viện ảnh công khai (chỉ có khi chủ hồ sơ cho phép xem). */
  galleryPhotos?: ServerPhoto[];
}

export type ServerPresence = { status: ServerPresenceStatus; updatedAt: number; inChallenge?: boolean };

export type ServerDiscoverProfile = ServerProfile & {
  presence: ServerPresence;
};

export interface SocialSnapshot {
  serverTime: number;
  requests: FriendshipStoreState['requests'];
  friendPairs: string[];
  blocks: FriendshipStoreState['blocks'];
  notifications: AppNotificationItem[];
  friendNotices: FriendshipStoreState['notifications'];
  unreadCount: number;
  presence: Record<string, ServerPresence>;
  profileIds: string[];
}

/** Loại thông báo do Backend sở hữu (B2: kết bạn; B3.1: thử thách, thẻ mở lời, tin nhắn; B3.2: Bảng tin). */
export const SERVER_NOTIFICATION_TYPES: ReadonlySet<string> = new Set([
  'friend_request_received',
  'friend_request_accepted',
  'challenge_invite_received',
  'challenge_invite_result',
  'icebreaker_received',
  'icebreaker_replied',
  'challenge_mutual_connected',
  'challenge_decision_closed',
  'direct_message_received',
  'feed_interest',
  'feed_comment',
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
    ...(p.galleryPhotos && p.galleryPhotos.length > 0
      ? {
          galleryPhotos: p.galleryPhotos.map(serverPhotoToItem),
          showGalleryOnPublicProfile: true,
        }
      : {}),
  };
}

export function presenceFromServer(
  userId: string,
  status: ServerPresenceStatus,
  updatedAt: number,
  inChallenge = false
): UserPresenceRecord {
  return createUserPresence(
    userId,
    {
      online: status !== 'offline' || inChallenge,
      readyForChat: status === 'ready_for_chat',
      busy: status === 'busy',
      inChallenge,
      isSimulated: false,
      updatedAt,
    },
    updatedAt
  );
}

/** Gộp presence từ Backend vào bản đồ presence hiện có (không xóa các id Backend không trả về). */
export function mergeServerPresence(
  current: Record<string, UserPresenceRecord>,
  serverPresence: SocialSnapshot['presence'],
  /** B3.1: true ⇒ Backend quyết định "đang thử thách" (inChallenge); false ⇒ giữ cờ cục bộ (hành vi B2, dùng cho kiểm thử cũ). */
  trustServerChallenge = false
): Record<string, UserPresenceRecord> {
  const next = { ...current };
  for (const [id, p] of Object.entries(serverPresence)) {
    if (trustServerChallenge) {
      next[id] = presenceFromServer(id, p.status, p.updatedAt, p.inChallenge === true);
      continue;
    }
    const existing = current[id];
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
