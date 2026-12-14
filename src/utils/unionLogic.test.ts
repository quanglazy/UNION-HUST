import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateMutualConnection,
  filterFeedPosts,
  formatCountdown,
  getSharedInterests,
  hasMinimumInterests,
  toggleInterestSelection,
  toggleLightReaction,
} from './unionLogic';
import { FeedPost, MomentReaction } from '../types/union';

test('toggleInterestSelection allows selecting more than 3 tags and toggles removal', () => {
  let tags: string[] = [];
  tags = toggleInterestSelection(tags, 'Xem phim');
  tags = toggleInterestSelection(tags, 'Âm nhạc');
  tags = toggleInterestSelection(tags, 'Cầu lông');
  tags = toggleInterestSelection(tags, 'Lập trình');
  tags = toggleInterestSelection(tags, 'Nhiếp ảnh');
  assert.deepEqual(tags, ['Xem phim', 'Âm nhạc', 'Cầu lông', 'Lập trình', 'Nhiếp ảnh']);
  assert.equal(hasMinimumInterests(tags, 3), true);

  // Toggling an existing tag removes it
  const afterRemove = toggleInterestSelection(tags, 'Âm nhạc');
  assert.deepEqual(afterRemove, ['Xem phim', 'Cầu lông', 'Lập trình', 'Nhiếp ảnh']);

  // Below minimum 3 returns false
  assert.equal(hasMinimumInterests(['Xem phim', 'Âm nhạc'], 3), false);
});

test('getSharedInterests calculates overlapping tags accurately', () => {
  const shared = getSharedInterests(
    ['Xem phim', 'Âm nhạc', 'Cầu lông', 'Lập trình'],
    ['Âm nhạc', 'Nhiếp ảnh', 'Cầu lông', 'Lập trình']
  );
  assert.deepEqual(shared, ['Âm nhạc', 'Cầu lông', 'Lập trình']);
});

test('formatCountdown formats seconds cleanly and clamps below zero', () => {
  assert.equal(formatCountdown(180), '03:00');
  assert.equal(formatCountdown(65), '01:05');
  assert.equal(formatCountdown(5), '00:05');
  assert.equal(formatCountdown(0), '00:00');
  assert.equal(formatCountdown(-12), '00:00');
});

test('evaluateMutualConnection requires explicit consent from both users', () => {
  assert.equal(evaluateMutualConnection('connect', 'undecided'), 'pending');
  assert.equal(evaluateMutualConnection('undecided', 'connect'), 'pending');
  assert.equal(evaluateMutualConnection('connect', 'connect'), 'mutual_connected');
  assert.equal(evaluateMutualConnection('end', 'connect'), 'ended_neutrally');
  assert.equal(evaluateMutualConnection('connect', 'end'), 'ended_neutrally');
});

test('toggleLightReaction increments and decrements cleanly without negative counts', () => {
  const initial: MomentReaction[] = [
    { label: 'Hay quá!', count: 2, reactedByMe: false },
    { label: 'Cố lên!', count: 0, reactedByMe: false },
  ];
  const once = toggleLightReaction(initial, 'Hay quá!');
  assert.equal(once[0].reactedByMe, true);
  assert.equal(once[0].count, 3);

  const twice = toggleLightReaction(once, 'Hay quá!');
  assert.equal(twice[0].reactedByMe, false);
  assert.equal(twice[0].count, 2);
});

test('filterFeedPosts filters by tag and search query', () => {
  const posts: FeedPost[] = [
    {
      id: '1',
      authorId: 'u1',
      authorName: 'Quang Huy',
      authorAvatar: '',
      authorMeta: 'Năm 3 · SoICT - HUST',
      content: 'Cuối tuần đi xem phim nhé',
      tag: 'Xem phim',
      timeAgo: '10 phút trước',
      interestCount: 2,
      interestedByMe: false,
      comments: [],
    },
    {
      id: '2',
      authorId: 'u2',
      authorName: 'Đức Minh',
      authorAvatar: '',
      authorMeta: 'Năm 2 · Trường Cơ khí - HUST',
      content: 'Tìm bạn chơi cầu lông thứ Sáu',
      tag: 'Cầu lông',
      timeAgo: '1 giờ trước',
      interestCount: 4,
      interestedByMe: false,
      comments: [],
    },
  ];

  assert.equal(filterFeedPosts(posts, '', 'Tất cả').length, 2);
  assert.equal(filterFeedPosts(posts, '', 'Cầu lông').length, 1);
  assert.equal(filterFeedPosts(posts, 'phim', 'Tất cả').length, 1);
  assert.equal(filterFeedPosts(posts, 'lập trình', 'Tất cả').length, 0);
});
