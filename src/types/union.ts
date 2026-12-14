export type ScreenId =
  | 'screen01'
  | 'screen02'
  | 'screen03'
  | 'screen04'
  | 'screen05'
  | 'screen06'
  | 'screen07'
  | 'screen08'
  | 'screen09'
  | 'screen10'
  | 'screen11'
  | 'screen12'
  | 'screen13'
  | 'screen14';

export type NavTab = 'feed' | 'discover' | 'requests' | 'messages' | 'profile';

export type MessagesSubTab = 'chat' | 'spaces';

export type ReactionLabel = 'Hay quá!' | 'Đồng cảm' | 'Cố lên!' | 'Mình cũng vậy';

export type QuickUpdateTemplate =
  | 'Hôm nay mình vui'
  | 'Vừa hoàn thành một mục tiêu'
  | 'Đang nghe nhạc'
  | 'Vừa xem phim'
  | 'Đang nghỉ ngơi'
  | 'Chia sẻ một điều mới';

export interface StudentProfile {
  id: string;
  name: string;
  email?: string;
  year: string;
  university: string;
  faculty: string;
  courses?: string[];
  avatar: string;
  bio: string;
  interests: string[];
  purposes: string[];
  matchReason: string;
  isSimulated?: boolean;
  galleryPhotos?: ProfilePhotoItem[];
  showGalleryOnPublicProfile?: boolean;
}

export type AuthProvider = 'union_credentials';

export interface VerifiedAuthFields {
  email: boolean;
  fullName: boolean;
  cohort: boolean;
  faculty: boolean;
}

export interface AccountPrivacySettings {
  showInDiscover: boolean;
  showEmailOnProfile: boolean;
  allowChallengeInvites: boolean;
}

export interface AuthUserProfileData {
  fullName: string;
  cohort: string;
  faculty: string;
  courses: string[];
  interests: string[];
  bio: string;
  purposes: string[];
  avatar: string;
}

export interface AuthUser {
  id: string;
  email: string;
  provider: AuthProvider;
  emailVerified: boolean;
  profileCompleted: boolean;
  verifiedFields: VerifiedAuthFields;
  profile: AuthUserProfileData;
  privacy: AccountPrivacySettings;
  createdAt: number;
  updatedAt: number;
}

export interface OnboardingDraft {
  fullName: string;
  avatar: string;
  cohort: string;
  faculty: string;
  courses: string[];
  interests: string[];
  purposes: string[];
  bio: string;
  updatedAt: number;
}

export interface AuthCapabilities {
  emailServiceConfigured: boolean;
  databaseProvider: 'postgresql' | 'sqlite';
}

export interface FeedComment {
  id: string;
  authorId?: string;
  authorName: string;
  authorAvatar?: string;
  text: string;
  createdAt?: number;
  timeAgo: string;
}

export interface FeedPost {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatar: string;
  authorMeta: string;
  content: string;
  tag: string;
  createdAt?: number;
  updatedAt?: number;
  isEdited?: boolean;
  timeAgo: string;
  baseInterestCount?: number;
  interestedByUserIds?: string[];
  interestCount: number;
  interestedByMe: boolean;
  comments: FeedComment[];
}

export interface ChallengePrompt {
  id: string;
  question: string;
  category: string;
  relatedTags?: string[];
  quickReplies: string[];
  partnerReply?: string;
}

export interface ChallengeMessage {
  id: string;
  sender: 'me' | 'partner' | 'system';
  text: string;
  timestamp: string;
}

export interface ChatThread {
  userId: string;
  icebreaker: string;
  messages: {
    id: string;
    sender: 'me' | 'partner';
    text: string;
    time: string;
  }[];
}

export interface MomentReaction {
  label: ReactionLabel;
  count: number;
  reactedByMe: boolean;
}

export interface QuietMoment {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatar: string;
  statusTitle: string;
  note?: string;
  timeAgo: string;
  reactions: MomentReaction[];
}

export interface SharedSpace {
  id: string;
  name: string;
  originEvent: string;
  description: string;
  inviteCode: string;
  coverAvatar: string;
  memberCount: number;
  members: { id: string; name: string; avatar: string; role: string }[];
  moments: QuietMoment[];
}

