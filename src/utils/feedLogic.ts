import { ALL_INTEREST_TAGS, ASSETS, INITIAL_FEED_POSTS } from '../data/mockData.ts';
import type { FeedComment, FeedPost } from '../types/union.ts';
import { formatRequestTimestamp } from './friendshipLogic.ts';

export const FEED_POST_MIN_LENGTH = 8;
export const FEED_POST_MAX_LENGTH = 500;
export const FEED_COMMENT_MIN_LENGTH = 1;
export const FEED_COMMENT_MAX_LENGTH = 280;
export const FEED_DUPLICATE_WINDOW_MS = 60_000;

export const FEED_CONNECTION_TOPICS: string[] = [
  'Học nhóm',
  'Tìm bạn cùng môn',
  'Thể thao',
  ...ALL_INTEREST_TAGS,
];

export const FEED_FILTER_TAGS: string[] = [
  'Tất cả',
  'Học nhóm',
  'Tìm bạn cùng môn',
  'Xem phim',
  'Cầu lông',
  'Học tiếng Nhật',
  'Nhiếp ảnh',
  'Âm nhạc',
  'Lập trình',
  'Thể thao',
];

export interface FeedPostStarterTemplate {
  id: string;
  label: string;
  tag: string;
  content: string;
}

export const FEED_STARTER_TEMPLATES: FeedPostStarterTemplate[] = [
  {
    id: 'study-group',
    label: 'Tìm bạn học nhóm TQB',
    tag: 'Học nhóm',
    content:
      'Chiều thứ Năm mình định ngồi ôn bài và làm lab ở tầng 3 thư viện Tạ Quang Bửu. Có bạn HUST nào muốn học nhóm chung cho có động lực không?',
  },
  {
    id: 'same-course',
    label: 'Tìm bạn cùng môn HUST',
    tag: 'Tìm bạn cùng môn',
    content:
      'Kỳ này mình đang học ITSS2 (IT4549) và Cấu trúc dữ liệu & Giải thuật. Rất vui được làm quen thêm các bạn cùng lớp hoặc cùng khóa để trao đổi bài tập!',
  },
  {
    id: 'sports',
    label: 'Rủ chơi thể thao',
    tag: 'Cầu lông',
    content:
      'Cuối tuần mình định đánh cầu lông giao lưu gần sân khu Bách khoa, trình độ cơ bản vui là chính. Bạn nào rảnh tham gia cùng nhé!',
  },
  {
    id: 'club-hobby',
    label: 'Hoạt động & sở thích',
    tag: 'Xem phim',
    content:
      'Tối thứ Bảy có bạn Bách khoa nào thích đi xem phim hoặc ngồi cà phê trò chuyện quanh khu Tạ Quang Bửu – Bạch Mai không?',
  },
];

export interface FeedValidationResult {
  valid: boolean;
  error?: string;
}

