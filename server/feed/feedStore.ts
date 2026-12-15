/**
 * B3.2 – Kho Bảng tin của người dùng thật (PostgreSQL): bài viết, bình luận, "Quan tâm", thông báo Bảng tin
 * và "Ẩn gợi ý". Chủ sở hữu (viewerId / authorId) luôn do route lấy từ phiên – KHÔNG nhận từ client.
 *
 * Quy tắc nội dung lấy nguyên từ src/utils/feedLogic.ts (độ dài, chống đăng trùng trong 60 giây).
 * Quyền riêng tư:
 *   - Chỉ tác giả được sửa / xóa bài và xóa bình luận của mình.
 *   - Bài và bình luận của người bị chặn (hai chiều) không bao giờ xuất hiện; bình luận / quan tâm bài của
 *     người đã chặn mình bị từ chối bằng 404 chung (không lộ việc bị chặn).
 *   - Tên / ảnh tác giả luôn lấy từ hồ sơ hiện tại. Chỉ trả về id của CHÍNH người xem trong danh sách quan tâm.
 */
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import {
  FEED_DUPLICATE_WINDOW_MS,
  FEED_POST_MAX_LENGTH,
  normalizeFeedText,
  validateFeedCommentDraft,
  validateFeedPostDraft,
} from '../../src/utils/feedLogic.ts';
import { publicAvatarUrl } from '../lib/avatarUrl.ts';
import { SocialError } from '../social/socialStore.ts';

export const FEED_LIST_LIMIT = 100;
const FEED_TAG_MAX_LENGTH = 40;
const HIDDEN_SUGGESTIONS_MAX = 2000;

export interface FeedCommentDto {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatar: string;
  text: string;
  createdAt: number;
  timeAgo: string;
}

export interface FeedPostDto {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatar: string;
  authorMeta: string;
  content: string;
  tag: string;
  createdAt: number;
  updatedAt?: number;
  isEdited: boolean;
  timeAgo: string;
  /** Số người QUAN TÂM KHÁC (không tính người xem, không tính người bị chặn). */
  baseInterestCount: number;
  /** Chỉ chứa id của người xem khi họ đã quan tâm (không lộ danh sách người quan tâm). */
  interestedByUserIds: string[];
  interestCount: number;
  interestedByMe: boolean;
  comments: FeedCommentDto[];
}

export interface FeedSnapshot {
  serverTime: number;
  posts: FeedPostDto[];
  hiddenSuggestionIds: string[];
}

interface PostRow {
  id: string;
  author_id: string;
  content: string;
  tag: string;
  created_at: string;
  updated_at: string | null;
  is_edited: boolean;
  full_name: string;
  avatar: string;
  cohort: string;
  others: string;
  mine: boolean;
}

const POST_NOT_FOUND = () => new SocialError(404, 'Bài viết này đã bị xóa hoặc không còn tồn tại.', 'NOT_FOUND');

/** Không có khối chặn hai chiều giữa tác giả (alias) và người xem ($1). */
const notBlocked = (alias: string) => `NOT EXISTS (
  SELECT 1 FROM user_blocks b
  WHERE (b.blocker_id = $1 AND b.blocked_id = ${alias}) OR (b.blocker_id = ${alias} AND b.blocked_id = $1))`;

export class FeedStore {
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

  private async insertNotification(
    c: pg.PoolClient,
    n: { dedupeKey: string; recipientId: string; actorId: string; actorName: string; type: string; title: string; body: string; postId: string },
    now: number
  ): Promise<void> {
    await c.query(
      `INSERT INTO notifications (id, recipient_id, dedupe_key, actor_id, actor_name, type, title, body, tone, target_kind, target_id, partner_id, is_read, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'info','feed_post',$9,$4,FALSE,$10)
       ON CONFLICT (recipient_id, dedupe_key) DO NOTHING`,
      [`ntf-${randomUUID()}`, n.recipientId, n.dedupeKey, n.actorId, n.actorName, n.type, n.title, n.body, n.postId, now]
    );
  }

  private async displayName(c: pg.PoolClient, userId: string): Promise<string> {
    const res = await c.query<{ full_name: string }>('SELECT full_name FROM users WHERE id = $1', [userId]);
    return res.rows[0]?.full_name || 'Sinh viên HUST';
  }