export type ConsentChoice = 'undecided' | 'connect' | 'end';

export type MutualStatus = 'pending' | 'mutual_connected' | 'ended_neutrally';

export type ChallengeInviteStatus =
  | 'not_sent'
  | 'pending'
  | 'accepted'
  | 'declined'
  | 'expired'
  | 'connected';

export interface ChallengeInviteRecord {
  userId: string;
  status: ChallengeInviteStatus;
  sentAt?: number;
  expiresAt?: number;
}

export type ChallengeMode = 'profile' | 'random';

export interface DiscoverFilterState {
  faculty: string;
  interest: string;
}

export interface InterviewChecklist {
  selectedThreeInterests: boolean;
  completedChallenge: boolean;
  mutualConnected: boolean;
  openedQuietSpace: boolean;
  postedOneTapUpdate: boolean;
  reactedLightly: boolean;
}

export type DemoPersonaId = 'demo-a' | 'demo-b';

export type FriendshipStatus =
  | 'not_friends'
  | 'request_sent'
  | 'request_received'
  | 'friends'
  | 'blocked';

export type FriendRequestStatus =
  | 'pending'
  | 'accepted'
  | 'declined'
  | 'cancelled';

export interface FriendRequestRecord {
  id: string;
  senderId: string;
  receiverId: string;
  status: FriendRequestStatus;
  createdAt: number;
  updatedAt: number;
}

export interface FriendBlockRecord {
  blockerId: string;
  blockedId: string;
  createdAt: number;
}

export interface FriendNotificationRecord {
  id: string;
  recipientId: string;
  tone: 'success' | 'neutral';
  text: string;
  createdAt: number;
  read: boolean;
}

export interface FriendshipStoreState {
  requests: FriendRequestRecord[];
  friendPairs: string[];
  blocks: FriendBlockRecord[];
  notifications: FriendNotificationRecord[];
}

export type PresenceDisplayStatus =
  | 'offline'
  | 'online'
  | 'ready_for_chat'
  | 'busy'
  | 'in_challenge';

export interface UserPresenceRecord {
  userId: string;
  online: boolean;
  readyForChat: boolean;
  busy: boolean;
  inChallenge: boolean;
  updatedAt: number;
  isSimulated?: boolean;
}

export type InstantInviteStatus =
  | 'pending'
  | 'accepted'
  | 'declined'
  | 'cancelled'
  | 'expired';

export type InviteCancelReason =
  | 'sender_cancelled'
  | 'receiver_unavailable'
  | 'ready_room_left'
  | 'ready_room_timeout'
  | 'ready_room_unavailable'
  | 'blocked_between_users';

export interface InstantChatInvite {
  id: string;
  senderId: string;
  receiverId: string;
  status: InstantInviteStatus;
  cancelReason?: InviteCancelReason;
  cancelledByUserId?: string;
  createdAt: number;
  expiresAt: number;
  respondedAt?: number;
  readyExpiresAt?: number;
  readyDisconnectedUserIds?: string[];
  senderReadyToEnter: boolean;
  receiverReadyToEnter: boolean;
  roomId?: string;
}

export interface InviteCooldownRecord {
  senderId: string;
  receiverId: string;
  untilAt: number;
  reason: 'declined' | 'expired';
}

export interface ChallengeRoomMessage {
  id: string;
  senderId: string;
  text: string;
  remainingLabel: string;
  createdAt: number;
}

export type ChallengeRoomStatus = 'active' | 'ended';

export type ConnectionDecisionChoice = 'connect' | 'pass';

export type PrivateConnectionOutcome =
  | 'undecided'
  | 'waiting_privately'
  | 'mutual_connected'
  | 'closed_politely'
  | 'timed_out';

export interface OfflineIcebreakerCard {
  id: string;
  senderId: string;
  receiverId: string;
  question: string;
  category: string;
  sharedBasis?: string;
  senderAnswer: string;
  receiverReply?: string;
  status: 'sent' | 'replied' | 'dismissed';
  createdAt: number;
  repliedAt?: number;
}

export interface SafetyReportRecord {
  id: string;
  reporterId: string;
  targetId: string;
  reason: string;
  details?: string;
  context: 'challenge_room' | 'challenge_result' | 'profile' | 'icebreaker';
  createdAt: number;
}

