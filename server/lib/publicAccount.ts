/**
 * Dạng DUY NHẤT dữ liệu tài khoản được gửi ra ngoài (AuthUser ở Frontend).
 * Không bao giờ chứa hash/salt mật khẩu hay token. Xem docs/API_CONTRACT.md mục 2.
 */
import type { StoredAccount } from '../db.ts';
import { DEFAULT_AVATAR } from './profileRules.ts';

export function toPublicAccount(user: StoredAccount) {
  return {
    id: user.id,
    email: user.email,
    provider: 'union_credentials' as const,
    emailVerified: user.emailVerified,
    profileCompleted: user.profileCompleted,
    verifiedFields: {
      email: user.emailVerified,
      fullName: false,
      cohort: false,
      faculty: false,
    },
    profile: {
      fullName: user.profile.fullName,
      cohort: user.profile.cohort,
      faculty: user.profile.faculty,
      courses: [...user.profile.courses],
      interests: [...user.profile.interests],
      bio: user.profile.bio,
      purposes: [...user.profile.purposes],
      avatar: user.profile.avatar || DEFAULT_AVATAR,
    },
    privacy: {
      showInDiscover: user.privacy.showInDiscover,
      showEmailOnProfile: user.privacy.showEmailOnProfile,
      allowChallengeInvites: user.privacy.allowChallengeInvites,
    },
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}