  /** Bài viết viewer được phép thấy (chưa bị chặn); khóa dòng khi cần ghi. */
  private async visiblePost(db: pg.Pool | pg.PoolClient, viewerId: string, postId: string): Promise<{ id: string; author_id: string; content: string } | null> {
    const res = await db.query<{ id: string; author_id: string; content: string }>(
      `SELECT p.id, p.author_id, p.content FROM feed_posts p
       WHERE p.id = $2 AND (p.author_id = $1 OR ${notBlocked('p.author_id')})`,
      [viewerId, postId]
    );
    return res.rows[0] ?? null;
  }

  // ---------- Đọc ----------

  async snapshot(viewerId: string, now = Date.now()): Promise<FeedSnapshot> {
    const [postRes, hiddenRes] = await Promise.all([
      this.pool.query<PostRow>(
        `SELECT p.id, p.author_id, p.content, p.tag, p.created_at, p.updated_at, p.is_edited,
                u.full_name, u.avatar, u.cohort,
                (SELECT COUNT(*) FROM feed_interests i WHERE i.post_id = p.id AND i.user_id <> $1 AND ${notBlocked('i.user_id')}) AS others,
                EXISTS (SELECT 1 FROM feed_interests i WHERE i.post_id = p.id AND i.user_id = $1) AS mine
           FROM feed_posts p JOIN users u ON u.id = p.author_id
          WHERE p.author_id = $1 OR ${notBlocked('p.author_id')}
          ORDER BY p.created_at DESC, p.id LIMIT ${FEED_LIST_LIMIT}`,
        [viewerId]
      ),
      this.pool.query<{ hidden_user_id: string }>(
        'SELECT hidden_user_id FROM hidden_suggestions WHERE user_id = $1 ORDER BY created_at',
        [viewerId]
      ),
    ]);

    const postIds = postRes.rows.map((r) => r.id);
    const commentsByPost = new Map<string, FeedCommentDto[]>();
    if (postIds.length > 0) {
      const commentRes = await this.pool.query<{
        id: string; post_id: string; author_id: string; text: string; created_at: string; full_name: string; avatar: string;
      }>(
        `SELECT c.id, c.post_id, c.author_id, c.text, c.created_at, u.full_name, u.avatar
           FROM feed_comments c JOIN users u ON u.id = c.author_id
          WHERE c.post_id = ANY($2::text[]) AND (c.author_id = $1 OR ${notBlocked('c.author_id')})
          ORDER BY c.created_at, c.id`,
        [viewerId, postIds]
      );
      for (const c of commentRes.rows) {
        const list = commentsByPost.get(c.post_id) ?? [];
        list.push({
          id: c.id,
          authorId: c.author_id,
          authorName: c.full_name || 'Sinh viên HUST',
          authorAvatar: publicAvatarUrl(c.author_id, c.avatar),
          text: c.text,
          createdAt: Number(c.created_at),
          timeAgo: 'Vừa xong',
        });
        commentsByPost.set(c.post_id, list);
      }
    }

    const posts: FeedPostDto[] = postRes.rows.map((r) => {
      const others = Number(r.others);
      return {
        id: r.id,
        authorId: r.author_id,
        authorName: r.full_name || 'Sinh viên HUST',
        authorAvatar: publicAvatarUrl(r.author_id, r.avatar),
        authorMeta: `${r.cohort} · HUST`,
        content: r.content,
        tag: r.tag,
        createdAt: Number(r.created_at),
        ...(r.updated_at !== null ? { updatedAt: Number(r.updated_at) } : {}),
        isEdited: r.is_edited,
        timeAgo: 'Vừa xong',
        baseInterestCount: others,
        interestedByUserIds: r.mine ? [viewerId] : [],
        interestCount: others + (r.mine ? 1 : 0),
        interestedByMe: r.mine,
        comments: commentsByPost.get(r.id) ?? [],
      };
    });
    return { serverTime: now, posts, hiddenSuggestionIds: hiddenRes.rows.map((r) => r.hidden_user_id) };
  }

  /** Một bài viết theo id (đã áp dụng quyền xem) – dùng để trả về sau khi ghi. */
  async getPost(viewerId: string, postId: string): Promise<FeedPostDto | null> {
    const snap = await this.snapshot(viewerId);
    return snap.posts.find((p) => p.id === postId) ?? null;
  }

  // ---------- Bài viết ----------

