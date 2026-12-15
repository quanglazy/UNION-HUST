/**
 * B3.1 – Kho dữ liệu tương tác trực tiếp của người dùng thật (PostgreSQL):
 * Thử thách 3 phút (lời mời, phòng, quyết định kết nối, thẻ mở lời, báo cáo) và Tin nhắn trực tiếp.
 *
 * Nguyên tắc:
 *  - Backend là nguồn sự thật của thời hạn và trạng thái: mọi mốc thời gian dùng đồng hồ server;
 *    lời mời hết hạn / phòng kết thúc / hết hạn quyết định được xử lý ("reconcile") ở mọi thao tác và mọi lần đồng bộ.
 *  - Quy tắc nghiệp vụ lấy NGUYÊN VẸN từ các hàm thuần của Frontend đã nghiệm thu
 *    (src/utils/presenceInviteLogic.ts, messagingLogic.ts, friendshipLogic.ts): server nạp trạng thái của hai người
 *    vào đúng cấu trúc đó, gọi hàm, rồi lưu phần thay đổi. Không viết lại luật ở nơi thứ hai.
 *  - Chủ sở hữu (actorId) luôn do route lấy từ phiên – KHÔNG nhận từ client. Mọi thao tác ghi khóa hàng users của
 *    các bên liên quan (theo thứ tự id) trong transaction để chống đua.
 *  - Quyết định kết nối của đối phương không bao giờ được trả cho người còn lại (trừ khi cả hai cùng "connect").
 */
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { CHALLENGE_PROMPTS } from '../../src/data/mockData.ts';
import {
  buildPersonalizedPromptQuestion,
  appendRoomMessage,
  cancelInstantInvite,
  cancelRealtimeActivityOnBlock,
  changeRoomPrompt,
  createUserPresence,
  dismissOfflineIcebreakerCard,
  endActiveChallengeRoom,
  getSharedCourses,
  pickInitialPromptIndex,
  reconcileExpiredInvitesAndRooms,
  replyToOfflineIcebreakerCard,
  respondToInstantInvite,
  selectTopChallengeTopics,
  sendInstantChatInvite,
  sendOfflineIcebreakerCard,
  submitRoomConnectionDecision,
  submitSafetyReport,
} from '../../src/utils/presenceInviteLogic.ts';
import {
  canonicalFriendPairKey,
  resolveFriendshipStatus,
} from '../../src/utils/friendshipLogic.ts';
import {
  deleteConversationForViewer,
  sendDirectMessage,
  togglePinConversation,
} from '../../src/utils/messagingLogic.ts';
import type {
  ConnectionDecisionChoice,
  DirectMessageRecord,
  FriendshipStoreState,
  InstantChallengeRoom,
  InstantChatInvite,
  InviteCooldownRecord,
  MessagingStoreState,
  OfflineIcebreakerCard,
  RealtimeChatStoreState,
  SafetyReportRecord,
  StudentProfile,
} from '../../src/types/union.ts';
import { PRESENCE_STALE_MS, SocialError } from '../social/socialStore.ts';

const HUST_UNIVERSITY_NAME = 'Đại học Bách khoa Hà Nội (HUST)';
export const MESSAGE_MAX_LENGTH = 2000;
export const ROOM_MESSAGE_MAX_LENGTH = 500;
const MESSAGES_PER_PAIR_INITIAL = 200;
const MESSAGES_DELTA_MAX = 500;
const ENDED_ROOM_VISIBLE_MS = 24 * 60 * 60 * 1000;
/** Phản hồi của thao tác ghi chỉ kèm tin nhắn trong khoảng gần đây; phần còn lại do lần đồng bộ định kỳ (since) bổ sung. */
const ACTION_SNAPSHOT_WINDOW_MS = 30_000;

// ---------------------------------------------------------------- kiểu dữ liệu trả về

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
    preferences: Record<string, { pinned: boolean; pinnedAt?: number; deletedBeforeAt?: number }>;
    icebreakerByPair: Record<string, string>;
  };
  /** Số tin chưa đọc theo từng người (chỉ tính tin đối phương gửi sau mốc đọc / mốc xóa của viewer). */
  unread: Record<string, number>;
  profileIds: string[];
}

export interface InteractionResult {
  message?: string;
  snapshot: InteractionSnapshot;
  [key: string]: unknown;
}

// ---------------------------------------------------------------- tiện ích

/** JSON ổn định (khóa sắp xếp) để so sánh bản ghi trước / sau mà không phụ thuộc thứ tự khóa của JSONB. */
function stable(value: unknown): string {
  return JSON.stringify(value, (_k, v) => {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      return Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    }
    return v;
  });
}

