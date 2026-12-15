/**
 * B2 – Kho dữ liệu xã hội của người dùng thật (PostgreSQL): hồ sơ công khai, Khám phá, kết bạn, chặn,
 * thông báo, presence. Chủ sở hữu (viewerId) luôn do route lấy từ phiên – KHÔNG nhận từ client.
 *
 * Quy tắc nghiệp vụ lấy nguyên từ src/utils/friendshipLogic.ts (Frontend) để giao diện không đổi.
 * Quyền riêng tư:
 *   - Hồ sơ chỉ xem được khi: là chính mình, hoặc đã hoàn thiện hồ sơ VÀ không bị chặn (hai chiều) VÀ
 *     (đang hiện trong Khám phá, hoặc là bạn bè, hoặc đang có lời mời đang chờ giữa hai người).
 *   - Email chỉ trả khi chủ tài khoản bật showEmailOnProfile.
 *   - Người đã chặn mình không bao giờ xuất hiện trong dữ liệu trả về (không lộ việc bị chặn).
 */
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { publicAvatarUrl } from '../lib/avatarUrl.ts';
import { type PhotoItemDto, publicGalleries } from '../media/mediaStore.ts';

/** Trùng HUST_UNIVERSITY_NAME của Frontend (src/data/mockData.ts). */
const HUST_UNIVERSITY_NAME = 'Đại học Bách khoa Hà Nội (HUST)';

export const PRESENCE_STALE_MS = 90_000;
export const PRESENCE_STATUSES = ['offline', 'online', 'ready_for_chat', 'busy'] as const;
export type PresenceStatus = (typeof PRESENCE_STATUSES)[number];

export const DISCOVER_DEFAULT_LIMIT = 30;
export const DISCOVER_MAX_LIMIT = 50;
export const LOOKUP_MAX_IDS = 50;
export const PRESENCE_MAX_IDS = 100;
const MAX_REQUESTS_IN_SNAPSHOT = 100;
const MAX_NOTIFICATIONS_IN_SNAPSHOT = 60;

export class SocialError extends Error {
  readonly status: number;
  readonly code?: string;

  // Không dùng "parameter property": Node chạy server.ts ở chế độ strip-only không hỗ trợ cú pháp này.
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = 'SocialError';
    this.status = status;
    this.code = code;
  }
}

export interface PublicProfile {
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
  /** B3.2: thư viện ảnh công khai (chỉ khi chủ hồ sơ bật hiển thị; ảnh lấy qua /api/photos/:id có kiểm tra quyền). */
  galleryPhotos?: PhotoItemDto[];
}

export interface FriendRequestDto {
  id: string;
  senderId: string;
  receiverId: string;
  status: 'pending' | 'accepted' | 'declined' | 'cancelled';
  createdAt: number;
  updatedAt: number;
}

export interface NotificationDto {
  id: string;
  dedupeKey: string;
  recipientId: string;
  actorId?: string;
  actorName?: string;
  type: string;
  title: string;
  body: string;
  tone: 'info' | 'success' | 'neutral';
  createdAt: number;
  read: boolean;
  target: { kind: string; targetId?: string; partnerId?: string };
}

export interface FriendNoticeDto {
  id: string;
  recipientId: string;
  tone: 'success' | 'neutral';
  text: string;
  createdAt: number;
  read: boolean;
}

export interface PresenceDto {
  status: PresenceStatus;
  updatedAt: number;
  /** B3.1: đang ở trong phòng thử thách 3 phút (do Backend suy ra từ phòng đang diễn ra; chỉ có khi true). */
  inChallenge?: true;
}

export interface SocialSnapshot {
  serverTime: number;
  requests: FriendRequestDto[];
  friendPairs: string[];
  blocks: { blockerId: string; blockedId: string; createdAt: number }[];
  notifications: NotificationDto[];
  friendNotices: FriendNoticeDto[];
  unreadCount: number;
  presence: Record<string, PresenceDto>;
  profileIds: string[];
}

export interface DiscoverFilter {
  faculty?: string;
  interest?: string;
  limit?: number;
}

interface UserRow {
  id: string;
  email: string;
  profile_completed: boolean;
  full_name: string;
  cohort: string;
  faculty: string;
  courses_json: string;
  interests_json: string;
  bio: string;
  purposes_json: string;
  avatar: string;
  show_in_discover: boolean;
  show_email_on_profile: boolean;
}

