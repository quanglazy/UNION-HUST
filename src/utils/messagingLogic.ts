import type {
  ConversationListItem,
  DirectMessageRecord,
  FriendshipStoreState,
  MessagingStoreState,
  StudentProfile,
  UserConversationPreference,
} from '../types/union.ts';
import {
  canonicalFriendPairKey,
  getBlockRelation,
  getFriendIdsForUser,
  resolveFriendshipStatus,
} from './friendshipLogic.ts';

export function formatMessageClockTime(timestampMs: number): string {
  const d = new Date(timestampMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function createInitialStandardMessagingState(
  _now = Date.now()
): MessagingStoreState {
  // Real accounts start with an empty inbox (zero fake messages or pre-created threads).
  return {
    messagesByPair: {},
    preferencesByUser: {},
    icebreakerByPair: {},
  };
}

export function createInitialDemoMessagingState(): MessagingStoreState {
  return {
    messagesByPair: {},
    preferencesByUser: {},
    icebreakerByPair: {},
  };
}

export function getUserConversationPref(
  state: MessagingStoreState,
  viewerId: string,
  partnerId: string
): UserConversationPreference {
  const raw = state.preferencesByUser[viewerId]?.[partnerId];
  return {
    pinned: Boolean(raw?.pinned),
    pinnedAt: typeof raw?.pinnedAt === 'number' ? raw.pinnedAt : undefined,
    deletedBeforeAt:
      typeof raw?.deletedBeforeAt === 'number'
        ? raw.deletedBeforeAt
        : undefined,
  };
}

export function getVisibleMessagesForViewer(
  state: MessagingStoreState,
  viewerId: string,
  partnerId: string
): DirectMessageRecord[] {
  const pairKey = canonicalFriendPairKey(viewerId, partnerId);
  const all = state.messagesByPair[pairKey] || [];
  const pref = getUserConversationPref(state, viewerId, partnerId);
  if (typeof pref.deletedBeforeAt !== 'number') {
    return all;
  }
  return all.filter((m) => m.createdAt > pref.deletedBeforeAt!);
}

export function togglePinConversation(
  state: MessagingStoreState,
  viewerId: string,
  partnerId: string,
  now = Date.now()
): { state: MessagingStoreState; pinned: boolean } {
  if (!viewerId || !partnerId || viewerId === partnerId) {
    return { state, pinned: false };
  }
  const existing = getUserConversationPref(state, viewerId, partnerId);
  const nextPinned = !existing.pinned;
  const userPrefs = state.preferencesByUser[viewerId] || {};

  return {
    pinned: nextPinned,
    state: {
      ...state,
      preferencesByUser: {
        ...state.preferencesByUser,
        [viewerId]: {
          ...userPrefs,
          [partnerId]: {
            ...existing,
            pinned: nextPinned,
            pinnedAt: nextPinned ? now : undefined,
          },
        },
      },
    },
  };
}

export function deleteConversationForViewer(
  state: MessagingStoreState,
  viewerId: string,
  partnerId: string,
  now = Date.now()
): MessagingStoreState {
  if (!viewerId || !partnerId || viewerId === partnerId) return state;
  const pairKey = canonicalFriendPairKey(viewerId, partnerId);
  const pairMessages = state.messagesByPair[pairKey] || [];
  const latestMsgAt =
    pairMessages.length > 0
      ? pairMessages[pairMessages.length - 1].createdAt
      : 0;
  const existing = getUserConversationPref(state, viewerId, partnerId);
  const cutoff = Math.max(now, latestMsgAt, existing.deletedBeforeAt ?? 0);
  const userPrefs = state.preferencesByUser[viewerId] || {};

  // Strictly modifies ONLY viewerId's view: hides messages <= cutoff and unpins for viewerId.
  // NEVER touches partnerId's history, friendship status, or 3-minute challenge sessions.
  return {
    ...state,
    preferencesByUser: {
      ...state.preferencesByUser,
      [viewerId]: {
        ...userPrefs,
        [partnerId]: {
          ...existing,
          pinned: false,
          pinnedAt: undefined,
          deletedBeforeAt: cutoff,
        },
      },
    },
  };
}

export function ensureConversationIcebreaker(
  state: MessagingStoreState,
  userA: string,
  userB: string,
  icebreaker: string
): MessagingStoreState {
  const pairKey = canonicalFriendPairKey(userA, userB);
  if (state.icebreakerByPair[pairKey]) return state;
  return {
    ...state,
    icebreakerByPair: {
      ...state.icebreakerByPair,
      [pairKey]: icebreaker,
    },
  };
}

export interface SendDirectMessageResult {
  ok: boolean;
  state: MessagingStoreState;
  message?: DirectMessageRecord;
  error?: string;
}

export function sendDirectMessage(
  state: MessagingStoreState,
  friendshipState: FriendshipStoreState,
  senderId: string,
  receiverId: string,
  rawText: string,
  now = Date.now()
): SendDirectMessageResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      ok: false,
      state,
      error: 'Vui lòng nhập nội dung tin nhắn trước khi gửi.',
    };
  }

  if (!senderId || !receiverId || senderId === receiverId) {
    return {
      ok: false,
      state,
      error: 'Không xác định được người nhận tin nhắn.',
    };
  }

  const blockRelation = getBlockRelation(
    senderId,
    receiverId,
    friendshipState.blocks
  );
  if (blockRelation === 'blocked_by_me') {
    return {
      ok: false,
      state,
      error:
        'Bạn đã chặn người dùng này. Hãy bỏ chặn trong Cài đặt nếu muốn kết nối lại.',
    };
  }
  if (blockRelation === 'blocked_by_other') {
    return {
      ok: false,
      state,
      error: 'Hiện không thể liên hệ hoặc gửi tin nhắn cho tài khoản này.',
    };
  }

  if (
    resolveFriendshipStatus(senderId, receiverId, friendshipState) !== 'friends'
  ) {
    return {
      ok: false,
      state,
      error: 'Chỉ những sinh viên đã kết bạn mới có thể nhắn tin cho nhau.',
    };
  }

  const pairKey = canonicalFriendPairKey(senderId, receiverId);
  const existingMsgs = state.messagesByPair[pairKey] || [];
  const lastMsgAt =
    existingMsgs.length > 0
      ? existingMsgs[existingMsgs.length - 1].createdAt
      : 0;
  const senderDeletedAt =
    getUserConversationPref(state, senderId, receiverId).deletedBeforeAt ?? 0;
  const receiverDeletedAt =
    getUserConversationPref(state, receiverId, senderId).deletedBeforeAt ?? 0;

  // Ensure monotonic timestamp strictly greater than any prior message or deletion cutoff
  // so a brand-new message re-surfaces the thread for both sides WITHOUT restoring deleted messages!
  const createdAt = Math.max(
    now,
    lastMsgAt + 1,
    senderDeletedAt + 1,
    receiverDeletedAt + 1
  );

  const newMessage: DirectMessageRecord = {
    id: `dm-${senderId}-${createdAt}`,
    pairKey,
    senderId,
    receiverId,
    text: trimmed,
    createdAt,
    timeLabel: formatMessageClockTime(createdAt),
  };

  return {
    ok: true,
    message: newMessage,
    state: {
      ...state,
      messagesByPair: {
        ...state.messagesByPair,
        [pairKey]: [...existingMsgs, newMessage],
      },
    },
  };
}

