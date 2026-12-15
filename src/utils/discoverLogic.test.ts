import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canOpenDirectChat,
  clampDiscoverIndex,
  DEFAULT_DISCOVER_FILTER,
  filterDiscoverProfiles,
  getInviteStatusPresentation,
  getNavigationBounds,
  orderInterestsWithSharedFirst,
  pickRandomChallengePartner,
  resolveInviteStatus,
  stepDiscoverIndex,
} from './discoverLogic';
import { DISCOVER_PROFILES, HUST_SCHOOLS } from '../data/mockData';

test('stepDiscoverIndex and getNavigationBounds handle multi, single, and empty lists cleanly', () => {
  // Multi-profile list (3 items): 0 -> 1 -> 2 -> 1 -> 0
  assert.equal(stepDiscoverIndex(0, 'next', 3), 1);
  assert.equal(stepDiscoverIndex(1, 'next', 3), 2);
  assert.equal(stepDiscoverIndex(2, 'next', 3), 2); // clamped at end
  assert.equal(stepDiscoverIndex(2, 'prev', 3), 1);
  assert.equal(stepDiscoverIndex(1, 'prev', 3), 0);
  assert.equal(stepDiscoverIndex(0, 'prev', 3), 0); // clamped at start

  const firstBounds = getNavigationBounds(0, 3);
  assert.equal(firstBounds.canPrev, false);
  assert.equal(firstBounds.canNext, true);
  assert.equal(firstBounds.counterLabel, 'Hồ sơ 1/3');
  assert.equal(firstBounds.boundaryNotice, null);

  const lastBounds = getNavigationBounds(2, 3);
  assert.equal(lastBounds.canPrev, true);
  assert.equal(lastBounds.canNext, false);
  assert.equal(lastBounds.counterLabel, 'Hồ sơ 3/3');
  assert.ok(lastBounds.boundaryNotice);

  // Single-profile list
  const singleBounds = getNavigationBounds(0, 1);
  assert.equal(singleBounds.canPrev, false);
  assert.equal(singleBounds.canNext, false);
  assert.equal(singleBounds.isSingle, true);
  assert.equal(singleBounds.counterLabel, 'Hồ sơ 1/1');
  assert.ok(singleBounds.boundaryNotice);

  // Empty list
  const emptyBounds = getNavigationBounds(0, 0);
  assert.equal(emptyBounds.canPrev, false);
  assert.equal(emptyBounds.canNext, false);
  assert.equal(clampDiscoverIndex(5, 0), 0);
});

test('filterDiscoverProfiles filters by faculty, interest, hidden ids, and self', () => {
  const all = filterDiscoverProfiles(DISCOVER_PROFILES, DEFAULT_DISCOVER_FILTER, []);
  assert.equal(all.length, 3);

  const soictOnly = filterDiscoverProfiles(
    DISCOVER_PROFILES,
    { faculty: HUST_SCHOOLS[0], interest: 'Tất cả' },
    []
  );
  assert.equal(soictOnly.length, 1);
  assert.equal(soictOnly[0].id, 'quang-huy');

  const badmintonOnly = filterDiscoverProfiles(
    DISCOVER_PROFILES,
    { faculty: 'Tất cả', interest: 'Cầu lông' },
    []
  );
  assert.equal(badmintonOnly.length, 1);
  assert.equal(badmintonOnly[0].id, 'duc-minh');

  const afterHide = filterDiscoverProfiles(
    DISCOVER_PROFILES,
    DEFAULT_DISCOVER_FILTER,
    ['quang-huy']
  );
  assert.equal(afterHide.length, 2);
  assert.equal(afterHide.some((p) => p.id === 'quang-huy'), false);
});

