import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  addFeedComment,
  createFeedPost,
  createInitialDemoFeedPosts,
  deleteFeedComment,
  deleteFeedPost,
  editFeedPost,
  FEED_COMMENT_MAX_LENGTH,
  FEED_POST_MAX_LENGTH,
  isDuplicatePostSubmission,
  projectFeedPostsForViewer,
  sanitizeDemoFeedPosts,
  togglePostInterestForUser,
  validateFeedCommentDraft,
  validateFeedPostDraft,
} from './feedLogic';
import {
  createInitialDemoFriendshipState,
  DEMO_ACCOUNT_PROFILES,
  parsePersistedDemoSnapshot,
  serializeDemoSnapshot,
} from './friendshipLogic';
import { createInitialDemoRealtimeState } from './presenceInviteLogic';
import { createInitialDemoMessagingState } from './messagingLogic';

describe('feedLogic — Community Feed CRUD, validation, ownership & Demo A ↔ B', () => {
  it('validates empty, too short, too long, and valid post drafts', () => {
    assert.equal(validateFeedPostDraft('   ', 'Học nhóm').valid, false);
    assert.equal(validateFeedPostDraft('Ngắn', 'Học nhóm').valid, false);
    assert.equal(
      validateFeedPostDraft('a'.repeat(FEED_POST_MAX_LENGTH + 1), 'Học nhóm').valid,
      false
    );
    const ok = validateFeedPostDraft(
      'Chiều thứ 6 có bạn nào học thư viện Tạ Quang Bửu cùng không?',
      'Học nhóm'
    );
    assert.equal(ok.valid, true);
  });

  it('validates comment drafts for empty and max length', () => {
    assert.equal(validateFeedCommentDraft('   ').valid, false);
    assert.equal(
      validateFeedCommentDraft('x'.repeat(FEED_COMMENT_MAX_LENGTH + 1)).valid,
      false
    );
    assert.equal(validateFeedCommentDraft('Mình tham gia với nhé!').valid, true);
  });

  it('prevents rapid duplicate post submissions by the same author', () => {
    const now = 1_700_000_000_000;
    const author = DEMO_ACCOUNT_PROFILES['demo-a'];
    const created = createFeedPost(
      [],
      {
        authorId: author.id,
        authorName: author.name,
        authorAvatar: author.avatar,
        authorMeta: `${author.year} · HUST`,
        content: 'Tìm bạn chơi cầu lông ở sân Bách Khoa cuối tuần này',
        tag: 'Thể thao',
      },
      now
    );
    assert.equal(created.ok, true);
    assert.equal(
      isDuplicatePostSubmission(
        created.posts,
        author.id,
        '  tìm bạn chơi cầu lông ở sân Bách Khoa cuối tuần này  ',
        'Thể thao',
        now + 5_000
      ),
      true
    );
    assert.equal(
      isDuplicatePostSubmission(
        created.posts,
        'demo-b',
        'Tìm bạn chơi cầu lông ở sân Bách Khoa cuối tuần này',
        'Thể thao',
        now + 5_000
      ),
      false
    );
  });

  it('enforces owner-only edit and delete permissions on posts', () => {
    const now = 1_700_000_000_000;
    const demoA = DEMO_ACCOUNT_PROFILES['demo-a'];
    const created = createFeedPost(
      [],
      {
        authorId: demoA.id,
        authorName: demoA.name,
        authorAvatar: demoA.avatar,
        authorMeta: `${demoA.year} · HUST`,
        content: 'Ai muốn đi học nhóm Giải tích ở tầng 4 TQB chiều nay không?',
        tag: 'Học nhóm',
      },
      now
    );
    assert.equal(created.ok, true);
    const postId = created.post!.id;

    // Demo B cannot edit Demo A's post
    const forbiddenEdit = editFeedPost(
      created.posts,
      postId,
      'demo-b',
      {
        content: 'Nội dung sửa trái phép từ tài khoản khác',
        tag: 'Học nhóm',
      },
      now + 1000
    );
    assert.equal(forbiddenEdit.ok, false);
    assert.match(forbiddenEdit.error || '', /do chính mình/i);

    // Demo A can edit their own post
    const ownerEdit = editFeedPost(
      created.posts,
      postId,
      'demo-a',
      {
        content: 'Cập nhật: học nhóm Giải tích tầng 4 TQB lúc 14h30 nhé!',
        tag: 'Học nhóm',
      },
      now + 2000
    );
    assert.equal(ownerEdit.ok, true);
    assert.equal(ownerEdit.post?.isEdited, true);
    assert.equal(
      ownerEdit.post?.content,
      'Cập nhật: học nhóm Giải tích tầng 4 TQB lúc 14h30 nhé!'
    );

    // Demo B cannot delete Demo A's post
    const forbiddenDelete = deleteFeedPost(ownerEdit.posts, postId, 'demo-b');
    assert.equal(forbiddenDelete.ok, false);

    // Demo A can delete their own post
    const ownerDelete = deleteFeedPost(ownerEdit.posts, postId, 'demo-a');
    assert.equal(ownerDelete.ok, true);
    assert.equal(ownerDelete.posts.length, 0);
  });

  it('tracks per-viewer interest toggles independently across Demo A and Demo B', () => {
    const now = 1_700_000_000_000;
    const base = createInitialDemoFeedPosts(now);
    const targetId = base[0].id;
    const initialCount = projectFeedPostsForViewer(base, 'demo-b', [], now)[0]
      .interestCount;

    const toggledOn = togglePostInterestForUser(base, targetId, 'demo-b');
    assert.equal(toggledOn.isNowInterested, true);
    const bViewOn = projectFeedPostsForViewer(
      toggledOn.posts,
      'demo-b',
      [],
      now
    )[0];
    const aView = projectFeedPostsForViewer(
      toggledOn.posts,
      'demo-a',
      [],
      now
    )[0];
    assert.equal(bViewOn.interestedByMe, true);
    assert.equal(bViewOn.interestCount, initialCount + 1);
    assert.equal(aView.interestedByMe, false);

    const toggledOff = togglePostInterestForUser(
      toggledOn.posts,
      targetId,
      'demo-b'
    );
    assert.equal(toggledOff.isNowInterested, false);
    const bViewOff = projectFeedPostsForViewer(
      toggledOff.posts,
      'demo-b',
      [],
      now
    )[0];
    assert.equal(bViewOff.interestedByMe, false);
    assert.equal(bViewOff.interestCount, initialCount);
  });

  it('allows adding comments and enforces owner-only comment deletion', () => {
    const now = 1_700_000_000_000;
    const demoA = DEMO_ACCOUNT_PROFILES['demo-a'];
    const demoB = DEMO_ACCOUNT_PROFILES['demo-b'];
    const created = createFeedPost(
      [],
      {
        authorId: demoA.id,
        authorName: demoA.name,
        authorAvatar: demoA.avatar,
        authorMeta: `${demoA.year} · HUST`,
        content: 'Có bạn nào muốn tập chạy bộ quanh hồ Bảy Mẫu sáng chủ nhật không?',
        tag: 'Thể thao',
      },
      now
    );
    const postId = created.post!.id;

    const added = addFeedComment(
      created.posts,
      postId,
      {
        authorId: demoB.id,
        authorName: demoB.name,
        authorAvatar: demoB.avatar,
        text: 'Mình đăng ký 1 slot nhé!',
      },
      now + 5000
    );
    assert.equal(added.ok, true);
    assert.equal(added.comment?.authorId, 'demo-b');

    // Demo A cannot delete Demo B's comment
    const denied = deleteFeedComment(
      added.posts,
      postId,
      added.comment!.id,
      'demo-a'
    );
    assert.equal(denied.ok, false);

    // Demo B can delete their own comment
    const removed = deleteFeedComment(
      added.posts,
      postId,
      added.comment!.id,
      'demo-b'
    );
    assert.equal(removed.ok, true);
    assert.equal(removed.posts[0].comments.length, 0);
  });

  it('filters out posts and comments from blocked users and persists cleanly in Demo snapshot', () => {
    const now = 1_700_000_000_000;
    const demoA = DEMO_ACCOUNT_PROFILES['demo-a'];
    const demoB = DEMO_ACCOUNT_PROFILES['demo-b'];
    const postRes = createFeedPost(
      [],
      {
        authorId: demoA.id,
        authorName: demoA.name,
        authorAvatar: demoA.avatar,
        authorMeta: `${demoA.year} · HUST`,
        content: 'Chia sẻ kinh nghiệm chọn lớp học phần kỳ mới ở SoICT.',
        tag: 'Học nhóm',
      },
      now
    );
    const withComment = addFeedComment(
      postRes.posts,
      postRes.post!.id,
      {
        authorId: demoB.id,
        authorName: demoB.name,
        authorAvatar: demoB.avatar,
        text: 'Cảm ơn bạn nhiều nha!',
      },
      now + 1000
    );

    // If demo-a blocks demo-b, demo-b's comment is hidden
    const projectedForA = projectFeedPostsForViewer(
      withComment.posts,
      'demo-a',
      ['demo-b'],
      now + 2000
    );
    assert.equal(projectedForA.length, 1);
    assert.equal(projectedForA[0].comments.length, 0);

    // If demo-b blocks demo-a, demo-a's post is hidden
    const projectedForB = projectFeedPostsForViewer(
      withComment.posts,
      'demo-b',
      ['demo-a'],
      now + 2000
    );
    assert.equal(projectedForB.length, 0);

    // Roundtrip Demo snapshot persistence
    const serialized = serializeDemoSnapshot({
      enabled: true,
      activePersona: 'demo-a',
      state: createInitialDemoFriendshipState(now),
      realtime: createInitialDemoRealtimeState(now),
      messaging: createInitialDemoMessagingState(),
      demoProfiles: {
        'demo-a': {
          name: demoA.name,
          year: demoA.year,
          faculty: demoA.faculty,
          courses: demoA.courses || [],
          interests: demoA.interests,
          purposes: demoA.purposes,
          bio: demoA.bio,
          showGalleryOnPublicProfile: true,
          privacy: { showInDiscover: true, allowChallengeInvites: false },
          updatedAt: now,
        },
        'demo-b': {
          name: demoB.name,
          year: demoB.year,
          faculty: demoB.faculty,
          courses: demoB.courses || [],
          interests: demoB.interests,
          purposes: demoB.purposes,
          bio: demoB.bio,
          showGalleryOnPublicProfile: false,
          privacy: { showInDiscover: false, showEmailOnProfile: true },
          updatedAt: now,
        },
      },
      feedPosts: withComment.posts,
      appNotifications: [],
    });
    const parsed = parsePersistedDemoSnapshot(serialized);
    assert.ok(parsed);
    assert.equal(parsed.feedPosts?.length, 1);
    assert.equal(parsed.feedPosts?.[0].comments.length, 1);
    assert.equal(parsed.demoProfiles?.['demo-b']?.privacy?.showInDiscover, false);
    assert.equal(parsed.demoProfiles?.['demo-b']?.privacy?.showEmailOnProfile, true);
    assert.equal(
      parsed.demoProfiles?.['demo-a']?.privacy?.allowChallengeInvites,
      false
    );
    assert.equal(sanitizeDemoFeedPosts('invalid'), undefined);
  });
});
