import {
  ChallengeInviteRecord,
  ChallengeInviteStatus,
  DiscoverFilterState,
  StudentProfile,
} from '../types/union';
import { getSharedInterests } from './unionLogic';

export const DEFAULT_DISCOVER_FILTER: DiscoverFilterState = {
  faculty: 'Tất cả',
  interest: 'Tất cả',
};

/**
 * Filters discover profiles by faculty and interest, excluding hidden/blocked users and self.
 */
export function filterDiscoverProfiles(
  profiles: StudentProfile[],
  filter: DiscoverFilterState,
  hiddenOrBlockedIds: string[],
  currentUserId = 'me',
  currentUserEmail?: string
): StudentProfile[] {
  const excludedSet = new Set(hiddenOrBlockedIds);
  const normalizedMyEmail = currentUserEmail?.trim().toLowerCase();

  return profiles.filter((profile) => {
    if (profile.id === currentUserId) return false;
    if (
      normalizedMyEmail &&
      profile.email &&
      profile.email.trim().toLowerCase() === normalizedMyEmail
    ) {
      return false;
    }
    if (excludedSet.has(profile.id)) return false;

    const matchesFaculty =
      filter.faculty === 'Tất cả' || profile.faculty === filter.faculty;
    if (!matchesFaculty) return false;

    const matchesInterest =
      filter.interest === 'Tất cả' ||
      profile.interests.includes(filter.interest);
    if (!matchesInterest) return false;

    return true;
  });
}

export function hasActiveDiscoverFilter(filter: DiscoverFilterState): boolean {
  return filter.faculty !== 'Tất cả' || filter.interest !== 'Tất cả';
}

export function clampDiscoverIndex(
  currentIndex: number,
  totalCount: number
): number {
  if (totalCount <= 0) return 0;
  if (currentIndex < 0) return 0;
  if (currentIndex >= totalCount) return totalCount - 1;
  return currentIndex;
}

export function stepDiscoverIndex(
  currentIndex: number,
  direction: 'prev' | 'next',
  totalCount: number
): number {
  if (totalCount <= 1) return 0;
  const clamped = clampDiscoverIndex(currentIndex, totalCount);
  if (direction === 'prev') {
    return Math.max(0, clamped - 1);
  }
  return Math.min(totalCount - 1, clamped + 1);
}

export interface NavigationBounds {
  canPrev: boolean;
  canNext: boolean;
  isFirst: boolean;
  isLast: boolean;
  isSingle: boolean;
  counterLabel: string;
  boundaryNotice: string | null;
}

export function getNavigationBounds(
  currentIndex: number,
  totalCount: number
): NavigationBounds {
  if (totalCount <= 0) {
    return {
      canPrev: false,
      canNext: false,
      isFirst: true,
      isLast: true,
      isSingle: false,
      counterLabel: '0/0 hồ sơ',
      boundaryNotice: null,
    };
  }

  const safeIndex = clampDiscoverIndex(currentIndex, totalCount);
  const isFirst = safeIndex === 0;
  const isLast = safeIndex === totalCount - 1;
  const isSingle = totalCount === 1;

  let boundaryNotice: string | null = null;
  if (isSingle) {
    boundaryNotice = 'Hiện chỉ có 1 sinh viên HUST phù hợp trong danh sách này.';
  } else if (isLast) {
    boundaryNotice = 'Bạn đã xem đến hồ sơ cuối cùng trong danh sách hiện tại.';
  }

  return {
    canPrev: !isFirst,
    canNext: !isLast,
    isFirst,
    isLast,
    isSingle,
    counterLabel: `Hồ sơ ${safeIndex + 1}/${totalCount}`,
    boundaryNotice,
  };
}

/**
 * Orders a profile's interests so shared interests with the viewer always appear first.
 */
export function orderInterestsWithSharedFirst(
  myInterests: string[],
  profileInterests: string[]
): {
  shared: string[];
  other: string[];
  ordered: { tag: string; isShared: boolean }[];
} {
  const shared = getSharedInterests(myInterests, profileInterests);
  const sharedSet = new Set(shared);
  const other = profileInterests.filter((tag) => !sharedSet.has(tag));

  return {
    shared,
    other,
    ordered: [
      ...shared.map((tag) => ({ tag, isShared: true })),
      ...other.map((tag) => ({ tag, isShared: false })),
    ],
  };
}

/**
 * Resolves the authoritative invite/connection status for a student profile.
 */
export function resolveInviteStatus(
  userId: string,
  connectedUserIds: string[],
  invitesByUserId: Record<string, ChallengeInviteRecord>
): ChallengeInviteStatus {
  if (connectedUserIds.includes(userId)) {
    return 'connected';
  }
  return invitesByUserId[userId]?.status || 'not_sent';
}

/**
 * Private 1-1 chat is strictly allowed only after two-way mutual friendship confirmation.
 */
export function canOpenDirectChat(status: ChallengeInviteStatus): boolean {
  return status === 'connected';
}

