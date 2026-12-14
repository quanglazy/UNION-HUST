import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getNotificationsForViewer,
  getUnreadNotificationCount,
  markAllAppNotificationsRead,
  markAppNotificationRead,
  pushAppNotification,
  resolveNotificationNavigation,
  sanitizeDemoNotifications,
} from './notificationLogic';
import { createInitialDemoFeedPosts } from './feedLogic';
import {
  createInitialDemoRealtimeState,
  sendInstantChatInvite,
  sendOfflineIcebreakerCard,
} from './presenceInviteLogic';
import {
  blockUserInState,
  createInitialDemoFriendshipState,
} from './friendshipLogic';
import { AppNotificationItem } from '../types/union';

describe('notificationLogic — Unified Notification Center & graceful target resolution', () => {
  it('suppresses self-notifications and deduplicates by dedupeKey', () => {
    const now = 1_700_000_000_000;
    const selfRes = pushAppNotification(
      [],
      {
        dedupeKey: 'self:p1',
        recipientId: 'demo-a',
        actorId: 'demo-a',
        type: 'feed_comment',
        title: 'Tự bình luận',
        body: 'Không nên tạo thông báo',
        target: { kind: 'feed_post', targetId: 'p1' },
      },
      now
    );
    assert.equal(selfRes.length, 0);

    const first = pushAppNotification(
      [],
      {
        dedupeKey: 'interest:p1:demo-b',
        recipientId: 'demo-a',
        actorId: 'demo-b',
        type: 'feed_interest',
        title: 'Quang Huy quan tâm bài viết của bạn',
        body: 'Bài viết đã nhận thêm lượt quan tâm.',
        target: { kind: 'feed_post', targetId: 'p1' },
      },
      now
    );
    assert.equal(first.length, 1);

    const dup = pushAppNotification(
      first,
      {
        dedupeKey: 'interest:p1:demo-b',
        recipientId: 'demo-a',
        actorId: 'demo-b',
        type: 'feed_interest',
        title: 'Quang Huy quan tâm bài viết của bạn',
        body: 'Bài viết đã nhận thêm lượt quan tâm.',
        target: { kind: 'feed_post', targetId: 'p1' },
      },
      now + 5000
    );
    assert.equal(dup.length, 1);
  });

  it('counts unread notifications per viewer, marks read & mark-all-read, and hides blocked actors', () => {
    const now = 1_700_000_000_000;
    let list: AppNotificationItem[] = [];
    list = pushAppNotification(
      list,
      {
        dedupeKey: 'fr:demo-b->demo-a',
        recipientId: 'demo-a',
        actorId: 'demo-b',
        type: 'friend_request_received',
        title: 'Quang Huy gửi lời mời kết bạn',
        body: 'Mở tab Lời mời để xem.',
        target: { kind: 'friend_requests' },
      },
      now
    );
    list = pushAppNotification(
      list,
      {
        dedupeKey: 'msg:1',
        recipientId: 'demo-a',
        actorId: 'demo-b',
        type: 'direct_message_received',
        title: 'Tin nhắn mới từ Quang Huy',
        body: 'Chào Minh Anh!',
        target: { kind: 'messages', partnerId: 'demo-b' },
      },
      now + 1000
    );
    list = pushAppNotification(
      list,
      {
        dedupeKey: 'comment:1',
        recipientId: 'demo-b',
        actorId: 'demo-a',
        type: 'feed_comment',
        title: 'Minh Anh bình luận bài viết của bạn',
        body: 'Hay quá!',
        target: { kind: 'feed_post', targetId: 'post-1' },
      },
      now + 2000
    );

    assert.equal(getUnreadNotificationCount(list, 'demo-a', []), 2);
    assert.equal(getUnreadNotificationCount(list, 'demo-b', []), 1);
    assert.equal(getUnreadNotificationCount(list, 'demo-a', ['demo-b']), 0);

    const firstId = getNotificationsForViewer(list, 'demo-a', [])[0].id;
    const afterOneRead = markAppNotificationRead(list, firstId, 'demo-a');
    assert.equal(getUnreadNotificationCount(afterOneRead, 'demo-a', []), 1);

    const afterAllRead = markAllAppNotificationsRead(afterOneRead, 'demo-a');
    assert.equal(getUnreadNotificationCount(afterAllRead, 'demo-a', []), 0);
    // Demo B's notification remains unread
    assert.equal(getUnreadNotificationCount(afterAllRead, 'demo-b', []), 1);
  });

  it('resolves valid targets and gracefully handles deleted posts, expired invites, and blocked actors', () => {
    const now = 1_700_000_000_000;
    const feedPosts = createInitialDemoFeedPosts(now);
    const realtime = createInitialDemoRealtimeState(now);
    const friendship = createInitialDemoFriendshipState(now);

    // 1. Deleted feed post
    const deletedPostNotif: AppNotificationItem = {
      id: 'n-del-post',
      dedupeKey: 'del-post',
      recipientId: 'demo-a',
      actorId: 'demo-b',
      type: 'feed_comment',
      title: 'Bình luận mới',
      body: 'Test',
      tone: 'info',
      createdAt: now,
      read: false,
      target: { kind: 'feed_post', targetId: 'non-existent-post' },
    };
    const deletedRes = resolveNotificationNavigation(deletedPostNotif, {
      viewerId: 'demo-a',
      feedPosts,
      friendshipState: friendship,
      realtimeState: realtime,
      now,
    });
    assert.equal(deletedRes.valid, false);
    assert.match(deletedRes.fallbackNotice || '', /không còn tồn tại/i);
    assert.equal(deletedRes.targetScreen, 'screen03');

    // 2. Existing feed post
    const validPostNotif: AppNotificationItem = {
      ...deletedPostNotif,
      id: 'n-ok-post',
      dedupeKey: 'ok-post',
      target: { kind: 'feed_post', targetId: feedPosts[0].id },
    };
    const validPostRes = resolveNotificationNavigation(validPostNotif, {
      viewerId: 'demo-a',
      feedPosts,
      friendshipState: friendship,
      realtimeState: realtime,
      now,
    });
    assert.equal(validPostRes.valid, true);
    assert.equal(validPostRes.targetScreen, 'screen03');
    assert.equal(validPostRes.focusPostId, feedPosts[0].id);

    // 3. Expired 3-minute challenge invite
    const sent = sendInstantChatInvite(
      realtime,
      friendship,
      'demo-a',
      'demo-b',
      'Quang Huy',
      now
    );
    assert.equal(sent.ok, true);
    const inviteNotif: AppNotificationItem = {
      id: 'n-inv',
      dedupeKey: 'inv-1',
      recipientId: 'demo-b',
      actorId: 'demo-a',
      type: 'challenge_invite_received',
      title: 'Lời mời trò chuyện 3 phút',
      body: 'Mời bạn trò chuyện',
      tone: 'info',
      createdAt: now,
      read: false,
      target: {
        kind: 'challenge_invite',
        targetId: sent.invite!.id,
        partnerId: 'demo-a',
      },
    };
    const expiredRes = resolveNotificationNavigation(inviteNotif, {
      viewerId: 'demo-b',
      feedPosts,
      friendshipState: friendship,
      realtimeState: sent.state,
      now: sent.invite!.expiresAt + 5_000,
    });
    assert.equal(expiredRes.valid, false);
    assert.match(expiredRes.fallbackNotice || '', /hết hạn/i);

    // 4. Active offline icebreaker card
    const cardSent = sendOfflineIcebreakerCard(
      realtime,
      friendship,
      {
        senderId: 'demo-a',
        receiverId: 'demo-b',
        senderName: 'Minh Anh',
        receiverName: 'Quang Huy',
        question: 'Góc học tập yêu thích của bạn ở HUST?',
        category: 'Đời sống HUST',
        senderAnswer: 'Mình thích tầng 4 thư viện Tạ Quang Bửu!',
      },
      now
    );
    assert.equal(cardSent.ok, true);
    const cardNotif: AppNotificationItem = {
      id: 'n-card',
      dedupeKey: 'card-1',
      recipientId: 'demo-b',
      actorId: 'demo-a',
      type: 'icebreaker_received',
      title: 'Thẻ câu hỏi mở lời mới',
      body: 'Góc học tập yêu thích của bạn ở HUST?',
      tone: 'info',
      createdAt: now,
      read: false,
      target: {
        kind: 'discover_icebreakers',
        targetId: cardSent.card!.id,
        partnerId: 'demo-a',
      },
    };
    const cardRes = resolveNotificationNavigation(cardNotif, {
      viewerId: 'demo-b',
      feedPosts,
      friendshipState: friendship,
      realtimeState: cardSent.state,
      now,
    });
    assert.equal(cardRes.valid, true);
    assert.equal(cardRes.targetScreen, 'screen04');

    // 5. Blocked actor
    const blockedFriendship = blockUserInState(
      friendship,
      'demo-a',
      'demo-b',
      now
    );
    const blockedRes = resolveNotificationNavigation(validPostNotif, {
      viewerId: 'demo-a',
      feedPosts,
      friendshipState: blockedFriendship,
      realtimeState: realtime,
      now,
    });
    assert.equal(blockedRes.valid, false);
    assert.match(blockedRes.fallbackNotice || '', /chặn/i);

    // 6. Sanitization of corrupted storage
    assert.equal(sanitizeDemoNotifications(null), undefined);
  });

  it('Đợt 10.1: supports challenge_decision_closed deduplication, persistence sanitization, and safe challenge_result navigation', () => {
    const now = 1_700_000_000_000;
    const feedPosts = createInitialDemoFeedPosts(now);
    const realtime = createInitialDemoRealtimeState(now);
    const friendship = createInitialDemoFriendshipState(now);

    let list: AppNotificationItem[] = [];
    list = pushAppNotification(
      list,
      {
        dedupeKey: 'challenge-decision-final:room-1:demo-a',
        recipientId: 'demo-a',
        actorId: 'demo-b',
        actorName: 'Quang Huy',
        type: 'challenge_decision_closed',
        title: 'Phiên kết nối sau Thử thách 3 phút đã khép lại',
        body: 'Hai bạn chưa có sự đồng thuận để tiếp tục kết nối sau phiên trò chuyện với Quang Huy.',
        tone: 'neutral',
        target: { kind: 'challenge_result', targetId: 'room-1', partnerId: 'demo-b' },
      },
      now
    );
    // Repeated emission (e.g. after F5 / persona switch) MUST NOT duplicate
    list = pushAppNotification(
      list,
      {
        dedupeKey: 'challenge-decision-final:room-1:demo-a',
        recipientId: 'demo-a',
        actorId: 'demo-b',
        actorName: 'Quang Huy',
        type: 'challenge_decision_closed',
        title: 'Phiên kết nối sau Thử thách 3 phút đã khép lại',
        body: 'Hai bạn chưa có sự đồng thuận để tiếp tục kết nối sau phiên trò chuyện với Quang Huy.',
        tone: 'neutral',
        target: { kind: 'challenge_result', targetId: 'room-1', partnerId: 'demo-b' },
      },
      now + 5_000
    );
    assert.equal(list.length, 1);
    assert.equal(getUnreadNotificationCount(list, 'demo-a', []), 1);

    // Survives storage sanitization
    const sanitized = sanitizeDemoNotifications(JSON.parse(JSON.stringify(list)));
    assert.ok(sanitized);
    assert.equal(sanitized.length, 1);
    assert.equal(sanitized[0].type, 'challenge_decision_closed');

    // Navigating when room no longer active falls back cleanly to Discover (never broken chat)
    const fallbackRes = resolveNotificationNavigation(sanitized[0], {
      viewerId: 'demo-a',
      feedPosts,
      friendshipState: friendship,
      realtimeState: realtime,
      now,
    });
    assert.equal(fallbackRes.valid, false);
    assert.equal(fallbackRes.targetScreen, 'screen04');
  });
});

