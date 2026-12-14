import {
  FriendshipStoreState,
  RealtimeChatStoreState,
  StudentProfile,
  UserPresenceRecord,
} from '../types/union';
import { isBlockedBetween } from './friendshipLogic';
import {
  getPresenceDisplayStatus,
  getSharedCourses,
} from './presenceInviteLogic';
import { getSharedInterests } from './unionLogic';

export const MAX_QUICK_CHALLENGE_TOPICS = 3;

/**
 * Clamps quick matchmaking topics for the 3-minute chat setup screen to at most 3.
 * Never affects or truncates the full list of interests stored on the user's profile.
 */
export function normalizeQuickChallengeTopics(
  tags: string[],
  maxTopics = MAX_QUICK_CHALLENGE_TOPICS
): string[] {
  const unique: string[] = [];
  for (const raw of tags) {
    const cleaned = raw.trim();
    if (!cleaned || unique.includes(cleaned)) continue;
    unique.push(cleaned);
    if (unique.length >= maxTopics) break;
  }
  return unique;
}

/**
 * Toggles a quick topic for 3-minute matchmaking while enforcing the max-3 limit.
 */
export function toggleQuickChallengeTopic(
  selected: string[],
  tag: string,
  maxTopics = MAX_QUICK_CHALLENGE_TOPICS
): { next: string[]; limitReached: boolean } {
  if (selected.includes(tag)) {
    return {
      next: selected.filter((item) => item !== tag),
      limitReached: false,
    };
  }
  if (selected.length >= maxTopics) {
    return {
      next: selected,
      limitReached: true,
    };
  }
  return {
    next: [...selected, tag],
    limitReached: false,
  };
}

export interface RandomChallengeMatchInput {
  viewer: StudentProfile;
  candidates: StudentProfile[];
  friendshipState: FriendshipStoreState;
  realtimeState: RealtimeChatStoreState;
  hiddenIds: string[];
  quickTopics: string[];
  getPresence: (userId: string) => UserPresenceRecord;
  isAllowedToReceiveInvite: (userId: string) => boolean;
  excludePartnerId?: string | null;
}

export interface RandomChallengeMatchResult {
  partner: StudentProfile | null;
  eligibleCount: number;
  sharedQuickTopics: string[];
  sharedInterests: string[];
  sharedCourses: string[];
  sameFaculty: boolean;
  hadCommonGround: boolean;
  matchSummary: string;
}

interface ScoredCandidate {
  profile: StudentProfile;
  isOnlineOrReady: boolean;
  sharedQuickTopics: string[];
  sharedInterests: string[];
  sharedCourses: string[];
  sameFaculty: boolean;
  score: number;
}

function buildMatchSummary(item: ScoredCandidate): string {
  const parts: string[] = [];
  if (item.sharedQuickTopics.length > 0) {
    parts.push(`chung chủ đề ${item.sharedQuickTopics.slice(0, 2).join(', ')}`);
  } else if (item.sharedInterests.length > 0) {
    parts.push(`${item.sharedInterests.length} sở thích chung`);
  }
  if (item.sharedCourses.length > 0) {
    parts.push(`cùng môn ${item.sharedCourses[0]}`);
  }
  if (parts.length > 0) {
    return `Ưu tiên ghép đôi vì ${parts.join(' và ')}.`;
  }
  if (item.sameFaculty) {
    return `Cùng ${item.profile.faculty} tại HUST — ghép ngẫu nhiên để làm quen nhẹ nhàng.`;
  }
  return 'Chưa có sở thích/môn học trùng khớp, hệ thống chọn ngẫu nhiên một sinh viên HUST phù hợp để bạn làm quen.';
}

/**
 * Selects a random 3-minute challenge partner with clear priority rules:
 * 1. Excludes self, blocked users (both directions), hidden profiles, users who
 *    disabled `allowChallengeInvites`, and users currently in an active 3-min room.
 * 2. Prefers Online / Ready-for-chat students when available; otherwise considers
 *    eligible Offline/Busy students so users can still send an Offline Icebreaker Card.
 * 3. Prioritizes candidates sharing quick topics, interests, or HUST courses;
 *    gracefully falls back to any eligible candidate when no common ground exists.
 */