export interface InviteStatusMeta {
  badgeText: string;
  helperText: string;
  ctaLabel: string;
  ctaDisabled: boolean;
  tone: 'neutral' | 'pending' | 'accepted' | 'connected' | 'expired';
}

/**
 * Provides clear, pressure-free Vietnamese status labels without publicly exposing rejections.
 */
export function getInviteStatusPresentation(
  status: ChallengeInviteStatus,
  partnerName: string
): InviteStatusMeta {
  switch (status) {
    case 'connected':
      return {
        badgeText: 'Đã là bạn bè',
        helperText: `Hai bạn đã xác nhận kết bạn hai chiều và có thể nhắn tin riêng.`,
        ctaLabel: 'Nhắn tin',
        ctaDisabled: false,
        tone: 'connected',
      };
    case 'accepted':
      return {
        badgeText: 'Đã đồng ý trò chuyện',
        helperText: `${partnerName} đã đồng ý tham gia thử thách 3 phút cùng bạn.`,
        ctaLabel: `Bắt đầu thử thách 3 phút với ${partnerName}`,
        ctaDisabled: false,
        tone: 'accepted',
      };
    case 'pending':
      return {
        badgeText: 'Đang chờ phản hồi',
        helperText: `Lời mời trò chuyện 3 phút đã được gửi tới ${partnerName}. Thử thách chỉ bắt đầu khi cả hai cùng đồng ý.`,
        ctaLabel: 'Đang chờ phản hồi',
        ctaDisabled: true,
        tone: 'pending',
      };
    case 'declined':
      return {
        badgeText: 'Chưa sẵn sàng lúc này',
        helperText:
          'Cuộc trò chuyện chưa thể bắt đầu lúc này. Bạn có thể thoải mái khám phá các bạn sinh viên HUST khác.',
        ctaLabel: 'Chưa thể bắt đầu lúc này',
        ctaDisabled: true,
        tone: 'neutral',
      };
    case 'expired':
      return {
        badgeText: 'Lời mời đã hết hạn',
        helperText:
          'Lời mời trước đã hết thời gian phản hồi. Bạn có thể gửi lại lời mời khi thuận tiện.',
        ctaLabel: `Mời ${partnerName} trò chuyện 3 phút`,
        ctaDisabled: false,
        tone: 'expired',
      };
    case 'not_sent':
    default:
      return {
        badgeText: 'Chưa gửi lời mời',
        helperText: `Mời ${partnerName} trò chuyện 3 phút để làm quen tự nhiên trước khi quyết định kết bạn.`,
        ctaLabel: `Mời ${partnerName} trò chuyện 3 phút`,
        ctaDisabled: false,
        tone: 'neutral',
      };
  }
}

/**
 * Picks a random partner for the "Tìm bạn trò chuyện" nav flow,
 * distinct from inviting a specific student from their profile.
 */
export function pickRandomChallengePartner(
  profiles: StudentProfile[],
  hiddenOrBlockedIds: string[],
  excludePartnerId?: string | null,
  randomValue = Math.random(),
  // B1-T8: id người xem hiện tại (authUser.id hoặc vai Demo) – không bao giờ tự chọn chính mình.
  currentUserId = 'me'
): StudentProfile | null {
  const excluded = new Set(hiddenOrBlockedIds);
  const eligible = profiles.filter(
    (p) => p.id !== 'me' && p.id !== currentUserId && !excluded.has(p.id)
  );
  if (eligible.length === 0) return null;
  if (eligible.length === 1) return eligible[0];

  const pool = excludePartnerId
    ? eligible.filter((p) => p.id !== excludePartnerId)
    : eligible;
  const finalPool = pool.length > 0 ? pool : eligible;
  const clampedRand = Math.min(0.999999, Math.max(0, randomValue));
  const idx = Math.floor(clampedRand * finalPool.length);
  return finalPool[idx];
}

/**
 * Ảnh đại diện cần tải trước quanh hồ sơ đang xem: `ahead` hồ sơ kế tiếp và `behind` hồ sơ trước đó.
 * Chỉ trả địa chỉ ảnh qua API (/api/photos/..., /api/avatars/...) – ảnh tĩnh và data URL không cần tải trước.
 * Không trùng, không gồm ảnh của hồ sơ đang xem (đã được hiển thị), không bao giờ tải cả danh sách.
 */
export function getAvatarPrefetchUrls(
  profiles: ReadonlyArray<{ avatar?: string | null }>,
  currentIndex: number,
  ahead = 2,
  behind = 1
): string[] {
  if (profiles.length === 0) return [];
  const current = Math.min(Math.max(currentIndex, 0), profiles.length - 1);
  const offsets: number[] = [];
  for (let i = 1; i <= ahead; i++) offsets.push(i);
  for (let i = 1; i <= behind; i++) offsets.push(-i);
  const urls: string[] = [];
  const currentUrl = profiles[current]?.avatar ?? '';
  for (const offset of offsets) {
    const url = profiles[current + offset]?.avatar;
    if (!url || !url.startsWith('/api/')) continue;
    if (url === currentUrl || urls.includes(url)) continue;
    urls.push(url);
  }
  return urls;
}
