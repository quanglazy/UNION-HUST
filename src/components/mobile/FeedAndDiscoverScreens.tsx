import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  EyeOff,
  Filter,
  Flag,
  Loader2,
  MessageCircle,
  MessageSquareHeart,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  Shuffle,
  Sparkles,
  ThumbsUp,
  Trash2,
  UserCheck,
  UserPlus,
  WifiOff,
  X,
  ZoomIn,
} from 'lucide-react';
import { HUST_SCHOOLS } from '../../data/mockData';
import {
  DiscoverFilterState,
  FeedPost,
  FriendRequestRecord,
  FriendshipStatus,
  StudentProfile,
  UserPresenceRecord,
} from '../../types/union';
import {
  getAvatarPrefetchUrls,
  getNavigationBounds,
  hasActiveDiscoverFilter,
  orderInterestsWithSharedFirst,
} from '../../utils/discoverLogic';
import {
  FEED_COMMENT_MAX_LENGTH,
  FEED_CONNECTION_TOPICS,
  FEED_FILTER_TAGS,
  FEED_POST_MAX_LENGTH,
  FEED_STARTER_TEMPLATES,
  validateFeedCommentDraft,
  validateFeedPostDraft,
} from '../../utils/feedLogic';
import { getFriendshipStatusMeta } from '../../utils/friendshipLogic';
import {
  getSharedCourses,
  InstantInviteEligibility,
} from '../../utils/presenceInviteLogic';
import { getPublicGalleryPhotosForProfile } from '../../utils/profileGalleryLogic';
import { filterFeedPosts } from '../../utils/unionLogic';
import { LightboxPhotoItem, PhotoLightboxModal } from './PhotoLightboxModal';
import { PresenceBadge } from './PresenceBadge';
import { SafeImage } from './SafeImage';
import { FEATURE_FLAGS } from '../../config/featureFlags';

interface CommunityFeedScreenProps {
  posts: FeedPost[];
  myProfile: StudentProfile;
  activeViewerId: string;
  isDemoMode?: boolean;
  isOffline?: boolean;
  focusedPostId?: string | null;
  demoBarNode?: React.ReactNode;
  onClearFocusedPost?: () => void;
  onTogglePostInterest: (postId: string) => void;
  onAddComment: (postId: string, text: string) => { ok: boolean; error?: string };
  onDeleteComment: (postId: string, commentId: string) => void;
  onCreatePost: (content: string, tag: string) => { ok: boolean; error?: string };
  onEditPost: (
    postId: string,
    content: string,
    tag: string
  ) => { ok: boolean; error?: string };
  onDeletePost: (postId: string) => void;
  onViewAuthorProfile: (authorId: string) => void;
}