const USER_COLUMNS = `u.id, u.email, u.profile_completed, u.full_name, u.cohort, u.faculty, u.courses_json,
  u.interests_json, u.bio, u.purposes_json, u.avatar, u.show_in_discover, u.show_email_on_profile`;

/** Người đã chặn viewer ($1) – không bao giờ thấy được (không lộ việc bị chặn). */
const NOT_BLOCKED_BY_OTHER = `NOT EXISTS (SELECT 1 FROM user_blocks b WHERE b.blocker_id = u.id AND b.blocked_id = $1)`;

/** Không có khối chặn hai chiều giữa u.id và viewer ($1). */
const NOT_BLOCKED_WITH_VIEWER = `NOT EXISTS (
  SELECT 1 FROM user_blocks b
  WHERE (b.blocker_id = $1 AND b.blocked_id = u.id) OR (b.blocker_id = u.id AND b.blocked_id = $1))`;

export function pairKeyOf(a: string, b: string): string {
  return a < b ? `${a}::${b}` : `${b}::${a}`;
}

function parseList(raw: string): string[] {
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function matchReasonFor(viewer: { interests: string[]; faculty: string } | null, other: { interests: string[]; faculty: string }): string {
  if (!viewer) return 'Sinh viên HUST trên UNION';
  const shared = other.interests.filter((i) => viewer.interests.includes(i));
  if (shared.length > 0) return `Chung ${shared.length} sở thích với bạn: ${shared.slice(0, 3).join(', ')}`;
  if (viewer.faculty && viewer.faculty === other.faculty) return 'Cùng trường / khoa / viện với bạn';
  return 'Sinh viên HUST trên UNION';
}

function toProfile(row: UserRow, viewer: { interests: string[]; faculty: string } | null): PublicProfile {
  const interests = parseList(row.interests_json);
  const profile: PublicProfile = {
    id: row.id,
    name: row.full_name || 'Sinh viên HUST',
    year: row.cohort,
    university: HUST_UNIVERSITY_NAME,
    faculty: row.faculty,
    courses: parseList(row.courses_json),
    avatar: publicAvatarUrl(row.id, row.avatar),
    bio: row.bio,
    interests,
    purposes: parseList(row.purposes_json),
    matchReason: matchReasonFor(viewer, { interests, faculty: row.faculty }),
  };
  if (row.show_email_on_profile) profile.email = row.email;
  return profile;
}

function withGallery(profile: PublicProfile, galleries: Map<string, PhotoItemDto[]>): PublicProfile {
  const photos = galleries.get(profile.id);
  return photos && photos.length > 0 ? { ...profile, galleryPhotos: photos } : profile;
}

function effectivePresence(
  row: { status: string; last_seen_at: string; updated_at: string } | undefined,
  now: number
): PresenceDto {
  if (!row) return { status: 'offline', updatedAt: 0 };
  const lastSeen = Number(row.last_seen_at);
  if (row.status === 'offline' || now - lastSeen > PRESENCE_STALE_MS) {
    return { status: 'offline', updatedAt: Number(row.updated_at) };
  }
  return { status: row.status as PresenceStatus, updatedAt: Number(row.updated_at) };
}

export class SocialStore {
  private readonly pool: pg.Pool;

  constructor(pool: pg.Pool) {
    this.pool = pool;
  }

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

  // ---------- Hồ sơ & Khám phá ----------

  private async viewerContext(db: pg.Pool | pg.PoolClient, viewerId: string) {
    const res = await db.query<UserRow>(`SELECT ${USER_COLUMNS} FROM users u WHERE u.id = $1`, [viewerId]);
    const row = res.rows[0];
    if (!row) return null;
    return { interests: parseList(row.interests_json), faculty: row.faculty };
  }

  /** Người dùng thật đang hiện trong Khám phá (không gồm bản thân, người bị chặn hai chiều, người ẩn). */
  async discover(viewerId: string, filter: DiscoverFilter = {}): Promise<{ profiles: (PublicProfile & { presence: PresenceDto })[]; total: number }> {
    const limit = Math.min(Math.max(Math.trunc(filter.limit ?? DISCOVER_DEFAULT_LIMIT) || DISCOVER_DEFAULT_LIMIT, 1), DISCOVER_MAX_LIMIT);
    const viewer = await this.viewerContext(this.pool, viewerId);
    const base = `FROM users u WHERE u.id <> $1 AND u.profile_completed = TRUE AND u.show_in_discover = TRUE AND ${NOT_BLOCKED_WITH_VIEWER}`;
    const params: unknown[] = [viewerId];
    let where = '';
    if (filter.faculty) {
      params.push(filter.faculty);
      where += ` AND u.faculty = $${params.length}`;
    }
    if (filter.interest) {
      params.push(filter.interest);
      where += ` AND u.interests_json::jsonb @> jsonb_build_array($${params.length}::text)`;
    }
    const [list, total] = await Promise.all([
      this.pool.query<UserRow>(`SELECT ${USER_COLUMNS} ${base}${where} ORDER BY u.created_at DESC, u.id LIMIT ${limit}`, params),
      this.pool.query<{ n: string }>(`SELECT COUNT(*) AS n ${base}`, [viewerId]),
    ]);
    const now = Date.now();
    const presence = await this.presenceFor(list.rows.map((r) => r.id), now);
    const galleries = await publicGalleries(this.pool, viewerId, list.rows.map((r) => r.id));
    return {
      profiles: list.rows.map((r) => ({
        ...withGallery(toProfile(r, viewer), galleries),
        presence: presence[r.id] ?? { status: 'offline', updatedAt: 0 },
      })),
      total: Number(total.rows[0].n),
    };
  }

  /** Id mà viewer được phép xem hồ sơ (bản thân luôn được). */
  private async visibleUserRows(
    viewerId: string,
    ids: string[],
    options: { includeBlockedByMe?: boolean } = {}
  ): Promise<UserRow[]> {
    if (ids.length === 0) return [];
    const res = await this.pool.query<UserRow>(
      `SELECT ${USER_COLUMNS} FROM users u
       WHERE u.id = ANY($2::text[]) AND (
         u.id = $1 OR (
           u.profile_completed = TRUE AND ${options.includeBlockedByMe ? NOT_BLOCKED_BY_OTHER : NOT_BLOCKED_WITH_VIEWER} AND (
             u.show_in_discover = TRUE
             OR EXISTS (SELECT 1 FROM friendships f WHERE f.pair_key = CASE WHEN $1 < u.id THEN $1 || '::' || u.id ELSE u.id || '::' || $1 END)
             OR EXISTS (SELECT 1 FROM friend_requests r WHERE r.status = 'pending' AND r.pair_key = CASE WHEN $1 < u.id THEN $1 || '::' || u.id ELSE u.id || '::' || $1 END)
           )
         )
       )`,
      [viewerId, ids]
    );
    return res.rows;
  }

  async getProfile(viewerId: string, targetId: string): Promise<(PublicProfile & { presence: PresenceDto }) | null> {
    const rows = await this.visibleUserRows(viewerId, [targetId]);
    if (rows.length === 0) return null;
    const viewer = await this.viewerContext(this.pool, viewerId);
    const presence = await this.visiblePresence(viewerId, [targetId]);
    const galleries = await publicGalleries(this.pool, viewerId, [targetId]);
    return { ...withGallery(toProfile(rows[0], viewer), galleries), presence: presence[targetId] ?? { status: 'offline', updatedAt: 0 } };
  }

  async lookupProfiles(viewerId: string, ids: string[]): Promise<PublicProfile[]> {
    const unique = [...new Set(ids)].slice(0, LOOKUP_MAX_IDS);
    // Hồ sơ người MÌNH đã chặn vẫn tải được để hiển thị / bỏ chặn trong Cài đặt; người đã chặn mình thì không.
    const [rows, viewer] = await Promise.all([
      this.visibleUserRows(viewerId, unique, { includeBlockedByMe: true }),
      this.viewerContext(this.pool, viewerId),
    ]);
    const galleries = await publicGalleries(this.pool, viewerId, rows.map((r) => r.id));
    return rows.map((r) => withGallery(toProfile(r, viewer), galleries));
  }

  // ---------- Presence ----------

  private async presenceFor(ids: string[], now: number): Promise<Record<string, PresenceDto>> {
    const out: Record<string, PresenceDto> = {};
    if (ids.length === 0) return out;
    const res = await this.pool.query<{ user_id: string; status: string; last_seen_at: string; updated_at: string }>(
      'SELECT user_id, status, last_seen_at, updated_at FROM user_presence WHERE user_id = ANY($1::text[])',
      [ids]
    );
    const byId = new Map(res.rows.map((r) => [r.user_id, r]));
    for (const id of ids) out[id] = effectivePresence(byId.get(id), now);
    const rooms = await this.pool.query<{ user_a: string; user_b: string }>(
      "SELECT user_a, user_b FROM challenge_rooms WHERE status = 'active' AND ends_at > $2 AND (user_a = ANY($1::text[]) OR user_b = ANY($1::text[]))",
      [ids, now]
    );
    for (const r of rooms.rows) {
      if (out[r.user_a]) out[r.user_a] = { ...out[r.user_a], inChallenge: true };
      if (out[r.user_b]) out[r.user_b] = { ...out[r.user_b], inChallenge: true };
    }
    return out;
  }

  /** Presence của những id mà viewer được phép thấy (bản thân, bạn bè, người đang hiện trong Khám phá), không bị chặn. */
  async visiblePresence(viewerId: string, ids: string[], now = Date.now()): Promise<Record<string, PresenceDto>> {
    const unique = [...new Set(ids)].slice(0, PRESENCE_MAX_IDS);
    if (unique.length === 0) return {};
    const allowed = await this.pool.query<{ id: string }>(
      `SELECT u.id FROM users u
       WHERE u.id = ANY($2::text[]) AND (
         u.id = $1 OR (
           ${NOT_BLOCKED_WITH_VIEWER} AND (
             (u.profile_completed = TRUE AND u.show_in_discover = TRUE)
             OR EXISTS (SELECT 1 FROM friendships f WHERE f.pair_key = CASE WHEN $1 < u.id THEN $1 || '::' || u.id ELSE u.id || '::' || $1 END)
           )
         )
       )`,
      [viewerId, unique]
    );
    return this.presenceFor(allowed.rows.map((r) => r.id), now);
  }

  async setPresence(userId: string, status: PresenceStatus, now = Date.now()): Promise<PresenceDto> {
    await this.pool.query(
      `INSERT INTO user_presence (user_id, status, last_seen_at, updated_at) VALUES ($1, $2, $3, $3)
       ON CONFLICT (user_id) DO UPDATE SET status = EXCLUDED.status, last_seen_at = EXCLUDED.last_seen_at, updated_at = EXCLUDED.updated_at`,
      [userId, status, now]
    );
    return { status, updatedAt: now };
  }

  /**
   * Heartbeat: làm mới "lần cuối thấy". Chưa có dòng hoặc đã quá hạn (phiên mới) ⇒ bắt đầu lại ở "online"
   * (đúng quy tắc hiện tại: tài khoản thật bắt đầu Online, Sẵn sàng tắt). Còn mới ⇒ giữ nguyên lựa chọn của người dùng.
   */
  async heartbeat(userId: string, now = Date.now()): Promise<PresenceDto> {
    const res = await this.pool.query<{ status: string; last_seen_at: string; updated_at: string }>(
      `INSERT INTO user_presence (user_id, status, last_seen_at, updated_at) VALUES ($1, 'online', $2, $2)
       ON CONFLICT (user_id) DO UPDATE SET
         status = CASE WHEN $2 - user_presence.last_seen_at > $3 THEN 'online' ELSE user_presence.status END,
         updated_at = CASE WHEN $2 - user_presence.last_seen_at > $3 THEN $2 ELSE user_presence.updated_at END,
         last_seen_at = $2
       RETURNING status, last_seen_at, updated_at`,
      [userId, now, PRESENCE_STALE_MS]
    );
    return effectivePresence(res.rows[0], now);
  }

  /** Đăng xuất: hiện Offline ngay (không chờ heartbeat hết hạn). */
  async markOffline(userId: string): Promise<void> {
    await this.pool.query('UPDATE user_presence SET last_seen_at = 0 WHERE user_id = $1', [userId]);
  }

  // ---------- Kết bạn ----------

  private async lockUsers(c: pg.PoolClient, a: string, b: string): Promise<void> {
    const ids = [a, b].sort();
    await c.query('SELECT 1 FROM users WHERE id = ANY($1::text[]) ORDER BY id FOR UPDATE', [ids]);
  }

  private async blockRelation(c: pg.PoolClient, viewerId: string, otherId: string): Promise<'none' | 'blocked_by_me' | 'blocked_by_other'> {
    const res = await c.query<{ blocker_id: string }>(
      'SELECT blocker_id FROM user_blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)',
      [viewerId, otherId]
    );
    if (res.rows.some((r) => r.blocker_id === viewerId)) return 'blocked_by_me';
    if (res.rows.length > 0) return 'blocked_by_other';
    return 'none';
  }

  private async insertNotification(
    c: pg.PoolClient,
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

  private async displayName(c: pg.PoolClient, userId: string): Promise<string> {
    const res = await c.query<{ full_name: string }>('SELECT full_name FROM users WHERE id = $1', [userId]);
    return res.rows[0]?.full_name || 'Sinh viên HUST';
  }

  async sendFriendRequest(senderId: string, receiverId: string, now = Date.now()): Promise<{ message: string; request: FriendRequestDto }> {
    if (!receiverId) throw new SocialError(400, 'Không xác định được người nhận lời mời kết bạn.');
    if (receiverId === senderId) throw new SocialError(400, 'Bạn không thể gửi lời mời kết bạn tới chính mình.');
    const visible = await this.visibleUserRows(senderId, [receiverId]);
    const mine = await this.pool.query('SELECT 1 FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2', [senderId, receiverId]);
    if (mine.rows.length > 0) {
      throw new SocialError(403, 'Bạn đã chặn người dùng này. Hãy bỏ chặn trong Cài đặt nếu muốn gửi lời mời kết bạn lại.', 'BLOCKED_BY_ME');
    }
    // Người đã chặn mình, không tồn tại hoặc đang ẩn: cùng một phản hồi 404 để không lộ việc bị chặn.
    if (visible.length === 0) throw new SocialError(404, 'Hồ sơ này hiện không còn khả dụng.', 'NOT_FOUND');
    const receiverName = visible[0].full_name || 'sinh viên HUST';

    return this.tx(async (c) => {
      await this.lockUsers(c, senderId, receiverId);
      const rel = await this.blockRelation(c, senderId, receiverId);
      if (rel === 'blocked_by_me') throw new SocialError(403, 'Bạn đã chặn người dùng này. Hãy bỏ chặn trong Cài đặt nếu muốn gửi lời mời kết bạn lại.', 'BLOCKED_BY_ME');
      if (rel === 'blocked_by_other') throw new SocialError(404, 'Hồ sơ này hiện không còn khả dụng.', 'NOT_FOUND');
      const key = pairKeyOf(senderId, receiverId);
      const friends = await c.query('SELECT 1 FROM friendships WHERE pair_key = $1', [key]);
      if (friends.rows.length > 0) throw new SocialError(409, `Bạn và ${receiverName} đã là bạn bè trên UNION HUST.`, 'ALREADY_FRIENDS');
      const pending = await c.query<{ sender_id: string }>("SELECT sender_id FROM friend_requests WHERE pair_key = $1 AND status = 'pending'", [key]);
      if (pending.rows.length > 0) {
        if (pending.rows[0].sender_id === senderId) {
          throw new SocialError(409, `Bạn đã gửi lời mời kết bạn tới ${receiverName} và đang chờ chấp nhận.`, 'REQUEST_ALREADY_SENT');
        }
        throw new SocialError(409, `${receiverName} đã gửi lời mời kết bạn cho bạn. Hãy chọn Chấp nhận để kết nối ngay.`, 'REQUEST_RECEIVED');
      }

      const id = `fr-${randomUUID()}`;
      await c.query(
        `INSERT INTO friend_requests (id, sender_id, receiver_id, pair_key, status, created_at, updated_at) VALUES ($1,$2,$3,$4,'pending',$5,$5)`,
        [id, senderId, receiverId, key, now]
      );
      const senderName = await this.displayName(c, senderId);
      await this.insertNotification(c, {
        dedupeKey: `friend-req-received:${id}`, recipientId: receiverId, actorId: senderId, actorName: senderName,
        type: 'friend_request_received', title: 'Lời mời kết bạn mới', body: `${senderName} đã gửi lời mời kết bạn cho bạn.`,
        tone: 'info', targetKind: 'friend_requests', targetId: id, partnerId: senderId,
      }, now);
      return {
        message: `Đã gửi lời mời kết bạn tới ${receiverName}.`,
        request: { id, senderId, receiverId, status: 'pending' as const, createdAt: now, updatedAt: now },
      };
    });
  }

  private async lockRequest(c: pg.PoolClient, requestId: string, actorId: string) {
    const res = await c.query<{ id: string; sender_id: string; receiver_id: string; status: string }>(
      'SELECT id, sender_id, receiver_id, status FROM friend_requests WHERE id = $1 FOR UPDATE',
      [requestId]
    );
    const row = res.rows[0];
    // Không phải người trong cuộc ⇒ coi như không tồn tại (không lộ lời mời của người khác).
    if (!row || (row.sender_id !== actorId && row.receiver_id !== actorId)) {
      throw new SocialError(404, 'Không tìm thấy lời mời kết bạn này.', 'NOT_FOUND');
    }
    return row;
  }

  async acceptFriendRequest(actorId: string, requestId: string, now = Date.now()): Promise<{ message: string }> {
    return this.tx(async (c) => {
      const req = await this.lockRequest(c, requestId, actorId);
      if (req.status !== 'pending') throw new SocialError(409, 'Lời mời kết bạn này không còn ở trạng thái chờ xử lý.', 'NOT_PENDING');
      if (req.receiver_id !== actorId) throw new SocialError(403, 'Chỉ người nhận mới có thể chấp nhận lời mời kết bạn này.', 'NOT_RECEIVER');
      await this.lockUsers(c, req.sender_id, req.receiver_id);
      if ((await this.blockRelation(c, req.sender_id, req.receiver_id)) !== 'none') {
        throw new SocialError(409, 'Không thể chấp nhận lời mời vì một trong hai bên đã chặn nhau.', 'BLOCKED');
      }
      const [a, b] = [req.sender_id, req.receiver_id].sort();
      await c.query("UPDATE friend_requests SET status = 'accepted', updated_at = $2 WHERE id = $1", [requestId, now]);
      await c.query('INSERT INTO friendships (pair_key, user_a, user_b, created_at) VALUES ($1,$2,$3,$4) ON CONFLICT (pair_key) DO NOTHING', [pairKeyOf(a, b), a, b, now]);
      const actorName = await this.displayName(c, actorId);
      const senderName = await this.displayName(c, req.sender_id);
      await this.insertNotification(c, {
        dedupeKey: `friend-req-accepted:${requestId}`, recipientId: req.sender_id, actorId, actorName,
        type: 'friend_request_accepted', title: 'Lời mời kết bạn đã được chấp nhận',
        body: `${actorName} đã chấp nhận lời mời kết bạn của bạn! Đã mở khóa Nhắn tin.`,
        tone: 'success', targetKind: 'messages', partnerId: actorId,
      }, now);
      await this.insertNotification(c, {
        dedupeKey: `friend-notice:accepted:${requestId}`, recipientId: req.sender_id, actorId, actorName, type: 'friend_notice',
        title: 'Kết bạn', body: `${actorName} đã chấp nhận lời mời kết bạn! Hai bạn đã mở khóa Nhắn tin và Thử thách 3 phút.`,
        tone: 'success', targetKind: 'friend_requests', targetId: requestId,
      }, now);
      return { message: `Bạn và ${senderName} đã trở thành bạn bè! Đã mở khóa Nhắn tin và Thử thách 3 phút.` };
    });
  }

  async declineFriendRequest(actorId: string, requestId: string, now = Date.now()): Promise<{ message: string }> {
    return this.tx(async (c) => {
      const req = await this.lockRequest(c, requestId, actorId);
      if (req.status !== 'pending') throw new SocialError(409, 'Lời mời kết bạn này không còn ở trạng thái chờ xử lý.', 'NOT_PENDING');
      if (req.receiver_id !== actorId) throw new SocialError(403, 'Chỉ người nhận mới có thể từ chối lời mời kết bạn này.', 'NOT_RECEIVER');
      await c.query("UPDATE friend_requests SET status = 'declined', updated_at = $2 WHERE id = $1", [requestId, now]);
      const actorName = await this.displayName(c, actorId);
      const senderName = await this.displayName(c, req.sender_id);
      await this.insertNotification(c, {
        dedupeKey: `friend-notice:declined:${requestId}`, recipientId: req.sender_id, actorId, actorName, type: 'friend_notice',
        title: 'Kết bạn', body: `Lời mời kết bạn gửi tới ${actorName} hiện đã khép lại. Bạn có thể thoải mái khám phá các sinh viên HUST khác.`,
        tone: 'neutral', targetKind: 'friend_requests', targetId: requestId,
      }, now);
      return { message: `Đã từ chối lời mời kết bạn của ${senderName}.` };
    });
  }

  async cancelFriendRequest(actorId: string, requestId: string, now = Date.now()): Promise<{ message: string }> {
    return this.tx(async (c) => {
      const req = await this.lockRequest(c, requestId, actorId);
      if (req.status !== 'pending') throw new SocialError(409, 'Lời mời này đã được xử lý hoặc đã hủy trước đó.', 'NOT_PENDING');
      if (req.sender_id !== actorId) throw new SocialError(403, 'Chỉ người gửi mới có thể hủy lời mời kết bạn này.', 'NOT_SENDER');
      await c.query("UPDATE friend_requests SET status = 'cancelled', updated_at = $2 WHERE id = $1", [requestId, now]);
      const receiverName = await this.displayName(c, req.receiver_id);
      return { message: `Đã hủy lời mời kết bạn đã gửi tới ${receiverName}.` };
    });
  }

  async unfriend(actorId: string, otherId: string): Promise<{ message: string }> {
    if (!otherId || otherId === actorId) throw new SocialError(400, 'Không thể hủy kết bạn với chính mình.');
    return this.tx(async (c) => {
      await this.lockUsers(c, actorId, otherId);
      const res = await c.query('DELETE FROM friendships WHERE pair_key = $1', [pairKeyOf(actorId, otherId)]);
      if (res.rowCount === 0) throw new SocialError(404, 'Hai bạn hiện chưa là bạn bè.', 'NOT_FRIENDS');
      const name = await this.displayName(c, otherId);
      return { message: `Đã hủy kết bạn với ${name}.` };
    });
  }

  // ---------- Chặn ----------

  async block(actorId: string, targetId: string, now = Date.now()): Promise<{ message: string }> {
    if (!targetId || targetId === actorId) throw new SocialError(400, 'Bạn không thể chặn chính mình.');
    return this.tx(async (c) => {
      const exists = await c.query<{ full_name: string }>('SELECT full_name FROM users WHERE id = $1', [targetId]);
      if (exists.rows.length === 0) throw new SocialError(404, 'Hồ sơ này hiện không còn khả dụng.', 'NOT_FOUND');
      await this.lockUsers(c, actorId, targetId);
      await c.query('INSERT INTO user_blocks (blocker_id, blocked_id, created_at) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [actorId, targetId, now]);
      await c.query('DELETE FROM friendships WHERE pair_key = $1', [pairKeyOf(actorId, targetId)]);
      await c.query("UPDATE friend_requests SET status = 'cancelled', updated_at = $2 WHERE pair_key = $1 AND status = 'pending'", [pairKeyOf(actorId, targetId), now]);
      return { message: `Đã ẩn hồ sơ và chặn ${exists.rows[0].full_name || 'người dùng này'}.` };
    });
  }

  async unblock(actorId: string, targetId: string): Promise<{ message: string }> {
    if (!targetId || targetId === actorId) throw new SocialError(400, 'Yêu cầu không hợp lệ.');
    // Chỉ xóa khối do chính actor tạo. Không tự khôi phục bạn bè hay lời mời đã hủy.
    await this.pool.query('DELETE FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2', [actorId, targetId]);
    return { message: 'Đã bỏ chặn. Trạng thái giữa hai bạn đã trở về chưa kết bạn.' };
  }

  // ---------- Thông báo ----------

  async markNotificationRead(userId: string, notificationId: string): Promise<void> {
    await this.pool.query('UPDATE notifications SET is_read = TRUE WHERE id = $1 AND recipient_id = $2', [notificationId, userId]);
  }

  async markAllNotificationsRead(userId: string, scope: 'bell' | 'friend_notices' | 'all' = 'all'): Promise<void> {
    const cond = scope === 'bell' ? "AND type <> 'friend_notice'" : scope === 'friend_notices' ? "AND type = 'friend_notice'" : '';
    await this.pool.query(`UPDATE notifications SET is_read = TRUE WHERE recipient_id = $1 AND is_read = FALSE ${cond}`, [userId]);
  }

  // ---------- Ảnh chụp trạng thái xã hội ----------

  async snapshot(viewerId: string, extraPresenceIds: string[] = [], now = Date.now()): Promise<SocialSnapshot> {
    const [reqRes, friendRes, blockRes, notifRes, unreadRes] = await Promise.all([
      this.pool.query<{ id: string; sender_id: string; receiver_id: string; status: string; created_at: string; updated_at: string }>(
        `SELECT r.id, r.sender_id, r.receiver_id, r.status, r.created_at, r.updated_at FROM friend_requests r
         WHERE (r.sender_id = $1 OR r.receiver_id = $1)
           AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE b.blocker_id = (CASE WHEN r.sender_id = $1 THEN r.receiver_id ELSE r.sender_id END) AND b.blocked_id = $1)
         ORDER BY r.updated_at DESC LIMIT ${MAX_REQUESTS_IN_SNAPSHOT}`,
        [viewerId]
      ),
      this.pool.query<{ user_a: string; user_b: string }>(
        `SELECT f.user_a, f.user_b FROM friendships f WHERE (f.user_a = $1 OR f.user_b = $1)
           AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE b.blocker_id = (CASE WHEN f.user_a = $1 THEN f.user_b ELSE f.user_a END) AND b.blocked_id = $1)
         ORDER BY f.created_at DESC`,
        [viewerId]
      ),
      this.pool.query<{ blocked_id: string; created_at: string }>('SELECT blocked_id, created_at FROM user_blocks WHERE blocker_id = $1 ORDER BY created_at DESC', [viewerId]),
      this.pool.query<{
        id: string; dedupe_key: string; actor_id: string | null; actor_name: string | null; type: string; title: string; body: string;
        tone: string; target_kind: string; target_id: string | null; partner_id: string | null; is_read: boolean; created_at: string;
      }>(
        `SELECT n.* FROM notifications n WHERE n.recipient_id = $1
           AND (n.actor_id IS NULL OR NOT EXISTS (
             SELECT 1 FROM user_blocks b WHERE (b.blocker_id = $1 AND b.blocked_id = n.actor_id) OR (b.blocker_id = n.actor_id AND b.blocked_id = $1)))
         ORDER BY n.created_at DESC LIMIT ${MAX_NOTIFICATIONS_IN_SNAPSHOT}`,
        [viewerId]
      ),
      this.pool.query<{ n: string }>(
        `SELECT COUNT(*) AS n FROM notifications n WHERE n.recipient_id = $1 AND n.is_read = FALSE AND n.type <> 'friend_notice'
           AND (n.actor_id IS NULL OR NOT EXISTS (
             SELECT 1 FROM user_blocks b WHERE (b.blocker_id = $1 AND b.blocked_id = n.actor_id) OR (b.blocker_id = n.actor_id AND b.blocked_id = $1)))`,
        [viewerId]
      ),
    ]);

    const requests: FriendRequestDto[] = reqRes.rows.map((r) => ({
      id: r.id, senderId: r.sender_id, receiverId: r.receiver_id, status: r.status as FriendRequestDto['status'],
      createdAt: Number(r.created_at), updatedAt: Number(r.updated_at),
    }));
    const friendPairs = friendRes.rows.map((r) => pairKeyOf(r.user_a, r.user_b));
    const blocks = blockRes.rows.map((r) => ({ blockerId: viewerId, blockedId: r.blocked_id, createdAt: Number(r.created_at) }));
    const allNotifications = notifRes.rows.map((n) => ({
      dto: {
        id: n.id, dedupeKey: n.dedupe_key, recipientId: viewerId,
        ...(n.actor_id ? { actorId: n.actor_id } : {}), ...(n.actor_name ? { actorName: n.actor_name } : {}),
        type: n.type, title: n.title, body: n.body, tone: n.tone as NotificationDto['tone'], createdAt: Number(n.created_at), read: n.is_read,
        target: {
          kind: n.target_kind, ...(n.target_id ? { targetId: n.target_id } : {}), ...(n.partner_id ? { partnerId: n.partner_id } : {}),
        },
      } satisfies NotificationDto,
    }));
    const notifications = allNotifications.filter((n) => n.dto.type !== 'friend_notice').map((n) => n.dto);
    const friendNotices: FriendNoticeDto[] = allNotifications
      .filter((n) => n.dto.type === 'friend_notice')
      .map(({ dto }) => ({ id: dto.id, recipientId: viewerId, tone: dto.tone === 'success' ? 'success' : 'neutral', text: dto.body, createdAt: dto.createdAt, read: dto.read }));

    const counterpartIds = new Set<string>();
    for (const r of requests) counterpartIds.add(r.senderId === viewerId ? r.receiverId : r.senderId);
    for (const p of friendPairs) for (const id of p.split('::')) if (id !== viewerId) counterpartIds.add(id);
    for (const b of blocks) counterpartIds.add(b.blockedId);
    for (const n of notifications) if (n.actorId) counterpartIds.add(n.actorId);

    const presence = await this.visiblePresence(viewerId, [viewerId, ...counterpartIds, ...extraPresenceIds], now);
    return {
      serverTime: now,
      requests,
      friendPairs,
      blocks,
      notifications,
      friendNotices,
      unreadCount: Number(unreadRes.rows[0].n),
      presence,
      profileIds: [...counterpartIds],
    };
  }
}
