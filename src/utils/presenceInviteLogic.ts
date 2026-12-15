import type {
  ChallengePrompt,
  ChallengeRoomMessage,
  ConnectionDecisionChoice,
  FriendNotificationRecord,
  FriendshipStoreState,
  InstantChallengeRoom,
  InstantChatInvite,
  InstantInviteStatus,
  InviteCooldownRecord,
  OfflineIcebreakerCard,
  PresenceDisplayStatus,
  PrivateConnectionOutcome,
  RealtimeChatStoreState,
  SafetyReportRecord,
  StudentProfile,
  UserPresenceRecord,
} from '../types/union.ts';
import {
  getBlockRelation,
  isBlockedBetween,
} from './friendshipLogic.ts';
import { formatCountdown, getSharedInterests } from './unionLogic.ts';

export const INVITE_DURATION_MS = 3 * 60 * 1000; // 03:00 waiting timer
export const READY_ROOM_TIMEOUT_MS = 60 * 1000; // 60s max wait in Ready Room
export const CHALLENGE_DURATION_MS = 3 * 60 * 1000; // 03:00 independent room timer
export const DECISION_WAIT_DURATION_MS = 3 * 60 * 1000; // 03:00 post-challenge decision waiting window
export const INVITE_COOLDOWN_MS = 5 * 60 * 1000; // 05:00 anti-spam cooldown
export const INACTIVITY_NUDGE_MS = 30 * 1000; // 30s inactivity gentle nudge
export const MESSAGE_DEDUPE_WINDOW_MS = 1200; // Guard against rapid duplicate sends

export type PresencePreset = 'offline' | 'online' | 'ready_for_chat' | 'busy';

export function getSharedCourses(
  viewerCourses?: string[],
  partnerCourses?: string[]
): string[] {
  const listA = viewerCourses || [];
  const listB = partnerCourses || [];
  if (listA.length === 0 || listB.length === 0) return [];
  const normB = new Set(listB.map((c) => c.trim().toLowerCase()));
  const shared: string[] = [];
  for (const course of listA) {
    const clean = course.trim();
    if (clean && normB.has(clean.toLowerCase()) && !shared.includes(clean)) {
      shared.push(clean);
    }
  }
  return shared;
}

export function buildPersonalizedPromptQuestion(
  prompt: ChallengePrompt,
  sharedCourses: string[] = []
): string {
  if (prompt.id === 'prompt-9' && sharedCourses.length > 0) {
    return `Cả hai cùng học ${sharedCourses[0]} — bạn thấy phần nào thú vị nhất hoặc "khoai" nhất, và bạn thường ôn theo cách nào?`;
  }
  return prompt.question;
}

export function selectTopChallengeTopics(
  viewerInterests: string[],
  partnerInterests: string[],
  quickTags: string[],
  maxTopics = 3,
  viewerCourses: string[] = [],
  partnerCourses: string[] = []
): string[] {
  const sharedCourses = getSharedCourses(viewerCourses, partnerCourses);
  const sharedInterests = getSharedInterests(viewerInterests, partnerInterests);
  const ordered = [
    ...sharedCourses,
    ...sharedInterests,
    ...quickTags,
    ...viewerInterests,
    ...partnerInterests,
  ];
  const unique: string[] = [];
  for (const tag of ordered) {
    const clean = tag.trim();
    if (clean && !unique.includes(clean)) {
      unique.push(clean);
      if (unique.length >= maxTopics) break;
    }
  }
  return unique.length > 0 ? unique : ['Sở thích chung', 'Đời sống HUST', 'Hoạt động cuối tuần'].slice(0, maxTopics);
}

function scorePromptByTopics(
  prompt: ChallengePrompt,
  selectedTopics: string[]
): number {
  if (!prompt.relatedTags || prompt.relatedTags.length === 0 || selectedTopics.length === 0) {
    return 0;
  }
  const normalizedTopics = new Set(selectedTopics.map((t) => t.toLowerCase()));
  return prompt.relatedTags.reduce(
    (score, tag) => score + (normalizedTopics.has(tag.toLowerCase()) ? 1 : 0),
    0
  );
}

export function pickInitialPromptIndex(
  prompts: ChallengePrompt[],
  selectedTopics: string[]
): number {
  if (prompts.length === 0) return 0;
  let bestIdx = 0;
  let bestScore = -1;
  prompts.forEach((prompt, idx) => {
    const score = scorePromptByTopics(prompt, selectedTopics);
    if (score > bestScore) {
      bestScore = score;
      bestIdx = idx;
    }
  });
  return bestIdx;
}

export function pickNextNonRepeatingPromptIndex(
  prompts: ChallengePrompt[],
  currentIndex: number,
  usedPromptIndices: number[],
  selectedTopics: string[]
): number {
  if (prompts.length <= 1) return 0;
  const usedSet = new Set([...usedPromptIndices, currentIndex]);
  const unseen = prompts
    .map((prompt, idx) => ({ idx, score: scorePromptByTopics(prompt, selectedTopics) }))
    .filter((entry) => !usedSet.has(entry.idx));

  if (unseen.length > 0) {
    unseen.sort((a, b) => b.score - a.score || a.idx - b.idx);
    return unseen[0].idx;
  }

  // All prompts have been seen -> start a fresh cycle, still avoiding immediate repeat
  const nonCurrent = prompts
    .map((prompt, idx) => ({ idx, score: scorePromptByTopics(prompt, selectedTopics) }))
    .filter((entry) => entry.idx !== currentIndex);
  nonCurrent.sort((a, b) => b.score - a.score || a.idx - b.idx);
  return nonCurrent[0]?.idx ?? ((currentIndex + 1) % prompts.length);
}