export function selectRandomChallengeMatch(
  input: RandomChallengeMatchInput
): RandomChallengeMatchResult {
  const {
    viewer,
    candidates,
    friendshipState,
    hiddenIds,
    quickTopics,
    getPresence,
    isAllowedToReceiveInvite,
    excludePartnerId,
  } = input;

  const hiddenSet = new Set(hiddenIds);
  const activeTopics = normalizeQuickChallengeTopics(quickTopics);

  const eligible: ScoredCandidate[] = [];
  for (const candidate of candidates) {
    if (!candidate || !candidate.id) continue;
    if (candidate.id === viewer.id) continue;
    if (hiddenSet.has(candidate.id)) continue;
    if (isBlockedBetween(viewer.id, candidate.id, friendshipState.blocks)) {
      continue;
    }
    if (!isAllowedToReceiveInvite(candidate.id)) continue;

    const presenceDisplay = getPresenceDisplayStatus(getPresence(candidate.id));
    if (presenceDisplay === 'in_challenge') continue;

    const sharedQuickTopics = getSharedInterests(
      activeTopics,
      candidate.interests
    );
    const sharedInterests = getSharedInterests(
      viewer.interests,
      candidate.interests
    );
    const sharedCourses = getSharedCourses(viewer.courses, candidate.courses);
    const sameFaculty =
      Boolean(viewer.faculty) &&
      Boolean(candidate.faculty) &&
      viewer.faculty.trim().toLowerCase() ===
        candidate.faculty.trim().toLowerCase();

    const score =
      sharedQuickTopics.length * 4 +
      sharedCourses.length * 3 +
      sharedInterests.length * 2 +
      (sameFaculty ? 1 : 0);

    eligible.push({
      profile: candidate,
      isOnlineOrReady:
        presenceDisplay === 'ready_for_chat' || presenceDisplay === 'online',
      sharedQuickTopics,
      sharedInterests,
      sharedCourses,
      sameFaculty,
      score,
    });
  }

  if (eligible.length === 0) {
    return {
      partner: null,
      eligibleCount: 0,
      sharedQuickTopics: [],
      sharedInterests: [],
      sharedCourses: [],
      sameFaculty: false,
      hadCommonGround: false,
      matchSummary: '',
    };
  }

  // Filter out excluded partner when rerolling if alternatives exist
  const rerollPool =
    excludePartnerId && eligible.length > 1
      ? eligible.filter((item) => item.profile.id !== excludePartnerId)
      : eligible;

  // Prefer Online / Ready tier first if any exist in pool
  const onlineTier = rerollPool.filter((item) => item.isOnlineOrReady);
  const tierPool = onlineTier.length > 0 ? onlineTier : rerollPool;

  // Prefer candidates with shared interests / courses / quick topics (> 0 score)
  const commonGroundPool = tierPool.filter(
    (item) =>
      item.sharedQuickTopics.length > 0 ||
      item.sharedInterests.length > 0 ||
      item.sharedCourses.length > 0
  );

  const selectionPool =
    commonGroundPool.length > 0
      ? [...commonGroundPool].sort((a, b) => b.score - a.score)
      : [...tierPool].sort((a, b) => b.score - a.score);

  const topScore = selectionPool[0].score;
  const topCandidates = selectionPool.filter((item) => item.score === topScore);
  const chosen =
    topCandidates[Math.floor(Math.random() * topCandidates.length)] ||
    selectionPool[0];

  const hadCommonGround =
    chosen.sharedQuickTopics.length > 0 ||
    chosen.sharedInterests.length > 0 ||
    chosen.sharedCourses.length > 0;

  return {
    partner: chosen.profile,
    eligibleCount: eligible.length,
    sharedQuickTopics: chosen.sharedQuickTopics,
    sharedInterests: chosen.sharedInterests,
    sharedCourses: chosen.sharedCourses,
    sameFaculty: chosen.sameFaculty,
    hadCommonGround,
    matchSummary: buildMatchSummary(chosen),
  };
}