export interface InstantChallengeRoom {
  id: string;
  inviteId: string;
  participantIds: [string, string];
  status: ChallengeRoomStatus;
  startedAt: number;
  endsAt: number;
  endedAt?: number;
  promptIndex: number;
  selectedTopics: string[];
  sharedCourses?: string[];
  usedPromptIndices: number[];
  discussedTopics: string[];
  discussedQuestions: string[];
  messages: ChallengeRoomMessage[];
  lastUserMessageAt?: number;
  inactivitySimulatedAt?: number;
  disconnectedUserIds: string[];
  endedByUserId?: string;
  endedReason?: 'completed' | 'ended_early' | 'partner_left' | 'blocked';
  wasAlreadyFriends?: boolean;
  connectionDecisions?: Record<string, ConnectionDecisionChoice>;
  decisionExpiresAt?: number;
  decisionFinalizedAt?: number;
  decisionFinalOutcome?: 'mutual_connected' | 'closed_politely' | 'timed_out';
  mutualConnectedAt?: number;
}

export interface RealtimeChatStoreState {
  presenceByUserId: Record<string, UserPresenceRecord>;
  invites: InstantChatInvite[];
  cooldowns: InviteCooldownRecord[];
  activeRoom: InstantChallengeRoom | null;
  notices: FriendNotificationRecord[];
  icebreakerCards: OfflineIcebreakerCard[];
  safetyReports: SafetyReportRecord[];
}

export type BlockRelation = 'none' | 'blocked_by_me' | 'blocked_by_other';

export interface DirectMessageRecord {
  id: string;
  pairKey: string;
  senderId: string;
  receiverId: string;
  text: string;
  createdAt: number;
  timeLabel: string;
}

export interface UserConversationPreference {
  pinned: boolean;
  pinnedAt?: number;
  deletedBeforeAt?: number;
}

export interface MessagingStoreState {
  messagesByPair: Record<string, DirectMessageRecord[]>;
  preferencesByUser: Record<string, Record<string, UserConversationPreference>>;
  icebreakerByPair: Record<string, string>;
}

export interface ConversationListItem {
  partnerId: string;
  icebreaker: string;
  messages: DirectMessageRecord[];
  lastMessage: DirectMessageRecord | null;
  pinned: boolean;
  pinnedAt?: number;
  deletedBeforeAt?: number;
  blockRelation: BlockRelation;
  isFriend: boolean;
  lastActivityAt: number;
}

export interface ProfilePhotoItem {
  id: string;
  url: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  order: number;
  createdAt: number;
  isLocalOnly?: boolean;
  caption?: string;
}

export interface DemoProfileOverride {
  name: string;
  year: string;
  faculty: string;
  courses: string[];
  bio: string;
  interests: string[];
  purposes: string[];
  avatarPreset?: string;
  hasCustomAvatarBlob?: boolean;
  showGalleryOnPublicProfile?: boolean;
  privacy?: Partial<AccountPrivacySettings>;
  updatedAt: number;
}

export type AppNotificationType =
  | 'friend_request_received'
  | 'friend_request_accepted'
  | 'challenge_invite_received'
  | 'challenge_invite_result'
  | 'icebreaker_received'
  | 'icebreaker_replied'
  | 'challenge_mutual_connected'
  | 'challenge_decision_closed'
  | 'direct_message_received'
  | 'feed_comment'
  | 'feed_interest';

export type AppNotificationTargetKind =
  | 'friend_requests'
  | 'challenge_invite'
  | 'discover_icebreakers'
  | 'messages'
  | 'feed_post'
  | 'challenge_result';

export interface AppNotificationTarget {
  kind: AppNotificationTargetKind;
  targetId?: string;
  partnerId?: string;
}

export interface AppNotificationItem {
  id: string;
  dedupeKey: string;
  recipientId: string;
  actorId?: string;
  actorName?: string;
  type: AppNotificationType;
  title: string;
  body: string;
  tone: 'info' | 'success' | 'neutral';
  createdAt: number;
  read: boolean;
  target: AppNotificationTarget;
}



