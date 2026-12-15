import type {
  AppNotificationItem,
  AppNotificationTarget,
  AppNotificationType,
  FeedPost,
  FriendshipStoreState,
  RealtimeChatStoreState,
  ScreenId,
} from '../types/union.ts';
import { isBlockedBetween } from './friendshipLogic.ts';

export const MAX_STORED_NOTIFICATIONS = 60;

export interface CreateNotificationInput {
  dedupeKey: string;
  recipientId: string;
  actorId?: string;
  actorName?: string;
  type: AppNotificationType;
  title: string;
  body: string;
  tone?: 'info' | 'success' | 'neutral';
  target: AppNotificationTarget;
  allowSelf?: boolean;
}

/**
 * Adds a notification with strict deduplication by `dedupeKey` and
 * prevents noisy self-notifications unless explicitly allowed (e.g. mutual connection).
 */
export function pushAppNotification(
  list: AppNotificationItem[],
  input: CreateNotificationInput,
  now = Date.now()
): AppNotificationItem[] {
  if (!input.recipientId) return list;
  if (!input.allowSelf && input.actorId && input.actorId === input.recipientId) {
    return list;
  }
  if (
    list.some(
      (item) =>
        item.recipientId === input.recipientId &&
        item.dedupeKey === input.dedupeKey
    )
  ) {
    return list;
  }

  const nextItem: AppNotificationItem = {
    id: `app-notif-${now}-${Math.random().toString(36).slice(2, 7)}`,
    dedupeKey: input.dedupeKey,
    recipientId: input.recipientId,
    actorId: input.actorId,
    actorName: input.actorName,
    type: input.type,
    title: input.title,
    body: input.body,
    tone: input.tone || 'info',
    createdAt: now,
    read: false,
    target: input.target,
  };

  return [nextItem, ...list].slice(0, MAX_STORED_NOTIFICATIONS);
}

export function getNotificationsForViewer(
  list: AppNotificationItem[],
  viewerId: string,
  blockedIds: string[] = []
): AppNotificationItem[] {
  const blockedSet = new Set(blockedIds);
  return list
    .filter(
      (item) =>
        item.recipientId === viewerId &&
        (!item.actorId || !blockedSet.has(item.actorId))
    )
    .sort((a, b) => b.createdAt - a.createdAt);
}

export function getUnreadNotificationCount(
  list: AppNotificationItem[],
  viewerId: string,
  blockedIds: string[] = []
): number {
  return getNotificationsForViewer(list, viewerId, blockedIds).filter(
    (item) => !item.read
  ).length;
}

export function markAppNotificationRead(
  list: AppNotificationItem[],
  notificationId: string,
  viewerId: string
): AppNotificationItem[] {
  return list.map((item) =>
    item.id === notificationId && item.recipientId === viewerId
      ? { ...item, read: true }
      : item
  );
}

export function markAllAppNotificationsRead(
  list: AppNotificationItem[],
  viewerId: string
): AppNotificationItem[] {
  return list.map((item) =>
    item.recipientId === viewerId ? { ...item, read: true } : item
  );
}

export interface NotificationNavigationContext {
  viewerId: string;
  feedPosts: FeedPost[];
  friendshipState: FriendshipStoreState;
  realtimeState: RealtimeChatStoreState;
  now?: number;
}

export interface NotificationNavigationResolution {
  valid: boolean;
  targetScreen: ScreenId;
  customPath?: string;
  focusPostId?: string;
  openChatUserId?: string;
  focusInviteId?: string;
  fallbackNotice?: string;
}

/**
 * Resolves where clicking a notification should take the user, safely handling
 * deleted posts, expired/cancelled 3-minute invites, dismissed cards, and blocks.
 */