  async createPost(authorId: string, rawContent: unknown, rawTag: unknown, now = Date.now()): Promise<string> {
    const content = typeof rawContent === 'string' ? rawContent.trim() : '';
    const tag = typeof rawTag === 'string' ? rawTag.trim() : '';
    const validation = validateFeedPostDraft(content, tag);
    if (!validation.valid) throw new SocialError(400, validation.error ?? 'Nội dung bài viết không hợp lệ.', 'VALIDATION');
    if (content.length > FEED_POST_MAX_LENGTH || tag.length > FEED_TAG_MAX_LENGTH) {
      throw new SocialError(400, `Nội dung vượt quá giới hạn tối đa ${FEED_POST_MAX_LENGTH} ký tự.`, 'VALIDATION');
    }
    return this.tx(async (c) => {
      // Khóa theo tác giả để hai yêu cầu đồng thời giống hệt nhau không cùng vượt qua kiểm tra trùng.
      await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [authorId]);
      const recent = await c.query<{ content: string; tag: string }>(
        'SELECT content, tag FROM feed_posts WHERE author_id = $1 AND created_at > $2',
        [authorId, now - FEED_DUPLICATE_WINDOW_MS]
      );
      const wantedText = normalizeFeedText(content).toLowerCase();
      const wantedTag = tag.toLowerCase();
      if (recent.rows.some((r) => normalizeFeedText(r.content).toLowerCase() === wantedText && r.tag.trim().toLowerCase() === wantedTag)) {
        throw new SocialError(
          409,
          'Bạn vừa đăng bài viết có nội dung giống hệt rồi. Hãy chỉnh sửa nội dung khác hoặc đợi một lát.',
          'DUPLICATE_POST'
        );
      }
      const id = `post-${randomUUID()}`;
      await c.query('INSERT INTO feed_posts (id, author_id, content, tag, created_at) VALUES ($1,$2,$3,$4,$5)', [id, authorId, content, tag, now]);
      return id;
    });
  }

  async editPost(actorId: string, postId: string, rawContent: unknown, rawTag: unknown, now = Date.now()): Promise<void> {
    const content = typeof rawContent === 'string' ? rawContent.trim() : '';
    const tag = typeof rawTag === 'string' ? rawTag.trim() : '';
    const found = await this.pool.query<{ author_id: string }>('SELECT author_id FROM feed_posts WHERE id = $1', [postId]);
    if (found.rows.length === 0) throw new SocialError(404, 'Bài viết không tồn tại hoặc đã bị xóa.', 'NOT_FOUND');
    if (found.rows[0].author_id !== actorId) throw new SocialError(403, 'Bạn chỉ có thể chỉnh sửa bài viết do chính mình đăng.', 'FORBIDDEN');
    const validation = validateFeedPostDraft(content, tag);
    if (!validation.valid) throw new SocialError(400, validation.error ?? 'Nội dung bài viết không hợp lệ.', 'VALIDATION');
    if (content.length > FEED_POST_MAX_LENGTH || tag.length > FEED_TAG_MAX_LENGTH) {
      throw new SocialError(400, `Nội dung vượt quá giới hạn tối đa ${FEED_POST_MAX_LENGTH} ký tự.`, 'VALIDATION');
    }
    await this.pool.query(
      'UPDATE feed_posts SET content = $3, tag = $4, updated_at = $5, is_edited = TRUE WHERE id = $1 AND author_id = $2',
      [postId, actorId, content, tag, now]
    );
  }

  async deletePost(actorId: string, postId: string): Promise<void> {
    await this.tx(async (c) => {
      const found = await c.query<{ author_id: string }>('SELECT author_id FROM feed_posts WHERE id = $1 FOR UPDATE', [postId]);
      if (found.rows.length === 0) throw new SocialError(404, 'Bài viết đã bị xóa trước đó.', 'NOT_FOUND');
      if (found.rows[0].author_id !== actorId) throw new SocialError(403, 'Bạn không thể xóa bài viết của người khác.', 'FORBIDDEN');
      await c.query('DELETE FROM feed_posts WHERE id = $1', [postId]);
      // Thông báo trỏ tới bài đã xóa không còn ý nghĩa: xóa luôn để huy hiệu không báo sai.
      await c.query("DELETE FROM notifications WHERE target_kind = 'feed_post' AND target_id = $1", [postId]);
    });
  }

  // ---------- Quan tâm ----------

  /** Bật / tắt "Quan tâm". Trả về trạng thái mới. */
  async toggleInterest(actorId: string, postId: string, now = Date.now()): Promise<{ isNowInterested: boolean }> {
    return this.tx(async (c) => {
      const post = await this.visiblePost(c, actorId, postId);
      if (!post) throw POST_NOT_FOUND();
      await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [actorId]);
      const removed = await c.query('DELETE FROM feed_interests WHERE post_id = $1 AND user_id = $2', [postId, actorId]);
      if ((removed.rowCount ?? 0) > 0) return { isNowInterested: false };
      await c.query('INSERT INTO feed_interests (post_id, user_id, created_at) VALUES ($1,$2,$3)', [postId, actorId, now]);
      if (post.author_id !== actorId) {
        const name = await this.displayName(c, actorId);
        await this.insertNotification(
          c,
          {
            dedupeKey: `feed-interest:${postId}:${actorId}`,
            recipientId: post.author_id,
            actorId,
            actorName: name,
            type: 'feed_interest',
            title: `${name} quan tâm bài viết của bạn`,
            body: `"${post.content.slice(0, 75)}"`,
            postId,
          },
          now
        );
      }
      return { isNowInterested: true };
    });
  }

  // ---------- Bình luận ----------

  async addComment(actorId: string, postId: string, rawText: unknown, now = Date.now()): Promise<string> {
    const text = typeof rawText === 'string' ? rawText.trim() : '';
    const validation = validateFeedCommentDraft(text);
    if (!validation.valid) throw new SocialError(400, validation.error ?? 'Bình luận không hợp lệ.', 'VALIDATION');
    return this.tx(async (c) => {
      const post = await this.visiblePost(c, actorId, postId);
      if (!post) throw POST_NOT_FOUND();
      const id = `c-${randomUUID()}`;
      await c.query('INSERT INTO feed_comments (id, post_id, author_id, text, created_at) VALUES ($1,$2,$3,$4,$5)', [id, postId, actorId, text, now]);
      if (post.author_id !== actorId) {
        const name = await this.displayName(c, actorId);
        await this.insertNotification(
          c,
          {
            dedupeKey: `feed-comment:${id}`,
            recipientId: post.author_id,
            actorId,
            actorName: name,
            type: 'feed_comment',
            title: `${name} đã bình luận bài viết của bạn`,
            body: `"${text.slice(0, 85)}"`,
            postId,
          },
          now
        );
      }
      return id;
    });
  }

  async deleteComment(actorId: string, postId: string, commentId: string): Promise<void> {
    await this.tx(async (c) => {
      const found = await c.query<{ author_id: string }>(
        'SELECT author_id FROM feed_comments WHERE id = $1 AND post_id = $2 FOR UPDATE',
        [commentId, postId]
      );
      if (found.rows.length === 0) throw new SocialError(404, 'Bình luận đã bị xóa trước đó.', 'NOT_FOUND');
      if (found.rows[0].author_id !== actorId) throw new SocialError(403, 'Bạn chỉ có thể xóa bình luận của chính mình.', 'FORBIDDEN');
      await c.query('DELETE FROM feed_comments WHERE id = $1', [commentId]);
      await c.query("DELETE FROM notifications WHERE type = 'feed_comment' AND dedupe_key = $1", [`feed-comment:${commentId}`]);
    });
  }

  // ---------- Ẩn gợi ý ----------

  async hideSuggestion(userId: string, hiddenId: string, now = Date.now()): Promise<void> {
    if (!hiddenId) throw new SocialError(400, 'Không xác định được gợi ý cần ẩn.');
    if (hiddenId === userId) throw new SocialError(400, 'Bạn không thể ẩn chính mình khỏi gợi ý.');
    const exists = await this.pool.query('SELECT 1 FROM users WHERE id = $1', [hiddenId]);
    if (exists.rows.length === 0) throw new SocialError(404, 'Hồ sơ này hiện không còn khả dụng.', 'NOT_FOUND');
    const count = await this.pool.query<{ n: string }>('SELECT COUNT(*) AS n FROM hidden_suggestions WHERE user_id = $1', [userId]);
    if (Number(count.rows[0].n) >= HIDDEN_SUGGESTIONS_MAX) {
      throw new SocialError(400, 'Danh sách gợi ý đã ẩn quá lớn.', 'LIMIT');
    }
    await this.pool.query(
      'INSERT INTO hidden_suggestions (user_id, hidden_user_id, created_at) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING',
      [userId, hiddenId, now]
    );
  }
}