function parseList(raw: string | null | undefined): string[] {
  try {
    const v = JSON.parse(raw ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

interface UserRow {
  id: string;
  full_name: string;
  cohort: string;
  faculty: string;
  courses_json: string;
  interests_json: string;
  bio: string;
  purposes_json: string;
  avatar: string;
  profile_completed: boolean;
  allow_challenge_invites: boolean;
}

function toStudentProfile(r: UserRow): StudentProfile {
  return {
    id: r.id,
    name: r.full_name || 'Sinh viên HUST',
    year: r.cohort,
    university: HUST_UNIVERSITY_NAME,
    faculty: r.faculty,
    courses: parseList(r.courses_json),
    avatar: r.avatar,
    bio: r.bio,
    interests: parseList(r.interests_json),
    purposes: parseList(r.purposes_json),
    matchReason: '',
    isSimulated: false,
  };
}

/** Ẩn lựa chọn riêng tư của đối phương: viewer chỉ thấy lựa chọn của mình, trừ khi hai bên cùng "connect". */
export function redactRoomForViewer(room: InstantChallengeRoom, viewerId: string): InstantChallengeRoom {
  const decisions = room.connectionDecisions || {};
  if (room.decisionFinalOutcome === 'mutual_connected') return room;
  const own = decisions[viewerId];
  return { ...room, connectionDecisions: own ? { [viewerId]: own } : {} };
}

/** Chạy tuần tự các truy vấn trên CÙNG một kết nối (pg không cho truy vấn đồng thời trên một client). */
async function seqAll<T extends unknown[]>(fns: { [K in keyof T]: () => Promise<T[K]> }): Promise<T> {
  const out: unknown[] = [];
  for (const fn of fns as (() => Promise<unknown>)[]) out.push(await fn());
  return out as T;
}

interface RunOut {
  state: RealtimeChatStoreState;
  error?: string;
  errorStatus?: number;
  errorCode?: string;
}

interface Ctx {
  c: pg.PoolClient;
  now: number;
  users: string[];
  profiles: Record<string, StudentProfile>;
  allowInvites: Record<string, boolean>;
  completed: Record<string, boolean>;
  friendship: FriendshipStoreState;
  realtime: RealtimeChatStoreState;
  loaded: { invites: Map<string, string>; rooms: Map<string, string>; cards: Map<string, string>; cooldowns: Map<string, string> };
}

export class InteractionStore {
  private readonly pool: pg.Pool;

  constructor(pool: pg.Pool) {
    this.pool = pool;
  }

  // ------------------------------------------------------------ transaction + nạp trạng thái

  private async tx<T>(work: (c: pg.PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  private async lockUsers(c: pg.PoolClient, ids: string[]): Promise<void> {
    const sorted = [...new Set(ids)].sort();
    const res = await c.query('SELECT id FROM users WHERE id = ANY($1::text[]) ORDER BY id FOR UPDATE', [sorted]);
    if (res.rows.length !== sorted.length) throw new SocialError(404, 'Hồ sơ này hiện không còn khả dụng.', 'NOT_FOUND');
  }

  /**
   * Nạp trạng thái của các người dùng liên quan vào đúng cấu trúc mà hàm quy tắc của Frontend dùng.
   * `roomId` (nếu có) là phòng được thao tác; mặc định là phòng đang diễn ra của người đầu tiên (actor).
   */
  private async loadCtx(c: pg.PoolClient, users: string[], now: number, roomId?: string): Promise<Ctx> {
    const ids = [...new Set(users)];
    const [userRes, friendRes, blockRes, presRes, inviteRes, cooldownRes, cardRes, activeRes] = await seqAll([
      () => c.query<UserRow>(
        `SELECT id, full_name, cohort, faculty, courses_json, interests_json, bio, purposes_json, avatar, profile_completed, allow_challenge_invites
           FROM users WHERE id = ANY($1::text[])`,
        [ids]
      ),
      () => c.query<{ user_a: string; user_b: string }>('SELECT user_a, user_b FROM friendships WHERE user_a = ANY($1::text[]) OR user_b = ANY($1::text[])', [ids]),
      () => c.query<{ blocker_id: string; blocked_id: string; created_at: string }>(
        'SELECT blocker_id, blocked_id, created_at FROM user_blocks WHERE blocker_id = ANY($1::text[]) OR blocked_id = ANY($1::text[])',
        [ids]
      ),
      () => c.query<{ user_id: string; status: string; last_seen_at: string; updated_at: string }>(
        'SELECT user_id, status, last_seen_at, updated_at FROM user_presence WHERE user_id = ANY($1::text[])',
        [ids]
      ),
      () => c.query<{ data: InstantChatInvite }>(
        'SELECT data FROM challenge_invites WHERE sender_id = ANY($1::text[]) OR receiver_id = ANY($1::text[]) ORDER BY created_at DESC LIMIT 60',
        [ids]
      ),
      () => c.query<{ sender_id: string; receiver_id: string; until_at: string; reason: 'declined' | 'expired' }>(
        'SELECT sender_id, receiver_id, until_at, reason FROM challenge_cooldowns WHERE (sender_id = ANY($1::text[]) OR receiver_id = ANY($1::text[])) AND until_at > $2',
        [ids, now]
      ),
      () => c.query<{ data: OfflineIcebreakerCard }>(
        'SELECT data FROM icebreaker_cards WHERE sender_id = ANY($1::text[]) OR receiver_id = ANY($1::text[]) ORDER BY created_at DESC LIMIT 100',
        [ids]
      ),
      () => c.query<{ id: string; data: InstantChallengeRoom }>(
        "SELECT id, data FROM challenge_rooms WHERE status = 'active' AND (user_a = ANY($1::text[]) OR user_b = ANY($1::text[]))",
        [ids]
      ),
    ]);

    const profiles: Record<string, StudentProfile> = {};
    const allowInvites: Record<string, boolean> = {};
    const completed: Record<string, boolean> = {};
    for (const r of userRes.rows) {
      profiles[r.id] = toStudentProfile(r);
      allowInvites[r.id] = r.allow_challenge_invites;
      completed[r.id] = r.profile_completed;
    }

    const friendship: FriendshipStoreState = {
      requests: [],
      friendPairs: friendRes.rows.map((r) => canonicalFriendPairKey(r.user_a, r.user_b)),
      blocks: blockRes.rows.map((r) => ({ blockerId: r.blocker_id, blockedId: r.blocked_id, createdAt: Number(r.created_at) })),
      notifications: [],
    };

    // Phòng đang diễn ra (còn hạn) của các bên ⇒ trạng thái "đang thử thách" do server suy ra.
    const activeRooms = activeRes.rows.map((r) => r.data);
    const inChallenge = new Set<string>();
    for (const room of activeRooms) {
      if (room.endsAt > now) room.participantIds.forEach((p) => inChallenge.add(p));
    }
    const presenceByUserId: RealtimeChatStoreState['presenceByUserId'] = {};
    const presRows = new Map(presRes.rows.map((r) => [r.user_id, r]));
    for (const id of ids) {
      const row = presRows.get(id);
      const alive = Boolean(row) && row!.status !== 'offline' && now - Number(row!.last_seen_at) <= PRESENCE_STALE_MS;
      const inRoom = inChallenge.has(id);
      presenceByUserId[id] = createUserPresence(
        id,
        {
          online: alive || inRoom,
          readyForChat: alive && row!.status === 'ready_for_chat',
          busy: alive && row!.status === 'busy',
          inChallenge: inRoom,
          isSimulated: false,
          updatedAt: row ? Number(row.updated_at) : 0,
        },
        now
      );
    }

    let activeRoom: InstantChallengeRoom | null = null;
    if (roomId) {
      const res = await c.query<{ data: InstantChallengeRoom }>('SELECT data FROM challenge_rooms WHERE id = $1', [roomId]);
      activeRoom = res.rows[0]?.data ?? null;
    } else {
      activeRoom = activeRooms.find((r) => r.participantIds.includes(ids[0])) ?? null;
    }

    const invites = inviteRes.rows.map((r) => r.data);
    const cards = cardRes.rows.map((r) => r.data);
    const cooldowns: InviteCooldownRecord[] = cooldownRes.rows.map((r) => ({
      senderId: r.sender_id,
      receiverId: r.receiver_id,
      untilAt: Number(r.until_at),
      reason: r.reason,
    }));

    return {
      c,
      now,
      users: ids,
      profiles,
      allowInvites,
      completed,
      friendship,
      realtime: {
        presenceByUserId,
        invites,
        cooldowns,
        activeRoom,
        notices: [],
        icebreakerCards: cards,
        safetyReports: [],
      },
      loaded: {
        invites: new Map(invites.map((i) => [i.id, stable(i)])),
        rooms: new Map(activeRoom ? [[activeRoom.id, stable(activeRoom)]] : []),
        cards: new Map(cards.map((i) => [i.id, stable(i)])),
        cooldowns: new Map(cooldowns.map((i) => [`${i.senderId}>${i.receiverId}`, stable(i)])),
      },
    };
  }

  // ------------------------------------------------------------ lưu thay đổi + thông báo

  private async notify(
    c: pg.PoolClient | pg.Pool,
    n: {
      dedupeKey: string; recipientId: string; actorId?: string; actorName?: string; type: string; title: string; body: string;
      tone: 'info' | 'success' | 'neutral'; targetKind: string; targetId?: string; partnerId?: string;
    },
    now: number
  ): Promise<void> {
    await c.query(
      `INSERT INTO notifications (id, recipient_id, dedupe_key, actor_id, actor_name, type, title, body, tone, target_kind, target_id, partner_id, is_read, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,FALSE,$13)
       ON CONFLICT (recipient_id, dedupe_key) DO NOTHING`,
      [`ntf-${randomUUID()}`, n.recipientId, n.dedupeKey, n.actorId ?? null, n.actorName ?? null, n.type, n.title, n.body, n.tone,
       n.targetKind, n.targetId ?? null, n.partnerId ?? null, now]
    );
  }

  private name(ctx: Ctx, id: string): string {
    return ctx.profiles[id]?.name || 'bạn HUST';
  }

  /** Lưu mọi thay đổi giữa trạng thái đã nạp và `next`, rồi tạo thông báo cho các sự kiện mới. */
  private async persist(ctx: Ctx, next: RealtimeChatStoreState): Promise<void> {
    const { c, now } = ctx;
    const before = ctx.realtime;

    for (const inv of next.invites) {
      if (ctx.loaded.invites.get(inv.id) === stable(inv)) continue;
      await c.query(
        `INSERT INTO challenge_invites (id, sender_id, receiver_id, status, created_at, expires_at, data)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)
         ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, expires_at = EXCLUDED.expires_at, data = EXCLUDED.data`,
        [inv.id, inv.senderId, inv.receiverId, inv.status, inv.createdAt, inv.expiresAt, JSON.stringify(inv)]
      );
    }
    for (const cd of next.cooldowns) {
      const key = `${cd.senderId}>${cd.receiverId}`;
      if (ctx.loaded.cooldowns.get(key) === stable(cd)) continue;
      await c.query(
        `INSERT INTO challenge_cooldowns (sender_id, receiver_id, until_at, reason) VALUES ($1,$2,$3,$4)
         ON CONFLICT (sender_id, receiver_id) DO UPDATE SET until_at = EXCLUDED.until_at, reason = EXCLUDED.reason`,
        [cd.senderId, cd.receiverId, cd.untilAt, cd.reason]
      );
    }
    const room = next.activeRoom;
    if (room && ctx.loaded.rooms.get(room.id) !== stable(room)) {
      await c.query(
        `INSERT INTO challenge_rooms (id, invite_id, user_a, user_b, status, started_at, ends_at, data)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)
         ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, ends_at = EXCLUDED.ends_at, data = EXCLUDED.data`,
        [room.id, room.inviteId, room.participantIds[0], room.participantIds[1], room.status, room.startedAt, room.endsAt, JSON.stringify(room)]
      );
    }
    for (const card of next.icebreakerCards) {
      if (ctx.loaded.cards.get(card.id) === stable(card)) continue;
      await c.query(
        `INSERT INTO icebreaker_cards (id, sender_id, receiver_id, status, created_at, data)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb)
         ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, data = EXCLUDED.data`,
        [card.id, card.senderId, card.receiverId, card.status, card.createdAt, JSON.stringify(card)]
      );
    }
    const prevCards = new Map(before.icebreakerCards.map((k) => [k.id, k]));
    for (const card of next.icebreakerCards) {
      const prev = prevCards.get(card.id);
      if (!prev) {
        const senderName = this.name(ctx, card.senderId);
        await this.notify(c, {
          dedupeKey: `icebreaker-received:${card.id}`, recipientId: card.receiverId, actorId: card.senderId, actorName: senderName,
          type: 'icebreaker_received', title: 'Thẻ câu hỏi mở lời mới',
          body: `${senderName} đã gửi thẻ câu hỏi mở lời cho bạn: "${card.question.slice(0, 70)}"`,
          tone: 'info', targetKind: 'discover_icebreakers', targetId: card.id, partnerId: card.senderId,
        }, card.createdAt);
      } else if (prev.status !== 'replied' && card.status === 'replied') {
        const receiverName = this.name(ctx, card.receiverId);
        await this.notify(c, {
          dedupeKey: `icebreaker-replied:${card.id}`, recipientId: card.senderId, actorId: card.receiverId, actorName: receiverName,
          type: 'icebreaker_replied', title: `${receiverName} đã phản hồi thẻ mở lời`,
          body: `"${(card.receiverReply ?? '').slice(0, 80)}"`,
          tone: 'success', targetKind: 'discover_icebreakers', targetId: card.id, partnerId: card.receiverId,
        }, card.repliedAt ?? now);
      }
    }
    for (const rep of next.safetyReports) {
      await c.query(
        'INSERT INTO safety_reports (id, reporter_id, target_id, created_at, data) VALUES ($1,$2,$3,$4,$5::jsonb) ON CONFLICT (id) DO NOTHING',
        [rep.id, rep.reporterId, rep.targetId, rep.createdAt, JSON.stringify(rep)]
      );
    }
    // Thông báo ngắn ("friend notice") do các hàm quy tắc tạo ra: chỉ gồm bản mới (trạng thái nạp vào luôn rỗng).
    for (const n of next.notices) {
      await this.notify(c, {
        dedupeKey: n.id, recipientId: n.recipientId, type: 'friend_notice', title: 'Thông báo', body: n.text,
        tone: n.tone, targetKind: 'friend_requests',
      }, n.createdAt || now);
    }

    // ----- thông báo theo sự kiện (giống các thông báo Frontend vẫn tạo cho tài khoản Demo) -----
    const prevInvites = new Map(before.invites.map((i) => [i.id, i]));
    for (const inv of next.invites) {
      const prev = prevInvites.get(inv.id);
      const senderName = this.name(ctx, inv.senderId);
      const receiverName = this.name(ctx, inv.receiverId);
      if (!prev && inv.status === 'pending') {
        await this.notify(c, {
          dedupeKey: `challenge-invite-received:${inv.id}`, recipientId: inv.receiverId, actorId: inv.senderId, actorName: senderName,
          type: 'challenge_invite_received', title: 'Lời mời trò chuyện 3 phút mới',
          body: `${senderName} mời bạn tham gia thử thách trò chuyện 3 phút. Hết hạn sau 03:00.`,
          tone: 'info', targetKind: 'challenge_invite', targetId: inv.id, partnerId: inv.senderId,
        }, inv.createdAt);
        continue;
      }
      if (!prev || prev.status === inv.status) continue;
      if (prev.status === 'pending' && inv.status === 'accepted') {
        await this.notify(c, {
          dedupeKey: `challenge-invite-accepted:${inv.id}`, recipientId: inv.senderId, actorId: inv.receiverId, actorName: receiverName,
          type: 'challenge_invite_result', title: `${receiverName} đã đồng ý trò chuyện 3 phút`,
          body: 'Phòng thử thách 3 phút đã mở! Nhấn để vào trò chuyện ngay.',
          tone: 'success', targetKind: 'challenge_invite', targetId: inv.id, partnerId: inv.receiverId,
        }, now);
      } else if (prev.status === 'pending' && inv.status === 'declined') {
        await this.notify(c, {
          dedupeKey: `challenge-invite-declined:${inv.id}`, recipientId: inv.senderId, actorId: inv.receiverId, actorName: receiverName,
          type: 'challenge_invite_result', title: 'Kết quả lời mời trò chuyện 3 phút',
          body: `${receiverName} hiện chưa tiện trò chuyện ngay lúc này. Bạn có thể thử lại sau hoặc khám phá thêm bạn HUST khác.`,
          tone: 'neutral', targetKind: 'challenge_invite', targetId: inv.id, partnerId: inv.receiverId,
        }, now);
      } else if (prev.status === 'pending' && inv.status === 'expired') {
        await this.notify(c, {
          dedupeKey: `challenge-invite-expired-sender:${inv.id}`, recipientId: inv.senderId, actorId: inv.receiverId, actorName: receiverName,
          type: 'challenge_invite_result', title: 'Lời mời trò chuyện 3 phút đã hết hạn',
          body: `Lời mời gửi tới ${receiverName} đã tự khép lại sau 03:00. Bạn có thể mời lại sau khi thuận tiện.`,
          tone: 'neutral', targetKind: 'challenge_invite', targetId: inv.id, partnerId: inv.receiverId,
        }, inv.expiresAt);
        await this.notify(c, {
          dedupeKey: `challenge-invite-expired-receiver:${inv.id}`, recipientId: inv.receiverId, actorId: inv.senderId, actorName: senderName,
          type: 'challenge_invite_result', title: 'Lời mời trò chuyện 3 phút đã hết hạn',
          body: `Lời mời trò chuyện 3 phút từ ${senderName} đã tự động hết hạn sau 03:00.`,
          tone: 'neutral', targetKind: 'challenge_invite', targetId: inv.id, partnerId: inv.senderId,
        }, inv.expiresAt);
      }
    }

    const prevRoom = room ? (roomBefore(ctx, room.id)) : null;
    if (room && room.decisionFinalOutcome && !prevRoom?.decisionFinalOutcome) {
      await this.finalizeDecision(ctx, room);
    }
  }

  /** Quyết định kết nối đã chốt: thông báo cho cả hai; nếu cùng "connect" ⇒ tạo quan hệ bạn bè hai chiều. */
  private async finalizeDecision(ctx: Ctx, room: InstantChallengeRoom): Promise<void> {
    if (room.wasAlreadyFriends || room.endedReason === 'blocked') return;
    const { c } = ctx;
    const outcome = room.decisionFinalOutcome!;
    const at = room.decisionFinalizedAt ?? ctx.now;
    const [p1, p2] = room.participantIds;

    if (outcome === 'mutual_connected') {
      const blocked = ctx.friendship.blocks.some(
        (b) => (b.blockerId === p1 && b.blockedId === p2) || (b.blockerId === p2 && b.blockedId === p1)
      );
      if (!blocked) {
        const [a, b] = [p1, p2].sort();
        const pairKey = canonicalFriendPairKey(a, b);
        await c.query('INSERT INTO friendships (pair_key, user_a, user_b, created_at) VALUES ($1,$2,$3,$4) ON CONFLICT (pair_key) DO NOTHING', [pairKey, a, b, at]);
        await c.query("UPDATE friend_requests SET status = 'accepted', updated_at = $2 WHERE pair_key = $1 AND status = 'pending'", [pairKey, at]);
        await c.query(
          'INSERT INTO conversation_icebreakers (pair_key, text, created_at) VALUES ($1,$2,$3) ON CONFLICT (pair_key) DO NOTHING',
          [pairKey, 'Hai bạn vừa đồng thuận tiếp tục kết nối sau Thử thách trò chuyện 3 phút!', at]
        );
        for (const [me, other] of [[p1, p2], [p2, p1]] as const) {
          await this.notify(c, {
            dedupeKey: `notif-chal-conn-${room.id}:${me}`, recipientId: me, actorId: other, type: 'friend_notice', title: 'Kết bạn',
            body: `Bạn và ${this.name(ctx, other)} cùng chọn tiếp tục kết nối sau Thử thách 3 phút! Đã mở khóa Nhắn tin.`,
            tone: 'success', targetKind: 'friend_requests',
          }, at);
        }
      }
    }

    for (const [recipientId, otherId] of [[p1, p2], [p2, p1]] as const) {
      const otherName = this.name(ctx, otherId);
      const dedupeKey = `challenge-decision-final:${room.id}:${recipientId}`;
      if (outcome === 'mutual_connected') {
        await this.notify(c, {
          dedupeKey, recipientId, actorId: otherId, actorName: otherName, type: 'challenge_mutual_connected',
          title: 'Kết nối thành công sau Thử thách 3 phút!',
          body: `Bạn và ${otherName} cùng chọn tiếp tục kết nối. Hệ thống đã mở khóa Nhắn tin!`,
          tone: 'success', targetKind: 'messages', targetId: room.id, partnerId: otherId,
        }, at);
      } else {
        await this.notify(c, {
          dedupeKey, recipientId, actorId: otherId, actorName: otherName, type: 'challenge_decision_closed',
          title: 'Phiên kết nối sau Thử thách 3 phút đã khép lại',
          body:
            outcome === 'timed_out'
              ? `Đã hết thời hạn chờ quyết định kết nối sau phiên trò chuyện với ${otherName}. Hai bạn chưa hình thành kết nối ở phiên này.`
              : `Hai bạn chưa có sự đồng thuận để tiếp tục kết nối sau phiên trò chuyện với ${otherName}. Lựa chọn riêng tư của mỗi người luôn được giữ kín.`,
          tone: 'neutral', targetKind: 'challenge_result', targetId: room.id, partnerId: otherId,
        }, at);
      }
    }
  }

  /**
   * Chạy một thao tác trên trạng thái của `users` (actor đứng đầu). `fn` nhận trạng thái ĐÃ reconcile theo đồng hồ server
   * và trả về trạng thái mới (luôn được lưu, kể cả khi thao tác bị từ chối nhưng có thay đổi do hết hạn) cùng lỗi (nếu có).
   */
  private async run(
    users: string[],
    options: { roomId?: string; now?: number },
    fn: (ctx: Ctx) => RunOut
  ): Promise<RunOut> {
    const now = options.now ?? Date.now();
    const outcome = await this.tx(async (c) => {
      await this.lockUsers(c, users);
      const ctx = await this.loadCtx(c, users, now, options.roomId);
      const reconciled = reconcileExpiredInvitesAndRooms(ctx.realtime, now, ctx.profiles);
      const baseline = ctx.realtime;
      ctx.realtime = reconciled;
      const result = fn(ctx);
      ctx.realtime = baseline; // so sánh "trước" với trạng thái đã nạp
      await this.persist(ctx, result.state);
      return result;
    });
    if (outcome.error) throw new SocialError(outcome.errorStatus ?? 409, outcome.error, outcome.errorCode);
    return outcome;
  }

  // ------------------------------------------------------------ Thử thách 3 phút

  async sendInvite(senderId: string, receiverId: string, now = Date.now()): Promise<InteractionResult> {
    if (!receiverId || receiverId === senderId) {
      throw new SocialError(400, 'Bạn không thể gửi lời mời trò chuyện tới chính hồ sơ của mình.', 'SELF');
    }
    let created: InstantChatInvite | undefined;
    let message: string | undefined;
    await this.run([senderId, receiverId], { now }, (ctx) => {
      const receiver = ctx.profiles[receiverId];
      if (!receiver || !this.isCompleted(ctx, receiverId)) {
        return { state: ctx.realtime, error: 'Hồ sơ này hiện không còn khả dụng.', errorStatus: 404, errorCode: 'NOT_FOUND' };
      }
      const result = sendInstantChatInvite(
        ctx.realtime, ctx.friendship, senderId, receiverId, receiver.name, now, ctx.profiles,
        { targetAllowsChallengeInvites: ctx.allowInvites[receiverId] !== false }
      );
      if (!result.ok) return { state: result.state, error: result.error, errorCode: 'INVITE_NOT_ALLOWED' };
      created = result.invite;
      message = result.message;
      return { state: result.state };
    });
    return { message, invite: created, snapshot: await this.snapshot(senderId, now - ACTION_SNAPSHOT_WINDOW_MS, now) };
  }

  private isCompleted(ctx: Ctx, userId: string): boolean {
    return Boolean(ctx.completed[userId]);
  }

  private async inviteUsers(actorId: string, inviteId: string): Promise<[string, string]> {
    const res = await this.pool.query<{ sender_id: string; receiver_id: string }>(
      'SELECT sender_id, receiver_id FROM challenge_invites WHERE id = $1',
      [inviteId]
    );
    const row = res.rows[0];
    // Không lộ sự tồn tại của lời mời với người không liên quan.
    if (!row || (row.sender_id !== actorId && row.receiver_id !== actorId)) {
      throw new SocialError(404, 'Không tìm thấy lời mời trò chuyện này.', 'NOT_FOUND');
    }
    return [row.sender_id, row.receiver_id];
  }

  async respondInvite(
    actorId: string,
    inviteId: string,
    decision: 'accept' | 'decline',
    quickTags: string[] = [],
    now = Date.now()
  ): Promise<InteractionResult> {
    const [senderId, receiverId] = await this.inviteUsers(actorId, inviteId);
    let message: string | undefined;
    let roomId: string | undefined;
    await this.run([actorId, senderId === actorId ? receiverId : senderId], { now }, (ctx) => {
      const sender = ctx.profiles[senderId];
      const receiver = ctx.profiles[receiverId];
      const pre = ctx.realtime.invites.find((i) => i.id === inviteId);
      if (decision === 'accept' && pre && pre.status === 'pending' && actorId === receiverId) {
        const busy = ctx.realtime.presenceByUserId[senderId]?.inChallenge || ctx.realtime.presenceByUserId[receiverId]?.inChallenge;
        if (busy) return { state: ctx.realtime, error: 'Một trong hai bạn đang ở trong phòng thử thách 3 phút khác.', errorCode: 'IN_CHALLENGE' };
        const blocked = ctx.friendship.blocks.length > 0 && ctx.friendship.blocks.some(
          (b) => (b.blockerId === senderId && b.blockedId === receiverId) || (b.blockerId === receiverId && b.blockedId === senderId)
        );
        if (blocked) return { state: ctx.realtime, error: 'Không thể chấp nhận lời mời do có trạng thái chặn giữa hai tài khoản.', errorCode: 'BLOCKED' };
      }
      let roomOptions;
      if (decision === 'accept' && sender && receiver) {
        const sharedCourses = getSharedCourses(receiver.courses, sender.courses);
        const selectedTopics = selectTopChallengeTopics(
          receiver.interests, sender.interests, quickTags, 3, receiver.courses, sender.courses
        );
        const idx = pickInitialPromptIndex(CHALLENGE_PROMPTS, selectedTopics);
        const prompt = CHALLENGE_PROMPTS[idx];
        roomOptions = {
          initialPromptCategory: prompt.category,
          initialPromptIndex: idx,
          initialPromptQuestion: buildPersonalizedPromptQuestion(prompt, sharedCourses),
          selectedTopics,
          sharedCourses,
          wasAlreadyFriends: resolveFriendshipStatus(receiverId, senderId, ctx.friendship) === 'friends',
        };
      }
      const result = respondToInstantInvite(
        ctx.realtime, inviteId, actorId, decision, receiver?.name ?? 'bạn HUST', sender?.name ?? 'bạn HUST', now, ctx.profiles, roomOptions
      );
      if (!result.ok) return { state: result.state, error: result.error, errorCode: 'INVITE_NOT_RESPONDABLE' };
      message = result.message;
      roomId = result.room?.id;
      return { state: result.state };
    });
    return { message, roomId, snapshot: await this.snapshot(actorId, now - ACTION_SNAPSHOT_WINDOW_MS, now) };
  }

  async cancelInvite(actorId: string, inviteId: string, now = Date.now()): Promise<InteractionResult> {
    const [senderId, receiverId] = await this.inviteUsers(actorId, inviteId);
    let message: string | undefined;
    await this.run([actorId, senderId === actorId ? receiverId : senderId], { now }, (ctx) => {
      const result = cancelInstantInvite(
        ctx.realtime, inviteId, actorId, this.name(ctx, receiverId), this.name(ctx, senderId), now, ctx.profiles
      );
      if (!result.ok) return { state: result.state, error: result.error, errorCode: 'INVITE_NOT_CANCELLABLE' };
      message = result.message;
      return { state: result.state };
    });
    return { message, snapshot: await this.snapshot(actorId, now - ACTION_SNAPSHOT_WINDOW_MS, now) };
  }

  private async roomUsers(actorId: string, roomId: string): Promise<[string, string]> {
    const res = await this.pool.query<{ user_a: string; user_b: string }>('SELECT user_a, user_b FROM challenge_rooms WHERE id = $1', [roomId]);
    const row = res.rows[0];
    if (!row || (row.user_a !== actorId && row.user_b !== actorId)) {
      throw new SocialError(404, 'Phiên trò chuyện 3 phút này không còn tồn tại.', 'NOT_FOUND');
    }
    return [row.user_a, row.user_b];
  }

  private async roomOp(
    actorId: string,
    roomId: string,
    now: number,
    fn: (ctx: Ctx, room: InstantChallengeRoom) => { state: RealtimeChatStoreState; error?: string; errorCode?: string; extra?: Record<string, unknown> }
  ): Promise<Record<string, unknown>> {
    const [a, b] = await this.roomUsers(actorId, roomId);
    let extra: Record<string, unknown> = {};
    await this.run([actorId, a === actorId ? b : a], { roomId, now }, (ctx) => {
      const room = ctx.realtime.activeRoom;
      if (!room || room.id !== roomId) return { state: ctx.realtime, error: 'Phiên trò chuyện 3 phút này không còn tồn tại.', errorStatus: 404, errorCode: 'NOT_FOUND' };
      const out = fn(ctx, room);
      extra = out.extra ?? {};
      return out;
    });
    return extra;
  }

  async sendRoomMessage(actorId: string, roomId: string, rawText: string, now = Date.now()): Promise<InteractionResult> {
    const text = typeof rawText === 'string' ? rawText.trim() : '';
    if (!text) throw new SocialError(400, 'Vui lòng nhập nội dung tin nhắn.', 'EMPTY');
    if (text.length > ROOM_MESSAGE_MAX_LENGTH) throw new SocialError(400, `Tin nhắn tối đa ${ROOM_MESSAGE_MAX_LENGTH} ký tự.`, 'TOO_LONG');
    await this.roomOp(actorId, roomId, now, (ctx, room) => {
      if (room.status !== 'active' || now >= room.endsAt) {
        return { state: ctx.realtime, error: 'Phòng trò chuyện 3 phút đã kết thúc.', errorCode: 'ROOM_ENDED' };
      }
      return { state: appendRoomMessage(ctx.realtime, actorId, text, now) };
    });
    return { snapshot: await this.snapshot(actorId, now - ACTION_SNAPSHOT_WINDOW_MS, now) };
  }

  async changePrompt(
    actorId: string, roomId: string, promptIndex: number, category: string, question: string, now = Date.now()
  ): Promise<InteractionResult> {
    if (!Number.isInteger(promptIndex) || promptIndex < 0 || promptIndex >= CHALLENGE_PROMPTS.length) {
      throw new SocialError(400, 'Câu hỏi không hợp lệ.', 'BAD_PROMPT');
    }
    const cleanCategory = typeof category === 'string' ? category.trim().slice(0, 80) : '';
    const cleanQuestion = typeof question === 'string' ? question.trim().slice(0, 400) : '';
    if (!cleanCategory || !cleanQuestion) throw new SocialError(400, 'Câu hỏi không hợp lệ.', 'BAD_PROMPT');
    await this.roomOp(actorId, roomId, now, (ctx, room) => {
      if (room.status !== 'active' || now >= room.endsAt) {
        return { state: ctx.realtime, error: 'Phòng trò chuyện 3 phút đã kết thúc.', errorCode: 'ROOM_ENDED' };
      }
      return { state: changeRoomPrompt(ctx.realtime, promptIndex, cleanCategory, cleanQuestion, now) };
    });
    return { snapshot: await this.snapshot(actorId, now - ACTION_SNAPSHOT_WINDOW_MS, now) };
  }

  async endRoom(
    actorId: string, roomId: string, reason: 'completed' | 'ended_early' | 'partner_left' = 'ended_early', now = Date.now()
  ): Promise<InteractionResult> {
    await this.roomOp(actorId, roomId, now, (ctx) => ({
      // Đã kết thúc (hết giờ hoặc đối phương đã kết thúc) ⇒ giữ nguyên (idempotent).
      state: endActiveChallengeRoom(ctx.realtime, actorId, reason, now),
    }));
    return { snapshot: await this.snapshot(actorId, now - ACTION_SNAPSHOT_WINDOW_MS, now) };
  }

  async submitDecision(actorId: string, roomId: string, choice: ConnectionDecisionChoice, now = Date.now()): Promise<InteractionResult> {
    if (choice !== 'connect' && choice !== 'pass') throw new SocialError(400, 'Lựa chọn không hợp lệ.', 'BAD_CHOICE');
    let timedOut = false;
    let timedOutMessage: string | undefined;
    let mutual = false;
    let closed = false;
    const [a, b] = await this.roomUsers(actorId, roomId);
    await this.run([actorId, a === actorId ? b : a], { roomId, now }, (ctx) => {
      const room = ctx.realtime.activeRoom;
      if (!room || room.id !== roomId) return { state: ctx.realtime, error: 'Phiên trò chuyện 3 phút này không còn tồn tại.', errorStatus: 404, errorCode: 'NOT_FOUND' };
      const result = submitRoomConnectionDecision(ctx.realtime, ctx.friendship, actorId, choice, now);
      mutual = result.mutualJustFormed;
      closed = result.closedWithoutConsensusJustNow;
      if (!result.ok) {
        // Hết hạn quyết định: trạng thái "timed_out" vẫn được lưu; trả lỗi sau khi commit.
        if (result.timedOutJustNow) {
          timedOut = true;
          timedOutMessage = result.error;
          return { state: result.state };
        }
        if (result.finalOutcome === 'timed_out') {
          timedOut = true;
          timedOutMessage = result.error;
          return { state: result.state };
        }
        return { state: result.state, error: result.error, errorCode: 'DECISION_REJECTED' };
      }
      return { state: result.state };
    });
    return {
      snapshot: await this.snapshot(actorId, now - ACTION_SNAPSHOT_WINDOW_MS, now),
      mutualJustFormed: mutual,
      closedWithoutConsensusJustNow: closed,
      timedOut,
      ...(timedOutMessage ? { message: timedOutMessage } : {}),
    };
  }

  async sendIcebreaker(
    senderId: string,
    receiverId: string,
    input: { question: string; category: string; sharedBasis?: string; senderAnswer: string },
    now = Date.now()
  ): Promise<InteractionResult> {
    if (!receiverId || receiverId === senderId) throw new SocialError(400, 'Không thể gửi thẻ câu hỏi mở lời tới chính bạn.', 'SELF');
    const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
    let message: string | undefined;
    await this.run([senderId, receiverId], { now }, (ctx) => {
      const receiver = ctx.profiles[receiverId];
      if (!receiver || !this.isCompleted(ctx, receiverId)) {
        return { state: ctx.realtime, error: 'Hồ sơ này hiện không còn khả dụng.', errorStatus: 404, errorCode: 'NOT_FOUND' };
      }
      const result = sendOfflineIcebreakerCard(
        ctx.realtime, ctx.friendship,
        {
          senderId, receiverId, senderName: this.name(ctx, senderId), receiverName: receiver.name,
          question: clean(input.question, 300), category: clean(input.category, 80),
          sharedBasis: clean(input.sharedBasis, 200) || undefined, senderAnswer: typeof input.senderAnswer === 'string' ? input.senderAnswer : '',
        },
        now
      );
      if (!result.ok) return { state: result.state, error: result.error, errorCode: 'ICEBREAKER_NOT_ALLOWED' };
      message = result.message;
      return { state: result.state };
    });
    return { message, snapshot: await this.snapshot(senderId, now - ACTION_SNAPSHOT_WINDOW_MS, now) };
  }

  async replyIcebreaker(actorId: string, cardId: string, replyText: string, now = Date.now()): Promise<InteractionResult> {
    const res = await this.pool.query<{ sender_id: string; receiver_id: string }>('SELECT sender_id, receiver_id FROM icebreaker_cards WHERE id = $1', [cardId]);
    const row = res.rows[0];
    if (!row || (row.sender_id !== actorId && row.receiver_id !== actorId)) throw new SocialError(404, 'Không tìm thấy thẻ câu hỏi này.', 'NOT_FOUND');
    let message: string | undefined;
    await this.run([actorId, row.sender_id === actorId ? row.receiver_id : row.sender_id], { now }, (ctx) => {
      const result = replyToOfflineIcebreakerCard(ctx.realtime, ctx.friendship, cardId, actorId, this.name(ctx, actorId), typeof replyText === 'string' ? replyText : '', now);
      if (!result.ok) return { state: result.state, error: result.error, errorCode: 'ICEBREAKER_REPLY_REJECTED' };
      message = result.message;
      return { state: result.state };
    });
    return { message, snapshot: await this.snapshot(actorId, now - ACTION_SNAPSHOT_WINDOW_MS, now) };
  }

  async dismissIcebreaker(actorId: string, cardId: string, now = Date.now()): Promise<InteractionResult> {
    const res = await this.pool.query<{ sender_id: string; receiver_id: string }>('SELECT sender_id, receiver_id FROM icebreaker_cards WHERE id = $1', [cardId]);
    const row = res.rows[0];
    if (!row || row.receiver_id !== actorId) throw new SocialError(404, 'Không tìm thấy thẻ câu hỏi này.', 'NOT_FOUND');
    await this.run([actorId, row.sender_id], { now }, (ctx) => ({ state: dismissOfflineIcebreakerCard(ctx.realtime, cardId, actorId) }));
    return { snapshot: await this.snapshot(actorId, now - ACTION_SNAPSHOT_WINDOW_MS, now) };
  }

  async submitReport(
    reporterId: string,
    input: { targetId: string; reason: string; details?: string; context: SafetyReportRecord['context'] },
    now = Date.now()
  ): Promise<InteractionResult> {
    const contexts = ['challenge_room', 'challenge_result', 'profile', 'icebreaker'];
    if (!contexts.includes(input.context)) throw new SocialError(400, 'Ngữ cảnh báo cáo không hợp lệ.', 'BAD_CONTEXT');
    await this.run([reporterId, input.targetId], { now }, (ctx) => {
      const result = submitSafetyReport(
        ctx.realtime,
        { reporterId, targetId: input.targetId, reason: typeof input.reason === 'string' ? input.reason.slice(0, 200) : '', details: typeof input.details === 'string' ? input.details : undefined, context: input.context },
        now
      );
      if (!result.ok) return { state: result.state, error: result.error, errorStatus: 400, errorCode: 'REPORT_REJECTED' };
      return { state: result.state };
    });
    return { message: 'Cảm ơn bạn. Báo cáo đã được ghi nhận.', snapshot: await this.snapshot(reporterId, now - ACTION_SNAPSHOT_WINDOW_MS, now) };
  }

  /** Gọi sau khi chặn thành công: hủy lời mời đang chờ và kết thúc phòng đang diễn ra giữa hai người. */
  async onBlock(blockerId: string, blockedId: string, now = Date.now()): Promise<void> {
    await this.tx(async (c) => {
      await this.lockUsers(c, [blockerId, blockedId]);
      const roomRes = await c.query<{ id: string }>(
        "SELECT id FROM challenge_rooms WHERE status = 'active' AND ((user_a = $1 AND user_b = $2) OR (user_a = $2 AND user_b = $1))",
        [blockerId, blockedId]
      );
      const ctx = await this.loadCtx(c, [blockerId, blockedId], now, roomRes.rows[0]?.id);
      const next = cancelRealtimeActivityOnBlock(ctx.realtime, blockerId, blockedId, now);
      await this.persist(ctx, next);
    });
  }

  // ------------------------------------------------------------ Tin nhắn trực tiếp

  private async loadMessagingBasics(c: pg.PoolClient, a: string, b: string) {
    const [friendRes, blockRes, prefRes, lastRes] = await seqAll([
      () => c.query('SELECT 1 FROM friendships WHERE pair_key = $1', [canonicalFriendPairKey(a, b)]),
      () => c.query<{ blocker_id: string; blocked_id: string; created_at: string }>(
        'SELECT blocker_id, blocked_id, created_at FROM user_blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)',
        [a, b]
      ),
      () => c.query<{ user_id: string; partner_id: string; pinned: boolean; pinned_at: string | null; deleted_before_at: string | null }>(
        'SELECT user_id, partner_id, pinned, pinned_at, deleted_before_at FROM conversation_prefs WHERE (user_id = $1 AND partner_id = $2) OR (user_id = $2 AND partner_id = $1)',
        [a, b]
      ),
      () => c.query<{ created_at: string }>('SELECT created_at FROM direct_messages WHERE pair_key = $1 ORDER BY created_at DESC LIMIT 1', [canonicalFriendPairKey(a, b)]),
    ]);
    const friendship: FriendshipStoreState = {
      requests: [],
      friendPairs: friendRes.rows.length > 0 ? [canonicalFriendPairKey(a, b)] : [],
      blocks: blockRes.rows.map((r) => ({ blockerId: r.blocker_id, blockedId: r.blocked_id, createdAt: Number(r.created_at) })),
      notifications: [],
    };
    const preferencesByUser: MessagingStoreState['preferencesByUser'] = {};
    for (const r of prefRes.rows) {
      (preferencesByUser[r.user_id] ??= {})[r.partner_id] = {
        pinned: r.pinned,
        ...(r.pinned_at !== null ? { pinnedAt: Number(r.pinned_at) } : {}),
        ...(r.deleted_before_at !== null ? { deletedBeforeAt: Number(r.deleted_before_at) } : {}),
      };
    }
    const lastAt = lastRes.rows[0] ? Number(lastRes.rows[0].created_at) : 0;
    return { friendship, preferencesByUser, lastAt };
  }

  async sendMessage(senderId: string, receiverId: string, rawText: string, now = Date.now()): Promise<InteractionResult> {
    const text = typeof rawText === 'string' ? rawText : '';
    if (text.trim().length > MESSAGE_MAX_LENGTH) throw new SocialError(400, `Tin nhắn tối đa ${MESSAGE_MAX_LENGTH} ký tự.`, 'TOO_LONG');
    if (!receiverId || receiverId === senderId) throw new SocialError(400, 'Không xác định được người nhận tin nhắn.', 'BAD_RECEIVER');
    let record: DirectMessageRecord | undefined;
    await this.tx(async (c) => {
      await this.lockUsers(c, [senderId, receiverId]);
      const basics = await this.loadMessagingBasics(c, senderId, receiverId);
      const pairKey = canonicalFriendPairKey(senderId, receiverId);
      const state: MessagingStoreState = {
        messagesByPair: basics.lastAt > 0 ? { [pairKey]: [{ id: 'last', pairKey, senderId: '', receiverId: '', text: '', createdAt: basics.lastAt, timeLabel: '' }] } : {},
        preferencesByUser: basics.preferencesByUser,
        icebreakerByPair: {},
      };
      const result = sendDirectMessage(state, basics.friendship, senderId, receiverId, text, now);
      if (!result.ok || !result.message) {
        throw new SocialError(result.error?.includes('kết bạn') || result.error?.includes('chặn') || result.error?.includes('liên hệ') ? 403 : 400, result.error ?? 'Không thể gửi tin nhắn.', 'MESSAGE_REJECTED');
      }
      record = { ...result.message, id: `dm-${randomUUID()}` };
      await c.query(
        'INSERT INTO direct_messages (id, pair_key, sender_id, receiver_id, text, created_at) VALUES ($1,$2,$3,$4,$5,$6)',
        [record.id, pairKey, senderId, receiverId, record.text, record.createdAt]
      );
      const senderName = (await c.query<{ full_name: string }>('SELECT full_name FROM users WHERE id = $1', [senderId])).rows[0]?.full_name || 'Sinh viên HUST';
      await this.notify(c, {
        dedupeKey: `direct-msg:${record.id}`, recipientId: receiverId, actorId: senderId, actorName: senderName, type: 'direct_message_received',
        title: `Tin nhắn mới từ ${senderName}`, body: record.text.slice(0, 90), tone: 'info', targetKind: 'messages', partnerId: senderId,
      }, record.createdAt);
    });
    return { message: 'Đã gửi.', sent: record, snapshot: await this.snapshot(senderId, now - ACTION_SNAPSHOT_WINDOW_MS, now) };
  }

  async togglePin(viewerId: string, partnerId: string, now = Date.now()): Promise<InteractionResult> {
    if (!partnerId || partnerId === viewerId) throw new SocialError(400, 'Yêu cầu không hợp lệ.', 'BAD_PARTNER');
    let pinned = false;
    await this.tx(async (c) => {
      await this.lockUsers(c, [viewerId, partnerId]);
      const basics = await this.loadMessagingBasics(c, viewerId, partnerId);
      const result = togglePinConversation(
        { messagesByPair: {}, preferencesByUser: basics.preferencesByUser, icebreakerByPair: {} }, viewerId, partnerId, now
      );
      pinned = result.pinned;
      await c.query(
        `INSERT INTO conversation_prefs (user_id, partner_id, pinned, pinned_at) VALUES ($1,$2,$3,$4)
         ON CONFLICT (user_id, partner_id) DO UPDATE SET pinned = EXCLUDED.pinned, pinned_at = EXCLUDED.pinned_at`,
        [viewerId, partnerId, result.pinned, result.pinned ? now : null]
      );
    });
    return { pinned, snapshot: await this.snapshot(viewerId, now - ACTION_SNAPSHOT_WINDOW_MS, now) };
  }

  /** Xóa cuộc trò chuyện CHỈ ở phía viewer (đối phương vẫn giữ nội dung). */
  async deleteConversation(viewerId: string, partnerId: string, now = Date.now()): Promise<InteractionResult> {
    if (!partnerId || partnerId === viewerId) throw new SocialError(400, 'Yêu cầu không hợp lệ.', 'BAD_PARTNER');
    await this.tx(async (c) => {
      await this.lockUsers(c, [viewerId, partnerId]);
      const basics = await this.loadMessagingBasics(c, viewerId, partnerId);
      const pairKey = canonicalFriendPairKey(viewerId, partnerId);
      const state: MessagingStoreState = {
        messagesByPair: basics.lastAt > 0 ? { [pairKey]: [{ id: 'last', pairKey, senderId: '', receiverId: '', text: '', createdAt: basics.lastAt, timeLabel: '' }] } : {},
        preferencesByUser: basics.preferencesByUser,
        icebreakerByPair: {},
      };
      const next = deleteConversationForViewer(state, viewerId, partnerId, now);
      const pref = next.preferencesByUser[viewerId]?.[partnerId];
      await c.query(
        `INSERT INTO conversation_prefs (user_id, partner_id, pinned, pinned_at, deleted_before_at, last_read_at) VALUES ($1,$2,FALSE,NULL,$3,$4)
         ON CONFLICT (user_id, partner_id) DO UPDATE SET pinned = FALSE, pinned_at = NULL, deleted_before_at = EXCLUDED.deleted_before_at, last_read_at = EXCLUDED.last_read_at`,
        [viewerId, partnerId, pref?.deletedBeforeAt ?? now, now]
      );
    });
    return { snapshot: await this.snapshot(viewerId, now - ACTION_SNAPSHOT_WINDOW_MS, now) };
  }

  /** Đánh dấu đã đọc cuộc trò chuyện với `partnerId` (và các thông báo tin nhắn của người đó). */
  async markRead(viewerId: string, partnerId: string, now = Date.now()): Promise<InteractionResult> {
    if (!partnerId || partnerId === viewerId) throw new SocialError(400, 'Yêu cầu không hợp lệ.', 'BAD_PARTNER');
    const exists = await this.pool.query('SELECT 1 FROM users WHERE id = $1', [partnerId]);
    if (exists.rowCount === 0) throw new SocialError(404, 'Hồ sơ này hiện không còn khả dụng.', 'NOT_FOUND');
    await this.pool.query(
      `INSERT INTO conversation_prefs (user_id, partner_id, last_read_at) VALUES ($1,$2,$3)
       ON CONFLICT (user_id, partner_id) DO UPDATE SET last_read_at = GREATEST(conversation_prefs.last_read_at, EXCLUDED.last_read_at)`,
      [viewerId, partnerId, now]
    );
    await this.pool.query(
      "UPDATE notifications SET is_read = TRUE WHERE recipient_id = $1 AND type = 'direct_message_received' AND actor_id = $2 AND is_read = FALSE",
      [viewerId, partnerId]
    );
    return { snapshot: await this.snapshot(viewerId, now - ACTION_SNAPSHOT_WINDOW_MS, now) };
  }

  // ------------------------------------------------------------ đồng bộ (polling)

  /** Xử lý các mốc đã đến hạn liên quan tới viewer (lời mời hết hạn, phòng hết giờ, hết hạn quyết định). */
  async reconcileFor(viewerId: string, now = Date.now()): Promise<void> {
    const due = await this.pool.query<{ a: string; b: string; room_id: string | null }>(
      `SELECT sender_id AS a, receiver_id AS b, NULL::text AS room_id FROM challenge_invites
         WHERE status = 'pending' AND expires_at <= $2 AND (sender_id = $1 OR receiver_id = $1)
       UNION ALL
       SELECT user_a, user_b, id FROM challenge_rooms
         WHERE (user_a = $1 OR user_b = $1) AND (
           (status = 'active' AND ends_at <= $2)
           OR (status = 'ended' AND data->>'decisionFinalOutcome' IS NULL AND data->>'decisionExpiresAt' IS NOT NULL
               AND (data->>'decisionExpiresAt')::bigint <= $2))`,
      [viewerId, now]
    );
    const seen = new Set<string>();
    for (const row of due.rows) {
      const key = `${row.a}|${row.b}|${row.room_id ?? ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const other = row.a === viewerId ? row.b : row.a;
      await this.run([viewerId, other], { roomId: row.room_id ?? undefined, now }, (ctx) => ({ state: ctx.realtime }));
    }
  }

  async snapshot(viewerId: string, since = 0, now = Date.now()): Promise<InteractionSnapshot> {
    await this.reconcileFor(viewerId, now);
    const hiddenByOther = `NOT EXISTS (SELECT 1 FROM user_blocks b WHERE b.blocker_id = (CASE WHEN {a} = $1 THEN {b} ELSE {a} END) AND b.blocked_id = $1)`;
    const notBlockedInvites = hiddenByOther.replaceAll('{a}', 'i.sender_id').replaceAll('{b}', 'i.receiver_id');
    const notBlockedCards = hiddenByOther.replaceAll('{a}', 'k.sender_id').replaceAll('{b}', 'k.receiver_id');

    const [inviteRes, cooldownRes, cardRes, roomRes, prefRes, unreadRes, iceRes] = await Promise.all([
      this.pool.query<{ data: InstantChatInvite }>(
        `SELECT i.data FROM challenge_invites i WHERE (i.sender_id = $1 OR i.receiver_id = $1) AND ${notBlockedInvites} ORDER BY i.created_at DESC LIMIT 30`,
        [viewerId]
      ),
      this.pool.query<{ sender_id: string; receiver_id: string; until_at: string; reason: 'declined' | 'expired' }>(
        'SELECT sender_id, receiver_id, until_at, reason FROM challenge_cooldowns WHERE sender_id = $1 AND until_at > $2',
        [viewerId, now]
      ),
      this.pool.query<{ data: OfflineIcebreakerCard }>(
        `SELECT k.data FROM icebreaker_cards k WHERE (k.sender_id = $1 OR k.receiver_id = $1) AND ${notBlockedCards} ORDER BY k.created_at DESC LIMIT 100`,
        [viewerId]
      ),
      this.pool.query<{ data: InstantChallengeRoom }>(
        `SELECT r.data FROM challenge_rooms r WHERE (r.user_a = $1 OR r.user_b = $1)
           AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE b.blocker_id = (CASE WHEN r.user_a = $1 THEN r.user_b ELSE r.user_a END) AND b.blocked_id = $1)
         ORDER BY (r.status = 'active') DESC, r.started_at DESC LIMIT 3`,
        [viewerId]
      ),
      this.pool.query<{ partner_id: string; pinned: boolean; pinned_at: string | null; deleted_before_at: string | null }>(
        'SELECT partner_id, pinned, pinned_at, deleted_before_at FROM conversation_prefs WHERE user_id = $1',
        [viewerId]
      ),
      this.pool.query<{ partner_id: string; n: string }>(
        `SELECT m.sender_id AS partner_id, COUNT(*) AS n FROM direct_messages m
           LEFT JOIN conversation_prefs p ON p.user_id = $1 AND p.partner_id = m.sender_id
          WHERE m.receiver_id = $1 AND m.created_at > GREATEST(COALESCE(p.last_read_at, 0), COALESCE(p.deleted_before_at, 0))
          GROUP BY m.sender_id`,
        [viewerId]
      ),
      this.pool.query<{ pair_key: string; text: string }>(
        'SELECT pair_key, text FROM conversation_icebreakers WHERE pair_key LIKE $1 OR pair_key LIKE $2',
        [`${viewerId}::%`, `%::${viewerId}`]
      ),
    ]);

    // Phòng hiển thị cho viewer: phòng đang diễn ra; nếu không có, phòng vừa kết thúc (trong 24 giờ) và chưa bị lời mời mới thay thế.
    const invites = inviteRes.rows.map((r) => r.data);
    let activeRoom: InstantChallengeRoom | null = null;
    for (const { data: room } of roomRes.rows) {
      if (room.status === 'active') { activeRoom = room; break; }
      const endedAt = room.endedAt ?? room.endsAt;
      const superseded = invites.some((i) => i.status === 'pending' && i.createdAt > endedAt);
      if (!superseded && now - endedAt < ENDED_ROOM_VISIBLE_MS) { activeRoom = room; break; }
    }

    // Tin nhắn: lần đầu lấy tối đa N tin mới nhất mỗi cuộc trò chuyện; các lần sau chỉ lấy tin mới hơn mốc `since`.
    const msgRes =
      since > 0
        ? await this.pool.query<{ id: string; pair_key: string; sender_id: string; receiver_id: string; text: string; created_at: string }>(
            `SELECT id, pair_key, sender_id, receiver_id, text, created_at FROM direct_messages
              WHERE (sender_id = $1 OR receiver_id = $1) AND created_at > $2 ORDER BY created_at LIMIT ${MESSAGES_DELTA_MAX}`,
            [viewerId, since]
          )
        : await this.pool.query<{ id: string; pair_key: string; sender_id: string; receiver_id: string; text: string; created_at: string }>(
            `SELECT id, pair_key, sender_id, receiver_id, text, created_at FROM (
               SELECT m.*, ROW_NUMBER() OVER (PARTITION BY m.pair_key ORDER BY m.created_at DESC) AS rn
                 FROM direct_messages m WHERE m.sender_id = $1 OR m.receiver_id = $1) t
              WHERE rn <= ${MESSAGES_PER_PAIR_INITIAL} ORDER BY created_at`,
            [viewerId]
          );
    const messages: DirectMessageRecord[] = msgRes.rows.map((m) => ({
      id: m.id, pairKey: m.pair_key, senderId: m.sender_id, receiverId: m.receiver_id, text: m.text,
      createdAt: Number(m.created_at), timeLabel: '',
    }));

    const preferences: InteractionSnapshot['messaging']['preferences'] = {};
    for (const p of prefRes.rows) {
      preferences[p.partner_id] = {
        pinned: p.pinned,
        ...(p.pinned_at !== null ? { pinnedAt: Number(p.pinned_at) } : {}),
        ...(p.deleted_before_at !== null ? { deletedBeforeAt: Number(p.deleted_before_at) } : {}),
      };
    }
    const unread: Record<string, number> = {};
    for (const r of unreadRes.rows) unread[r.partner_id] = Number(r.n);

    const profileIds = new Set<string>();
    for (const i of invites) { profileIds.add(i.senderId); profileIds.add(i.receiverId); }
    for (const { data: k } of cardRes.rows) { profileIds.add(k.senderId); profileIds.add(k.receiverId); }
    if (activeRoom) activeRoom.participantIds.forEach((p) => profileIds.add(p));
    for (const m of messages) { profileIds.add(m.senderId); profileIds.add(m.receiverId); }
    for (const p of prefRes.rows) profileIds.add(p.partner_id);
    profileIds.delete(viewerId);

    return {
      serverTime: now,
      realtime: {
        invites,
        cooldowns: cooldownRes.rows.map((r) => ({ senderId: r.sender_id, receiverId: r.receiver_id, untilAt: Number(r.until_at), reason: r.reason })),
        activeRoom: activeRoom ? redactRoomForViewer(activeRoom, viewerId) : null,
        icebreakerCards: cardRes.rows.map((r) => r.data),
      },
      messaging: {
        messages,
        preferences,
        icebreakerByPair: Object.fromEntries(iceRes.rows.map((r) => [r.pair_key, r.text])),
      },
      unread,
      profileIds: [...profileIds],
    };
  }
}

function roomBefore(ctx: Ctx, roomId: string): InstantChallengeRoom | null {
  const raw = ctx.loaded.rooms.get(roomId);
  return raw ? (JSON.parse(raw) as InstantChallengeRoom) : null;
}