export function formatClockTime(timestampMs: number): string {
  const date = new Date(timestampMs);
  const hours = String(date.getHours()).padStart(2, '0');
  const mins = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${mins}`;
}

export function getRoomActualDurationSeconds(
  room: InstantChallengeRoom,
  now = Date.now()
): number {
  const effectiveEnd =
    room.status === 'ended'
      ? room.endedAt ?? room.endsAt
      : Math.min(now, room.endsAt);
  const rawSeconds = Math.round((effectiveEnd - room.startedAt) / 1000);
  const maxSeconds = Math.round(CHALLENGE_DURATION_MS / 1000);
  return Math.max(0, Math.min(maxSeconds, rawSeconds));
}

export function formatVietnameseDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins === 0) return `${secs} giây`;
  if (secs === 0) return `${mins} phút`;
  return `${mins} phút ${String(secs).padStart(2, '0')} giây`;
}

export function isRoomInactiveForNudge(
  room: InstantChallengeRoom | null | undefined,
  now = Date.now()
): boolean {
  if (!room || room.status !== 'active' || now >= room.endsAt) return false;
  const lastActivityAt = room.lastUserMessageAt ?? room.startedAt;
  if (
    typeof room.inactivitySimulatedAt === 'number' &&
    room.inactivitySimulatedAt >= lastActivityAt
  ) {
    return true;
  }
  return now - lastActivityAt >= INACTIVITY_NUDGE_MS;
}

export function createUserPresence(
  userId: string,
  options?: Partial<UserPresenceRecord>,
  now = Date.now()
): UserPresenceRecord {
  const online = options?.online ?? false;
  const inChallenge = online ? Boolean(options?.inChallenge) : false;
  const busy = online && !inChallenge ? Boolean(options?.busy) : false;
  const readyForChat =
    online && !busy ? Boolean(options?.readyForChat) : false;

  return {
    userId,
    online,
    readyForChat,
    busy,
    inChallenge,
    updatedAt: options?.updatedAt ?? now,
    isSimulated: options?.isSimulated ?? false,
  };
}

export function createInitialStandardRealtimeState(
  now = Date.now(),
  // B1-T8: id người xem thật = authUser.id (mặc định 'me' chỉ là id giữ chỗ khi chưa đăng nhập).
  viewerId = 'me'
): RealtimeChatStoreState {
  // Real user starts Online with "Sẵn sàng trò chuyện 3 phút" OFF by default.
  // Non-demo simulated profiles explicitly remain Offline so we NEVER fake real users being online.
  return {
    presenceByUserId: {
      [viewerId]: createUserPresence(
        viewerId,
        { online: true, readyForChat: false, busy: false, isSimulated: false },
        now
      ),
      'quang-huy': createUserPresence(
        'quang-huy',
        { online: false, readyForChat: false, busy: false, isSimulated: true },
        now
      ),
      'thao-linh': createUserPresence(
        'thao-linh',
        { online: false, readyForChat: false, busy: false, isSimulated: true },
        now
      ),
      'duc-minh': createUserPresence(
        'duc-minh',
        { online: false, readyForChat: false, busy: false, isSimulated: true },
        now
      ),
    },
    invites: [],
    cooldowns: [],
    activeRoom: null,
    notices: [],
    icebreakerCards: [],
    safetyReports: [],
  };
}

export function createInitialDemoRealtimeState(
  now = Date.now()
): RealtimeChatStoreState {
  // In Demo Mode, both Demo A and Demo B start Online so 3-minute invites can be tested immediately,
  // and toggling either to Offline demonstrates the Offline Icebreaker Card flow.
  return {
    presenceByUserId: {
      'demo-a': createUserPresence(
        'demo-a',
        { online: true, readyForChat: false, busy: false, isSimulated: true },
        now
      ),
      'demo-b': createUserPresence(
        'demo-b',
        { online: true, readyForChat: false, busy: false, isSimulated: true },
        now
      ),
      'thao-linh': createUserPresence(
        'thao-linh',
        { online: false, readyForChat: false, busy: false, isSimulated: true },
        now
      ),
      'duc-minh': createUserPresence(
        'duc-minh',
        { online: false, readyForChat: false, busy: false, isSimulated: true },
        now
      ),
    },
    invites: [],
    cooldowns: [],
    activeRoom: null,
    notices: [],
    icebreakerCards: [],
    safetyReports: [],
  };
}

export function getPresenceForUser(
  userId: string,
  state: RealtimeChatStoreState
): UserPresenceRecord {
  const existing = state.presenceByUserId[userId];
  if (existing) return existing;
  return createUserPresence(userId, {
    online: false,
    readyForChat: false,
    busy: false,
    isSimulated: true,
  });
}

export function getPresenceDisplayStatus(
  presence: UserPresenceRecord | null | undefined
): PresenceDisplayStatus {
  if (!presence || !presence.online) return 'offline';
  if (presence.inChallenge) return 'in_challenge';
  if (presence.busy) return 'busy';
  if (presence.readyForChat) return 'ready_for_chat';
  return 'online';
}

export interface PresenceVisualMeta {
  status: PresenceDisplayStatus;
  label: string;
  shortLabel: string;
  description: string;
  canReceiveInstantInvite: boolean;
}

export function getPresenceMeta(
  status: PresenceDisplayStatus,
  isSimulated = false
): PresenceVisualMeta {
  const simSuffix = isSimulated ? ' (mô phỏng)' : '';
  switch (status) {
    case 'ready_for_chat':
      return {
        status,
        label: `Sẵn sàng trò chuyện${simSuffix}`,
        shortLabel: 'Sẵn sàng trò chuyện',
        description: 'Đang trực tuyến và chủ động mở nhận lời mời trò chuyện 3 phút.',
        canReceiveInstantInvite: true,
      };
    case 'in_challenge':
      return {
        status,
        label: `Đang trong thử thách 3 phút${simSuffix}`,
        shortLabel: 'Đang thử thách 3 phút',
        description: 'Đang tham gia một cuộc trò chuyện 3 phút nên tạm không nhận lời mời mới.',
        canReceiveInstantInvite: false,
      };
    case 'busy':
      return {
        status,
        label: `Đang bận${simSuffix}`,
        shortLabel: 'Đang bận',
        description: 'Đang trực tuyến nhưng tạm tắt nhận lời mời trò chuyện tức thời.',
        canReceiveInstantInvite: false,
      };
    case 'online':
      return {
        status,
        label: `Online${simSuffix}`,
        shortLabel: 'Online',
        description: 'Đang trực tuyến và có thể nhận lời mời trò chuyện 3 phút.',
        canReceiveInstantInvite: true,
      };
    case 'offline':
    default:
      return {
        status: 'offline',
        label: `Offline${simSuffix}`,
        shortLabel: 'Offline',
        description: 'Hiện không trực tuyến. Bạn vẫn có thể gửi thẻ câu hỏi mở lời để đối phương xem khi quay lại.',
        canReceiveInstantInvite: false,
      };
  }
}

export function getRemainingSeconds(
  targetTimestamp: number,
  now = Date.now()
): number {
  const diffMs = targetTimestamp - now;
  if (diffMs <= 0) return 0;
  return Math.ceil(diffMs / 1000);
}

export function isInviteExpiredAt(
  invite: InstantChatInvite,
  now = Date.now()
): boolean {
  return invite.status === 'expired' || (invite.status === 'pending' && now >= invite.expiresAt);
}

export function getActivePendingInviteForUser(
  userId: string,
  state: RealtimeChatStoreState,
  now = Date.now()
): InstantChatInvite | null {
  return (
    state.invites.find(
      (inv) =>
        inv.status === 'pending' &&
        now < inv.expiresAt &&
        (inv.senderId === userId || inv.receiverId === userId)
    ) || null
  );
}

export function getIncomingPendingInviteForUser(
  userId: string,
  state: RealtimeChatStoreState,
  now = Date.now()
): InstantChatInvite | null {
  return (
    state.invites.find(
      (inv) =>
        inv.status === 'pending' &&
        now < inv.expiresAt &&
        inv.receiverId === userId
    ) || null
  );
}

export function getOutgoingPendingInviteForUser(
  userId: string,
  state: RealtimeChatStoreState,
  now = Date.now()
): InstantChatInvite | null {
  return (
    state.invites.find(
      (inv) =>
        inv.status === 'pending' &&
        now < inv.expiresAt &&
        inv.senderId === userId
    ) || null
  );
}

export function getAcceptedWaitingRoomInviteForUser(
  userId: string,
  state: RealtimeChatStoreState
): InstantChatInvite | null {
  return (
    state.invites.find(
      (inv) =>
        inv.status === 'accepted' &&
        !inv.roomId &&
        (inv.senderId === userId || inv.receiverId === userId)
    ) || null
  );
}

export function getActiveCooldownForPair(
  senderId: string,
  receiverId: string,
  state: RealtimeChatStoreState,
  now = Date.now()
): InviteCooldownRecord | null {
  return (
    state.cooldowns.find(
      (c) =>
        c.senderId === senderId &&
        c.receiverId === receiverId &&
        c.untilAt > now
    ) || null
  );
}

export function getLatestInviteBetween(
  userA: string,
  userB: string,
  state: RealtimeChatStoreState
): InstantChatInvite | null {
  const matches = state.invites.filter(
    (inv) =>
      (inv.senderId === userA && inv.receiverId === userB) ||
      (inv.senderId === userB && inv.receiverId === userA)
  );
  if (matches.length === 0) return null;
  return matches.sort((a, b) => b.createdAt - a.createdAt)[0];
}

export function getInviteStatusLabel(status: InstantInviteStatus): {
  label: string;
  tone: 'pending' | 'accepted' | 'declined' | 'cancelled' | 'expired';
} {
  switch (status) {
    case 'pending':
      return { label: 'Đang chờ', tone: 'pending' };
    case 'accepted':
      return { label: 'Đã đồng ý', tone: 'accepted' };
    case 'declined':
      return { label: 'Đã từ chối', tone: 'declined' };
    case 'cancelled':
      return { label: 'Đã hủy', tone: 'cancelled' };
    case 'expired':
      return { label: 'Hết hạn', tone: 'expired' };
  }
}

export function reconcileExpiredInvitesAndRooms(
  state: RealtimeChatStoreState,
  now = Date.now(),
  profilesById: Record<string, StudentProfile> = {}
): RealtimeChatStoreState {
  let changed = false;
  const nextCooldowns = state.cooldowns.filter((c) => c.untilAt > now);
  if (nextCooldowns.length !== state.cooldowns.length) {
    changed = true;
  }
  const newNotices: FriendNotificationRecord[] = [];

  const nextInvites = state.invites.map((inv) => {
    if (inv.status === 'pending' && now >= inv.expiresAt) {
      changed = true;
      const receiverName =
        profilesById[inv.receiverId]?.name || 'bạn HUST';
      const senderName =
        profilesById[inv.senderId]?.name || 'bạn HUST';

      nextCooldowns.push({
        senderId: inv.senderId,
        receiverId: inv.receiverId,
        untilAt: inv.expiresAt + INVITE_COOLDOWN_MS,
        reason: 'expired',
      });

      newNotices.push({
        id: `inv-exp-sender-${inv.id}`,
        recipientId: inv.senderId,
        tone: 'neutral',
        text: `Lời mời trò chuyện 3 phút gửi tới ${receiverName} đã hết hạn sau 03:00. Không sao cả, hai bạn có thể trò chuyện vào lúc khác phù hợp hơn.`,
        createdAt: inv.expiresAt,
        read: false,
      });
      newNotices.push({
        id: `inv-exp-recv-${inv.id}`,
        recipientId: inv.receiverId,
        tone: 'neutral',
        text: `Lời mời trò chuyện 3 phút từ ${senderName} đã tự động hết hạn sau 03:00.`,
        createdAt: inv.expiresAt,
        read: false,
      });

      return {
        ...inv,
        status: 'expired' as const,
        respondedAt: inv.expiresAt,
      };
    }

    // Đợt 4: Ready Room 60-second max wait timeout (closes cleanly with NO cooldown & NO friendship impact)
    if (
      inv.status === 'accepted' &&
      !inv.roomId &&
      typeof inv.readyExpiresAt === 'number' &&
      now >= inv.readyExpiresAt
    ) {
      changed = true;
      const receiverName =
        profilesById[inv.receiverId]?.name || 'bạn HUST';
      const senderName =
        profilesById[inv.senderId]?.name || 'bạn HUST';

      newNotices.push({
        id: `ready-timeout-sender-${inv.id}`,
        recipientId: inv.senderId,
        tone: 'neutral',
        text: `Phòng chuẩn bị với ${receiverName} đã tự động đóng sau 60 giây chờ vào phòng. Quan hệ bạn bè vẫn giữ nguyên và bạn có thể mời lại khi cả hai tiện.`,
        createdAt: inv.readyExpiresAt,
        read: false,
      });
      newNotices.push({
        id: `ready-timeout-recv-${inv.id}`,
        recipientId: inv.receiverId,
        tone: 'neutral',
        text: `Phòng chuẩn bị với ${senderName} đã tự động đóng sau 60 giây chờ vào phòng.`,
        createdAt: inv.readyExpiresAt,
        read: false,
      });

      return {
        ...inv,
        status: 'cancelled' as const,
        cancelReason: 'ready_room_timeout' as const,
        respondedAt: inv.readyExpiresAt,
      };
    }

    return inv;
  });

  let nextActiveRoom = state.activeRoom;
  let nextPresence = state.presenceByUserId;

  if (
    nextActiveRoom &&
    nextActiveRoom.status === 'active' &&
    now >= nextActiveRoom.endsAt
  ) {
    changed = true;
    const endedAt = nextActiveRoom.endsAt;
    nextActiveRoom = {
      ...nextActiveRoom,
      status: 'ended',
      endedReason: 'completed',
      endedAt,
      decisionExpiresAt: nextActiveRoom.wasAlreadyFriends
        ? undefined
        : endedAt + DECISION_WAIT_DURATION_MS,
    };
    const [p1, p2] = nextActiveRoom.participantIds;
    nextPresence = {
      ...nextPresence,
      [p1]: {
        ...getPresenceForUser(p1, state),
        inChallenge: false,
        updatedAt: now,
      },
      [p2]: {
        ...getPresenceForUser(p2, state),
        inChallenge: false,
        updatedAt: now,
      },
    };
  }

  // Đợt 10.1: Finalize post-challenge decision window if 3-minute waiting timer expired before both decided
  if (
    nextActiveRoom &&
    nextActiveRoom.status === 'ended' &&
    !nextActiveRoom.wasAlreadyFriends &&
    nextActiveRoom.endedReason !== 'blocked' &&
    !nextActiveRoom.decisionFinalOutcome
  ) {
    const [p1, p2] = nextActiveRoom.participantIds;
    const decisions = nextActiveRoom.connectionDecisions || {};
    const d1 = decisions[p1];
    const d2 = decisions[p2];
    const endedAt = nextActiveRoom.endedAt ?? nextActiveRoom.endsAt;
    const decisionExpiresAt =
      nextActiveRoom.decisionExpiresAt ?? endedAt + DECISION_WAIT_DURATION_MS;

    if (d1 && d2) {
      changed = true;
      const bothConnected = d1 === 'connect' && d2 === 'connect';
      nextActiveRoom = {
        ...nextActiveRoom,
        decisionExpiresAt,
        decisionFinalOutcome: bothConnected
          ? 'mutual_connected'
          : 'closed_politely',
        decisionFinalizedAt: nextActiveRoom.decisionFinalizedAt ?? now,
        mutualConnectedAt: bothConnected
          ? nextActiveRoom.mutualConnectedAt ?? now
          : nextActiveRoom.mutualConnectedAt,
      };
    } else if (now >= decisionExpiresAt) {
      changed = true;
      nextActiveRoom = {
        ...nextActiveRoom,
        decisionExpiresAt,
        decisionFinalOutcome: 'timed_out',
        decisionFinalizedAt: decisionExpiresAt,
      };
    }
  }

  if (!changed) return state;

  return {
    ...state,
    presenceByUserId: nextPresence,
    invites: nextInvites,
    cooldowns: nextCooldowns,
    activeRoom: nextActiveRoom,
    notices:
      newNotices.length > 0
        ? [...newNotices, ...state.notices]
        : state.notices,
  };
}

export interface InstantInviteEligibility {
  allowed: boolean;
  reason?: string;
  cooldownRemainingSec?: number;
  canSendOfflineCard?: boolean;
}

export function checkCanSendInstantInvite(
  senderId: string,
  receiverId: string,
  friendshipState: FriendshipStoreState,
  realtimeState: RealtimeChatStoreState,
  receiverName: string,
  now = Date.now(),
  options?: { targetAllowsChallengeInvites?: boolean }
): InstantInviteEligibility {
  if (!senderId || !receiverId || senderId === receiverId) {
    return {
      allowed: false,
      canSendOfflineCard: false,
      reason: 'Không thể gửi lời mời trò chuyện tới chính bạn.',
    };
  }

  // Rule 1: Block check first (neutral wording for blocked user; explicit for blocker)
  const blockRel = getBlockRelation(senderId, receiverId, friendshipState.blocks);
  if (blockRel === 'blocked_by_me') {
    return {
      allowed: false,
      canSendOfflineCard: false,
      reason:
        'Bạn đã chặn người dùng này nên không thể mời trò chuyện 3 phút.',
    };
  }
  if (blockRel === 'blocked_by_other') {
    return {
      allowed: false,
      canSendOfflineCard: false,
      reason: 'Hiện không thể gửi lời mời trò chuyện tới tài khoản này.',
    };
  }

  // Rule 1b: Respect target user's privacy setting for receiving 3-minute invites
  if (options?.targetAllowsChallengeInvites === false) {
    return {
      allowed: false,
      canSendOfflineCard: false,
      reason: `${receiverName} hiện tạm tắt nhận lời mời trò chuyện 3 phút trong Cài đặt quyền riêng tư.`,
    };
  }

  // Đợt 7: Direct 3-minute invite is allowed WITHOUT requiring prior friendship!
  // Rule 2: Sender cannot be in an active challenge or have an active pending invite
  const senderPresence = getPresenceForUser(senderId, realtimeState);
  if (
    senderPresence.inChallenge ||
    (realtimeState.activeRoom &&
      realtimeState.activeRoom.status === 'active' &&
      realtimeState.activeRoom.participantIds.includes(senderId))
  ) {
    return {
      allowed: false,
      canSendOfflineCard: false,
      reason: 'Bạn đang ở trong một phiên thử thách 3 phút khác.',
    };
  }

  const senderPending = getActivePendingInviteForUser(
    senderId,
    realtimeState,
    now
  );
  if (senderPending) {
    return {
      allowed: false,
      canSendOfflineCard: false,
      reason:
        senderPending.senderId === senderId
          ? 'Bạn đang có một lời mời trò chuyện 3 phút đang chờ phản hồi. Hãy chờ hoặc hủy lời mời đó trước.'
          : 'Bạn đang có một lời mời trò chuyện 3 phút đến chưa phản hồi.',
    };
  }

  // Rule 3: Receiver presence — Online or Ready for chat can receive instant invite;
  // Offline / Busy / In challenge unlocks the async Offline Icebreaker Card fallback instead of dead-ending!
  const receiverPresence = getPresenceForUser(receiverId, realtimeState);
  const receiverStatus = getPresenceDisplayStatus(receiverPresence);

  if (receiverStatus === 'offline') {
    return {
      allowed: false,
      canSendOfflineCard: true,
      reason: `${receiverName} hiện đang Offline. Bạn có thể gửi thẻ câu hỏi mở lời kèm câu trả lời ngắn để đối phương phản hồi khi quay lại.`,
    };
  }
  if (receiverStatus === 'in_challenge') {
    return {
      allowed: false,
      canSendOfflineCard: true,
      reason: `${receiverName} đang tham gia một thử thách 3 phút khác. Bạn có thể gửi thẻ câu hỏi mở lời để đối phương xem sau nhé.`,
    };
  }
  if (receiverStatus === 'busy') {
    return {
      allowed: false,
      canSendOfflineCard: true,
      reason: `${receiverName} đang ở trạng thái Đang bận. Bạn có thể gửi thẻ câu hỏi mở lời để đối phương phản hồi khi tiện.`,
    };
  }

  // Rule 4: Receiver cannot have another pending invite conflict
  const receiverPending = getActivePendingInviteForUser(
    receiverId,
    realtimeState,
    now
  );
  if (receiverPending) {
    return {
      allowed: false,
      canSendOfflineCard: true,
      reason: `${receiverName} hiện đang có một lời mời trò chuyện 3 phút khác chờ xử lý.`,
    };
  }

  // Rule 5: 5-minute cooldown after declined or expired
  const cooldown = getActiveCooldownForPair(
    senderId,
    receiverId,
    realtimeState,
    now
  );
  if (cooldown) {
    const remainingSec = getRemainingSeconds(cooldown.untilAt, now);
    return {
      allowed: false,
      canSendOfflineCard: false,
      cooldownRemainingSec: remainingSec,
      reason: `Bạn có thể gửi lại lời mời tới ${receiverName} sau ${formatCountdown(remainingSec)} để giữ trải nghiệm nhẹ nhàng, không làm phiền.`,
    };
  }

  return { allowed: true, canSendOfflineCard: false };
}

export interface RealtimeActionResult {
  ok: boolean;
  state: RealtimeChatStoreState;
  error?: string;
  message?: string;
  invite?: InstantChatInvite;
  room?: InstantChallengeRoom;
}

export function sendInstantChatInvite(
  realtimeState: RealtimeChatStoreState,
  friendshipState: FriendshipStoreState,
  senderId: string,
  receiverId: string,
  receiverName: string,
  now = Date.now(),
  profilesById: Record<string, StudentProfile> = {},
  options?: { targetAllowsChallengeInvites?: boolean }
): RealtimeActionResult {
  const reconciled = reconcileExpiredInvitesAndRooms(
    realtimeState,
    now,
    profilesById
  );

  const check = checkCanSendInstantInvite(
    senderId,
    receiverId,
    friendshipState,
    reconciled,
    receiverName,
    now,
    options
  );
  if (!check.allowed) {
    return {
      ok: false,
      state: reconciled,
      error:
        check.reason ||
        `Hiện chưa thể gửi lời mời trò chuyện 3 phút tới ${receiverName}.`,
    };
  }

  const newInvite: InstantChatInvite = {
    id: `ic-${senderId}-${receiverId}-${now}`,
    senderId,
    receiverId,
    status: 'pending',
    createdAt: now,
    expiresAt: now + INVITE_DURATION_MS,
    senderReadyToEnter: false,
    receiverReadyToEnter: false,
  };

  return {
    ok: true,
    invite: newInvite,
    message: `Đã gửi lời mời trò chuyện 3 phút tới ${receiverName}. Đang chờ phản hồi trong 03:00.`,
    state: {
      ...reconciled,
      activeRoom:
        reconciled.activeRoom?.status === 'ended'
          ? null
          : reconciled.activeRoom,
      invites: [newInvite, ...reconciled.invites],
    },
  };
}

export interface AcceptInviteRoomOptions {
  initialPromptIndex?: number;
  initialPromptCategory?: string;
  initialPromptQuestion?: string;
  selectedTopics?: string[];
  sharedCourses?: string[];
  wasAlreadyFriends?: boolean;
}

export function respondToInstantInvite(
  realtimeState: RealtimeChatStoreState,
  inviteId: string,
  actorId: string,
  decision: 'accept' | 'decline',
  actorName: string,
  senderName: string,
  now = Date.now(),
  profilesById: Record<string, StudentProfile> = {},
  roomOptions: AcceptInviteRoomOptions = {}
): RealtimeActionResult {
  const reconciled = reconcileExpiredInvitesAndRooms(
    realtimeState,
    now,
    profilesById
  );
  const invite = reconciled.invites.find((i) => i.id === inviteId);

  if (!invite) {
    return {
      ok: false,
      state: reconciled,
      error: 'Không tìm thấy lời mời trò chuyện này.',
    };
  }
  if (invite.receiverId !== actorId) {
    return {
      ok: false,
      state: reconciled,
      error: 'Chỉ người nhận mới có thể phản hồi lời mời này.',
    };
  }
  if (invite.status === 'expired' || now >= invite.expiresAt) {
    return {
      ok: false,
      state: reconciled,
      error: 'Lời mời đã hết hạn sau 03:00 nên không thể chấp nhận nữa.',
    };
  }
  if (invite.status !== 'pending') {
    return {
      ok: false,
      state: reconciled,
      error: 'Lời mời này đã được xử lý hoặc đã bị hủy trước đó.',
    };
  }

  if (decision === 'accept') {
    // Đợt 7 Req 3: Enter the 3-minute room DIRECTLY upon acceptance — no 60s Ready Room or redundant confirmations!
    const roomId = `room-${invite.id}-${now}`;
    const senderProfile = profilesById[invite.senderId];
    const receiverProfile = profilesById[invite.receiverId];
    const computedSharedCourses =
      roomOptions.sharedCourses ??
      getSharedCourses(senderProfile?.courses, receiverProfile?.courses);
    const computedTopics =
      roomOptions.selectedTopics && roomOptions.selectedTopics.length > 0
        ? roomOptions.selectedTopics.slice(0, 3)
        : selectTopChallengeTopics(
            senderProfile?.interests || [],
            receiverProfile?.interests || [],
            [],
            3,
            senderProfile?.courses || [],
            receiverProfile?.courses || []
          );
    const initialPromptIndex = roomOptions.initialPromptIndex ?? 0;
    const initialPromptCategory =
      roomOptions.initialPromptCategory || 'Điểm chung';
    const discussedQuestions = roomOptions.initialPromptQuestion
      ? [roomOptions.initialPromptQuestion]
      : [];

    const room: InstantChallengeRoom = {
      id: roomId,
      inviteId: invite.id,
      participantIds: [invite.senderId, invite.receiverId],
      status: 'active',
      startedAt: now,
      endsAt: now + CHALLENGE_DURATION_MS,
      promptIndex: initialPromptIndex,
      selectedTopics:
        computedTopics.length > 0 ? computedTopics : ['Sở thích chung'],
      sharedCourses: computedSharedCourses,
      usedPromptIndices: [initialPromptIndex],
      discussedTopics: [initialPromptCategory],
      discussedQuestions,
      messages: [
        {
          id: `sys-start-${now}`,
          senderId: 'system',
          text: `Phòng trò chuyện 3 phút đã mở! Chủ đề chung: ${computedTopics.length > 0 ? computedTopics.join(', ') : 'Sở thích chung'}. Đồng hồ 03:00 bắt đầu ngay bây giờ.`,
          remainingLabel: '03:00',
          createdAt: now,
        },
      ],
      disconnectedUserIds: [],
      wasAlreadyFriends: Boolean(roomOptions.wasAlreadyFriends),
      connectionDecisions: {},
    };

    const updatedInvite: InstantChatInvite = {
      ...invite,
      status: 'accepted',
      respondedAt: now,
      senderReadyToEnter: true,
      receiverReadyToEnter: true,
      roomId,
    };

    const pSender = getPresenceForUser(invite.senderId, reconciled);
    const pReceiver = getPresenceForUser(invite.receiverId, reconciled);

    const senderNotice: FriendNotificationRecord = {
      id: `inv-acc-${invite.id}-${now}`,
      recipientId: invite.senderId,
      tone: 'success',
      text: `${actorName} đã đồng ý lời mời! Phòng trò chuyện 3 phút đã mở ngay lập tức.`,
      createdAt: now,
      read: false,
    };

    return {
      ok: true,
      invite: updatedInvite,
      room,
      message: `Bạn đã đồng ý lời mời của ${senderName}. Phòng trò chuyện 3 phút bắt đầu ngay!`,
      state: {
        ...reconciled,
        presenceByUserId: {
          ...reconciled.presenceByUserId,
          [invite.senderId]: {
            ...pSender,
            online: true,
            inChallenge: true,
            updatedAt: now,
          },
          [invite.receiverId]: {
            ...pReceiver,
            online: true,
            inChallenge: true,
            updatedAt: now,
          },
        },
        invites: reconciled.invites.map((i) =>
          i.id === inviteId ? updatedInvite : i
        ),
        activeRoom: room,
        notices: [senderNotice, ...reconciled.notices],
      },
    };
  }

  // Decision === 'decline'
  const declinedInvite: InstantChatInvite = {
    ...invite,
    status: 'declined',
    respondedAt: now,
  };
  const cooldown: InviteCooldownRecord = {
    senderId: invite.senderId,
    receiverId: invite.receiverId,
    untilAt: now + INVITE_COOLDOWN_MS,
    reason: 'declined',
  };
  const senderNotice: FriendNotificationRecord = {
    id: `inv-dec-${invite.id}-${now}`,
    recipientId: invite.senderId,
    tone: 'neutral',
    text: `${actorName} hiện chưa tiện tham gia thử thách 3 phút lúc này. Không sao cả, hai bạn có thể trò chuyện vào lúc khác nhé.`,
    createdAt: now,
    read: false,
  };

  return {
    ok: true,
    invite: declinedInvite,
    message: `Đã từ chối nhẹ nhàng lời mời trò chuyện 3 phút của ${senderName}.`,
    state: {
      ...reconciled,
      invites: reconciled.invites.map((i) =>
        i.id === inviteId ? declinedInvite : i
      ),
      cooldowns: [
        cooldown,
        ...reconciled.cooldowns.filter(
          (c) =>
            !(c.senderId === invite.senderId && c.receiverId === invite.receiverId)
        ),
      ],
      notices: [senderNotice, ...reconciled.notices],
    },
  };
}

export function cancelInstantInvite(
  realtimeState: RealtimeChatStoreState,
  inviteId: string,
  actorId: string,
  receiverName: string,
  senderName: string,
  now = Date.now(),
  profilesById: Record<string, StudentProfile> = {}
): RealtimeActionResult {
  const reconciled = reconcileExpiredInvitesAndRooms(
    realtimeState,
    now,
    profilesById
  );
  const invite = reconciled.invites.find((i) => i.id === inviteId);

  if (!invite) {
    return {
      ok: false,
      state: reconciled,
      error: 'Không tìm thấy lời mời cần hủy.',
    };
  }
  if (invite.status !== 'pending' && invite.status !== 'accepted') {
    return {
      ok: false,
      state: reconciled,
      error: 'Lời mời này không còn ở trạng thái có thể hủy.',
    };
  }
  if (invite.status === 'pending' && invite.senderId !== actorId) {
    return {
      ok: false,
      state: reconciled,
      error: 'Chỉ người gửi mới có thể hủy lời mời đang chờ này.',
    };
  }
  if (
    invite.status === 'accepted' &&
    invite.senderId !== actorId &&
    invite.receiverId !== actorId
  ) {
    return {
      ok: false,
      state: reconciled,
      error: 'Bạn không thuộc phòng chờ của lời mời này.',
    };
  }

  const isLeavingReadyRoom = invite.status === 'accepted' && !invite.roomId;
  const cancelledInvite: InstantChatInvite = {
    ...invite,
    status: 'cancelled',
    cancelReason: isLeavingReadyRoom ? 'ready_room_left' : 'sender_cancelled',
    cancelledByUserId: actorId,
    respondedAt: now,
  };

  const otherId =
    actorId === invite.senderId ? invite.receiverId : invite.senderId;
  const actorLabel =
    actorId === invite.senderId ? senderName : receiverName;

  const otherNotice: FriendNotificationRecord = {
    id: `inv-can-${invite.id}-${now}`,
    recipientId: otherId,
    tone: 'neutral',
    text: isLeavingReadyRoom
      ? `${actorLabel} đã rời phòng chuẩn bị trước khi bắt đầu. Quan hệ bạn bè không bị ảnh hưởng.`
      : `${actorLabel} đã hủy lời mời trò chuyện 3 phút trước khi bắt đầu.`,
    createdAt: now,
    read: false,
  };

  return {
    ok: true,
    invite: cancelledInvite,
    message: isLeavingReadyRoom
      ? `Bạn đã rời phòng chuẩn bị với ${actorId === invite.senderId ? receiverName : senderName}.`
      : `Đã hủy lời mời trò chuyện 3 phút với ${actorId === invite.senderId ? receiverName : senderName}.`,
    state: {
      ...reconciled,
      invites: reconciled.invites.map((i) =>
        i.id === inviteId ? cancelledInvite : i
      ),
      notices: [otherNotice, ...reconciled.notices],
    },
  };
}

export function updateUserPresence(
  realtimeState: RealtimeChatStoreState,
  userId: string,
  preset: PresencePreset,
  userName: string,
  now = Date.now(),
  profilesById: Record<string, StudentProfile> = {}
): RealtimeActionResult {
  const reconciled = reconcileExpiredInvitesAndRooms(
    realtimeState,
    now,
    profilesById
  );
  const current = getPresenceForUser(userId, reconciled);

  const nextRecord: UserPresenceRecord = {
    ...current,
    userId,
    online: preset !== 'offline',
    readyForChat: preset === 'ready_for_chat' && !current.inChallenge,
    busy: preset === 'busy',
    updatedAt: now,
  };

  const becameUnavailableForInvites = !nextRecord.online || nextRecord.busy;
  const newNotices: FriendNotificationRecord[] = [];
  let cancelledCount = 0;

  // If receiver goes Offline or Busy while a pending invite exists, close cleanly on both sides!
  const wentOfflineOrBusy = !nextRecord.online || nextRecord.busy;
  const nextInvites = reconciled.invites.map((inv) => {
    if (
      becameUnavailableForInvites &&
      inv.status === 'pending' &&
      inv.receiverId === userId
    ) {
      cancelledCount += 1;
      const senderName = profilesById[inv.senderId]?.name || 'bạn HUST';
      newNotices.push({
        id: `inv-unavail-sender-${inv.id}-${now}`,
        recipientId: inv.senderId,
        tone: 'neutral',
        text: `${userName} vừa tắt trạng thái sẵn sàng trò chuyện nên lời mời 3 phút đã tự động khép lại. Bạn có thể mời lại khi đối phương rảnh nhé.`,
        createdAt: now,
        read: false,
      });
      newNotices.push({
        id: `inv-unavail-recv-${inv.id}-${now}`,
        recipientId: inv.receiverId,
        tone: 'neutral',
        text: `Lời mời trò chuyện 3 phút đang chờ từ ${senderName} đã được đóng vì bạn tắt trạng thái Sẵn sàng.`,
        createdAt: now,
        read: false,
      });
      return {
        ...inv,
        status: 'cancelled' as const,
        cancelReason: 'receiver_unavailable' as const,
        cancelledByUserId: userId,
        respondedAt: now,
      };
    }

    if (
      wentOfflineOrBusy &&
      inv.status === 'accepted' &&
      !inv.roomId &&
      (inv.senderId === userId || inv.receiverId === userId)
    ) {
      cancelledCount += 1;
      const otherId = inv.senderId === userId ? inv.receiverId : inv.senderId;
      newNotices.push({
        id: `ready-unavail-other-${inv.id}-${now}`,
        recipientId: otherId,
        tone: 'neutral',
        text: `${userName} vừa chuyển sang trạng thái không trực tuyến/đang bận nên phòng chuẩn bị không thể tiếp tục.`,
        createdAt: now,
        read: false,
      });
      return {
        ...inv,
        status: 'cancelled' as const,
        cancelReason: 'ready_room_unavailable' as const,
        cancelledByUserId: userId,
        respondedAt: now,
      };
    }

    return inv;
  });

  return {
    ok: true,
    message:
      cancelledCount > 0
        ? `Đã cập nhật trạng thái của ${userName} và tự động đóng lời mời đang chờ.`
        : `Đã cập nhật trạng thái của ${userName}.`,
    state: {
      ...reconciled,
      presenceByUserId: {
        ...reconciled.presenceByUserId,
        [userId]: nextRecord,
      },
      invites: nextInvites,
      notices:
        newNotices.length > 0
          ? [...newNotices, ...reconciled.notices]
          : reconciled.notices,
    },
  };
}

export function toggleReadyRoomDisconnect(
  state: RealtimeChatStoreState,
  inviteId: string,
  targetUserId: string,
  now = Date.now()
): RealtimeChatStoreState {
  return {
    ...state,
    invites: state.invites.map((inv) => {
      if (inv.id !== inviteId || inv.status !== 'accepted' || inv.roomId) {
        return inv;
      }
      const existing = inv.readyDisconnectedUserIds || [];
      const isDisconnected = existing.includes(targetUserId);
      const nextDisconnected = isDisconnected
        ? existing.filter((id) => id !== targetUserId)
        : [...existing, targetUserId];
      return {
        ...inv,
        readyDisconnectedUserIds: nextDisconnected,
        // Extend ready timeout gently if someone just reconnected with <5s left? No — keep wall-clock faithful.
        respondedAt: inv.respondedAt ?? now,
      };
    }),
  };
}

export function fastForwardReadyRoomTimeout(
  state: RealtimeChatStoreState,
  inviteId: string,
  now = Date.now(),
  profilesById: Record<string, StudentProfile> = {}
): RealtimeChatStoreState {
  const shifted: RealtimeChatStoreState = {
    ...state,
    invites: state.invites.map((inv) =>
      inv.id === inviteId && inv.status === 'accepted' && !inv.roomId
        ? { ...inv, readyExpiresAt: now - 1000 }
        : inv
    ),
  };
  return reconcileExpiredInvitesAndRooms(shifted, now, profilesById);
}

export interface EnterChallengeRoomOptions {
  initialPromptIndex?: number;
  initialPromptQuestion?: string;
  selectedTopics?: string[];
  profilesById?: Record<string, StudentProfile>;
}

export function confirmEnterChallengeRoom(
  realtimeState: RealtimeChatStoreState,
  inviteId: string,
  actorId: string,
  initialPromptCategory: string,
  quickTags: string[],
  now = Date.now(),
  options: EnterChallengeRoomOptions = {}
): RealtimeActionResult {
  const reconciled = reconcileExpiredInvitesAndRooms(
    realtimeState,
    now,
    options.profilesById || {}
  );
  const invite = reconciled.invites.find((i) => i.id === inviteId);
  if (!invite || invite.status !== 'accepted') {
    const timedOut =
      invite?.status === 'cancelled' &&
      invite.cancelReason === 'ready_room_timeout';
    return {
      ok: false,
      state: reconciled,
      error: timedOut
        ? 'Phòng chuẩn bị đã hết 60 giây chờ vào phòng. Bạn có thể gửi lại lời mời khi cả hai sẵn sàng.'
        : 'Lời mời chưa được đồng ý hoặc phòng chuẩn bị đã đóng.',
    };
  }
  if (invite.senderId !== actorId && invite.receiverId !== actorId) {
    return {
      ok: false,
      state: reconciled,
      error: 'Bạn không thuộc lời mời trò chuyện 3 phút này.',
    };
  }

  const disconnectedIds = (invite.readyDisconnectedUserIds || []).filter(
    (id) => id !== actorId
  );

  const updatedInvite: InstantChatInvite = {
    ...invite,
    readyDisconnectedUserIds: disconnectedIds,
    senderReadyToEnter:
      actorId === invite.senderId ? true : invite.senderReadyToEnter,
    receiverReadyToEnter:
      actorId === invite.receiverId ? true : invite.receiverReadyToEnter,
  };

  // Requirement V.B & Đợt 4 II: Challenge 03:00 timer ONLY starts when BOTH participants are connected AND have clicked "Vào phòng ngay"!
  const bothReady =
    updatedInvite.senderReadyToEnter && updatedInvite.receiverReadyToEnter;
  const partnerStillDisconnected = disconnectedIds.length > 0;

  if (!bothReady || partnerStillDisconnected) {
    return {
      ok: true,
      invite: updatedInvite,
      message: partnerStillDisconnected
        ? 'Bạn đã sẵn sàng vào phòng, nhưng đối phương đang tạm mất kết nối trong phòng chuẩn bị. Chờ đối phương kết nối lại để bắt đầu.'
        : 'Bạn đã sẵn sàng vào phòng! Đồng hồ thử thách 03:00 sẽ bắt đầu ngay khi đối phương cũng nhấn "Vào phòng ngay".',
      state: {
        ...reconciled,
        invites: reconciled.invites.map((i) =>
          i.id === inviteId ? updatedInvite : i
        ),
      },
    };
  }

  // Both participants confirmed -> Create room with brand-new independent 03:00 timer!
  const roomId = `room-${invite.id}-${now}`;
  const selectedTopics = (
    options.selectedTopics && options.selectedTopics.length > 0
      ? options.selectedTopics
      : quickTags
  ).slice(0, 3);
  const initialPromptIndex = options.initialPromptIndex ?? 0;
  const discussedQuestions = options.initialPromptQuestion
    ? [options.initialPromptQuestion]
    : [];

  const room: InstantChallengeRoom = {
    id: roomId,
    inviteId: invite.id,
    participantIds: [invite.senderId, invite.receiverId],
    status: 'active',
    startedAt: now,
    endsAt: now + CHALLENGE_DURATION_MS,
    promptIndex: initialPromptIndex,
    selectedTopics:
      selectedTopics.length > 0 ? selectedTopics : ['Sở thích chung'],
    usedPromptIndices: [initialPromptIndex],
    discussedTopics: [initialPromptCategory],
    discussedQuestions,
    messages: [
      {
        id: `sys-start-${now}`,
        senderId: 'system',
        text: `Cả hai đã vào phòng! Chủ đề phiên này: ${selectedTopics.length > 0 ? selectedTopics.join(', ') : 'Sở thích chung'}. Đồng hồ thử thách 03:00 bắt đầu ngay bây giờ.`,
        remainingLabel: '03:00',
        createdAt: now,
      },
    ],
    disconnectedUserIds: [],
  };

  const linkedInvite: InstantChatInvite = {
    ...updatedInvite,
    roomId,
  };

  const pSender = getPresenceForUser(invite.senderId, reconciled);
  const pReceiver = getPresenceForUser(invite.receiverId, reconciled);

  return {
    ok: true,
    invite: linkedInvite,
    room,
    message: 'Cả hai đã vào phòng! Thử thách trò chuyện 3 phút bắt đầu.',
    state: {
      ...reconciled,
      presenceByUserId: {
        ...reconciled.presenceByUserId,
        [invite.senderId]: {
          ...pSender,
          online: true,
          inChallenge: true,
          updatedAt: now,
        },
        [invite.receiverId]: {
          ...pReceiver,
          online: true,
          inChallenge: true,
          updatedAt: now,
        },
      },
      invites: reconciled.invites.map((i) =>
        i.id === inviteId ? linkedInvite : i
      ),
      activeRoom: room,
    },
  };
}

export function appendRoomMessage(
  state: RealtimeChatStoreState,
  senderId: string,
  text: string,
  now = Date.now()
): RealtimeChatStoreState {
  const trimmed = text.trim();
  if (
    !trimmed ||
    !state.activeRoom ||
    state.activeRoom.status !== 'active' ||
    now >= state.activeRoom.endsAt
  ) {
    return state;
  }

  // Prevent rapid duplicate identical submissions from the same sender
  const lastUserMsg = [...state.activeRoom.messages]
    .reverse()
    .find((m) => m.senderId !== 'system');
  if (
    lastUserMsg &&
    lastUserMsg.senderId === senderId &&
    lastUserMsg.text === trimmed &&
    Math.abs(now - lastUserMsg.createdAt) < MESSAGE_DEDUPE_WINDOW_MS
  ) {
    return state;
  }

  const remainingSec = getRemainingSeconds(state.activeRoom.endsAt, now);
  const msg: ChallengeRoomMessage = {
    id: `rm-${senderId}-${now}-${Math.random().toString(36).slice(2, 6)}`,
    senderId,
    text: trimmed,
    remainingLabel: formatCountdown(remainingSec),
    createdAt: now,
  };
  return {
    ...state,
    activeRoom: {
      ...state.activeRoom,
      messages: [...state.activeRoom.messages, msg],
      lastUserMessageAt: now,
      inactivitySimulatedAt: undefined,
    },
  };
}

export function changeRoomPrompt(
  state: RealtimeChatStoreState,
  nextPromptIndex: number,
  category: string,
  question: string,
  now = Date.now()
): RealtimeChatStoreState {
  if (
    !state.activeRoom ||
    state.activeRoom.status !== 'active' ||
    now >= state.activeRoom.endsAt
  ) {
    return state;
  }
  const remainingSec = getRemainingSeconds(state.activeRoom.endsAt, now);
  const discussedTopics = state.activeRoom.discussedTopics.includes(category)
    ? state.activeRoom.discussedTopics
    : [...state.activeRoom.discussedTopics, category];
  const existingQuestions = state.activeRoom.discussedQuestions || [];
  const discussedQuestions = existingQuestions.includes(question)
    ? existingQuestions
    : [...existingQuestions, question];
  const existingUsed = state.activeRoom.usedPromptIndices || [
    state.activeRoom.promptIndex,
  ];
  const usedPromptIndices = existingUsed.includes(nextPromptIndex)
    ? [nextPromptIndex]
    : [...existingUsed, nextPromptIndex];

  return {
    ...state,
    activeRoom: {
      ...state.activeRoom,
      // IMPORTANT: startedAt and endsAt are NEVER modified when changing question!
      promptIndex: nextPromptIndex,
      usedPromptIndices,
      discussedTopics,
      discussedQuestions,
      messages: [
        ...state.activeRoom.messages,
        {
          id: `sys-prompt-${now}`,
          senderId: 'system',
          text: `Đã đổi nhiệm vụ mới (${category}): "${question}"`,
          remainingLabel: formatCountdown(remainingSec),
          createdAt: now,
        },
      ],
    },
  };
}

export function simulateRoomInactivity(
  state: RealtimeChatStoreState,
  now = Date.now()
): RealtimeChatStoreState {
  if (!state.activeRoom || state.activeRoom.status !== 'active') return state;
  return {
    ...state,
    activeRoom: {
      ...state.activeRoom,
      inactivitySimulatedAt: now,
    },
  };
}

export function fastForwardRoomExpiry(
  state: RealtimeChatStoreState,
  now = Date.now(),
  profilesById: Record<string, StudentProfile> = {}
): RealtimeChatStoreState {
  if (!state.activeRoom || state.activeRoom.status !== 'active') return state;
  const shifted: RealtimeChatStoreState = {
    ...state,
    activeRoom: {
      ...state.activeRoom,
      startedAt: now - CHALLENGE_DURATION_MS,
      endsAt: now,
    },
  };
  return reconcileExpiredInvitesAndRooms(shifted, now, profilesById);
}

export function toggleRoomParticipantDisconnect(
  state: RealtimeChatStoreState,
  targetUserId: string,
  targetName: string,
  now = Date.now()
): RealtimeChatStoreState {
  if (!state.activeRoom || state.activeRoom.status !== 'active') return state;
  const currentlyDisconnected =
    state.activeRoom.disconnectedUserIds.includes(targetUserId);
  const nextDisconnected = currentlyDisconnected
    ? state.activeRoom.disconnectedUserIds.filter((id) => id !== targetUserId)
    : [...state.activeRoom.disconnectedUserIds, targetUserId];
  const remainingSec = getRemainingSeconds(state.activeRoom.endsAt, now);

  return {
    ...state,
    activeRoom: {
      ...state.activeRoom,
      disconnectedUserIds: nextDisconnected,
      messages: [
        ...state.activeRoom.messages,
        {
          id: `sys-conn-${now}`,
          senderId: 'system',
          text: currentlyDisconnected
            ? `${targetName} đã kết nối lại vào phòng trò chuyện (mô phỏng).`
            : `${targetName} tạm mất kết nối hoặc vừa rời khỏi phòng (mô phỏng).`,
          remainingLabel: formatCountdown(remainingSec),
          createdAt: now,
        },
      ],
    },
  };
}

export function endActiveChallengeRoom(
  state: RealtimeChatStoreState,
  actorId: string,
  reason: 'completed' | 'ended_early' | 'partner_left' | 'blocked' = 'ended_early',
  now = Date.now()
): RealtimeChatStoreState {
  if (!state.activeRoom) return state;
  if (state.activeRoom.status === 'ended') return state;
  const [p1, p2] = state.activeRoom.participantIds;
  const effectiveEndedAt =
    reason === 'completed'
      ? state.activeRoom.endsAt
      : Math.min(now, state.activeRoom.endsAt);

  return {
    ...state,
    presenceByUserId: {
      ...state.presenceByUserId,
      [p1]: {
        ...getPresenceForUser(p1, state),
        inChallenge: false,
        updatedAt: now,
      },
      [p2]: {
        ...getPresenceForUser(p2, state),
        inChallenge: false,
        updatedAt: now,
      },
    },
    activeRoom: {
      ...state.activeRoom,
      status: 'ended',
      endedAt: effectiveEndedAt,
      endedByUserId: actorId,
      endedReason: reason,
      decisionExpiresAt:
        !state.activeRoom.wasAlreadyFriends && reason !== 'blocked'
          ? effectiveEndedAt + DECISION_WAIT_DURATION_MS
          : undefined,
    },
  };
}

export function cancelRealtimeActivityOnBlock(
  state: RealtimeChatStoreState,
  blockerId: string,
  blockedId: string,
  now = Date.now()
): RealtimeChatStoreState {
  if (!blockerId || !blockedId || blockerId === blockedId) return state;
  const involvesPair = (a: string, b: string) =>
    (a === blockerId && b === blockedId) ||
    (a === blockedId && b === blockerId);

  let changed = false;
  const nextInvites = state.invites.map((inv) => {
    if (
      involvesPair(inv.senderId, inv.receiverId) &&
      (inv.status === 'pending' || (inv.status === 'accepted' && !inv.roomId))
    ) {
      changed = true;
      return {
        ...inv,
        status: 'cancelled' as const,
        cancelReason: 'blocked_between_users' as const,
        cancelledByUserId: blockerId,
        respondedAt: now,
      };
    }
    return inv;
  });

  let nextPresence = state.presenceByUserId;
  let nextRoom = state.activeRoom;
  if (
    nextRoom &&
    nextRoom.status === 'active' &&
    nextRoom.participantIds.includes(blockerId) &&
    nextRoom.participantIds.includes(blockedId)
  ) {
    changed = true;
    const [p1, p2] = nextRoom.participantIds;
    nextPresence = {
      ...nextPresence,
      [p1]: {
        ...getPresenceForUser(p1, state),
        inChallenge: false,
        updatedAt: now,
      },
      [p2]: {
        ...getPresenceForUser(p2, state),
        inChallenge: false,
        updatedAt: now,
      },
    };
    nextRoom = {
      ...nextRoom,
      status: 'ended',
      endedAt: Math.min(now, nextRoom.endsAt),
      endedByUserId: blockerId,
      endedReason: 'blocked',
      messages: [
        ...nextRoom.messages,
        {
          id: `sys-blocked-${now}`,
          senderId: 'system',
          text: 'Phiên trò chuyện 3 phút đã kết thúc và không thể tiếp tục gửi tin nhắn.',
          remainingLabel: formatCountdown(getRemainingSeconds(nextRoom.endsAt, now)),
          createdAt: now,
        },
      ],
    };
  }

  const nextIcebreakerCards = (state.icebreakerCards || []).map((card) => {
    if (
      involvesPair(card.senderId, card.receiverId) &&
      card.status !== 'dismissed'
    ) {
      changed = true;
      return { ...card, status: 'dismissed' as const };
    }
    return card;
  });

  if (!changed) return state;

  return {
    ...state,
    presenceByUserId: nextPresence,
    invites: nextInvites,
    activeRoom: nextRoom,
    icebreakerCards: nextIcebreakerCards,
  };
}

// ── Đợt 7: Offline Icebreaker Cards (Async Connection Fallback) ──────────────

export function checkCanSendOfflineIcebreakerCard(
  senderId: string,
  receiverId: string,
  friendshipState: FriendshipStoreState,
  receiverName: string
): { allowed: boolean; reason?: string } {
  if (!senderId || !receiverId || senderId === receiverId) {
    return {
      allowed: false,
      reason: 'Không thể gửi thẻ câu hỏi mở lời tới chính bạn.',
    };
  }
  const blockRel = getBlockRelation(senderId, receiverId, friendshipState.blocks);
  if (blockRel === 'blocked_by_me') {
    return {
      allowed: false,
      reason:
        'Bạn đã chặn người dùng này nên không thể gửi thẻ câu hỏi mở lời.',
    };
  }
  if (blockRel === 'blocked_by_other') {
    return {
      allowed: false,
      reason: `Hiện không thể gửi thẻ câu hỏi mở lời tới ${receiverName}.`,
    };
  }
  return { allowed: true };
}

export interface SendIcebreakerCardInput {
  senderId: string;
  receiverId: string;
  senderName: string;
  receiverName: string;
  question: string;
  category: string;
  sharedBasis?: string;
  senderAnswer: string;
}

export function sendOfflineIcebreakerCard(
  realtimeState: RealtimeChatStoreState,
  friendshipState: FriendshipStoreState,
  input: SendIcebreakerCardInput,
  now = Date.now()
): {
  ok: boolean;
  state: RealtimeChatStoreState;
  card?: OfflineIcebreakerCard;
  message?: string;
  error?: string;
} {
  const eligibility = checkCanSendOfflineIcebreakerCard(
    input.senderId,
    input.receiverId,
    friendshipState,
    input.receiverName
  );
  if (!eligibility.allowed) {
    return {
      ok: false,
      state: realtimeState,
      error: eligibility.reason || 'Không thể gửi thẻ câu hỏi mở lời.',
    };
  }

  const trimmedAnswer = input.senderAnswer.trim();
  if (trimmedAnswer.length < 2) {
    return {
      ok: false,
      state: realtimeState,
      error: 'Hãy viết câu trả lời ngắn của bạn (tối thiểu 2 ký tự) để mở lời tự nhiên hơn.',
    };
  }
  if (trimmedAnswer.length > 280) {
    return {
      ok: false,
      state: realtimeState,
      error: 'Câu trả lời mở lời nên ngắn gọn trong 280 ký tự.',
    };
  }

  const newCard: OfflineIcebreakerCard = {
    id: `ice-${input.senderId}-${input.receiverId}-${now}`,
    senderId: input.senderId,
    receiverId: input.receiverId,
    question: input.question.trim(),
    category: input.category.trim() || 'Mở lời làm quen',
    sharedBasis: input.sharedBasis?.trim() || undefined,
    senderAnswer: trimmedAnswer,
    status: 'sent',
    createdAt: now,
  };

  const receiverNotice: FriendNotificationRecord = {
    id: `ice-notice-${newCard.id}`,
    recipientId: input.receiverId,
    tone: 'success',
    text: `${input.senderName} đã gửi cho bạn một thẻ câu hỏi mở lời khi bạn đang Offline. Bạn có thể xem và phản hồi khi tiện!`,
    createdAt: now,
    read: false,
  };

  return {
    ok: true,
    card: newCard,
    message: `Đã gửi thẻ câu hỏi mở lời tới ${input.receiverName}. Đối phương sẽ xem và phản hồi khi quay lại ứng dụng.`,
    state: {
      ...realtimeState,
      icebreakerCards: [newCard, ...(realtimeState.icebreakerCards || [])],
      notices: [receiverNotice, ...realtimeState.notices],
    },
  };
}

export function replyToOfflineIcebreakerCard(
  realtimeState: RealtimeChatStoreState,
  friendshipState: FriendshipStoreState,
  cardId: string,
  actorId: string,
  actorName: string,
  replyText: string,
  now = Date.now()
): {
  ok: boolean;
  state: RealtimeChatStoreState;
  card?: OfflineIcebreakerCard;
  message?: string;
  error?: string;
} {
  const cards = realtimeState.icebreakerCards || [];
  const card = cards.find((c) => c.id === cardId);
  if (!card) {
    return {
      ok: false,
      state: realtimeState,
      error: 'Không tìm thấy thẻ câu hỏi mở lời này.',
    };
  }
  if (card.receiverId !== actorId) {
    return {
      ok: false,
      state: realtimeState,
      error: 'Chỉ người nhận mới có thể phản hồi thẻ câu hỏi này.',
    };
  }
  if (isBlockedBetween(card.senderId, card.receiverId, friendshipState.blocks)) {
    return {
      ok: false,
      state: realtimeState,
      error: 'Không thể phản hồi vì một trong hai bên đã chặn nhau.',
    };
  }
  if (card.status === 'dismissed') {
    return {
      ok: false,
      state: realtimeState,
      error: 'Thẻ câu hỏi mở lời này đã được đóng.',
    };
  }

  const trimmedReply = replyText.trim();
  if (trimmedReply.length < 2) {
    return {
      ok: false,
      state: realtimeState,
      error: 'Hãy nhập câu phản hồi ngắn (tối thiểu 2 ký tự).',
    };
  }

  const updatedCard: OfflineIcebreakerCard = {
    ...card,
    receiverReply: trimmedReply.slice(0, 280),
    status: 'replied',
    repliedAt: now,
  };

  const senderNotice: FriendNotificationRecord = {
    id: `ice-reply-${card.id}-${now}`,
    recipientId: card.senderId,
    tone: 'success',
    text: `${actorName} đã phản hồi thẻ câu hỏi mở lời của bạn! Hai bạn có thể mời trò chuyện 3 phút khi cùng trực tuyến.`,
    createdAt: now,
    read: false,
  };

  return {
    ok: true,
    card: updatedCard,
    message: 'Đã gửi phản hồi thẻ mở lời! Bạn có thể mời trò chuyện 3 phút khi cả hai cùng Online.',
    state: {
      ...realtimeState,
      icebreakerCards: cards.map((c) => (c.id === cardId ? updatedCard : c)),
      notices: [senderNotice, ...realtimeState.notices],
    },
  };
}

export function dismissOfflineIcebreakerCard(
  realtimeState: RealtimeChatStoreState,
  cardId: string,
  actorId: string
): RealtimeChatStoreState {
  const cards = realtimeState.icebreakerCards || [];
  return {
    ...realtimeState,
    icebreakerCards: cards.map((c) =>
      c.id === cardId && c.receiverId === actorId
        ? { ...c, status: 'dismissed' as const }
        : c
    ),
  };
}

export function getIncomingIcebreakerCardsForUser(
  userId: string,
  realtimeState: RealtimeChatStoreState,
  friendshipState: FriendshipStoreState
): OfflineIcebreakerCard[] {
  return (realtimeState.icebreakerCards || [])
    .filter(
      (c) =>
        c.receiverId === userId &&
        c.status !== 'dismissed' &&
        !isBlockedBetween(userId, c.senderId, friendshipState.blocks)
    )
    .sort((a, b) => {
      if (a.status === 'sent' && b.status !== 'sent') return -1;
      if (a.status !== 'sent' && b.status === 'sent') return 1;
      return b.createdAt - a.createdAt;
    });
}

export function getSentIcebreakerCardsForUser(
  userId: string,
  realtimeState: RealtimeChatStoreState,
  friendshipState: FriendshipStoreState
): OfflineIcebreakerCard[] {
  return (realtimeState.icebreakerCards || [])
    .filter(
      (c) =>
        c.senderId === userId &&
        c.status !== 'dismissed' &&
        !isBlockedBetween(userId, c.receiverId, friendshipState.blocks)
    )
    .sort((a, b) => (b.repliedAt ?? b.createdAt) - (a.repliedAt ?? a.createdAt));
}

// ── Đợt 7 & Đợt 10.1: Private Post-Challenge Connection Decision (Zero Leakage) ─

export interface PrivateDecisionView {
  myDecision: 'undecided' | ConnectionDecisionChoice;
  outcome: PrivateConnectionOutcome;
  mutualConnected: boolean;
  decisionExpiresAt?: number;
  remainingDecisionSec: number;
  isFinalized: boolean;
}

export function getRoomDecisionExpiresAt(
  room: InstantChallengeRoom | null | undefined
): number | undefined {
  if (!room || room.status !== 'ended') return undefined;
  if (room.wasAlreadyFriends || room.endedReason === 'blocked') return undefined;
  const endedAt = room.endedAt ?? room.endsAt;
  return room.decisionExpiresAt ?? endedAt + DECISION_WAIT_DURATION_MS;
}

export function isRoomDecisionPending(
  room: InstantChallengeRoom | null | undefined,
  now = Date.now()
): boolean {
  if (!room || room.status !== 'ended') return false;
  if (room.wasAlreadyFriends || room.endedReason === 'blocked') return false;
  if (room.decisionFinalOutcome) return false;
  const decisions = room.connectionDecisions || {};
  const [p1, p2] = room.participantIds;
  if (decisions[p1] && decisions[p2]) return false;
  const expiresAt = getRoomDecisionExpiresAt(room);
  return typeof expiresAt === 'number' ? now < expiresAt : false;
}

export function getPrivateDecisionView(
  room: InstantChallengeRoom | null | undefined,
  viewerId: string,
  now = Date.now()
): PrivateDecisionView {
  if (!room || !room.participantIds.includes(viewerId)) {
    return {
      myDecision: 'undecided',
      outcome: 'undecided',
      mutualConnected: false,
      remainingDecisionSec: 0,
      isFinalized: false,
    };
  }
  const decisions: Partial<Record<string, ConnectionDecisionChoice>> =
    room.connectionDecisions || {};
  const otherId =
    room.participantIds[0] === viewerId
      ? room.participantIds[1]
      : room.participantIds[0];
  const myDecision: 'undecided' | ConnectionDecisionChoice =
    decisions[viewerId] ?? 'undecided';
  const partnerDecision: 'undecided' | ConnectionDecisionChoice =
    decisions[otherId] ?? 'undecided';

  const decisionExpiresAt = getRoomDecisionExpiresAt(room);
  const remainingDecisionSec =
    typeof decisionExpiresAt === 'number'
      ? Math.max(0, Math.ceil((decisionExpiresAt - now) / 1000))
      : 0;

  // 1. Finalized mutual connection (both chose 'connect')
  if (
    room.decisionFinalOutcome === 'mutual_connected' ||
    (myDecision === 'connect' && partnerDecision === 'connect')
  ) {
    return {
      myDecision,
      outcome: 'mutual_connected',
      mutualConnected: true,
      decisionExpiresAt,
      remainingDecisionSec: 0,
      isFinalized: true,
    };
  }

  // 2. Finalized no-consensus closure (both decided, at least one chose 'pass')
  // NEVER discloses which person chose 'connect' or 'pass'.
  if (
    room.decisionFinalOutcome === 'closed_politely' ||
    (myDecision !== 'undecided' && partnerDecision !== 'undecided')
  ) {
    return {
      myDecision,
      outcome: 'closed_politely',
      mutualConnected: false,
      decisionExpiresAt,
      remainingDecisionSec: 0,
      isFinalized: true,
    };
  }

  // 3. Finalized timeout (3-minute decision window expired before both decided)
  if (
    room.decisionFinalOutcome === 'timed_out' ||
    (typeof decisionExpiresAt === 'number' && now >= decisionExpiresAt)
  ) {
    return {
      myDecision,
      outcome: 'timed_out',
      mutualConnected: false,
      decisionExpiresAt,
      remainingDecisionSec: 0,
      isFinalized: true,
    };
  }

  // 4. CRITICAL PRIVACY RULE: Never reveal partner's choice if viewer hasn't decided yet!
  if (myDecision === 'undecided') {
    return {
      myDecision: 'undecided',
      outcome: 'undecided',
      mutualConnected: false,
      decisionExpiresAt,
      remainingDecisionSec,
      isFinalized: false,
    };
  }

  // 5. Viewer has decided ('connect' OR 'pass'), partner has NOT decided yet -> Waiting state
  // Keeping BOTH choices in waiting until partner responds (or timeout) guarantees zero leakage!
  return {
    myDecision,
    outcome: 'waiting_privately',
    mutualConnected: false,
    decisionExpiresAt,
    remainingDecisionSec,
    isFinalized: false,
  };
}

export function submitRoomConnectionDecision(
  realtimeState: RealtimeChatStoreState,
  friendshipState: FriendshipStoreState,
  actorId: string,
  choice: ConnectionDecisionChoice,
  now = Date.now()
): {
  ok: boolean;
  state: RealtimeChatStoreState;
  mutualJustFormed: boolean;
  closedWithoutConsensusJustNow: boolean;
  timedOutJustNow: boolean;
  finalOutcome?: 'mutual_connected' | 'closed_politely' | 'timed_out';
  partnerId?: string;
  view?: PrivateDecisionView;
  error?: string;
} {
  const room = realtimeState.activeRoom;
  if (!room || room.status !== 'ended') {
    return {
      ok: false,
      state: realtimeState,
      mutualJustFormed: false,
      closedWithoutConsensusJustNow: false,
      timedOutJustNow: false,
      error: 'Phiên trò chuyện 3 phút chưa kết thúc hoặc không còn tồn tại.',
    };
  }
  if (!room.participantIds.includes(actorId)) {
    return {
      ok: false,
      state: realtimeState,
      mutualJustFormed: false,
      closedWithoutConsensusJustNow: false,
      timedOutJustNow: false,
      error: 'Bạn không thuộc phiên trò chuyện này.',
    };
  }
  const partnerId =
    room.participantIds[0] === actorId
      ? room.participantIds[1]
      : room.participantIds[0];

  if (
    room.endedReason === 'blocked' ||
    isBlockedBetween(actorId, partnerId, friendshipState.blocks)
  ) {
    return {
      ok: false,
      state: realtimeState,
      mutualJustFormed: false,
      closedWithoutConsensusJustNow: false,
      timedOutJustNow: false,
      error: 'Không thể tiếp tục kết nối vì có trạng thái chặn giữa hai tài khoản.',
    };
  }

  const prevDecisions = room.connectionDecisions || {};
  const decisionExpiresAt =
    getRoomDecisionExpiresAt(room) ??
    (room.endedAt ?? room.endsAt) + DECISION_WAIT_DURATION_MS;

  // Guard: If already timed out or decision window expired before both decided
  const alreadyBothDecided = Boolean(
    prevDecisions[room.participantIds[0]] && prevDecisions[room.participantIds[1]]
  );
  if (
    room.decisionFinalOutcome === 'timed_out' ||
    (!alreadyBothDecided && now >= decisionExpiresAt)
  ) {
    const timedOutJustNow = room.decisionFinalOutcome !== 'timed_out';
    const timedOutRoom: InstantChallengeRoom = {
      ...room,
      decisionExpiresAt,
      decisionFinalOutcome: 'timed_out',
      decisionFinalizedAt: room.decisionFinalizedAt ?? decisionExpiresAt,
    };
    return {
      ok: false,
      state: {
        ...realtimeState,
        activeRoom: timedOutRoom,
      },
      mutualJustFormed: false,
      closedWithoutConsensusJustNow: false,
      timedOutJustNow,
      finalOutcome: 'timed_out',
      partnerId,
      view: getPrivateDecisionView(timedOutRoom, actorId, now),
      error:
        'Đã hết thời gian chờ 3 phút để quyết định kết nối. Phiên kết nối đã khép lại.',
    };
  }

  if (prevDecisions[actorId]) {
    // Already submitted — keep idempotent & private
    return {
      ok: true,
      state: realtimeState,
      mutualJustFormed: false,
      closedWithoutConsensusJustNow: false,
      timedOutJustNow: false,
      finalOutcome: room.decisionFinalOutcome,
      partnerId,
      view: getPrivateDecisionView(room, actorId, now),
    };
  }

  const nextDecisions: Record<string, ConnectionDecisionChoice> = {
    ...prevDecisions,
    [actorId]: choice,
  };
  const bothDecided = Boolean(
    nextDecisions[room.participantIds[0]] && nextDecisions[room.participantIds[1]]
  );
  const bothConnected =
    nextDecisions[room.participantIds[0]] === 'connect' &&
    nextDecisions[room.participantIds[1]] === 'connect';
  const closedWithoutConsensusJustNow = bothDecided && !bothConnected;
  const finalOutcome: 'mutual_connected' | 'closed_politely' | undefined =
    bothConnected
      ? 'mutual_connected'
      : closedWithoutConsensusJustNow
        ? 'closed_politely'
        : undefined;

  const updatedRoom: InstantChallengeRoom = {
    ...room,
    decisionExpiresAt,
    connectionDecisions: nextDecisions,
    decisionFinalOutcome: finalOutcome ?? room.decisionFinalOutcome,
    decisionFinalizedAt: bothDecided ? now : room.decisionFinalizedAt,
    mutualConnectedAt: bothConnected ? now : room.mutualConnectedAt,
  };

  return {
    ok: true,
    mutualJustFormed: bothConnected,
    closedWithoutConsensusJustNow,
    timedOutJustNow: false,
    finalOutcome,
    partnerId,
    view: getPrivateDecisionView(updatedRoom, actorId, now),
    state: {
      ...realtimeState,
      activeRoom: updatedRoom,
    },
  };
}

export function fastForwardDecisionTimeout(
  state: RealtimeChatStoreState,
  now = Date.now(),
  profilesById: Record<string, StudentProfile> = {}
): RealtimeChatStoreState {
  const room = state.activeRoom;
  if (
    !room ||
    room.status !== 'ended' ||
    room.wasAlreadyFriends ||
    room.endedReason === 'blocked' ||
    room.decisionFinalOutcome
  ) {
    return state;
  }
  const shifted: RealtimeChatStoreState = {
    ...state,
    activeRoom: {
      ...room,
      decisionExpiresAt: now,
    },
  };
  return reconcileExpiredInvitesAndRooms(shifted, now, profilesById);
}

// ── Đợt 7: Safety Report (Local Demo Record) ─────────────────────────────────

export function submitSafetyReport(
  realtimeState: RealtimeChatStoreState,
  input: {
    reporterId: string;
    targetId: string;
    reason: string;
    details?: string;
    context: SafetyReportRecord['context'];
  },
  now = Date.now()
): {
  ok: boolean;
  state: RealtimeChatStoreState;
  report?: SafetyReportRecord;
  error?: string;
} {
  if (!input.reporterId || !input.targetId || input.reporterId === input.targetId) {
    return {
      ok: false,
      state: realtimeState,
      error: 'Không thể gửi báo cáo cho tài khoản này.',
    };
  }
  const cleanReason = input.reason.trim();
  if (!cleanReason) {
    return {
      ok: false,
      state: realtimeState,
      error: 'Vui lòng chọn lý do báo cáo.',
    };
  }
  const report: SafetyReportRecord = {
    id: `rep-${input.reporterId}-${input.targetId}-${now}`,
    reporterId: input.reporterId,
    targetId: input.targetId,
    reason: cleanReason,
    details: input.details?.trim().slice(0, 300) || undefined,
    context: input.context,
    createdAt: now,
  };
  return {
    ok: true,
    report,
    state: {
      ...realtimeState,
      safetyReports: [report, ...(realtimeState.safetyReports || [])],
    },
  };
}

export function clearEndedChallengeRoom(
  state: RealtimeChatStoreState
): RealtimeChatStoreState {
  if (!state.activeRoom || state.activeRoom.status === 'active') return state;
  return {
    ...state,
    activeRoom: null,
  };
}

export function fastForwardPendingInviteExpiry(
  state: RealtimeChatStoreState,
  inviteId: string,
  now = Date.now(),
  profilesById: Record<string, StudentProfile> = {}
): RealtimeChatStoreState {
  const shifted: RealtimeChatStoreState = {
    ...state,
    invites: state.invites.map((inv) =>
      inv.id === inviteId && inv.status === 'pending'
        ? { ...inv, expiresAt: now - 1000 }
        : inv
    ),
  };
  return reconcileExpiredInvitesAndRooms(shifted, now, profilesById);
}

export function clearDemoCooldowns(
  state: RealtimeChatStoreState
): RealtimeChatStoreState {
  return {
    ...state,
    cooldowns: [],
  };
}

export function sanitizePersistedRealtimeState(
  raw: unknown,
  fallbackNow = Date.now()
): RealtimeChatStoreState {
  if (!raw || typeof raw !== 'object') {
    return createInitialDemoRealtimeState(fallbackNow);
  }
  const obj = raw as Partial<RealtimeChatStoreState>;
  const base = createInitialDemoRealtimeState(fallbackNow);

  const presenceByUserId: Record<string, UserPresenceRecord> = {
    ...base.presenceByUserId,
  };
  if (obj.presenceByUserId && typeof obj.presenceByUserId === 'object') {
    for (const [key, val] of Object.entries(obj.presenceByUserId)) {
      if (val && typeof val === 'object' && typeof val.userId === 'string') {
        presenceByUserId[key] = createUserPresence(
          val.userId,
          {
            online: Boolean(val.online),
            readyForChat: Boolean(val.readyForChat),
            busy: Boolean(val.busy),
            inChallenge: Boolean(val.inChallenge),
            updatedAt:
              typeof val.updatedAt === 'number' ? val.updatedAt : fallbackNow,
            isSimulated: Boolean(val.isSimulated ?? true),
          },
          fallbackNow
        );
      }
    }
  }

  const invites: InstantChatInvite[] = Array.isArray(obj.invites)
    ? obj.invites
        .filter(
          (i): i is InstantChatInvite =>
            Boolean(i) &&
            typeof i.id === 'string' &&
            typeof i.senderId === 'string' &&
            typeof i.receiverId === 'string' &&
            ['pending', 'accepted', 'declined', 'cancelled', 'expired'].includes(
              i.status
            ) &&
            typeof i.createdAt === 'number' &&
            typeof i.expiresAt === 'number'
        )
        .map((i) => ({
          ...i,
          readyExpiresAt:
            typeof i.readyExpiresAt === 'number' ? i.readyExpiresAt : undefined,
          readyDisconnectedUserIds: Array.isArray(i.readyDisconnectedUserIds)
            ? i.readyDisconnectedUserIds.filter(
                (id): id is string => typeof id === 'string'
              )
            : [],
          cancelledByUserId:
            typeof i.cancelledByUserId === 'string'
              ? i.cancelledByUserId
              : undefined,
        }))
    : [];

  const cooldowns: InviteCooldownRecord[] = Array.isArray(obj.cooldowns)
    ? obj.cooldowns.filter(
        (c): c is InviteCooldownRecord =>
          Boolean(c) &&
          typeof c.senderId === 'string' &&
          typeof c.receiverId === 'string' &&
          typeof c.untilAt === 'number' &&
          (c.reason === 'declined' || c.reason === 'expired')
      )
    : [];

  let activeRoom: InstantChallengeRoom | null = null;
  if (
    obj.activeRoom &&
    typeof obj.activeRoom === 'object' &&
    typeof obj.activeRoom.id === 'string' &&
    Array.isArray(obj.activeRoom.participantIds) &&
    obj.activeRoom.participantIds.length === 2 &&
    typeof obj.activeRoom.startedAt === 'number' &&
    typeof obj.activeRoom.endsAt === 'number'
  ) {
    const promptIdx =
      typeof obj.activeRoom.promptIndex === 'number'
        ? obj.activeRoom.promptIndex
        : 0;
    activeRoom = {
      id: obj.activeRoom.id,
      inviteId: String(obj.activeRoom.inviteId || ''),
      participantIds: [
        String(obj.activeRoom.participantIds[0]),
        String(obj.activeRoom.participantIds[1]),
      ],
      status: obj.activeRoom.status === 'ended' ? 'ended' : 'active',
      startedAt: obj.activeRoom.startedAt,
      endsAt: obj.activeRoom.endsAt,
      endedAt:
        typeof obj.activeRoom.endedAt === 'number'
          ? obj.activeRoom.endedAt
          : undefined,
      promptIndex: promptIdx,
      selectedTopics: Array.isArray(obj.activeRoom.selectedTopics)
        ? obj.activeRoom.selectedTopics.filter(
            (t): t is string => typeof t === 'string'
          )
        : ['Sở thích chung'],
      usedPromptIndices: Array.isArray(obj.activeRoom.usedPromptIndices)
        ? obj.activeRoom.usedPromptIndices.filter(
            (n): n is number => typeof n === 'number'
          )
        : [promptIdx],
      discussedTopics: Array.isArray(obj.activeRoom.discussedTopics)
        ? obj.activeRoom.discussedTopics.filter(
            (t): t is string => typeof t === 'string'
          )
        : ['Điểm chung'],
      discussedQuestions: Array.isArray(obj.activeRoom.discussedQuestions)
        ? obj.activeRoom.discussedQuestions.filter(
            (q): q is string => typeof q === 'string'
          )
        : [],
      messages: Array.isArray(obj.activeRoom.messages)
        ? obj.activeRoom.messages.filter(
            (m): m is ChallengeRoomMessage =>
              Boolean(m) &&
              typeof m.id === 'string' &&
              typeof m.senderId === 'string' &&
              typeof m.text === 'string'
          )
        : [],
      lastUserMessageAt:
        typeof obj.activeRoom.lastUserMessageAt === 'number'
          ? obj.activeRoom.lastUserMessageAt
          : undefined,
      inactivitySimulatedAt:
        typeof obj.activeRoom.inactivitySimulatedAt === 'number'
          ? obj.activeRoom.inactivitySimulatedAt
          : undefined,
      disconnectedUserIds: Array.isArray(obj.activeRoom.disconnectedUserIds)
        ? obj.activeRoom.disconnectedUserIds.filter(
            (id): id is string => typeof id === 'string'
          )
        : [],
      endedByUserId:
        typeof obj.activeRoom.endedByUserId === 'string'
          ? obj.activeRoom.endedByUserId
          : undefined,
      endedReason: obj.activeRoom.endedReason,
      sharedCourses: Array.isArray(obj.activeRoom.sharedCourses)
        ? obj.activeRoom.sharedCourses.filter(
            (c): c is string => typeof c === 'string'
          )
        : [],
      wasAlreadyFriends: Boolean(obj.activeRoom.wasAlreadyFriends),
      connectionDecisions:
        obj.activeRoom.connectionDecisions &&
        typeof obj.activeRoom.connectionDecisions === 'object'
          ? Object.fromEntries(
              Object.entries(obj.activeRoom.connectionDecisions).filter(
                ([, val]) => val === 'connect' || val === 'pass'
              )
            ) as Record<string, ConnectionDecisionChoice>
          : {},
      decisionExpiresAt:
        typeof obj.activeRoom.decisionExpiresAt === 'number'
          ? obj.activeRoom.decisionExpiresAt
          : undefined,
      decisionFinalizedAt:
        typeof obj.activeRoom.decisionFinalizedAt === 'number'
          ? obj.activeRoom.decisionFinalizedAt
          : undefined,
      decisionFinalOutcome:
        obj.activeRoom.decisionFinalOutcome === 'mutual_connected' ||
        obj.activeRoom.decisionFinalOutcome === 'closed_politely' ||
        obj.activeRoom.decisionFinalOutcome === 'timed_out'
          ? obj.activeRoom.decisionFinalOutcome
          : undefined,
      mutualConnectedAt:
        typeof obj.activeRoom.mutualConnectedAt === 'number'
          ? obj.activeRoom.mutualConnectedAt
          : undefined,
    };
  }

  const notices: FriendNotificationRecord[] = Array.isArray(obj.notices)
    ? obj.notices.filter(
        (n): n is FriendNotificationRecord =>
          Boolean(n) &&
          typeof n.id === 'string' &&
          typeof n.recipientId === 'string' &&
          typeof n.text === 'string' &&
          typeof n.createdAt === 'number'
      )
    : [];

  const icebreakerCards: OfflineIcebreakerCard[] = Array.isArray(
    obj.icebreakerCards
  )
    ? obj.icebreakerCards.filter(
        (c): c is OfflineIcebreakerCard =>
          Boolean(c) &&
          typeof c.id === 'string' &&
          typeof c.senderId === 'string' &&
          typeof c.receiverId === 'string' &&
          typeof c.question === 'string' &&
          typeof c.senderAnswer === 'string' &&
          ['sent', 'replied', 'dismissed'].includes(c.status) &&
          typeof c.createdAt === 'number'
      )
    : [];

  const safetyReports: SafetyReportRecord[] = Array.isArray(obj.safetyReports)
    ? obj.safetyReports.filter(
        (r): r is SafetyReportRecord =>
          Boolean(r) &&
          typeof r.id === 'string' &&
          typeof r.reporterId === 'string' &&
          typeof r.targetId === 'string' &&
          typeof r.reason === 'string' &&
          typeof r.createdAt === 'number'
      )
    : [];

  return {
    presenceByUserId,
    invites,
    cooldowns,
    activeRoom,
    notices,
    icebreakerCards,
    safetyReports,
  };
}