export function resolveNotificationNavigation(
  item: AppNotificationItem,
  context: NotificationNavigationContext
): NotificationNavigationResolution {
  const now = context.now ?? Date.now();
  const partnerId = item.target.partnerId || item.actorId;

  if (
    partnerId &&
    isBlockedBetween(context.viewerId, partnerId, context.friendshipState.blocks)
  ) {
    return {
      valid: false,
      targetScreen: 'screen04',
      fallbackNotice:
        'Nội dung liên kết từ người dùng này hiện không khả dụng do trạng thái chặn.',
    };
  }

  switch (item.target.kind) {
    case 'feed_post': {
      const post = item.target.targetId
        ? context.feedPosts.find((p) => p.id === item.target.targetId)
        : null;
      if (!post) {
        return {
          valid: false,
          targetScreen: 'screen03',
          fallbackNotice:
            'Bài viết liên kết với thông báo này đã bị xóa hoặc không còn tồn tại.',
        };
      }
      return {
        valid: true,
        targetScreen: 'screen03',
        focusPostId: post.id,
      };
    }

    case 'friend_requests': {
      return {
        valid: true,
        targetScreen: 'screen14',
      };
    }

    case 'challenge_invite': {
      const activeRoom = context.realtimeState.activeRoom;
      if (
        activeRoom &&
        activeRoom.status === 'active' &&
        activeRoom.participantIds.includes(context.viewerId) &&
        (!item.target.targetId || activeRoom.inviteId === item.target.targetId)
      ) {
        return {
          valid: true,
          targetScreen: 'screen07',
          focusInviteId: activeRoom.inviteId,
        };
      }

      const invite = item.target.targetId
        ? context.realtimeState.invites.find((i) => i.id === item.target.targetId)
        : null;

      if (!invite) {
        return {
          valid: false,
          targetScreen: 'screen04',
          fallbackNotice: 'Lời mời trò chuyện 3 phút này không còn tồn tại.',
        };
      }

      const isExpired = invite.status === 'pending' && now >= invite.expiresAt;
      if (invite.status === 'expired' || isExpired) {
        return {
          valid: false,
          targetScreen: 'screen04',
          fallbackNotice:
            'Lời mời trò chuyện 3 phút này đã hết hạn (03:00). Bạn có thể gửi lời mời mới khi cả hai sẵn sàng.',
        };
      }
      if (invite.status === 'declined' || invite.status === 'cancelled') {
        return {
          valid: false,
          targetScreen: 'screen04',
          fallbackNotice:
            'Lời mời trò chuyện 3 phút này đã khép lại trước đó.',
        };
      }
      if (invite.status === 'accepted') {
        return {
          valid: false,
          targetScreen: 'screen08',
          fallbackNotice: 'Phiên trò chuyện 3 phút của lời mời này đã kết thúc.',
        };
      }

      return {
        valid: true,
        targetScreen: 'screen06',
        customPath: partnerId
          ? `/challenge/${encodeURIComponent(partnerId)}`
          : '/challenge',
        focusInviteId: invite.id,
      };
    }

    case 'discover_icebreakers': {
      const card = item.target.targetId
        ? context.realtimeState.icebreakerCards.find(
            (c) => c.id === item.target.targetId
          )
        : null;
      if (!card || card.status === 'dismissed') {
        return {
          valid: false,
          targetScreen: 'screen04',
          fallbackNotice:
            'Thẻ câu hỏi mở lời này đã được ẩn hoặc không còn khả dụng.',
        };
      }
      return {
        valid: true,
        targetScreen: 'screen04',
      };
    }

    case 'messages': {
      return {
        valid: true,
        targetScreen: 'screen09',
        openChatUserId: partnerId,
      };
    }

    case 'challenge_result': {
      const room = context.realtimeState.activeRoom;
      if (
        room &&
        room.participantIds.includes(context.viewerId) &&
        (!item.target.targetId || room.id === item.target.targetId)
      ) {
        return {
          valid: true,
          targetScreen: room.status === 'active' ? 'screen07' : 'screen08',
        };
      }
      return {
        valid: false,
        targetScreen: 'screen04',
        fallbackNotice:
          'Phiên trò chuyện 3 phút này đã khép lại trước đó. Bạn có thể tiếp tục khám phá thêm bạn mới.',
      };
    }

    default:
      return { valid: true, targetScreen: 'screen04' };
  }
}

const VALID_NOTIFICATION_TYPES: AppNotificationType[] = [
  'friend_request_received',
  'friend_request_accepted',
  'challenge_invite_received',
  'challenge_invite_result',
  'icebreaker_received',
  'icebreaker_replied',
  'challenge_mutual_connected',
  'challenge_decision_closed',
  'direct_message_received',
  'feed_comment',
  'feed_interest',
];

const VALID_TARGET_KINDS = [
  'friend_requests',
  'challenge_invite',
  'discover_icebreakers',
  'messages',
  'feed_post',
  'challenge_result',
];

export function sanitizeDemoNotifications(
  raw: unknown
): AppNotificationItem[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw
    .filter((item): item is AppNotificationItem => {
      if (!item || typeof item !== 'object') return false;
      const n = item as Partial<AppNotificationItem>;
      return (
        typeof n.id === 'string' &&
        typeof n.dedupeKey === 'string' &&
        typeof n.recipientId === 'string' &&
        typeof n.title === 'string' &&
        typeof n.body === 'string' &&
        typeof n.createdAt === 'number' &&
        typeof n.type === 'string' &&
        VALID_NOTIFICATION_TYPES.includes(n.type as AppNotificationType) &&
        Boolean(n.target) &&
        typeof n.target?.kind === 'string' &&
        VALID_TARGET_KINDS.includes(n.target.kind)
      );
    })
    .slice(0, MAX_STORED_NOTIFICATIONS);
}