test('orderInterestsWithSharedFirst prioritizes shared interests before neutral ones', () => {
  const res = orderInterestsWithSharedFirst(
    ['Cầu lông', 'Xem phim'],
    ['Lập trình', 'Xem phim', 'Học tiếng Nhật', 'Cầu lông']
  );
  assert.deepEqual(res.shared, ['Xem phim', 'Cầu lông']);
  assert.deepEqual(res.other, ['Lập trình', 'Học tiếng Nhật']);
  assert.equal(res.ordered[0].isShared, true);
  assert.equal(res.ordered[1].isShared, true);
  assert.equal(res.ordered[2].isShared, false);
});

test('resolveInviteStatus and canOpenDirectChat enforce mutual consent before chat', () => {
  assert.equal(resolveInviteStatus('quang-huy', [], {}), 'not_sent');
  assert.equal(
    resolveInviteStatus('quang-huy', [], {
      'quang-huy': { userId: 'quang-huy', status: 'pending' },
    }),
    'pending'
  );
  assert.equal(resolveInviteStatus('thao-linh', ['thao-linh'], {}), 'connected');

  assert.equal(canOpenDirectChat('not_sent'), false);
  assert.equal(canOpenDirectChat('pending'), false);
  assert.equal(canOpenDirectChat('accepted'), false);
  assert.equal(canOpenDirectChat('declined'), false);
  assert.equal(canOpenDirectChat('expired'), false);
  assert.equal(canOpenDirectChat('connected'), true);

  // Declined status uses neutral, respectful phrasing without exposing rejection publicly
  const declinedMeta = getInviteStatusPresentation('declined', 'Quang Huy');
  assert.equal(declinedMeta.ctaDisabled, true);
  assert.equal(declinedMeta.badgeText.toLowerCase().includes('từ chối'), false);
});

test('pickRandomChallengePartner excludes hidden users and rotates away from previous partner', () => {
  const first = pickRandomChallengePartner(DISCOVER_PROFILES, [], null, 0.0);
  assert.ok(first);
  assert.equal(first.id, 'quang-huy');

  const second = pickRandomChallengePartner(
    DISCOVER_PROFILES,
    [],
    'quang-huy',
    0.0
  );
  assert.ok(second);
  assert.notEqual(second.id, 'quang-huy');

  const none = pickRandomChallengePartner(
    DISCOVER_PROFILES,
    DISCOVER_PROFILES.map((p) => p.id)
  );
  assert.equal(none, null);
});

test('getAvatarPrefetchUrls: chỉ ảnh qua API, 2 hồ sơ sau + 1 hồ sơ trước, không trùng, không vượt biên', async () => {
  const { getAvatarPrefetchUrls } = await import('./discoverLogic');
  const list = [
    { avatar: '/api/photos/a' },
    { avatar: '/api/photos/b' },
    { avatar: '/src/assets/images/x.jpg' },
    { avatar: '/api/photos/b' },
    { avatar: 'data:image/png;base64,AAAA' },
    { avatar: '/api/avatars/u1' },
  ];
  assert.deepEqual(getAvatarPrefetchUrls(list, 0), ['/api/photos/b']);
  assert.deepEqual(getAvatarPrefetchUrls(list, 1), ['/api/photos/a']); // kế tiếp: ảnh tĩnh, ảnh trùng hồ sơ hiện tại ⇒ bỏ; trước: /a
  assert.deepEqual(getAvatarPrefetchUrls(list, 3), ['/api/avatars/u1']);
  assert.deepEqual(getAvatarPrefetchUrls(list, 4), ['/api/avatars/u1', '/api/photos/b']);
  assert.deepEqual(getAvatarPrefetchUrls(list, 99), []); // chỉ số vượt biên ⇒ về hồ sơ cuối
  assert.deepEqual(getAvatarPrefetchUrls([], 0), []);
  assert.deepEqual(getAvatarPrefetchUrls([{ avatar: '/api/photos/a' }], 0), []);
  assert.deepEqual(getAvatarPrefetchUrls(list, 0, 5, 5), ['/api/photos/b', '/api/avatars/u1']);
});
