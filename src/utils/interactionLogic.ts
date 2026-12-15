/**
 * B3.1 – Chuyển dữ liệu tương tác từ Backend (PostgreSQL) sang các kiểu mà giao diện hiện có đang dùng
 * (RealtimeChatStoreState, MessagingStoreState). Hàm thuần, có kiểm thử. Chỉ dùng cho tài khoản THẬT;
 * Demo A ↔ B vẫn dùng logic cục bộ.
 *
 * Mọi mốc thời gian của thử thách do Backend quyết định (đồng hồ server). Để các hàm đếm ngược hiện có
 * (so với Date.now()) vẫn đúng khi đồng hồ máy khách lệch, các mốc được dịch sang trục thời gian máy khách
 * theo độ lệch `skew = serverTime - clientNow` lúc nhận. Tin nhắn trực tiếp giữ nguyên mốc server
 * (chỉ dùng để sắp xếp / so sánh với nhau, không so với đồng hồ máy khách).
 */
import type {
  DirectMessageRecord,
  InstantChallengeRoom,
  InstantChatInvite,
  InviteCooldownRecord,
  MessagingStoreState,
  OfflineIcebreakerCard,
  RealtimeChatStoreState,
  UserConversationPreference,
} from '../types/union';
import { formatMessageClockTime } from './messagingLogic';

export interface InteractionSnapshot {
  serverTime: number;
  realtime: {
    invites: InstantChatInvite[];
    cooldowns: InviteCooldownRecord[];
    activeRoom: InstantChallengeRoom | null;
    icebreakerCards: OfflineIcebreakerCard[];
  };
  messaging: {
    messages: DirectMessageRecord[];
    preferences: Record<string, UserConversationPreference>;
    icebreakerByPair: Record<string, string>;
  };
  unread: Record<string, number>;
  profileIds: string[];
}

/** Khoảng chồng lấp khi hỏi tin nhắn mới (ms): tránh sót tin do giao dịch ghi muộn; trùng được loại theo id. */
export const MESSAGE_SYNC_OVERLAP_MS = 5000;

const shiftNum = (value: number | undefined, skew: number): number | undefined =>
  typeof value === 'number' ? value - skew : value;

export function shiftInvite(inv: InstantChatInvite, skew: number): InstantChatInvite {
  return {
    ...inv,
    createdAt: inv.createdAt - skew,
    expiresAt: inv.expiresAt - skew,
    respondedAt: shiftNum(inv.respondedAt, skew),
    readyExpiresAt: shiftNum(inv.readyExpiresAt, skew),
  };
}

export function shiftRoom(room: InstantChallengeRoom, skew: number): InstantChallengeRoom {
  return {
    ...room,
    startedAt: room.startedAt - skew,
    endsAt: room.endsAt - skew,
    endedAt: shiftNum(room.endedAt, skew),
    decisionExpiresAt: shiftNum(room.decisionExpiresAt, skew),
    decisionFinalizedAt: shiftNum(room.decisionFinalizedAt, skew),
    mutualConnectedAt: shiftNum(room.mutualConnectedAt, skew),
    lastUserMessageAt: shiftNum(room.lastUserMessageAt, skew),
    inactivitySimulatedAt: shiftNum(room.inactivitySimulatedAt, skew),
    messages: room.messages.map((m) => ({ ...m, createdAt: m.createdAt - skew })),
  };
}

export function shiftCard(card: OfflineIcebreakerCard, skew: number): OfflineIcebreakerCard {
  return { ...card, createdAt: card.createdAt - skew, repliedAt: shiftNum(card.repliedAt, skew) };
}

/** Thay phần do Backend sở hữu (lời mời, chờ, phòng, thẻ) bằng dữ liệu server đã dịch sang đồng hồ máy khách. */
export function applyRealtimeFromServer(
  prev: RealtimeChatStoreState,
  snapshot: InteractionSnapshot,
  clientNow: number
): RealtimeChatStoreState {
  const skew = snapshot.serverTime - clientNow;
  return {
    ...prev,
    invites: snapshot.realtime.invites.map((i) => shiftInvite(i, skew)),
    cooldowns: snapshot.realtime.cooldowns.map((c) => ({ ...c, untilAt: c.untilAt - skew })),
    activeRoom: snapshot.realtime.activeRoom ? shiftRoom(snapshot.realtime.activeRoom, skew) : null,
    icebreakerCards: snapshot.realtime.icebreakerCards.map((c) => shiftCard(c, skew)),
  };
}

/**
 * Ghép tin nhắn / ghim / xóa một phía / câu mở đầu từ Backend vào state tin nhắn của viewer.
 * Tin nhắn trùng id được loại; mỗi cuộc trò chuyện giữ thứ tự thời gian.
 */
export function applyMessagingFromServer(
  prev: MessagingStoreState,
  snapshot: InteractionSnapshot,
  viewerId: string
): MessagingStoreState {
  const messagesByPair: Record<string, DirectMessageRecord[]> = { ...prev.messagesByPair };
  const touched = new Set<string>();
  for (const m of snapshot.messaging.messages) {
    const list = touched.has(m.pairKey) ? messagesByPair[m.pairKey] : [...(messagesByPair[m.pairKey] ?? [])];
    touched.add(m.pairKey);
    if (!list.some((x) => x.id === m.id)) {
      list.push({ ...m, timeLabel: formatMessageClockTime(m.createdAt) });
    }
    messagesByPair[m.pairKey] = list;
  }
  for (const key of touched) {
    messagesByPair[key] = [...messagesByPair[key]].sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
  }
  return {
    messagesByPair,
    preferencesByUser: { ...prev.preferencesByUser, [viewerId]: { ...snapshot.messaging.preferences } },
    icebreakerByPair: { ...prev.icebreakerByPair, ...snapshot.messaging.icebreakerByPair },
  };
}

/** Mốc `since` cho lần hỏi tin nhắn kế tiếp (có chồng lấp để không sót tin). */
export function nextMessageSince(snapshot: InteractionSnapshot): number {
  return Math.max(0, snapshot.serverTime - MESSAGE_SYNC_OVERLAP_MS);
}

/** Chu kỳ polling (ms): nhanh khi đang mở cuộc trò chuyện / thử thách, chậm hơn khi nhàn rỗi, rất chậm khi tab ẩn. */
export function interactionPollIntervalMs(input: { chatOpen: boolean; challengeActive: boolean; hasPendingInvite: boolean; visible: boolean }): number {
  if (!input.visible) return 30000;
  if (input.challengeActive || input.hasPendingInvite) return 2000;
  if (input.chatOpen) return 2500;
  return 10000;
}