function buildDefaultIcebreaker(
  partner: StudentProfile | undefined,
  isDemoMode: boolean
): string {
  const sharedTopic = partner?.interests[0] || 'sở thích chung';
  if (isDemoMode) {
    return `Chế độ Demo: Bạn và ${partner?.name || 'bạn bè'} đã kết bạn! Thử gửi tin nhắn về ${sharedTopic} rồi đổi vai để kiểm tra.`;
  }
  return `Bạn có muốn bắt đầu trò chuyện về chủ đề ${sharedTopic} cùng ${partner?.name || 'người bạn này'} không?`;
}

export function getConversationDetailForViewer(
  viewerId: string,
  partnerId: string,
  friendshipState: FriendshipStoreState,
  messagingState: MessagingStoreState,
  profilesById: Record<string, StudentProfile>,
  isDemoMode = false
): ConversationListItem | null {
  if (!viewerId || !partnerId || viewerId === partnerId) return null;
  const partner = profilesById[partnerId];
  if (!partner) return null;

  const pairKey = canonicalFriendPairKey(viewerId, partnerId);
  const blockRelation = getBlockRelation(
    viewerId,
    partnerId,
    friendshipState.blocks
  );
  const isFriend =
    resolveFriendshipStatus(viewerId, partnerId, friendshipState) === 'friends';
  const pref = getUserConversationPref(messagingState, viewerId, partnerId);
  const visibleMessages = getVisibleMessagesForViewer(
    messagingState,
    viewerId,
    partnerId
  );

  // If neither friend nor having read-only history from a blocked/previous chat -> not accessible
  if (!isFriend && visibleMessages.length === 0 && blockRelation === 'none') {
    return null;
  }

  const lastMessage =
    visibleMessages.length > 0
      ? visibleMessages[visibleMessages.length - 1]
      : null;

  return {
    partnerId,
    icebreaker:
      messagingState.icebreakerByPair[pairKey] ||
      buildDefaultIcebreaker(partner, isDemoMode),
    messages: visibleMessages,
    lastMessage,
    pinned: pref.pinned,
    pinnedAt: pref.pinnedAt,
    deletedBeforeAt: pref.deletedBeforeAt,
    blockRelation,
    isFriend,
    lastActivityAt: lastMessage ? lastMessage.createdAt : 0,
  };
}