export const CommunityFeedScreen: React.FC<CommunityFeedScreenProps> = ({
  posts,
  myProfile,
  activeViewerId,
  isDemoMode = false,
  isOffline = false,
  focusedPostId = null,
  demoBarNode,
  onClearFocusedPost,
  onTogglePostInterest,
  onAddComment,
  onDeleteComment,
  onCreatePost,
  onEditPost,
  onDeletePost,
  onViewAuthorProfile,
}) => {
  const [search, setSearch] = useState('');
  const [selectedTag, setSelectedTag] = useState('Tất cả');
  const [openCommentsFor, setOpenCommentsFor] = useState<string | null>(null);
  const [commentInputs, setCommentInputs] = useState<Record<string, string>>({});
  const [commentErrors, setCommentErrors] = useState<Record<string, string>>({});

  // Create Post modal state
  const [showComposer, setShowComposer] = useState(false);
  const [newContent, setNewContent] = useState('');
  const [newTag, setNewTag] = useState(myProfile.interests[0] || 'Học nhóm');
  const [showPreview, setShowPreview] = useState(false);
  const [composerError, setComposerError] = useState<string | null>(null);

  // Edit Post modal state
  const [editingPost, setEditingPost] = useState<FeedPost | null>(null);
  const [editContent, setEditContent] = useState('');
  const [editTag, setEditTag] = useState('Học nhóm');
  const [editError, setEditError] = useState<string | null>(null);

  // Delete Post confirmation modal state
  const [confirmDeletePost, setConfirmDeletePost] = useState<FeedPost | null>(
    null
  );

  // Focus & expand comments when jumping from a Notification
  useEffect(() => {
    if (!focusedPostId) return;
    const exists = posts.some((p) => p.id === focusedPostId);
    if (exists) {
      setSearch('');
      setSelectedTag('Tất cả');
      setOpenCommentsFor(focusedPostId);
    }
  }, [focusedPostId, posts]);

  // Close open feed modals on Escape
  useEffect(() => {
    if (!showComposer && !editingPost && !confirmDeletePost) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmDeletePost) {
          setConfirmDeletePost(null);
        } else if (editingPost) {
          setEditingPost(null);
          setEditError(null);
        } else if (showComposer) {
          setShowComposer(false);
          setComposerError(null);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showComposer, editingPost, confirmDeletePost]);

  const filteredPosts = filterFeedPosts(posts, search, selectedTag);

  const openComposerModal = () => {
    setComposerError(null);
    setShowPreview(false);
    setNewTag((prev) => prev || myProfile.interests[0] || 'Học nhóm');
    setShowComposer(true);
  };

  const closeComposerModal = () => {
    setShowComposer(false);
    setShowPreview(false);
    setComposerError(null);
  };

  const submitPost = (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateFeedPostDraft(newContent, newTag);
    if (!validation.valid) {
      setComposerError(validation.error || 'Vui lòng kiểm tra lại nội dung bài viết.');
      return;
    }
    const result = onCreatePost(newContent.trim(), newTag);
    if (!result.ok) {
      setComposerError(result.error || 'Không thể đăng bài viết lúc này.');
      return;
    }
    setNewContent('');
    setShowPreview(false);
    setComposerError(null);
    setShowComposer(false);
  };

  const openEditModal = (post: FeedPost) => {
    if (post.authorId !== activeViewerId) return;
    setEditingPost(post);
    setEditContent(post.content);
    setEditTag(post.tag);
    setEditError(null);
  };

  const submitEditPost = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPost) return;
    const validation = validateFeedPostDraft(editContent, editTag);
    if (!validation.valid) {
      setEditError(validation.error || 'Vui lòng kiểm tra lại nội dung bài viết.');
      return;
    }
    const result = onEditPost(editingPost.id, editContent.trim(), editTag);
    if (!result.ok) {
      setEditError(result.error || 'Không thể cập nhật bài viết.');
      return;
    }
    setEditingPost(null);
    setEditError(null);
  };

  const submitComment = (postId: string, e: React.FormEvent) => {
    e.preventDefault();
    const rawText = commentInputs[postId] || '';
    const validation = validateFeedCommentDraft(rawText);
    if (!validation.valid) {
      setCommentErrors((prev) => ({
        ...prev,
        [postId]: validation.error || 'Vui lòng nhập nội dung bình luận.',
      }));
      return;
    }
    const result = onAddComment(postId, rawText.trim());
    if (!result.ok) {
      setCommentErrors((prev) => ({
        ...prev,
        [postId]: result.error || 'Không thể gửi bình luận lúc này.',
      }));
      return;
    }
    setCommentInputs((prev) => ({ ...prev, [postId]: '' }));
    setCommentErrors((prev) => ({ ...prev, [postId]: '' }));
  };

  const isPostOwner = (post: FeedPost) => post.authorId === activeViewerId;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-5">
      {demoBarNode}

      {/* Header + Search + Filter */}
      <div className="bg-white rounded-3xl border border-[#E8EAF1] p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-xl sm:text-2xl font-bold text-[#20243A]">
                Bảng tin sinh viên HUST
              </h1>
              {isDemoMode && (
                <span className="px-2.5 py-0.5 rounded-full bg-[#6C63FF]/10 text-[11px] font-semibold text-[#6C63FF]">
                  Bảng tin Demo · {myProfile.name}
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-[#747B91] mt-0.5">
              Tìm bạn Bách khoa học nhóm, chơi thể thao, chung sở thích hoặc rủ tham gia hoạt động tại HUST
            </p>
          </div>
          <button
            type="button"
            data-testid="feed-open-composer-btn"
            disabled={isOffline}
            onClick={openComposerModal}
            className="min-h-[44px] px-4 rounded-2xl bg-[#6C63FF] text-white text-sm font-semibold flex items-center gap-1.5 hover:bg-[#5B52EE] disabled:opacity-50 transition-colors shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Đăng bài mới</span>
          </button>
        </div>

        <div className="space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 text-[#747B91] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              data-testid="feed-search-input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm hoạt động, sở thích hoặc sinh viên HUST..."
              aria-label="Tìm kiếm bài đăng cộng đồng"
              className="w-full min-h-[44px] pl-10 pr-10 rounded-xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm text-[#20243A] placeholder:text-[#747B91] focus:outline-none focus:border-[#6C63FF]"
            />
            {search.trim().length > 0 && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Xóa từ khóa tìm kiếm"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg text-[#747B91] hover:text-[#20243A] hover:bg-[#E8EAF1]/60 flex items-center justify-center"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {FEED_FILTER_TAGS.map((tag) => {
              const active = selectedTag === tag;
              return (
                <button
                  key={tag}
                  type="button"
                  data-testid={`feed-filter-${tag}`}
                  onClick={() => setSelectedTag(tag)}
                  className={`min-h-[38px] px-3.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-colors border ${
                    active
                      ? 'bg-[#20243A] text-white border-[#20243A]'
                      : 'bg-[#F8F9FC] text-[#747B91] border-[#E8EAF1] hover:text-[#20243A]'
                  }`}
                >
                  {tag}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Feed Grid */}
      {filteredPosts.length === 0 ? (
        <div
          data-testid="feed-empty-state"
          className="bg-white rounded-3xl border border-[#E8EAF1] p-8 text-center space-y-2.5"
        >
          <p className="text-sm font-semibold text-[#20243A]">
            {posts.length === 0
              ? 'Chưa có bài viết nào trên bảng tin.'
              : 'Chưa có bài viết phù hợp với bộ lọc hiện tại.'}
          </p>
          <p className="text-xs text-[#747B91]">
            {posts.length === 0
              ? FEATURE_FLAGS.DEMO_MODE_ENABLED
                ? 'Hãy đăng lời rủ học nhóm, thể thao hoặc sở thích đầu tiên — hoặc bật chế độ Demo A ↔ B để xem thử bảng tin mẫu.'
                : // B1-FINAL: production không có Demo ⇒ không gợi ý bật Demo.
                  'Hãy đăng lời rủ học nhóm, thể thao hoặc sở thích đầu tiên.'
              : 'Bạn có thể xóa bộ lọc hoặc đăng một lời rủ mới để tìm bạn HUST cùng sở thích.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {(search.trim() || selectedTag !== 'Tất cả') && (
              <button
                type="button"
                data-testid="feed-reset-filters-btn"
                onClick={() => {
                  setSearch('');
                  setSelectedTag('Tất cả');
                }}
                className="min-h-[42px] px-4 rounded-xl bg-[#F8F9FC] text-xs font-semibold text-[#6C63FF] border border-[#E8EAF1] hover:border-[#6C63FF]"
              >
                Xem tất cả bài đăng
              </button>
            )}
            <button
              type="button"
              onClick={openComposerModal}
              className="min-h-[42px] px-4 rounded-xl bg-[#6C63FF] text-xs font-semibold text-white hover:bg-[#5B52EE]"
            >
              Đăng bài đầu tiên
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
          {filteredPosts.map((post) => {
            const showComments = openCommentsFor === post.id;
            const owner = isPostOwner(post);
            const isHighlighted = focusedPostId === post.id;
            const draftComment = commentInputs[post.id] || '';
            const commentErr = commentErrors[post.id] || '';

            return (
              <article
                key={post.id}
                data-testid={`feed-post-${post.id}`}
                className={`bg-white rounded-3xl border p-5 shadow-xs transition-all ${
                  isHighlighted
                    ? 'border-[#6C63FF] ring-2 ring-[#6C63FF]/20'
                    : 'border-[#E8EAF1]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onClearFocusedPost?.();
                      onViewAuthorProfile(post.authorId);
                    }}
                    className="flex items-center gap-3 text-left min-h-[44px] min-w-0 flex-1 group focus-visible:outline-2 focus-visible:outline-[#6C63FF] rounded-xl"
                  >
                    <SafeImage
                      src={post.authorAvatar}
                      alt={post.authorName}
                      className="w-11 h-11 rounded-full object-cover object-top shrink-0 border border-[#E8EAF1]"
                      fallbackLabel={post.authorName}
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#20243A] group-hover:text-[#6C63FF] transition-colors truncate">
                        {post.authorName}
                      </p>
                      <p className="text-xs text-[#747B91] leading-snug">
                        {post.authorMeta} · {post.timeAgo}
                        {post.isEdited ? ' · Đã chỉnh sửa' : ''}
                      </p>
                    </div>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    <span className="px-2.5 py-1 rounded-lg bg-[#6C63FF]/8 text-xs font-semibold text-[#6C63FF] whitespace-nowrap">
                      #{post.tag}
                    </span>
                    {owner && (
                      <>
                        <button
                          type="button"
                          data-testid={`feed-edit-post-${post.id}`}
                          onClick={() => openEditModal(post)}
                          aria-label={`Chỉnh sửa bài viết của ${post.authorName}`}
                          title="Chỉnh sửa bài viết"
                          className="w-8 h-8 rounded-xl text-[#747B91] hover:text-[#6C63FF] hover:bg-[#6C63FF]/8 flex items-center justify-center transition-colors"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          data-testid={`feed-delete-post-${post.id}`}
                          onClick={() => setConfirmDeletePost(post)}
                          aria-label={`Xóa bài viết của ${post.authorName}`}
                          title="Xóa bài viết"
                          className="w-8 h-8 rounded-xl text-[#747B91] hover:text-[#B4233C] hover:bg-[#FF6B81]/10 flex items-center justify-center transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <p className="mt-3.5 text-sm text-[#20243A] leading-relaxed whitespace-pre-line break-words">
                  {post.content}
                </p>

                <div className="mt-4 pt-3 border-t border-[#E8EAF1] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      data-testid={`feed-interest-btn-${post.id}`}
                      aria-pressed={post.interestedByMe}
                      onClick={() => onTogglePostInterest(post.id)}
                      className={`min-h-[42px] px-3 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                        post.interestedByMe
                          ? 'bg-[#6C63FF]/12 text-[#6C63FF]'
                          : 'text-[#747B91] hover:bg-[#F8F9FC] hover:text-[#20243A]'
                      }`}
                    >
                      <ThumbsUp className="w-4 h-4" />
                      <span className="tabular-nums">
                        {post.interestedByMe ? 'Đã quan tâm' : 'Quan tâm'} (
                        {post.interestCount})
                      </span>
                    </button>

                    <button
                      type="button"
                      data-testid={`feed-toggle-comments-${post.id}`}
                      aria-expanded={showComments}
                      onClick={() =>
                        setOpenCommentsFor(showComments ? null : post.id)
                      }
                      className={`min-h-[42px] px-3 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                        showComments
                          ? 'bg-[#F8F9FC] text-[#20243A]'
                          : 'text-[#747B91] hover:bg-[#F8F9FC] hover:text-[#20243A]'
                      }`}
                    >
                      <MessageCircle className="w-4 h-4" />
                      <span className="tabular-nums">
                        Bình luận ({post.comments.length})
                      </span>
                    </button>
                  </div>

                  {!owner && (
                    <button
                      type="button"
                      data-testid={`feed-view-author-${post.id}`}
                      onClick={() => onViewAuthorProfile(post.authorId)}
                      className="min-h-[40px] px-3 rounded-xl text-xs font-semibold text-[#6C63FF] hover:bg-[#6C63FF]/8 transition-colors"
                    >
                      Xem hồ sơ
                    </button>
                  )}
                </div>

                {showComments && (
                  <div
                    data-testid={`feed-comments-panel-${post.id}`}
                    className="mt-3 pt-3 border-t border-[#E8EAF1] space-y-2.5"
                  >
                    {post.comments.length === 0 ? (
                      <p className="text-xs text-[#747B91] py-1">
                        Chưa có bình luận nào. Hãy mở lời trước thật tự nhiên nhé!
                      </p>
                    ) : (
                      <div className="space-y-2 max-h-56 overflow-y-auto pr-0.5">
                        {post.comments.map((comment) => {
                          const canDeleteComment =
                            comment.authorId === activeViewerId;
                          return (
                            <div
                              key={comment.id}
                              data-testid={`feed-comment-${comment.id}`}
                              className="bg-[#F8F9FC] rounded-2xl px-3.5 py-2.5"
                            >
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (comment.authorId) {
                                      onViewAuthorProfile(comment.authorId);
                                    }
                                  }}
                                  className="font-semibold text-[#20243A] hover:text-[#6C63FF] truncate text-left"
                                >
                                  {comment.authorName}
                                </button>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <span className="text-[11px] text-[#747B91]">
                                    {comment.timeAgo}
                                  </span>
                                  {canDeleteComment && (
                                    <button
                                      type="button"
                                      data-testid={`feed-delete-comment-${comment.id}`}
                                      onClick={() =>
                                        onDeleteComment(post.id, comment.id)
                                      }
                                      aria-label={`Xóa bình luận "${comment.text.slice(0, 20)}"`}
                                      title="Xóa bình luận của bạn"
                                      className="w-6 h-6 rounded-lg text-[#747B91] hover:text-[#B4233C] hover:bg-[#FF6B81]/10 flex items-center justify-center transition-colors"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </div>
                              <p className="mt-1 text-xs text-[#20243A] leading-relaxed break-words">
                                {comment.text}
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <form
                      onSubmit={(e) => submitComment(post.id, e)}
                      className="space-y-1.5"
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          data-testid={`feed-comment-input-${post.id}`}
                          value={draftComment}
                          maxLength={FEED_COMMENT_MAX_LENGTH}
                          disabled={isOffline}
                          onChange={(e) => {
                            setCommentInputs((prev) => ({
                              ...prev,
                              [post.id]: e.target.value,
                            }));
                            if (commentErr) {
                              setCommentErrors((prev) => ({
                                ...prev,
                                [post.id]: '',
                              }));
                            }
                          }}
                          placeholder="Viết phản hồi nhẹ nhàng..."
                          aria-label={`Viết bình luận cho bài viết của ${post.authorName}`}
                          className="flex-1 min-h-[42px] px-3.5 rounded-xl bg-[#F8F9FC] border border-[#E8EAF1] text-xs focus:outline-none focus:border-[#6C63FF] disabled:opacity-60"
                        />
                        <button
                          type="submit"
                          data-testid={`feed-comment-submit-${post.id}`}
                          disabled={isOffline}
                          className="min-h-[42px] px-3.5 rounded-xl bg-[#6C63FF] text-white text-xs font-semibold hover:bg-[#5B52EE] disabled:opacity-50 shrink-0"
                        >
                          Gửi
                        </button>
                      </div>
                      <div className="flex items-center justify-between gap-2 px-1">
                        {commentErr ? (
                          <span
                            role="alert"
                            className="text-[11px] font-medium text-[#B4233C]"
                          >
                            {commentErr}
                          </span>
                        ) : (
                          <span className="text-[11px] text-[#747B91]">
                            Bạn có thể xóa bình luận của chính mình bất cứ lúc nào.
                          </span>
                        )}
                        <span className="text-[11px] text-[#747B91] tabular-nums shrink-0">
                          {draftComment.length}/{FEED_COMMENT_MAX_LENGTH}
                        </span>
                      </div>
                    </form>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* New Post Modal / Bottom Sheet */}
      {showComposer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Tạo bài viết tìm bạn HUST mới"
          data-testid="feed-composer-modal"
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end md:items-center md:justify-center md:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeComposerModal();
          }}
        >
          <form
            onSubmit={submitPost}
            noValidate
            className="w-full md:max-w-xl max-h-[90dvh] overflow-y-auto bg-white rounded-t-3xl md:rounded-3xl p-5 space-y-4 shadow-xl"
          >
            <div className="md:hidden w-10 h-1.5 bg-[#E8EAF1] rounded-full mx-auto" />
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-bold text-[#20243A]">
                  Đăng lời rủ sinh viên HUST
                </h2>
                <p className="text-xs text-[#747B91]">
                  Tìm bạn học nhóm, chơi thể thao, chung sở thích hoặc tham gia hoạt động
                </p>
              </div>
              <button
                type="button"
                onClick={closeComposerModal}
                aria-label="Đóng khung đăng bài"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-[#747B91] hover:bg-[#F8F9FC]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Quick HUST Starter Templates */}
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-[#747B91]">
                Gợi ý mở lời nhanh tại HUST
              </p>
              <div className="flex flex-wrap gap-1.5">
                {FEED_STARTER_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => {
                      setNewTag(tpl.tag);
                      setNewContent(tpl.content);
                      setComposerError(null);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-[#6C63FF]/8 border border-[#6C63FF]/20 text-xs font-medium text-[#6C63FF] hover:bg-[#6C63FF]/14 transition-colors"
                  >
                    + {tpl.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#747B91] mb-1.5">
                Chủ đề / thẻ sở thích
              </label>
              <div className="flex flex-wrap gap-1.5">
                {FEED_CONNECTION_TOPICS.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => {
                      setNewTag(tag);
                      setComposerError(null);
                    }}
                    className={`min-h-[34px] px-3 rounded-full text-xs font-medium border transition-colors ${
                      newTag === tag
                        ? 'bg-[#6C63FF] text-white border-[#6C63FF]'
                        : 'bg-[#F8F9FC] text-[#20243A] border-[#E8EAF1] hover:border-[#6C63FF]/50'
                    }`}
                  >
                    {tag}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="feed-composer-textarea"
                  className="text-xs font-semibold text-[#747B91]"
                >
                  Nội dung lời rủ
                </label>
                <span
                  data-testid="feed-composer-char-count"
                  className={`text-[11px] font-medium tabular-nums ${
                    newContent.trim().length > FEED_POST_MAX_LENGTH
                      ? 'text-[#B4233C]'
                      : 'text-[#747B91]'
                  }`}
                >
                  {newContent.trim().length}/{FEED_POST_MAX_LENGTH}
                </span>
              </div>
              <textarea
                id="feed-composer-textarea"
                data-testid="feed-composer-textarea"
                rows={4}
                value={newContent}
                onChange={(e) => {
                  setNewContent(e.target.value);
                  if (composerError) setComposerError(null);
                }}
                placeholder="Ví dụ: Thứ Bảy có bạn HUST nào muốn ngồi học bài ở tầng 3 Tạ Quang Bửu hoặc đánh cầu lông không?"
                className="w-full p-3.5 rounded-2xl border border-[#E8EAF1] text-sm focus:outline-none focus:border-[#6C63FF]"
              />
            </div>

            {composerError && (
              <div
                role="alert"
                data-testid="feed-composer-error"
                className="rounded-2xl bg-[#FF6B81]/10 border border-[#FF6B81]/30 px-3.5 py-2.5 text-xs text-[#B4233C] flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{composerError}</span>
              </div>
            )}

            {/* Preview Toggle */}
            <div className="space-y-2">
              <button
                type="button"
                data-testid="feed-composer-preview-toggle"
                onClick={() => setShowPreview((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6C63FF] hover:underline"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>{showPreview ? 'Ẩn xem trước' : 'Xem trước bài viết'}</span>
              </button>

              {showPreview && (
                <div
                  data-testid="feed-composer-preview-card"
                  className="rounded-2xl border border-[#6C63FF]/30 bg-[#F8F7FF] p-4 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <SafeImage
                        src={myProfile.avatar}
                        alt={myProfile.name}
                        className="w-9 h-9 rounded-full object-cover object-top border border-[#E8EAF1] shrink-0"
                        fallbackLabel={myProfile.name}
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#20243A] truncate">
                          {myProfile.name}
                        </p>
                        <p className="text-[11px] text-[#747B91] truncate">
                          {myProfile.year} · HUST · Xem trước
                        </p>
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded-lg bg-white text-[11px] font-semibold text-[#6C63FF] border border-[#6C63FF]/20 shrink-0">
                      #{newTag}
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm text-[#20243A] leading-relaxed whitespace-pre-line break-words">
                    {newContent.trim() ||
                      'Nội dung bài viết của bạn sẽ hiển thị tại đây...'}
                  </p>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                data-testid="feed-composer-cancel-btn"
                onClick={closeComposerModal}
                className="min-h-[46px] rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm font-semibold text-[#20243A] hover:border-[#6C63FF]"
              >
                Hủy
              </button>
              <button
                type="submit"
                data-testid="feed-composer-submit-btn"
                className="min-h-[46px] rounded-2xl bg-[#6C63FF] text-white font-semibold text-sm hover:bg-[#5B52EE]"
              >
                Đăng lên bảng tin
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Own Post Modal */}
      {editingPost && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Chỉnh sửa bài viết"
          data-testid="feed-edit-modal"
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end md:items-center md:justify-center md:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setEditingPost(null);
              setEditError(null);
            }
          }}
        >
          <form
            onSubmit={submitEditPost}
            noValidate
            className="w-full md:max-w-lg max-h-[90dvh] overflow-y-auto bg-white rounded-t-3xl md:rounded-3xl p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[#20243A]">
                Chỉnh sửa bài viết của bạn
              </h2>
              <button
                type="button"
                onClick={() => {
                  setEditingPost(null);
                  setEditError(null);
                }}
                aria-label="Đóng khung chỉnh sửa"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-[#747B91]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#747B91] mb-1.5">
                Chủ đề / thẻ sở thích
              </label>
              <div className="flex flex-wrap gap-1.5">
                {FEED_CONNECTION_TOPICS.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => {
                      setEditTag(tag);
                      setEditError(null);
                    }}
                    className={`min-h-[34px] px-3 rounded-full text-xs font-medium border ${
                      editTag === tag
                        ? 'bg-[#6C63FF] text-white border-[#6C63FF]'
                        : 'bg-[#F8F9FC] text-[#20243A] border-[#E8EAF1]'
                    }`}
                  >
                    {tag}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="feed-edit-textarea"
                  className="text-xs font-semibold text-[#747B91]"
                >
                  Nội dung bài viết
                </label>
                <span className="text-[11px] text-[#747B91] tabular-nums">
                  {editContent.trim().length}/{FEED_POST_MAX_LENGTH}
                </span>
              </div>
              <textarea
                id="feed-edit-textarea"
                data-testid="feed-edit-textarea"
                rows={4}
                value={editContent}
                onChange={(e) => {
                  setEditContent(e.target.value);
                  if (editError) setEditError(null);
                }}
                className="w-full p-3.5 rounded-2xl border border-[#E8EAF1] text-sm focus:outline-none focus:border-[#6C63FF]"
              />
            </div>

            {editError && (
              <div
                role="alert"
                className="rounded-2xl bg-[#FF6B81]/10 border border-[#FF6B81]/30 px-3.5 py-2.5 text-xs text-[#B4233C] flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{editError}</span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                data-testid="feed-edit-cancel-btn"
                onClick={() => {
                  setEditingPost(null);
                  setEditError(null);
                }}
                className="min-h-[46px] rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm font-semibold text-[#20243A]"
              >
                Hủy
              </button>
              <button
                type="submit"
                data-testid="feed-edit-save-btn"
                className="min-h-[46px] rounded-2xl bg-[#6C63FF] text-white text-sm font-semibold hover:bg-[#5B52EE]"
              >
                Lưu thay đổi
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Confirm Delete Own Post Modal */}
      {confirmDeletePost && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Xác nhận xóa bài viết"
          data-testid="feed-delete-confirm-modal"
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmDeletePost(null);
          }}
        >
          <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl border border-[#E8EAF1] p-6 shadow-xl space-y-4">
            <div className="space-y-1.5">
              <h2 className="font-display text-base font-bold text-[#20243A]">
                Xóa bài viết này?
              </h2>
              <p className="text-sm text-[#747B91] leading-relaxed">
                Bài viết và các bình luận đi kèm sẽ bị gỡ khỏi Bảng tin. Thao tác này không thể hoàn tác.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                data-testid="feed-delete-cancel-btn"
                onClick={() => setConfirmDeletePost(null)}
                className="min-h-[46px] rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm font-semibold text-[#20243A]"
              >
                Hủy
              </button>
              <button
                type="button"
                data-testid="feed-delete-submit-btn"
                onClick={() => {
                  const targetId = confirmDeletePost.id;
                  setConfirmDeletePost(null);
                  onDeletePost(targetId);
                }}
                className="min-h-[46px] rounded-2xl bg-[#FF6B81] text-white text-sm font-semibold hover:bg-[#EB586E]"
              >
                Xóa bài viết
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

function FriendshipStatusBadge({
  status,
  label,
}: {
  status: FriendshipStatus;
  label: string;
}) {
  if (status === 'not_friends') return null;

  const styles: Record<FriendshipStatus, string> = {
    not_friends: '',
    request_sent: 'bg-[#6C63FF]/10 text-[#6C63FF] border-[#6C63FF]/25',
    request_received: 'bg-[#6C63FF]/12 text-[#6C63FF] border-[#6C63FF]/35',
    friends: 'bg-[#23B88A]/12 text-[#146C50] border-[#23B88A]/30',
    blocked: 'bg-[#FF6B81]/10 text-[#B4233C] border-[#FF6B81]/30',
  };

  return (
    <span
      data-testid="friendship-status-badge"
      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border shrink-0 ${styles[status]}`}
    >
      {status === 'friends' ? (
        <UserCheck className="w-3.5 h-3.5 shrink-0" />
      ) : status === 'request_sent' ? (
        <Clock className="w-3.5 h-3.5 shrink-0" />
      ) : status === 'request_received' ? (
        <UserPlus className="w-3.5 h-3.5 shrink-0" />
      ) : (
        <Ban className="w-3.5 h-3.5 shrink-0" />
      )}
      <span>{label}</span>
    </span>
  );
}

interface FriendshipActionControlsProps {
  profile: StudentProfile;
  status: FriendshipStatus;
  pendingRequest: FriendRequestRecord | null;
  inviteEligibility?: InstantInviteEligibility;
  isOffline: boolean;
  busyActionKey: string | null;
  onSendFriendRequest: () => void;
  onAcceptFriendRequest: (request: FriendRequestRecord) => void;
  onRequestConfirmDecline: (request: FriendRequestRecord) => void;
  onRequestConfirmCancel: (request: FriendRequestRecord) => void;
  onOpenChat: () => void;
  onStartFriendChallenge: () => void;
  onOpenOfflineIcebreaker?: () => void;
}

const FriendshipActionControls: React.FC<FriendshipActionControlsProps> = ({
  profile,
  status,
  pendingRequest,
  inviteEligibility,
  isOffline,
  busyActionKey,
  onSendFriendRequest,
  onAcceptFriendRequest,
  onRequestConfirmDecline,
  onRequestConfirmCancel,
  onOpenChat,
  onStartFriendChallenge,
  onOpenOfflineIcebreaker,
}) => {
  const isBusy = Boolean(busyActionKey);
  const isSendingThis = busyActionKey === `send:${profile.id}`;
  const isAcceptingThis = Boolean(
    pendingRequest && busyActionKey === `accept:${pendingRequest.id}`
  );
  const isCancellingThis = Boolean(
    pendingRequest && busyActionKey === `cancel:${pendingRequest.id}`
  );

  if (status === 'blocked') {
    return (
      <button
        type="button"
        disabled
        data-testid="friendship-cta-blocked"
        className="w-full min-h-[48px] px-5 rounded-2xl bg-[#EEF0F7] text-[#747B91] text-sm font-semibold flex items-center justify-center gap-2 cursor-not-allowed"
      >
        <Ban className="w-4 h-4 shrink-0" />
        <span>Đã chặn — không thể gửi lời mời</span>
      </button>
    );
  }

  const canInviteNow = inviteEligibility ? inviteEligibility.allowed : true;
  const canSendOfflineCard = Boolean(
    !canInviteNow &&
      inviteEligibility?.canSendOfflineCard &&
      onOpenOfflineIcebreaker
  );

  const renderThreeMinuteOrOfflineButton = (fullWidth = false) => {
    if (canSendOfflineCard && onOpenOfflineIcebreaker) {
      return (
        <button
          type="button"
          data-testid="friendship-cta-offline-card"
          disabled={isOffline}
          onClick={onOpenOfflineIcebreaker}
          className={`${
            fullWidth ? 'w-full' : ''
          } min-h-[48px] px-4 rounded-2xl bg-[#6C63FF] text-white text-sm font-semibold hover:bg-[#5B52EE] disabled:opacity-50 flex items-center justify-center gap-2 shadow-xs transition-colors focus-visible:outline-2 focus-visible:outline-[#6C63FF]`}
        >
          <MessageSquareHeart className="w-4 h-4 shrink-0" />
          <span>Gửi thẻ câu hỏi mở lời</span>
        </button>
      );
    }

    return (
      <button
        type="button"
        disabled={!canInviteNow || isOffline}
        data-testid="friendship-cta-challenge"
        onClick={onStartFriendChallenge}
        className={`${
          fullWidth ? 'w-full' : ''
        } min-h-[48px] px-4 rounded-2xl text-sm font-semibold flex items-center justify-center gap-2 transition-colors focus-visible:outline-2 focus-visible:outline-[#6C63FF] ${
          canInviteNow && !isOffline
            ? 'bg-[#6C63FF] text-white hover:bg-[#5B52EE] shadow-xs'
            : 'bg-[#EEF0F7] text-[#646B82] cursor-not-allowed opacity-85'
        }`}
      >
        <Clock className="w-4 h-4 shrink-0" />
        <span>Mời trò chuyện 3 phút</span>
      </button>
    );
  };

  if (status === 'friends') {
    return (
      <div className="space-y-2">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            data-testid="friendship-cta-chat"
            onClick={onOpenChat}
            className="min-h-[48px] px-4 rounded-2xl bg-[#23B88A] text-white text-sm font-semibold hover:bg-[#1FA37A] flex items-center justify-center gap-2 shadow-xs transition-colors focus-visible:outline-2 focus-visible:outline-[#6C63FF]"
          >
            <MessageCircle className="w-4 h-4 shrink-0" />
            <span>Nhắn tin</span>
          </button>
          {renderThreeMinuteOrOfflineButton(false)}
        </div>
        {!canInviteNow && inviteEligibility?.reason && (
          <p
            data-testid="friendship-challenge-unavailable-note"
            className="text-xs text-[#747B91] leading-snug"
          >
            {inviteEligibility.reason}
          </p>
        )}
      </div>
    );
  }

  if (status === 'request_sent') {
    return (
      <div className="space-y-2">
        {renderThreeMinuteOrOfflineButton(true)}
        {!canInviteNow && inviteEligibility?.reason && (
          <p
            data-testid="friendship-challenge-unavailable-note"
            className="text-xs text-[#747B91] leading-snug"
          >
            {inviteEligibility.reason}
          </p>
        )}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <button
            type="button"
            disabled
            data-testid="friendship-cta-pending"
            className="flex-1 min-h-[44px] px-4 rounded-2xl bg-[#EEF0F7] text-[#747B91] text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 cursor-not-allowed"
          >
            <Clock className="w-4 h-4 shrink-0" />
            <span>Đang chờ chấp nhận kết bạn</span>
          </button>
          {pendingRequest && (
            <button
              type="button"
              data-testid="friendship-cta-cancel"
              disabled={isBusy || isOffline}
              onClick={() => onRequestConfirmCancel(pendingRequest)}
              className="min-h-[44px] px-4 rounded-2xl bg-white border border-[#FF6B81]/40 text-xs sm:text-sm font-semibold text-[#B4233C] hover:bg-[#FF6B81]/8 disabled:opacity-50 flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
            >
              {isCancellingThis ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <X className="w-4 h-4 shrink-0" />
              )}
              <span>Hủy lời mời</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  if (status === 'request_received' && pendingRequest) {
    return (
      <div className="space-y-2">
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            data-testid="friendship-cta-accept"
            disabled={isBusy || isOffline}
            onClick={() => onAcceptFriendRequest(pendingRequest)}
            className="min-h-[48px] px-4 rounded-2xl bg-[#23B88A] text-white text-sm font-semibold hover:bg-[#1FA37A] disabled:opacity-50 flex items-center justify-center gap-1.5 shadow-xs transition-colors"
          >
            {isAcceptingThis ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <Check className="w-4 h-4 shrink-0" />
            )}
            <span>Chấp nhận</span>
          </button>
          <button
            type="button"
            data-testid="friendship-cta-decline"
            disabled={isBusy || isOffline}
            onClick={() => onRequestConfirmDecline(pendingRequest)}
            className="min-h-[48px] px-4 rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm font-semibold text-[#747B91] hover:text-[#20243A] hover:bg-white disabled:opacity-50 flex items-center justify-center gap-1.5 transition-colors"
          >
            <X className="w-4 h-4 shrink-0" />
            <span>Từ chối</span>
          </button>
        </div>
        {renderThreeMinuteOrOfflineButton(true)}
        {!canInviteNow && inviteEligibility?.reason && (
          <p
            data-testid="friendship-challenge-unavailable-note"
            className="text-xs text-[#747B91] leading-snug"
          >
            {inviteEligibility.reason}
          </p>
        )}
      </div>
    );
  }

  // Default: not_friends — Direct 3-Minute Chat / Offline Icebreaker Card is primary, plus optional Friend Request!
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {renderThreeMinuteOrOfflineButton(false)}
        <button
          type="button"
          data-testid="friendship-cta-send"
          onClick={onSendFriendRequest}
          disabled={isBusy || isOffline}
          className={`min-h-[48px] px-4 rounded-2xl text-sm font-semibold flex items-center justify-center gap-2 transition-colors border focus-visible:outline-2 focus-visible:outline-[#6C63FF] ${
            isOffline
              ? 'bg-[#EEF0F7] border-[#E8EAF1] text-[#747B91] cursor-not-allowed'
              : 'bg-[#6C63FF]/8 border-[#6C63FF]/30 text-[#5E54EE] hover:bg-[#6C63FF]/15 disabled:opacity-60'
          }`}
        >
          {isSendingThis ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>Đang gửi...</span>
            </>
          ) : (
            <>
              <UserPlus className="w-4 h-4 shrink-0" />
              <span>Gửi lời mời kết bạn</span>
            </>
          )}
        </button>
      </div>
      {!canInviteNow && inviteEligibility?.reason && (
        <p
          data-testid="friendship-challenge-unavailable-note"
          className="text-xs text-[#747B91] leading-snug"
        >
          {inviteEligibility.reason}
        </p>
      )}
    </div>
  );
};

const DISCOVER_INTEREST_FILTERS = [
  'Tất cả',
  'Xem phim',
  'Âm nhạc',
  'Cầu lông',
  'Nhiếp ảnh',
  'Lập trình',
  'Học tiếng Nhật',
  'Du lịch',
];

interface DiscoverFriendsScreenProps {
  profiles: StudentProfile[];
  totalAvailableCount: number;
  hiddenCount: number;
  myInterests: string[];
  myCourses?: string[];
  currentIndex: number;
  filter: DiscoverFilterState;
  isLoading: boolean;
  isOffline: boolean;
  isDemoMode?: boolean;
  busyActionKey: string | null;
  actionErrorById: Record<string, string>;
  demoBarNode?: React.ReactNode;
  firstRunGuideNode?: React.ReactNode;
  icebreakerInboxNode?: React.ReactNode;
  getFriendshipStatus: (userId: string) => FriendshipStatus;
  getPendingRequestForUser: (userId: string) => FriendRequestRecord | null;
  getPresenceForUser?: (userId: string) => UserPresenceRecord;
  getInviteEligibility?: (userId: string) => InstantInviteEligibility;
  onChangeFilter: (nextFilter: DiscoverFilterState) => void;
  onResetFilter: () => void;
  onPrev: () => void;
  onNext: () => void;
  onRestoreHidden: () => void;
  onHideSuggestion: (profileId: string) => void;
  onViewProfile: (profile: StudentProfile) => void;
  onSendFriendRequest: (profile: StudentProfile) => void;
  onAcceptFriendRequest: (request: FriendRequestRecord) => void;
  onDeclineFriendRequest: (request: FriendRequestRecord) => void;
  onCancelFriendRequest: (request: FriendRequestRecord) => void;
  onStartFriendChallenge: (profile: StudentProfile) => void;
  onOpenOfflineIcebreaker?: (profile: StudentProfile) => void;
  onStartRandomChallenge: () => void;
  onOpenChat: (profile: StudentProfile) => void;
  onGoToFeed: () => void;
  onRetryConnection: () => void;
}

export const DiscoverFriendsScreen: React.FC<DiscoverFriendsScreenProps> = ({
  profiles,
  totalAvailableCount,
  hiddenCount,
  myInterests,
  myCourses = [],
  currentIndex,
  filter,
  isLoading,
  isOffline,
  isDemoMode = false,
  busyActionKey,
  actionErrorById,
  demoBarNode,
  firstRunGuideNode,
  icebreakerInboxNode,
  getFriendshipStatus,
  getPendingRequestForUser,
  getPresenceForUser,
  getInviteEligibility,
  onChangeFilter,
  onResetFilter,
  onPrev,
  onNext,
  onRestoreHidden,
  onHideSuggestion,
  onViewProfile,
  onSendFriendRequest,
  onAcceptFriendRequest,
  onDeclineFriendRequest,
  onCancelFriendRequest,
  onStartFriendChallenge,
  onOpenOfflineIcebreaker,
  onStartRandomChallenge,
  onOpenChat,
  onGoToFeed,
  onRetryConnection,
}) => {
  const [confirmHideProfile, setConfirmHideProfile] =
    useState<StudentProfile | null>(null);
  const [confirmDeclineReq, setConfirmDeclineReq] =
    useState<FriendRequestRecord | null>(null);
  const [confirmCancelReq, setConfirmCancelReq] =
    useState<FriendRequestRecord | null>(null);

  const bounds = getNavigationBounds(currentIndex, profiles.length);
  const safeIndex =
    profiles.length > 0 ? Math.min(currentIndex, profiles.length - 1) : 0;
  const profile = profiles[safeIndex];
  const filterActive = hasActiveDiscoverFilter(filter);

  // Tải trước ảnh đại diện của 2 hồ sơ kế tiếp và 1 hồ sơ trước đó (chỉ ảnh qua API; mỗi địa chỉ một lần).
  // Request vẫn đi qua API kiểm tra phiên + quyền xem; giữ tham chiếu để trình duyệt dùng lại ảnh đã tải.
  const prefetchedRef = useRef<Map<string, HTMLImageElement>>(new Map());
  useEffect(() => {
    if (prefetchedRef.current.size > 12) prefetchedRef.current.clear(); // giới hạn bộ nhớ
    for (const url of getAvatarPrefetchUrls(profiles, safeIndex)) {
      if (prefetchedRef.current.has(url)) continue;
      const img = new Image();
      img.referrerPolicy = 'no-referrer'; // cùng chính sách với SafeImage để dùng lại cùng ảnh
      img.src = url;
      prefetchedRef.current.set(url, img);
    }
  }, [profiles, safeIndex]);

  // Keyboard navigation (ArrowLeft / ArrowRight) when not typing in form fields or modals
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        confirmHideProfile ||
        confirmDeclineReq ||
        confirmCancelReq ||
        profiles.length <= 1
      ) {
        return;
      }
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.key === 'ArrowLeft' && bounds.canPrev) {
        e.preventDefault();
        onPrev();
      } else if (e.key === 'ArrowRight' && bounds.canNext) {
        e.preventDefault();
        onNext();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    bounds.canNext,
    bounds.canPrev,
    confirmCancelReq,
    confirmDeclineReq,
    confirmHideProfile,
    onNext,
    onPrev,
    profiles.length,
  ]);

  const friendshipStatus: FriendshipStatus = profile
    ? getFriendshipStatus(profile.id)
    : 'not_friends';
  const pendingRequest = profile ? getPendingRequestForUser(profile.id) : null;
  const statusMeta = profile
    ? getFriendshipStatusMeta(friendshipStatus, profile.name)
    : null;
  const actionError = profile ? actionErrorById[profile.id] : undefined;

  const interestOrder = profile
    ? orderInterestsWithSharedFirst(myInterests, profile.interests)
    : { shared: [], other: [], ordered: [] };
  const sharedCourses = profile
    ? getSharedCourses(myCourses, profile.courses)
    : [];

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[#20243A]">
            Khám phá bạn bè HUST
          </h1>
          <p className="text-xs sm:text-sm text-[#747B91] mt-0.5">
            Mời trò chuyện 3 phút trực tiếp để làm quen không áp lực · Nếu đối phương Offline, gửi ngay thẻ câu hỏi mở lời
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onStartRandomChallenge}
            className="md:hidden min-h-[40px] px-3.5 rounded-xl bg-[#6C63FF]/10 text-[#6C63FF] text-xs font-semibold flex items-center gap-1.5 hover:bg-[#6C63FF]/15 transition-colors whitespace-nowrap"
          >
            <Shuffle className="w-3.5 h-3.5" />
            <span>Tìm bạn trò chuyện</span>
          </button>
          <span
            data-testid="discover-counter"
            className="text-xs font-semibold text-[#20243A] bg-white border border-[#E8EAF1] px-3 py-1.5 rounded-xl tabular-nums"
          >
            {bounds.counterLabel}
          </span>
        </div>
      </div>

      {/* Inline Demo Mode Bar */}
      {demoBarNode}

      {/* Dismissible First-Run Quickstart Tip for Newly Onboarded HUST Students */}
      {firstRunGuideNode}

      {/* Incoming / Sent Offline Icebreaker Cards Inbox */}
      {icebreakerInboxNode}

      {/* Offline Banner */}
      {isOffline && (
        <div
          role="alert"
          className="rounded-2xl bg-[#FF6B81]/10 border border-[#FF6B81]/30 px-4 py-3 text-xs sm:text-sm text-[#B4233C] flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2">
            <WifiOff className="w-4 h-4 shrink-0" />
            <span>
              Mất kết nối mạng. Vui lòng kiểm tra đường truyền trước khi gửi lời mời kết bạn.
            </span>
          </div>
          <button
            type="button"
            onClick={onRetryConnection}
            className="min-h-[36px] px-3 rounded-xl bg-white border border-[#FF6B81]/30 text-xs font-semibold text-[#B4233C] hover:bg-[#FFF5F7]"
          >
            Thử lại
          </button>
        </div>
      )}

      {/* Compact Filter Bar */}
      <section
        aria-label="Bộ lọc khám phá sinh viên HUST"
        className="bg-white rounded-3xl border border-[#E8EAF1] p-4 shadow-xs space-y-3"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <Filter className="w-4 h-4 text-[#6C63FF] shrink-0" />
            <label htmlFor="discover-faculty-filter" className="sr-only">
              Lọc theo Khoa / Viện HUST
            </label>
            <select
              id="discover-faculty-filter"
              value={filter.faculty}
              onChange={(e) =>
                onChangeFilter({ ...filter, faculty: e.target.value })
              }
              className="w-full sm:max-w-sm min-h-[42px] px-3.5 rounded-xl bg-[#F8F9FC] border border-[#E8EAF1] text-xs sm:text-sm font-medium text-[#20243A] focus:outline-none focus:border-[#6C63FF]"
            >
              <option value="Tất cả">Tất cả Khoa / Viện HUST</option>
              {HUST_SCHOOLS.map((school) => (
                <option key={school} value={school}>
                  {school}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
            <span
              data-testid="discover-result-count"
              className="text-xs font-medium text-[#747B91] tabular-nums"
            >
              Có {profiles.length} sinh viên phù hợp
            </span>
            {filterActive && (
              <button
                type="button"
                onClick={onResetFilter}
                className="min-h-[36px] px-3 rounded-xl bg-[#6C63FF]/8 text-xs font-semibold text-[#6C63FF] hover:bg-[#6C63FF]/15 transition-colors"
              >
                Xóa bộ lọc
              </button>
            )}
          </div>
        </div>

        <div
          role="group"
          aria-label="Lọc theo sở thích"
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
        >
          {DISCOVER_INTEREST_FILTERS.map((tag) => {
            const active = filter.interest === tag;
            return (
              <button
                key={tag}
                type="button"
                aria-pressed={active}
                onClick={() => onChangeFilter({ ...filter, interest: tag })}
                className={`min-h-[36px] px-3.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-colors border focus-visible:outline-2 focus-visible:outline-[#6C63FF] ${
                  active
                    ? 'bg-[#6C63FF] text-white border-[#6C63FF]'
                    : 'bg-[#F8F9FC] text-[#747B91] border-[#E8EAF1] hover:text-[#20243A] hover:bg-white'
                }`}
              >
                {tag}
              </button>
            );
          })}
        </div>
      </section>

      {/* Loading State */}
      {isLoading ? (
        <div
          aria-busy="true"
          aria-label="Đang tải danh sách sinh viên HUST"
          className="bg-white rounded-3xl border border-[#E8EAF1] shadow-xs overflow-hidden grid grid-cols-1 md:grid-cols-[340px_1fr] animate-pulse"
        >
          <div className="h-80 md:min-h-[460px] bg-[#EEF0F7]" />
          <div className="p-6 space-y-4">
            <div className="h-5 w-48 bg-[#EEF0F7] rounded-lg" />
            <div className="h-16 w-full bg-[#F8F9FC] rounded-xl" />
            <div className="flex gap-2">
              <div className="h-8 w-20 bg-[#EEF0F7] rounded-full" />
              <div className="h-8 w-24 bg-[#EEF0F7] rounded-full" />
              <div className="h-8 w-20 bg-[#EEF0F7] rounded-full" />
            </div>
            <div className="h-12 w-full bg-[#EEF0F7] rounded-2xl mt-8" />
          </div>
        </div>
      ) : !profile ? (
        /* Empty States (Filtered vs Overall Empty) */
        <div className="bg-white rounded-3xl border border-[#E8EAF1] p-8 text-center shadow-xs space-y-3">
          <h2 className="font-display text-lg font-bold text-[#20243A]">
            {filterActive
              ? 'Không tìm thấy sinh viên phù hợp với bộ lọc này'
              : totalAvailableCount === 0 && hiddenCount > 0
                ? 'Bạn đã ẩn tất cả gợi ý hiện có'
                : 'Chưa tìm thấy sinh viên phù hợp lúc này'}
          </h2>
          <p className="text-sm text-[#747B91] leading-relaxed max-w-md mx-auto">
            {filterActive
              ? 'Thử chọn lại Khoa / Viện hoặc sở thích khác để mở rộng danh sách bạn bè HUST.'
              : 'Bạn có thể khôi phục các gợi ý đã ẩn hoặc ghé Bảng tin cộng đồng HUST để làm quen thêm bạn mới.'}
          </p>
          <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
            {filterActive && (
              <button
                type="button"
                onClick={onResetFilter}
                className="min-h-[46px] px-5 rounded-2xl bg-[#6C63FF] text-white text-sm font-semibold inline-flex items-center gap-2 hover:bg-[#5B52EE]"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Xóa bộ lọc</span>
              </button>
            )}
            {!filterActive && hiddenCount > 0 && (
              <button
                type="button"
                onClick={onRestoreHidden}
                className="min-h-[46px] px-5 rounded-2xl bg-[#6C63FF] text-white text-sm font-semibold inline-flex items-center gap-2 hover:bg-[#5B52EE]"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Khôi phục {hiddenCount} gợi ý đã ẩn</span>
              </button>
            )}
            <button
              type="button"
              onClick={onGoToFeed}
              className="min-h-[46px] px-5 rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] text-[#20243A] text-sm font-semibold hover:border-[#6C63FF]"
            >
              Ghé Bảng tin HUST
            </button>
          </div>
        </div>
      ) : (
        /* Main 2-Column Discover Profile Card */
        <div className="space-y-4">
          <article
            data-testid={`discover-card-${profile.id}`}
            className="bg-white rounded-3xl border border-[#E8EAF1] shadow-sm overflow-hidden grid grid-cols-1 md:grid-cols-[340px_1fr] lg:grid-cols-[360px_1fr]"
          >
            {/* Left Portrait Column — Stable aspect ratio, preserves faces via object-top */}
            <div className="relative aspect-[4/5] sm:aspect-[16/11] md:aspect-auto md:min-h-[470px] bg-[#EEF0F7]">
              <SafeImage
                src={profile.avatar}
                alt={`Ảnh đại diện của ${profile.name}`}
                className="w-full h-full object-cover object-top"
                fallbackLabel={profile.name}
              />
              <div className="absolute inset-x-0 bottom-0 h-36 bg-gradient-to-t from-black/85 via-black/45 to-transparent" />

              {profile.isSimulated && (
                <div className="absolute top-3.5 left-3.5 px-2.5 py-1 rounded-lg bg-black/55 backdrop-blur-xs text-[11px] font-medium text-white">
                  Hồ sơ sinh viên HUST mô phỏng
                </div>
              )}

              <div className="absolute inset-x-5 bottom-5 text-white">
                <div className="flex items-baseline justify-between gap-2">
                  <h2
                    data-testid="discover-profile-name"
                    className="font-display text-2xl font-bold leading-tight"
                  >
                    {profile.name}
                  </h2>
                  <span className="text-xs font-medium text-white/95 shrink-0">
                    {profile.year}
                  </span>
                </div>
                <p className="mt-1 text-xs text-white/95">{profile.university}</p>
                <p className="text-xs text-white/85 mt-0.5 leading-snug">
                  {profile.faculty}
                </p>
              </div>
            </div>

            {/* Right Information & Action Column */}
            <div className="p-5 sm:p-6 flex flex-col justify-between gap-5 min-w-0">
              <div className="space-y-4">
                {/* Shared Interest Header + Relationship Status + Quiet Hide Action */}
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1.5 min-w-0">
                    <p className="text-sm font-semibold text-[#6C63FF] flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 shrink-0" />
                      <span>
                        {sharedCourses.length > 0 && interestOrder.shared.length > 0
                          ? `Cùng môn ${sharedCourses[0]} & ${interestOrder.shared.length} sở thích chung`
                          : sharedCourses.length > 0
                            ? `Cùng học môn ${sharedCourses[0]} tại HUST`
                            : interestOrder.shared.length > 0
                              ? `Bạn và ${profile.name} có ${interestOrder.shared.length} sở thích chung`
                              : 'Cùng là sinh viên Đại học Bách khoa Hà Nội'}
                      </span>
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {statusMeta && friendshipStatus !== 'not_friends' && (
                        <FriendshipStatusBadge
                          status={friendshipStatus}
                          label={statusMeta.label}
                        />
                      )}
                      {friendshipStatus !== 'blocked' && getPresenceForUser && (
                        <PresenceBadge
                          presence={getPresenceForUser(profile.id)}
                          compact
                          showSimulatedLabel={isDemoMode}
                          testId={`discover-presence-${profile.id}`}
                        />
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setConfirmHideProfile(profile)}
                    aria-label={`Ẩn gợi ý của ${profile.name}`}
                    className="min-h-[36px] px-2.5 rounded-xl text-xs font-medium text-[#747B91] hover:text-[#20243A] hover:bg-[#F8F9FC] flex items-center gap-1.5 transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-[#6C63FF]"
                  >
                    <EyeOff className="w-3.5 h-3.5" />
                    <span>Ẩn gợi ý này</span>
                  </button>
                </div>

                {/* Short Bio */}
                <div>
                  <h3 className="text-xs font-semibold text-[#747B91] mb-1">
                    Giới thiệu ngắn
                  </h3>
                  <p className="text-sm text-[#20243A] leading-relaxed">
                    {profile.bio}
                  </p>
                </div>

                {/* Interests (Shared First, Neutral for Non-Shared) */}
                <div>
                  <h3 className="text-xs font-semibold text-[#747B91] mb-2">
                    Sở thích ({profile.interests.length})
                    {interestOrder.shared.length > 0
                      ? ` · ${interestOrder.shared.length} điểm chung ưu tiên`
                      : ''}
                  </h3>
                  <div className="flex flex-wrap gap-1.5">
                    {interestOrder.ordered.map(({ tag, isShared }) => (
                      <span
                        key={tag}
                        className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs ${
                          isShared
                            ? 'bg-[#6C63FF]/12 text-[#6C63FF] font-semibold border border-[#6C63FF]/25'
                            : 'bg-[#F8F9FC] text-[#747B91] font-medium border border-[#E8EAF1]'
                        }`}
                      >
                        {isShared && <Check className="w-3 h-3 shrink-0" />}
                        <span>{tag}</span>
                      </span>
                    ))}
                  </div>
                </div>

                {/* HUST Courses (Highlights Shared Courses First) */}
                {profile.courses && profile.courses.length > 0 && (
                  <div data-testid="discover-profile-courses">
                    <h3 className="text-xs font-semibold text-[#747B91] mb-2 flex items-center gap-1.5">
                      <BookOpen className="w-3.5 h-3.5 text-[#6C63FF]" />
                      <span>
                        Môn học / lớp học ({profile.courses.length})
                        {sharedCourses.length > 0
                          ? ` · ${sharedCourses.length} môn chung`
                          : ''}
                      </span>
                    </h3>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        ...sharedCourses,
                        ...profile.courses.filter(
                          (c) => !sharedCourses.includes(c)
                        ),
                      ].map((course) => {
                        const isSharedCourse = sharedCourses.includes(course);
                        return (
                          <span
                            key={course}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs ${
                              isSharedCourse
                                ? 'bg-[#23B88A]/12 text-[#146C50] font-semibold border border-[#23B88A]/30'
                                : 'bg-[#F8F9FC] text-[#59607A] font-medium border border-[#E8EAF1]'
                            }`}
                          >
                            {isSharedCourse && (
                              <Check className="w-3 h-3 shrink-0" />
                            )}
                            <span>{course}</span>
                          </span>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Connection Purposes */}
                <div>
                  <h3 className="text-xs font-semibold text-[#747B91] mb-1.5">
                    Mục đích kết bạn
                  </h3>
                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {profile.purposes.map((purpose) => (
                      <li
                        key={purpose}
                        className="text-xs text-[#20243A] flex items-center gap-1.5"
                      >
                        <Check className="w-3.5 h-3.5 text-[#23B88A] shrink-0" />
                        <span>{purpose}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Contextual Relationship Status Helper or Error */}
                {actionError && (
                  <div
                    role="alert"
                    className="rounded-2xl bg-[#FF6B81]/10 border border-[#FF6B81]/30 px-3.5 py-2.5 text-xs text-[#B4233C] flex items-center gap-2"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{actionError}</span>
                  </div>
                )}

                {statusMeta && friendshipStatus !== 'not_friends' && (
                  <div className="rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] px-3.5 py-2.5">
                    <p className="text-xs text-[#20243A] leading-relaxed">
                      {statusMeta.helperText}
                    </p>
                  </div>
                )}
              </div>

              {/* Friendship-First Primary CTA & Secondary Action */}
              <div className="pt-3 border-t border-[#E8EAF1] space-y-2.5">
                <FriendshipActionControls
                  profile={profile}
                  status={friendshipStatus}
                  pendingRequest={pendingRequest}
                  inviteEligibility={
                    getInviteEligibility
                      ? getInviteEligibility(profile.id)
                      : undefined
                  }
                  isOffline={isOffline}
                  busyActionKey={busyActionKey}
                  onSendFriendRequest={() => onSendFriendRequest(profile)}
                  onAcceptFriendRequest={onAcceptFriendRequest}
                  onRequestConfirmDecline={(req) => setConfirmDeclineReq(req)}
                  onRequestConfirmCancel={(req) => setConfirmCancelReq(req)}
                  onOpenChat={() => onOpenChat(profile)}
                  onStartFriendChallenge={() => onStartFriendChallenge(profile)}
                  onOpenOfflineIcebreaker={
                    onOpenOfflineIcebreaker
                      ? () => onOpenOfflineIcebreaker(profile)
                      : undefined
                  }
                />

                <button
                  type="button"
                  onClick={() => onViewProfile(profile)}
                  className="w-full min-h-[44px] px-4 rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm font-semibold text-[#20243A] hover:bg-white hover:border-[#6C63FF]/50 transition-colors focus-visible:outline-2 focus-visible:outline-[#6C63FF]"
                >
                  Xem hồ sơ chi tiết
                </button>
              </div>
            </div>
          </article>

          {/* Separated Profile Navigation Controls */}
          <nav
            aria-label="Điều hướng giữa các hồ sơ gợi ý"
            className="bg-white rounded-2xl border border-[#E8EAF1] p-3 shadow-xs space-y-2"
          >
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={onPrev}
                disabled={!bounds.canPrev}
                className="min-h-[44px] px-4 rounded-xl bg-[#F8F9FC] border border-[#E8EAF1] text-xs sm:text-sm font-semibold text-[#20243A] hover:bg-white hover:border-[#6C63FF] disabled:opacity-45 disabled:hover:border-[#E8EAF1] disabled:cursor-not-allowed flex items-center gap-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-[#6C63FF]"
              >
                <ChevronLeft className="w-4 h-4 shrink-0" />
                <span>Hồ sơ trước</span>
              </button>

              <span className="text-xs sm:text-sm font-semibold text-[#747B91] tabular-nums">
                {bounds.counterLabel}
              </span>

              <button
                type="button"
                onClick={onNext}
                disabled={!bounds.canNext}
                className="min-h-[44px] px-4 rounded-xl bg-[#F8F9FC] border border-[#E8EAF1] text-xs sm:text-sm font-semibold text-[#20243A] hover:bg-white hover:border-[#6C63FF] disabled:opacity-45 disabled:hover:border-[#E8EAF1] disabled:cursor-not-allowed flex items-center gap-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-[#6C63FF]"
              >
                <span>Hồ sơ tiếp</span>
                <ChevronRight className="w-4 h-4 shrink-0" />
              </button>
            </div>

            {bounds.boundaryNotice && (
              <p
                role="status"
                className="text-xs text-[#747B91] text-center pt-1 border-t border-[#E8EAF1]"
              >
                {bounds.boundaryNotice}
              </p>
            )}
          </nav>
        </div>
      )}

      {/* Confirmation Modal for Permanent Hide Suggestion */}
      {confirmHideProfile && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Xác nhận ẩn gợi ý của ${confirmHideProfile.name}`}
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
        >
          <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl border border-[#E8EAF1] p-5 sm:p-6 shadow-xl space-y-4">
            <div className="space-y-1.5">
              <h2 className="font-display text-base font-bold text-[#20243A]">
                Ẩn gợi ý của {confirmHideProfile.name}?
              </h2>
              <p className="text-sm text-[#747B91] leading-relaxed">
                Hồ sơ này sẽ được ẩn khỏi danh sách Khám phá hiện tại.{' '}
                {confirmHideProfile.name} sẽ không nhận được thông báo nào.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setConfirmHideProfile(null)}
                className="min-h-[46px] rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm font-semibold text-[#20243A] hover:bg-white"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = confirmHideProfile.id;
                  setConfirmHideProfile(null);
                  onHideSuggestion(id);
                }}
                className="min-h-[46px] rounded-2xl bg-[#20243A] text-white text-sm font-semibold hover:bg-[#313756]"
              >
                Xác nhận ẩn
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal for Decline Received Request */}
      {confirmDeclineReq && profile && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Xác nhận từ chối lời mời kết bạn"
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
        >
          <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl border border-[#E8EAF1] p-6 shadow-xl space-y-4">
            <h2 className="font-display text-base font-bold text-[#20243A]">
              Từ chối lời mời kết bạn của {profile.name}?
            </h2>
            <p className="text-sm text-[#747B91] leading-relaxed">
              Lời mời sẽ được khép lại nhẹ nhàng và hai bạn sẽ chưa trở thành bạn bè.
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmDeclineReq(null)}
                className="min-h-[46px] rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm font-semibold text-[#20243A]"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => {
                  const req = confirmDeclineReq;
                  setConfirmDeclineReq(null);
                  onDeclineFriendRequest(req);
                }}
                className="min-h-[46px] rounded-2xl bg-[#20243A] text-white text-sm font-semibold hover:bg-[#313756]"
              >
                Xác nhận từ chối
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal for Cancel Sent Request */}
      {confirmCancelReq && profile && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Xác nhận hủy lời mời kết bạn"
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
        >
          <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl border border-[#E8EAF1] p-6 shadow-xl space-y-4">
            <h2 className="font-display text-base font-bold text-[#20243A]">
              Hủy lời mời đã gửi tới {profile.name}?
            </h2>
            <p className="text-sm text-[#747B91] leading-relaxed">
              Lời mời kết bạn sẽ bị thu hồi khỏi danh sách chờ của {profile.name}.
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmCancelReq(null)}
                className="min-h-[46px] rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm font-semibold text-[#20243A]"
              >
                Quay lại
              </button>
              <button
                type="button"
                onClick={() => {
                  const req = confirmCancelReq;
                  setConfirmCancelReq(null);
                  onCancelFriendRequest(req);
                }}
                className="min-h-[46px] rounded-2xl bg-[#FF6B81] text-white text-sm font-semibold hover:bg-[#E85B71]"
              >
                Xác nhận hủy
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

interface OtherUserProfileScreenProps {
  profile: StudentProfile | null;
  isUnavailable: boolean;
  isSelfProfile: boolean;
  myInterests: string[];
  friendshipStatus: FriendshipStatus;
  blockRelation?: 'none' | 'blocked_by_me' | 'blocked_by_other';
  pendingRequest: FriendRequestRecord | null;
  presence?: UserPresenceRecord;
  inviteEligibility?: InstantInviteEligibility;
  isDemoMode?: boolean;
  showEmailOnProfile?: boolean;
  isOffline: boolean;
  busyActionKey: string | null;
  actionError?: string;
  onBack: () => void;
  onGoToMyProfile: () => void;
  onOpenBlockedSettings?: () => void;
  onSendFriendRequest: () => void;
  onAcceptFriendRequest: (request: FriendRequestRecord) => void;
  onDeclineFriendRequest: (request: FriendRequestRecord) => void;
  onCancelFriendRequest: (request: FriendRequestRecord) => void;
  onStartFriendChallenge: () => void;
  onOpenOfflineIcebreaker?: () => void;
  onOpenChat: () => void;
  onReportUser?: () => void;
  onBlockUser: () => void;
}

export const OtherUserProfileScreen: React.FC<OtherUserProfileScreenProps> = ({
  profile,
  isUnavailable,
  isSelfProfile,
  myInterests,
  friendshipStatus,
  blockRelation = 'none',
  pendingRequest,
  presence,
  inviteEligibility,
  isDemoMode = false,
  showEmailOnProfile = false,
  isOffline,
  busyActionKey,
  actionError,
  onBack,
  onGoToMyProfile,
  onOpenBlockedSettings,
  onSendFriendRequest,
  onAcceptFriendRequest,
  onDeclineFriendRequest,
  onCancelFriendRequest,
  onStartFriendChallenge,
  onOpenOfflineIcebreaker,
  onOpenChat,
  onReportUser,
  onBlockUser,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [confirmDeclineReq, setConfirmDeclineReq] =
    useState<FriendRequestRecord | null>(null);
  const [confirmCancelReq, setConfirmCancelReq] =
    useState<FriendRequestRecord | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  // Edge state: Viewing own profile
  if (isSelfProfile) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8">
        <div className="bg-white rounded-3xl border border-[#E8EAF1] p-7 text-center shadow-xs space-y-3">
          <h1 className="font-display text-lg font-bold text-[#20243A]">
            Đây là hồ sơ sinh viên của chính bạn
          </h1>
          <p className="text-sm text-[#747B91] max-w-md mx-auto">
            Bạn có thể xem hoặc cập nhật thông tin học tập, môn học và sở thích tại trang Hồ sơ cá nhân.
          </p>
          <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={onBack}
              className="min-h-[46px] px-5 rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm font-semibold text-[#20243A]"
            >
              Quay lại
            </button>
            <button
              type="button"
              onClick={onGoToMyProfile}
              className="min-h-[46px] px-5 rounded-2xl bg-[#6C63FF] text-white text-sm font-semibold hover:bg-[#5B52EE]"
            >
              Mở hồ sơ của tôi
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Edge state: Profile no longer available (hidden, blocked, or missing)
  if (!profile || isUnavailable) {
    const isBlockedByMe = blockRelation === 'blocked_by_me';
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8">
        <div
          data-testid="profile-unavailable-card"
          className="bg-white rounded-3xl border border-[#E8EAF1] p-7 text-center shadow-xs space-y-3"
        >
          <h1 className="font-display text-lg font-bold text-[#20243A]">
            {isBlockedByMe
              ? 'Bạn đã chặn người dùng này'
              : 'Hồ sơ này hiện không khả dụng'}
          </h1>
          <p className="text-sm text-[#747B91] max-w-md mx-auto">
            {isBlockedByMe
              ? 'Hai bên không thể nhắn tin, kết bạn hoặc mời trò chuyện 3 phút. Bạn có thể bỏ chặn trong Cài đặt → Người dùng đã chặn.'
              : 'Hiện không thể liên hệ hoặc xem hồ sơ tài khoản này.'}
          </p>
          <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
            {isBlockedByMe && onOpenBlockedSettings && (
              <button
                type="button"
                onClick={onOpenBlockedSettings}
                className="min-h-[46px] px-5 rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm font-semibold text-[#20243A] hover:border-[#6C63FF]"
              >
                Quản lý danh sách chặn
              </button>
            )}
            <button
              type="button"
              onClick={onBack}
              className="min-h-[46px] px-5 rounded-2xl bg-[#6C63FF] text-white text-sm font-semibold hover:bg-[#5B52EE]"
            >
              Quay lại
            </button>
          </div>
        </div>
      </div>
    );
  }

  const interestOrder = orderInterestsWithSharedFirst(
    myInterests,
    profile.interests
  );
  const statusMeta = getFriendshipStatusMeta(friendshipStatus, profile.name);
  const publicGalleryPhotos = getPublicGalleryPhotosForProfile(profile);
  const allPublicLightboxPhotos: LightboxPhotoItem[] = [
    {
      id: `other-avatar-${profile.id}`,
      url: profile.avatar,
      label: `Ảnh đại diện chính của ${profile.name}`,
      badge: 'Ảnh đại diện chính',
    },
    ...publicGalleryPhotos.map((photo, idx) => ({
      id: photo.id,
      url: photo.url,
      label: photo.caption || photo.fileName || `Ảnh phụ #${idx + 1}`,
      badge: `Ảnh #${idx + 1}`,
    })),
  ];

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 space-y-5">
      <div className="flex items-center justify-between">
        <button
          type="button"
          data-testid="other-profile-back-btn"
          onClick={onBack}
          className="min-h-[44px] px-3 rounded-xl text-sm font-semibold text-[#20243A] hover:bg-white border border-transparent hover:border-[#E8EAF1] flex items-center gap-2 transition-colors focus-visible:outline-2 focus-visible:outline-[#6C63FF]"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Quay lại</span>
        </button>

        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label="Tùy chọn quyền riêng tư"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-[#747B91] hover:bg-white border border-transparent hover:border-[#E8EAF1]"
          >
            <MoreHorizontal className="w-5 h-5" />
          </button>
          {menuOpen && (
            <div className="absolute right-0 top-12 z-30 w-56 bg-white rounded-2xl border border-[#E8EAF1] shadow-lg p-1.5 space-y-0.5">
              {onReportUser && (
                <button
                  type="button"
                  data-testid="other-profile-report-btn"
                  onClick={() => {
                    setMenuOpen(false);
                    onReportUser();
                  }}
                  className="w-full min-h-[44px] px-3 rounded-xl text-left text-xs font-medium text-amber-800 hover:bg-amber-50 flex items-center gap-2"
                >
                  <Flag className="w-4 h-4 shrink-0" />
                  <span>Báo cáo người dùng này</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setConfirmBlock(true);
                }}
                className="w-full min-h-[44px] px-3 rounded-xl text-left text-xs font-medium text-[#B4233C] hover:bg-[#FF6B81]/8 flex items-center gap-2"
              >
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>Ẩn hồ sơ & Chặn người này</span>
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="bg-white rounded-3xl overflow-hidden border border-[#E8EAF1] shadow-xs grid grid-cols-1 md:grid-cols-[340px_1fr]">
        <button
          type="button"
          data-testid="other-profile-avatar-zoom-btn"
          onClick={() => setLightboxIndex(0)}
          aria-label={`Phóng to ảnh đại diện của ${profile.name}`}
          className="relative aspect-[4/5] md:aspect-auto md:min-h-[460px] bg-[#EEF0F7] text-left group overflow-hidden"
        >
          <SafeImage
            src={profile.avatar}
            alt={profile.name}
            className="w-full h-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.02]"
            fallbackLabel={profile.name}
          />
          <div className="absolute inset-x-0 bottom-0 h-36 bg-gradient-to-t from-black/85 via-black/45 to-transparent" />
          {profile.isSimulated && (
            <div className="absolute top-3.5 left-3.5 px-2.5 py-1 rounded-lg bg-black/55 backdrop-blur-xs text-[11px] font-medium text-white">
              Hồ sơ sinh viên HUST mô phỏng
            </div>
          )}
          <span className="absolute top-3.5 right-3.5 px-2.5 py-1 rounded-lg bg-black/55 backdrop-blur-xs text-[11px] font-medium text-white flex items-center gap-1">
            <ZoomIn className="w-3 h-3" />
            <span>
              {allPublicLightboxPhotos.length > 1
                ? `${allPublicLightboxPhotos.length} ảnh`
                : 'Xem ảnh'}
            </span>
          </span>
          <div className="absolute inset-x-5 bottom-5 text-white">
            <h1 className="font-display text-2xl font-bold">{profile.name}</h1>
            <p className="text-xs text-white/95 mt-1">{profile.year}</p>
            <p className="text-xs text-white/85 mt-0.5 leading-snug">
              {profile.university} · {profile.faculty}
            </p>
          </div>
        </button>

        <div className="p-6 flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="rounded-2xl bg-[#6C63FF]/8 p-4 flex-1 min-w-0">
                <p className="text-xs font-semibold text-[#6C63FF] flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>Lý do gợi ý</span>
                </p>
                <p className="mt-1 text-xs text-[#20243A] leading-relaxed">
                  {profile.matchReason}
                </p>
              </div>
            </div>

            {(friendshipStatus !== 'not_friends' || presence) && (
              <div className="flex flex-wrap items-center gap-2">
                {friendshipStatus !== 'not_friends' && (
                  <FriendshipStatusBadge
                    status={friendshipStatus}
                    label={statusMeta.label}
                  />
                )}
                {presence && (
                  <PresenceBadge
                    presence={presence}
                    showSimulatedLabel={isDemoMode}
                    testId={`profile-presence-${profile.id}`}
                  />
                )}
              </div>
            )}

            <div>
              <h2 className="text-xs font-semibold text-[#747B91]">
                Giới thiệu bản thân
              </h2>
              <p className="mt-1 text-sm text-[#20243A] leading-relaxed">
                {profile.bio}
              </p>
              {showEmailOnProfile && profile.email && (
                <p
                  data-testid="other-profile-email"
                  className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[#F8F9FC] border border-[#E8EAF1] text-xs font-medium text-[#20243A]"
                >
                  <span>Email HUST:</span>
                  <span className="text-[#6C63FF]">{profile.email}</span>
                </p>
              )}
            </div>

            {profile.courses && profile.courses.length > 0 && (
              <div className="border-t border-[#E8EAF1] pt-3.5">
                <h2 className="text-xs font-semibold text-[#747B91] flex items-center gap-1.5">
                  <BookOpen className="w-3.5 h-3.5 text-[#6C63FF]" />
                  <span>Môn học / lớp học ({profile.courses.length})</span>
                </h2>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {profile.courses.map((course) => (
                    <span
                      key={course}
                      className="px-2.5 py-1 rounded-full text-xs font-medium bg-[#F8F9FC] border border-[#E8EAF1] text-[#20243A]"
                    >
                      {course}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="border-t border-[#E8EAF1] pt-3.5">
              <h2 className="text-xs font-semibold text-[#747B91]">
                Sở thích chung ({interestOrder.shared.length}) · Tổng{' '}
                {profile.interests.length} sở thích
              </h2>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {interestOrder.ordered.map(({ tag, isShared }) => (
                  <span
                    key={tag}
                    className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs ${
                      isShared
                        ? 'bg-[#6C63FF]/12 text-[#6C63FF] font-semibold border border-[#6C63FF]/25'
                        : 'bg-[#F8F9FC] text-[#747B91] border border-[#E8EAF1] font-medium'
                    }`}
                  >
                    {isShared && <Check className="w-3 h-3 shrink-0" />}
                    <span>{tag}</span>
                  </span>
                ))}
              </div>
            </div>

            <div className="border-t border-[#E8EAF1] pt-3.5">
              <h2 className="text-xs font-semibold text-[#747B91]">
                Mục đích tìm bạn
              </h2>
              <ul className="mt-2 space-y-1.5">
                {profile.purposes.map((p) => (
                  <li
                    key={p}
                    className="text-xs text-[#20243A] flex items-center gap-2"
                  >
                    <Check className="w-3.5 h-3.5 text-[#23B88A] shrink-0" />
                    <span>{p}</span>
                  </li>
                ))}
              </ul>
            </div>

            {publicGalleryPhotos.length > 0 && (
              <div
                data-testid="other-profile-public-gallery"
                className="border-t border-[#E8EAF1] pt-3.5 space-y-2"
              >
                <h2 className="text-xs font-semibold text-[#747B91]">
                  Thư viện ảnh công khai ({publicGalleryPhotos.length})
                </h2>
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                  {publicGalleryPhotos.map((photo, idx) => (
                    <button
                      key={photo.id}
                      type="button"
                      data-testid={`other-profile-gallery-thumb-${idx}`}
                      onClick={() => setLightboxIndex(idx + 1)}
                      aria-label={`Xem ảnh ${idx + 1} của ${profile.name}`}
                      className="relative aspect-square rounded-2xl overflow-hidden border border-[#E8EAF1] bg-[#EEF0F7] group hover:border-[#6C63FF] transition-colors"
                    >
                      <SafeImage
                        src={photo.url}
                        alt={photo.caption || photo.fileName || `Ảnh ${idx + 1}`}
                        className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.04]"
                      />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {actionError && (
              <div
                role="alert"
                className="rounded-2xl bg-[#FF6B81]/10 border border-[#FF6B81]/30 p-3 text-xs text-[#B4233C] flex items-center gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{actionError}</span>
              </div>
            )}

            <div className="rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] p-3.5">
              <p className="text-xs text-[#20243A] leading-relaxed">
                {statusMeta.helperText}
              </p>
            </div>
          </div>

          {/* Synchronized 5-state Friendship Actions in Profile */}
          <div className="pt-3 border-t border-[#E8EAF1]">
            <FriendshipActionControls
              profile={profile}
              status={friendshipStatus}
              pendingRequest={pendingRequest}
              inviteEligibility={inviteEligibility}
              isOffline={isOffline}
              busyActionKey={busyActionKey}
              onSendFriendRequest={onSendFriendRequest}
              onAcceptFriendRequest={onAcceptFriendRequest}
              onRequestConfirmDecline={(req) => setConfirmDeclineReq(req)}
              onRequestConfirmCancel={(req) => setConfirmCancelReq(req)}
              onOpenChat={onOpenChat}
              onStartFriendChallenge={onStartFriendChallenge}
              onOpenOfflineIcebreaker={onOpenOfflineIcebreaker}
            />
          </div>
        </div>
      </div>

      {/* Lightbox Modal for Viewing Profile & Public Gallery Photos */}
      {lightboxIndex !== null && allPublicLightboxPhotos.length > 0 && (
        <PhotoLightboxModal
          photos={allPublicLightboxPhotos}
          initialIndex={lightboxIndex}
          title={profile.name}
          onClose={() => setLightboxIndex(null)}
        />
      )}

      {/* Block Confirmation Dialog */}
      {confirmBlock && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Xác nhận ẩn và chặn ${profile.name}`}
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
        >
          <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl border border-[#E8EAF1] p-6 shadow-xl space-y-4">
            <h2 className="font-display text-base font-bold text-[#20243A]">
              Ẩn hồ sơ & chặn {profile.name}?
            </h2>
            <p className="text-sm text-[#747B91] leading-relaxed">
              Bạn sẽ không thấy hồ sơ, lời mời kết bạn và bài viết của{' '}
              {profile.name} nữa.
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmBlock(false)}
                className="min-h-[46px] rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm font-semibold text-[#20243A]"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmBlock(false);
                  onBlockUser();
                }}
                className="min-h-[46px] rounded-2xl bg-[#FF6B81] text-white text-sm font-semibold hover:bg-[#E85B71]"
              >
                Xác nhận
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Decline Confirmation Dialog */}
      {confirmDeclineReq && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Xác nhận từ chối lời mời kết bạn"
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
        >
          <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl border border-[#E8EAF1] p-6 shadow-xl space-y-4">
            <h2 className="font-display text-base font-bold text-[#20243A]">
              Từ chối lời mời kết bạn của {profile.name}?
            </h2>
            <p className="text-sm text-[#747B91] leading-relaxed">
              Lời mời sẽ được khép lại nhẹ nhàng và hai bạn sẽ chưa trở thành bạn bè.
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmDeclineReq(null)}
                className="min-h-[46px] rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm font-semibold text-[#20243A]"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => {
                  const req = confirmDeclineReq;
                  setConfirmDeclineReq(null);
                  onDeclineFriendRequest(req);
                }}
                className="min-h-[46px] rounded-2xl bg-[#20243A] text-white text-sm font-semibold hover:bg-[#313756]"
              >
                Xác nhận từ chối
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cancel Sent Request Confirmation Dialog */}
      {confirmCancelReq && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Xác nhận hủy lời mời kết bạn"
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
        >
          <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl border border-[#E8EAF1] p-6 shadow-xl space-y-4">
            <h2 className="font-display text-base font-bold text-[#20243A]">
              Hủy lời mời đã gửi tới {profile.name}?
            </h2>
            <p className="text-sm text-[#747B91] leading-relaxed">
              Lời mời kết bạn sẽ bị thu hồi khỏi danh sách chờ của {profile.name}.
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmCancelReq(null)}
                className="min-h-[46px] rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm font-semibold text-[#20243A]"
              >
                Quay lại
              </button>
              <button
                type="button"
                onClick={() => {
                  const req = confirmCancelReq;
                  setConfirmCancelReq(null);
                  onCancelFriendRequest(req);
                }}
                className="min-h-[46px] rounded-2xl bg-[#FF6B81] text-white text-sm font-semibold hover:bg-[#E85B71]"
              >
                Xác nhận hủy
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