export function normalizeFeedText(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

export function validateFeedPostDraft(
  content: string,
  tag: string
): FeedValidationResult {
  const cleaned = normalizeFeedText(content);
  if (!cleaned) {
    return {
      valid: false,
      error: 'Vui lòng nhập nội dung bài viết trước khi đăng.',
    };
  }
  if (cleaned.length < FEED_POST_MIN_LENGTH) {
    return {
      valid: false,
      error: `Nội dung quá ngắn (cần ít nhất ${FEED_POST_MIN_LENGTH} ký tự để sinh viên HUST dễ hiểu lời rủ của bạn).`,
    };
  }
  if (cleaned.length > FEED_POST_MAX_LENGTH) {
    return {
      valid: false,
      error: `Nội dung vượt quá giới hạn tối đa ${FEED_POST_MAX_LENGTH} ký tự.`,
    };
  }
  if (!tag || !tag.trim()) {
    return {
      valid: false,
      error: 'Vui lòng chọn một chủ đề hoặc thẻ sở thích.',
    };
  }
  return { valid: true };
}

export function validateFeedCommentDraft(content: string): FeedValidationResult {
  const cleaned = normalizeFeedText(content);
  if (cleaned.length < FEED_COMMENT_MIN_LENGTH) {
    return {
      valid: false,
      error: 'Vui lòng nhập nội dung bình luận.',
    };
  }
  if (cleaned.length > FEED_COMMENT_MAX_LENGTH) {
    return {
      valid: false,
      error: `Bình luận không được vượt quá ${FEED_COMMENT_MAX_LENGTH} ký tự.`,
    };
  }
  return { valid: true };
}

export function isDuplicatePostSubmission(
  posts: FeedPost[],
  authorId: string,
  content: string,
  tag: string,
  now = Date.now()
): boolean {
  const normalizedContent = normalizeFeedText(content).toLowerCase();
  const normalizedTag = tag.trim().toLowerCase();
  return posts.some((post) => {
    if (post.authorId !== authorId) return false;
    const sameText =
      normalizeFeedText(post.content).toLowerCase() === normalizedContent;
    const sameTag = post.tag.trim().toLowerCase() === normalizedTag;
    if (!sameText || !sameTag) return false;
    if (typeof post.createdAt !== 'number') return true;
    return now - post.createdAt <= FEED_DUPLICATE_WINDOW_MS;
  });
}

function hydrateSeedPost(
  raw: FeedPost,
  index: number,
  now: number,
  override?: Partial<FeedPost>
): FeedPost {
  const createdAt = raw.createdAt ?? now - (index + 1) * 25 * 60 * 1000;
  const interestedByUserIds = Array.isArray(raw.interestedByUserIds)
    ? [...raw.interestedByUserIds]
    : raw.interestedByMe
      ? ['me']
      : [];
  const baseInterestCount =
    typeof raw.baseInterestCount === 'number'
      ? raw.baseInterestCount
      : Math.max(0, raw.interestCount - interestedByUserIds.length);

  const comments: FeedComment[] = raw.comments.map((comment, cIdx) => ({
    ...comment,
    authorId:
      comment.authorId ||
      (comment.authorName.includes('Thảo Linh')
        ? 'thao-linh'
        : comment.authorName.includes('Đức Minh')
          ? 'duc-minh'
          : comment.authorName.includes('Quang Huy')
            ? 'quang-huy'
            : 'me'),
    createdAt: comment.createdAt ?? createdAt + (cIdx + 1) * 5 * 60 * 1000,
  }));

  const merged: FeedPost = {
    ...raw,
    ...override,
    createdAt,
    baseInterestCount,
    interestedByUserIds,
    interestCount: baseInterestCount + interestedByUserIds.length,
    comments,
  };
  return merged;
}

export function createInitialStandardFeedPosts(_now = Date.now()): FeedPost[] {
  // Real accounts start with a clean empty feed (no fake student posts or fake reactions).
  // Sample HUST community posts live exclusively inside Demo A ↔ B mode.
  return [];
}

export function createInitialDemoFeedPosts(now = Date.now()): FeedPost[] {
  return INITIAL_FEED_POSTS.map((post, idx) => {
    if (post.authorId === 'quang-huy') {
      return hydrateSeedPost(post, idx, now, {
        authorId: 'demo-b',
        authorName: 'Quang Huy (Demo B)',
        authorAvatar: ASSETS.quangHuy,
        authorMeta: 'K68 · SoICT · HUST (Demo)',
        interestedByMe: false,
        interestedByUserIds: [],
        baseInterestCount: post.interestCount,
      });
    }
    return hydrateSeedPost(post, idx, now, {
      interestedByMe: false,
      interestedByUserIds: [],
      baseInterestCount: post.interestCount,
    });
  });
}

export interface CreateFeedPostInput {
  authorId: string;
  authorName: string;
  authorAvatar: string;
  authorMeta: string;
  content: string;
  tag: string;
}

export function createFeedPost(
  posts: FeedPost[],
  input: CreateFeedPostInput,
  now = Date.now()
): { ok: boolean; post?: FeedPost; posts: FeedPost[]; error?: string } {
  const validation = validateFeedPostDraft(input.content, input.tag);
  if (!validation.valid) {
    return { ok: false, posts, error: validation.error };
  }
  const trimmedContent = input.content.trim();
  const trimmedTag = input.tag.trim();
  if (isDuplicatePostSubmission(posts, input.authorId, trimmedContent, trimmedTag, now)) {
    return {
      ok: false,
      posts,
      error: 'Bạn vừa đăng bài viết có nội dung giống hệt rồi. Hãy chỉnh sửa nội dung khác hoặc đợi một lát.',
    };
  }

  const newPost: FeedPost = {
    id: `post-${now}-${Math.random().toString(36).slice(2, 6)}`,
    authorId: input.authorId,
    authorName: input.authorName,
    authorAvatar: input.authorAvatar,
    authorMeta: input.authorMeta,
    content: trimmedContent,
    tag: trimmedTag,
    createdAt: now,
    timeAgo: 'Vừa xong',
    baseInterestCount: 0,
    interestedByUserIds: [],
    interestCount: 0,
    interestedByMe: false,
    comments: [],
  };

  return {
    ok: true,
    post: newPost,
    posts: [newPost, ...posts],
  };
}

export function editFeedPost(
  posts: FeedPost[],
  postId: string,
  actorId: string,
  updates: { content: string; tag: string },
  now = Date.now()
): { ok: boolean; post?: FeedPost; posts: FeedPost[]; error?: string } {
  const target = posts.find((p) => p.id === postId);
  if (!target) {
    return { ok: false, posts, error: 'Bài viết không tồn tại hoặc đã bị xóa.' };
  }
  if (target.authorId !== actorId) {
    return {
      ok: false,
      posts,
      error: 'Bạn chỉ có thể chỉnh sửa bài viết do chính mình đăng.',
    };
  }
  const validation = validateFeedPostDraft(updates.content, updates.tag);
  if (!validation.valid) {
    return { ok: false, posts, error: validation.error };
  }

  const updatedPost: FeedPost = {
    ...target,
    content: updates.content.trim(),
    tag: updates.tag.trim(),
    updatedAt: now,
    isEdited: true,
  };

  return {
    ok: true,
    post: updatedPost,
    posts: posts.map((p) => (p.id === postId ? updatedPost : p)),
  };
}

export function deleteFeedPost(
  posts: FeedPost[],
  postId: string,
  actorId: string
): { ok: boolean; deletedPost?: FeedPost; posts: FeedPost[]; error?: string } {
  const target = posts.find((p) => p.id === postId);
  if (!target) {
    return { ok: false, posts, error: 'Bài viết đã bị xóa trước đó.' };
  }
  if (target.authorId !== actorId) {
    return {
      ok: false,
      posts,
      error: 'Bạn không thể xóa bài viết của người khác.',
    };
  }
  return {
    ok: true,
    deletedPost: target,
    posts: posts.filter((p) => p.id !== postId),
  };
}

export function togglePostInterestForUser(
  posts: FeedPost[],
  postId: string,
  actorId: string
): {
  ok: boolean;
  isNowInterested: boolean;
  post?: FeedPost;
  posts: FeedPost[];
} {
  const target = posts.find((p) => p.id === postId);
  if (!target) {
    return { ok: false, isNowInterested: false, posts };
  }
  const currentIds = Array.isArray(target.interestedByUserIds)
    ? target.interestedByUserIds
    : target.interestedByMe
      ? [actorId]
      : [];
  const baseCount =
    typeof target.baseInterestCount === 'number'
      ? target.baseInterestCount
      : Math.max(0, target.interestCount - currentIds.length);
  const alreadyInterested = currentIds.includes(actorId);
  const nextIds = alreadyInterested
    ? currentIds.filter((id) => id !== actorId)
    : [...currentIds, actorId];
  const updatedPost: FeedPost = {
    ...target,
    baseInterestCount: baseCount,
    interestedByUserIds: nextIds,
    interestCount: baseCount + nextIds.length,
    interestedByMe: !alreadyInterested,
  };
  return {
    ok: true,
    isNowInterested: !alreadyInterested,
    post: updatedPost,
    posts: posts.map((p) => (p.id === postId ? updatedPost : p)),
  };
}

export interface AddFeedCommentInput {
  authorId: string;
  authorName: string;
  authorAvatar?: string;
  text: string;
}

export function addFeedComment(
  posts: FeedPost[],
  postId: string,
  input: AddFeedCommentInput,
  now = Date.now()
): {
  ok: boolean;
  comment?: FeedComment;
  post?: FeedPost;
  posts: FeedPost[];
  error?: string;
} {
  const target = posts.find((p) => p.id === postId);
  if (!target) {
    return { ok: false, posts, error: 'Bài viết này đã bị xóa hoặc không còn tồn tại.' };
  }
  const validation = validateFeedCommentDraft(input.text);
  if (!validation.valid) {
    return { ok: false, posts, error: validation.error };
  }

  const newComment: FeedComment = {
    id: `c-${now}-${Math.random().toString(36).slice(2, 6)}`,
    authorId: input.authorId,
    authorName: input.authorName,
    authorAvatar: input.authorAvatar,
    text: input.text.trim(),
    createdAt: now,
    timeAgo: 'Vừa xong',
  };

  const updatedPost: FeedPost = {
    ...target,
    comments: [...target.comments, newComment],
  };

  return {
    ok: true,
    comment: newComment,
    post: updatedPost,
    posts: posts.map((p) => (p.id === postId ? updatedPost : p)),
  };
}

export function deleteFeedComment(
  posts: FeedPost[],
  postId: string,
  commentId: string,
  actorId: string
): { ok: boolean; posts: FeedPost[]; error?: string } {
  const target = posts.find((p) => p.id === postId);
  if (!target) {
    return { ok: false, posts, error: 'Bài viết không tồn tại.' };
  }
  const comment = target.comments.find((c) => c.id === commentId);
  if (!comment) {
    return { ok: false, posts, error: 'Bình luận đã bị xóa trước đó.' };
  }
  if (comment.authorId !== actorId) {
    return {
      ok: false,
      posts,
      error: 'Bạn chỉ có thể xóa bình luận của chính mình.',
    };
  }
  const updatedPost: FeedPost = {
    ...target,
    comments: target.comments.filter((c) => c.id !== commentId),
  };
  return {
    ok: true,
    posts: posts.map((p) => (p.id === postId ? updatedPost : p)),
  };
}

export function projectFeedPostsForViewer(
  posts: FeedPost[],
  viewerId: string,
  blockedIds: string[],
  now = Date.now()
): FeedPost[] {
  const blockedSet = new Set(blockedIds);
  return posts
    .filter((post) => !blockedSet.has(post.authorId))
    .map((post) => {
      const interestedIds = Array.isArray(post.interestedByUserIds)
        ? post.interestedByUserIds
        : post.interestedByMe
          ? [viewerId]
          : [];
      const baseCount =
        typeof post.baseInterestCount === 'number'
          ? post.baseInterestCount
          : Math.max(0, post.interestCount - interestedIds.length);

      const visibleComments = post.comments
        .filter((c) => !c.authorId || !blockedSet.has(c.authorId))
        .map((c) => ({
          ...c,
          timeAgo:
            typeof c.createdAt === 'number'
              ? formatRequestTimestamp(c.createdAt, now)
              : c.timeAgo,
        }));

      return {
        ...post,
        baseInterestCount: baseCount,
        interestedByUserIds: interestedIds,
        interestCount: baseCount + interestedIds.length,
        interestedByMe: interestedIds.includes(viewerId),
        timeAgo:
          typeof post.createdAt === 'number'
            ? formatRequestTimestamp(post.createdAt, now)
            : post.timeAgo,
        comments: visibleComments,
      };
    });
}

export function sanitizeDemoFeedPosts(raw: unknown): FeedPost[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const sanitized: FeedPost[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Partial<FeedPost>;
    if (
      typeof p.id !== 'string' ||
      typeof p.authorId !== 'string' ||
      typeof p.authorName !== 'string' ||
      typeof p.content !== 'string' ||
      typeof p.tag !== 'string'
    ) {
      continue;
    }
    const comments: FeedComment[] = Array.isArray(p.comments)
      ? p.comments
          .filter(
            (c): c is FeedComment =>
              Boolean(c) &&
              typeof c.id === 'string' &&
              typeof c.authorName === 'string' &&
              typeof c.text === 'string'
          )
          .map((c) => ({
            id: c.id,
            authorId: typeof c.authorId === 'string' ? c.authorId : undefined,
            authorName: c.authorName.slice(0, 80),
            authorAvatar:
              typeof c.authorAvatar === 'string' &&
              !c.authorAvatar.startsWith('data:')
                ? c.authorAvatar
                : undefined,
            text: c.text.slice(0, FEED_COMMENT_MAX_LENGTH),
            createdAt: typeof c.createdAt === 'number' ? c.createdAt : undefined,
            timeAgo: typeof c.timeAgo === 'string' ? c.timeAgo : 'Vừa xong',
          }))
      : [];

    const interestedByUserIds = Array.isArray(p.interestedByUserIds)
      ? p.interestedByUserIds.filter((id): id is string => typeof id === 'string')
      : [];
    const baseInterestCount =
      typeof p.baseInterestCount === 'number' && p.baseInterestCount >= 0
        ? p.baseInterestCount
        : Math.max(0, (typeof p.interestCount === 'number' ? p.interestCount : 0) - interestedByUserIds.length);

    sanitized.push({
      id: p.id,
      authorId: p.authorId,
      authorName: p.authorName.slice(0, 80),
      authorAvatar:
        typeof p.authorAvatar === 'string' &&
        !p.authorAvatar.startsWith('data:')
          ? p.authorAvatar
          : ASSETS.minhAnh,
      authorMeta: typeof p.authorMeta === 'string' ? p.authorMeta.slice(0, 100) : 'HUST',
      content: p.content.slice(0, FEED_POST_MAX_LENGTH),
      tag: p.tag.slice(0, 40),
      createdAt: typeof p.createdAt === 'number' ? p.createdAt : undefined,
      updatedAt: typeof p.updatedAt === 'number' ? p.updatedAt : undefined,
      isEdited: Boolean(p.isEdited),
      timeAgo: typeof p.timeAgo === 'string' ? p.timeAgo : 'Vừa xong',
      baseInterestCount,
      interestedByUserIds,
      interestCount: baseInterestCount + interestedByUserIds.length,
      interestedByMe: Boolean(p.interestedByMe),
      comments,
    });
  }
  return sanitized;
}