export function getVisibleConversationsForViewer(
  viewerId: string,
  friendshipState: FriendshipStoreState,
  messagingState: MessagingStoreState,
  profilesById: Record<string, StudentProfile>,
  isDemoMode = false
): ConversationListItem[] {
  const candidatePartnerIds = new Set<string>();

  // 1. All currently connected friends
  for (const friendId of getFriendIdsForUser(viewerId, friendshipState)) {
    candidatePartnerIds.add(friendId);
  }

  // 2. Blocked pairs that STILL have visible history for viewer (read-only view per Section V.8–V.11)
  for (const block of friendshipState.blocks) {
    const otherId =
      block.blockerId === viewerId
        ? block.blockedId
        : block.blockedId === viewerId
          ? block.blockerId
          : null;
    if (otherId) {
      const visibleMsgs = getVisibleMessagesForViewer(
        messagingState,
        viewerId,
        otherId
      );
      if (visibleMsgs.length > 0) {
        candidatePartnerIds.add(otherId);
      }
    }
  }

  // 3. Previously unblocked pairs that still have visible messages? Only if they still have visible history
  // (Per Section VI: after unblocking, they are not_friends, so we do NOT show empty chats; if viewer still has old history, keep read-only unless deleted)
  for (const pairKey of Object.keys(messagingState.messagesByPair)) {
    const [a, b] = pairKey.split('::');
    if (!a || !b) continue;
    const otherId = a === viewerId ? b : b === viewerId ? a : null;
    if (!otherId || candidatePartnerIds.has(otherId)) continue;
    const visibleMsgs = getVisibleMessagesForViewer(
      messagingState,
      viewerId,
      otherId
    );
    if (visibleMsgs.length > 0) {
      candidatePartnerIds.add(otherId);
    }
  }

  const items: ConversationListItem[] = [];

  for (const partnerId of candidatePartnerIds) {
    const detail = getConversationDetailForViewer(
      viewerId,
      partnerId,
      friendshipState,
      messagingState,
      profilesById,
      isDemoMode
    );
    if (!detail) continue;

    // If viewer deleted this conversation AND no newer message arrived after deletedBeforeAt -> hide from list!
    if (
      typeof detail.deletedBeforeAt === 'number' &&
      detail.messages.length === 0
    ) {
      continue;
    }

    items.push(detail);
  }

  // Sort: Pinned conversations FIRST (newest pin / latest activity), then Unpinned sorted by newest message DESC!
  items.sort((a, b) => {
    if (a.pinned !== b.pinned) {
      return a.pinned ? -1 : 1;
    }
    if (a.pinned && b.pinned) {
      const pinDiff = (b.pinnedAt ?? 0) - (a.pinnedAt ?? 0);
      if (pinDiff !== 0) return pinDiff;
    }
    const activityDiff = b.lastActivityAt - a.lastActivityAt;
    if (activityDiff !== 0) return activityDiff;
    return a.partnerId.localeCompare(b.partnerId);
  });

  return items;
}

export function sanitizePersistedMessagingState(
  raw: MessagingStoreState | undefined | null,
  fallback: MessagingStoreState = createInitialDemoMessagingState()
): MessagingStoreState {
  if (!raw || typeof raw !== 'object') return fallback;

  const messagesByPair: Record<string, DirectMessageRecord[]> = {};
  if (raw.messagesByPair && typeof raw.messagesByPair === 'object') {
    for (const [pairKey, list] of Object.entries(raw.messagesByPair)) {
      if (!Array.isArray(list)) continue;
      messagesByPair[pairKey] = list.filter(
        (m): m is DirectMessageRecord =>
          Boolean(m) &&
          typeof m.id === 'string' &&
          typeof m.senderId === 'string' &&
          typeof m.receiverId === 'string' &&
          typeof m.text === 'string' &&
          typeof m.createdAt === 'number'
      );
    }
  }

  const preferencesByUser: Record<
    string,
    Record<string, UserConversationPreference>
  > = {};
  if (raw.preferencesByUser && typeof raw.preferencesByUser === 'object') {
    for (const [viewerId, map] of Object.entries(raw.preferencesByUser)) {
      if (!map || typeof map !== 'object') continue;
      const cleanUserMap: Record<string, UserConversationPreference> = {};
      for (const [partnerId, pref] of Object.entries(map)) {
        if (!pref || typeof pref !== 'object') continue;
        cleanUserMap[partnerId] = {
          pinned: Boolean(pref.pinned),
          pinnedAt:
            typeof pref.pinnedAt === 'number' ? pref.pinnedAt : undefined,
          deletedBeforeAt:
            typeof pref.deletedBeforeAt === 'number'
              ? pref.deletedBeforeAt
              : undefined,
        };
      }
      preferencesByUser[viewerId] = cleanUserMap;
    }
  }

  const icebreakerByPair: Record<string, string> = {};
  if (raw.icebreakerByPair && typeof raw.icebreakerByPair === 'object') {
    for (const [k, v] of Object.entries(raw.icebreakerByPair)) {
      if (typeof v === 'string') {
        icebreakerByPair[k] = v;
      }
    }
  }

  return {
    messagesByPair,
    preferencesByUser,
    icebreakerByPair,
  };
}
