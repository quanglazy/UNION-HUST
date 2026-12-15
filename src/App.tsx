import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  Clock,
  Info,
  Loader2,
  LogOut,
  RefreshCw,
  Settings,
  Shuffle,
  Sparkles,
  UserPlus,
  WifiOff,
  X,
} from 'lucide-react';
import { FEATURE_FLAGS } from './config/featureFlags';
import { AuthScreen } from './components/auth/AuthScreen';
import { ForgotPasswordScreen } from './components/auth/ForgotPasswordScreen';
import { ProfileOnboardingScreen } from './components/auth/ProfileOnboardingScreen';
import { SettingsScreen } from './components/auth/SettingsScreen';
import { WelcomeScreen } from './components/auth/WelcomeScreen';
import { BottomNav } from './components/mobile/BottomNav';
import {
  ChallengeActiveScreen,
  ChallengeResultScreen,
  ChallengeSetupScreen,
} from './components/mobile/ChallengeScreens';
import {
  MessagesScreen,
  QuietConnectionSpaceScreen,
  SharedConnectionsScreen,
} from './components/mobile/ConnectionScreens';
import { DemoModeBar } from './components/mobile/DemoModeBar';
import {
  CommunityFeedScreen,
  DiscoverFriendsScreen,
  OtherUserProfileScreen,
} from './components/mobile/FeedAndDiscoverScreens';
import { FriendRequestsScreen } from './components/mobile/FriendRequestsScreen';
import {
  IncomingInstantInviteModal,
  InviteWaitingOrReadyPanel,
} from './components/mobile/InstantInviteModals';
import {
  IcebreakerCardsPanel,
  OfflineIcebreakerComposerModal,
  ReportUserModal,
} from './components/mobile/OfflineIcebreakerModal';
import { NotificationCenterPopover } from './components/mobile/NotificationCenterPopover';
import {
  MyProfileScreen,
  ProfileUpdatePayload,
} from './components/mobile/OnboardingAndProfileScreens';
import { PresenceReadySwitchCard } from './components/mobile/PresenceBadge';
import {
  ASSETS,
  CHALLENGE_PROMPTS,
  DISCOVER_PROFILES,
  INITIAL_ME,
  INITIAL_SHARED_SPACES,
} from './data/mockData';
import {
  AccountPrivacySettings,
  AppNotificationItem,
  AuthCapabilities,
  AuthUser,
  ChallengeMode,
  ConnectionDecisionChoice,
  DemoPersonaId,
  DemoProfileOverride,
  DiscoverFilterState,
  FeedPost,
  FriendRequestRecord,
  FriendshipStoreState,
  InstantChallengeRoom,
  MessagingStoreState,
  MessagesSubTab,
  NavTab,
  ProfilePhotoItem,
  QuickUpdateTemplate,
  ReactionLabel,
  RealtimeChatStoreState,
  SafetyReportRecord,
  ScreenId,
  SharedSpace,
  StudentProfile,
} from './types/union';
import {
  fetchAuthSession,
  logoutSession,
  ACCOUNT_MISMATCH_EVENT,
  resolveAuthUserAfterEmailVerification,
  SESSION_EXPIRED_EVENT,
  setExpectedAccountId,
  updateServerProfile,
} from './utils/authApi';
import {
  addFeedCommentApi,
  createFeedPostApi,
  deleteFeedCommentApi,
  deleteFeedPostApi,
  editFeedPostApi,
  fetchFeedSync,
  hideSuggestionApi,
  toggleFeedInterestApi,
  type FeedSnapshot,
} from './utils/feedApi';
import {
  compressImageForUpload,
  deleteGalleryPhotoApi,
  fetchMyMedia,
  fetchPhotoBlob,
  reorderGalleryApi,
  serverPhotoToItem,
  setShowGalleryPublicApi,
  uploadAvatarApi,
  uploadGalleryPhotoApi,
} from './utils/mediaApi';
import {
  planLocalGalleryMigration,
  runLocalGalleryMigration,
} from './utils/mediaMigration';
import {
  fetchDiscover,
  fetchSocialSync,
  heartbeatApi,
  lookupProfiles,
  markAllNotificationsReadApi,
  markNotificationReadApi,
  blockUserApi,
  unblockUserApi,
  respondFriendRequestApi,
  sendFriendRequestApi,
  setPresenceApi,
  unfriendApi,
  type SocialActionResult,
} from './utils/socialApi';
import {
  cancelChallengeInviteApi,
  changeRoomPromptApi,
  deleteConversationApi,
  dismissIcebreakerApi,
  endRoomApi,
  fetchInteractionSync,
  markConversationReadApi,
  replyIcebreakerApi,
  respondChallengeInviteApi,
  sendChallengeInviteApi,
  sendDirectMessageApi,
  sendIcebreakerApi,
  sendRoomMessageApi,
  submitDecisionApi,
  submitSafetyReportApi,
  togglePinConversationApi,
  type InteractionActionResult,
} from './utils/interactionApi';
import {
  applyMessagingFromServer,
  applyRealtimeFromServer,
  interactionPollIntervalMs,
  nextMessageSince,
  type InteractionSnapshot,
} from './utils/interactionLogic';
import {
  friendshipStateFromSnapshot,
  mergeServerNotifications,
  mergeServerPresence,
  missingProfileIds,
  SERVER_NOTIFICATION_TYPES,
  serverProfileToStudentProfile,
  type SocialSnapshot,
} from './utils/socialLogic';
import {
  applySameAccountUpdate,
  classifyAccountTransition,
  isOwnAccountId,
  resolveActiveViewerId,
  resolveRealViewerId,
  shouldLeaveDemoOnTransition,
} from './utils/identity';
import {
  authUserToStudentProfile,
  getOnboardingDraftStorageKey,
  resolveRouteGuard,
} from './utils/authLogic';
import {
  normalizeQuickChallengeTopics,
  selectRandomChallengeMatch,
  toggleQuickChallengeTopic,
} from './utils/challengeMatchLogic';
import {
  clampDiscoverIndex,
  DEFAULT_DISCOVER_FILTER,
  filterDiscoverProfiles,
  stepDiscoverIndex,
} from './utils/discoverLogic';
import {
  addFeedComment,
  createFeedPost,
  createInitialDemoFeedPosts,
  createInitialStandardFeedPosts,
  deleteFeedComment,
  deleteFeedPost,
  editFeedPost,
  projectFeedPostsForViewer,
  togglePostInterestForUser,
} from './utils/feedLogic';
import {
  CreateNotificationInput,
  getNotificationsForViewer,
  getUnreadNotificationCount,
  markAllAppNotificationsRead,
  markAppNotificationRead,
  pushAppNotification,
  resolveNotificationNavigation,
} from './utils/notificationLogic';
import {
  acceptFriendRequest,
  blockUserInState,
  cancelFriendRequest,
  canOpenDirectChatWith,
  canStartThreeMinuteChallenge,
  createInitialDemoFriendshipState,
  createInitialStandardFriendshipState,
  declineFriendRequest,
  DEMO_ACCOUNT_PROFILES,
  DEMO_FRIENDSHIP_STORAGE_KEY,
  establishMutualConnectionFromChallenge,
  findPendingRequestBetween,
  getBlockedRecordsByViewer,
  getBlockRelation,
  getFriendIdsForUser,
  getReceivedFriendRequests,
  markNotificationsReadForUser,
  parsePersistedDemoSnapshot,
  PersistedDemoSnapshot,
  resolveFriendshipStatus,
  sendFriendRequest,
  serializeDemoSnapshot,
  unblockUserInState,
} from './utils/friendshipLogic';
import {
  createInitialDemoMessagingState,
  createInitialStandardMessagingState,
  deleteConversationForViewer,
  ensureConversationIcebreaker,
  getConversationDetailForViewer,
  getVisibleConversationsForViewer,
  getVisibleMessagesForViewer,
  sanitizePersistedMessagingState,
  sendDirectMessage,
  togglePinConversation,
} from './utils/messagingLogic';
import {
  appendRoomMessage,
  buildPersonalizedPromptQuestion,
  cancelInstantInvite,
  cancelRealtimeActivityOnBlock,
  changeRoomPrompt,
  checkCanSendInstantInvite,
  clearDemoCooldowns,
  createInitialDemoRealtimeState,
  createInitialStandardRealtimeState,
  DECISION_WAIT_DURATION_MS,
  dismissOfflineIcebreakerCard,
  endActiveChallengeRoom,
  fastForwardDecisionTimeout,
  fastForwardPendingInviteExpiry,
  fastForwardRoomExpiry,
  getActiveCooldownForPair,
  getIncomingIcebreakerCardsForUser,
  getIncomingPendingInviteForUser,
  getLatestInviteBetween,
  getOutgoingPendingInviteForUser,
  getPresenceDisplayStatus,
  getPresenceForUser,
  getPresenceMeta,
  getPrivateDecisionView,
  getRemainingSeconds,
  getRoomDecisionExpiresAt,
  getSentIcebreakerCardsForUser,
  getSharedCourses,
  isRoomDecisionPending,
  pickInitialPromptIndex,
  PresencePreset,
  reconcileExpiredInvitesAndRooms,
  replyToOfflineIcebreakerCard,
  respondToInstantInvite,
  sanitizePersistedRealtimeState,
  selectTopChallengeTopics,
  sendInstantChatInvite,
  sendOfflineIcebreakerCard,
  simulateRoomInactivity,
  submitRoomConnectionDecision,
  submitSafetyReport,
  toggleRoomParticipantDisconnect,
  updateUserPresence,
} from './utils/presenceInviteLogic';
import {
  applyDemoProfileOverride,
  MAX_GALLERY_PHOTOS,
  moveGalleryItem,
} from './utils/profileGalleryLogic';
import {
  addGalleryPhotoBlobs,
  clearAllDemoMedia,
  deleteOwnerAvatarBlob,
  deletePhotoRecordById,
  getDemoMediaOwnerKey,
  getPhotoRecordById,
  getRealMediaOwnerKey,
  isIndexedDbAvailable,
  loadMediaByOwner,
  resizeBlobToServerAvatarDataUrl,
  saveOwnerAvatarBlob,
  storedRecordToPhotoItem,
  updateGalleryPhotoOrder,
} from './utils/profileGalleryStorage';
import { formatCountdown, toggleLightReaction } from './utils/unionLogic';

const EMPTY_OWNER_MEDIA: {
  avatarUrl: string | null;
  gallery: ProfilePhotoItem[];
} = {
  avatarUrl: null,
  gallery: [],
};

function screenFromPathname(pathname: string): ScreenId {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/feed') return 'screen03';
  if (clean === '/friend-requests') return 'screen14';
  if (clean === '/challenge' || clean.startsWith('/challenge/')) {
    return 'screen06';
  }
  if (clean === '/messages') return 'screen09';
  if (clean === '/spaces' || clean.startsWith('/spaces/')) {
    return FEATURE_FLAGS.SHARED_SPACES_ENABLED ? 'screen10' : 'screen09';
  }
  if (clean === '/profile') return 'screen02';
  if (clean === '/settings') return 'screen13';
  return 'screen04';
}

function pathnameFromScreen(screen: ScreenId): string {
  switch (screen) {
    case 'screen02':
      return '/profile';
    case 'screen13':
      return '/settings';
    case 'screen03':
      return '/feed';
    case 'screen14':
      return '/friend-requests';
    case 'screen06':
    case 'screen07':
    case 'screen08':
      return '/challenge';
    case 'screen09':
      return '/messages';
    case 'screen10':
    case 'screen11':
    case 'screen12':
      return FEATURE_FLAGS.SHARED_SPACES_ENABLED ? '/spaces' : '/messages';
    default:
      return '/home';
  }
}

function extractChallengePartnerIdFromUrl(
  pathname: string,
  search = ''
): string | null {
  const clean = pathname.replace(/\/+$/, '');
  const match = clean.match(/^\/challenge\/([^/?#]+)$/);
  if (match && match[1]) {
    try {
      return decodeURIComponent(match[1]);
    } catch {
      return match[1];
    }
  }
  if (search) {
    const params = new URLSearchParams(search);
    const paramId = params.get('partnerId')?.trim();
    if (paramId) return paramId;
  }
  return null;
}

function getQueryToken(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  return params.get('token')?.trim() || '';
}

function loadInitialDemoSnapshot(): PersistedDemoSnapshot {
  const now = Date.now();
  if (typeof window !== 'undefined') {
    try {
      const parsed = parsePersistedDemoSnapshot(
        window.localStorage.getItem(DEMO_FRIENDSHIP_STORAGE_KEY)
      );
      if (parsed) {
        const sanitizedRealtime = reconcileExpiredInvitesAndRooms(
          sanitizePersistedRealtimeState(parsed.realtime, now),
          now,
          DEMO_ACCOUNT_PROFILES
        );
        return {
          ...parsed,
          realtime: sanitizedRealtime,
          messaging: sanitizePersistedMessagingState(parsed.messaging),
          feedPosts:
            parsed.feedPosts !== undefined
              ? parsed.feedPosts
              : createInitialDemoFeedPosts(now),
          appNotifications: parsed.appNotifications || [],
        };
      }
    } catch {
      // Ignore storage read errors
    }
  }
  return {
    enabled: false,
    activePersona: 'demo-a',
    state: createInitialDemoFriendshipState(now),
    realtime: createInitialDemoRealtimeState(now),
    messaging: createInitialDemoMessagingState(),
    feedPosts: createInitialDemoFeedPosts(now),
    appNotifications: [],
  };
}

interface ActionToast {
  id: number;
  tone: 'success' | 'neutral' | 'error';
  text: string;
}

interface OwnerMediaState {
  avatarUrl: string | null;
  gallery: ProfilePhotoItem[];
}

function getRealGalleryPublicPrefKey(userId: string): string {
  return `union_hust_real_gallery_public_v1_${userId}`;
}

function readRealGalleryPublicPref(userId: string): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(getRealGalleryPublicPrefKey(userId));
    if (raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export default function App() {
  // Authentication & Protected Routing State
  const [authStatus, setAuthStatus] = useState<'checking' | 'ready'>('checking');
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [capabilities, setCapabilities] = useState<AuthCapabilities>({
    emailServiceConfigured: false,
    databaseProvider: 'sqlite',
  });
  const [currentPath, setCurrentPath] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname || '/' : '/'
  );
  const [guardNotice, setGuardNotice] = useState<string | null>(null);
  const [authLoadError, setAuthLoadError] = useState<string | null>(null);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [quickstartDismissed, setQuickstartDismissed] = useState<boolean>(true);

  // Network Status
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  // Authenticated App Screen State
  const [currentScreen, setCurrentScreen] = useState<ScreenId>(() =>
    typeof window !== 'undefined'
      ? screenFromPathname(window.location.pathname)
      : 'screen04'
  );
  const [returnScreen, setReturnScreen] = useState<ScreenId>('screen04');

  // User & Discover State (HUST-only)
  const [myProfile, setMyProfile] = useState<StudentProfile>(INITIAL_ME);
  const [hiddenSuggestionIds, setHiddenSuggestionIds] = useState<string[]>([]);
  const [demoHiddenIds, setDemoHiddenIds] = useState<string[]>([]);
  const [discoverFilter, setDiscoverFilter] = useState<DiscoverFilterState>(
    DEFAULT_DISCOVER_FILTER
  );
  const [discoverIndex, setDiscoverIndex] = useState(0);
  const [isDiscoverLoading, setIsDiscoverLoading] = useState(false);
  const [selectedOtherUserId, setSelectedOtherUserId] =
    useState<string>('quang-huy');

  // Isolated Friendship & Realtime Presence/Invite Stores: Standard (logged-in user) vs Demo A/B (localStorage)
  const [standardFriendshipState, setStandardFriendshipState] =
    useState<FriendshipStoreState>(() => createInitialStandardFriendshipState());
  const [standardRealtimeState, setStandardRealtimeState] =
    useState<RealtimeChatStoreState>(() => createInitialStandardRealtimeState());
  const [demoSnapshot, setDemoSnapshot] = useState<PersistedDemoSnapshot>(() =>
    loadInitialDemoSnapshot()
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [viewedInviteId, setViewedInviteId] = useState<string | null>(null);
  const [dismissedModalInviteId, setDismissedModalInviteId] = useState<
    string | null
  >(null);
  const [busyActionKey, setBusyActionKey] = useState<string | null>(null);
  const [actionErrorById, setActionErrorById] = useState<
    Record<string, string>
  >({});
  const [actionToast, setActionToast] = useState<ActionToast | null>(null);
  const [offlineIcebreakerTarget, setOfflineIcebreakerTarget] =
    useState<StudentProfile | null>(null);
  const [reportTarget, setReportTarget] = useState<{
    profile: StudentProfile;
    context: SafetyReportRecord['context'];
  } | null>(null);

  // Isolated Local IndexedDB Media State (keyed by 'real:<userId>', 'demo:demo-a', 'demo:demo-b')
  const [mediaByOwner, setMediaByOwner] = useState<
    Record<string, OwnerMediaState>
  >({});
  const [mediaStorageError, setMediaStorageError] = useState<string | null>(
    null
  );
  const [realShowGalleryPublic, setRealShowGalleryPublic] =
    useState<boolean>(true);
  const ownerObjectUrlsRef = useRef<Map<string, string[]>>(new Map());
  // B1-T8: id tài khoản thật đang đăng nhập (authUser.id) – dùng để bỏ qua phản hồi đến muộn của tài khoản khác.
  const accountIdRef = useRef<string | null>(null);
  // undefined = chưa có kết quả kiểm tra phiên lần đầu (tải trang / F5).
  const lastAccountIdRef = useRef<string | null | undefined>(undefined);

  const revokeUrlsForOwner = useCallback((ownerKey: string) => {
    const prevUrls = ownerObjectUrlsRef.current.get(ownerKey);
    if (prevUrls && prevUrls.length > 0) {
      prevUrls.forEach((url) => URL.revokeObjectURL(url));
    }
    ownerObjectUrlsRef.current.delete(ownerKey);
  }, []);

  const refreshOwnerMediaFromDb = useCallback(async (ownerKey: string) => {
    try {
      const loaded = await loadMediaByOwner(ownerKey);
      const nextUrls: string[] = [];
      let avatarUrl: string | null = null;
      if (loaded.avatarRecord) {
        avatarUrl = URL.createObjectURL(loaded.avatarRecord.blob);
        nextUrls.push(avatarUrl);
      }
      const gallery: ProfilePhotoItem[] = loaded.galleryRecords.map((rec) => {
        const url = URL.createObjectURL(rec.blob);
        nextUrls.push(url);
        return storedRecordToPhotoItem(rec, url);
      });

      // B1-T8: ảnh của tài khoản thật khác (đã đăng xuất / đổi tài khoản) tải xong muộn ⇒ bỏ qua, không giữ trong bộ nhớ.
      if (
        ownerKey.startsWith('real:') &&
        ownerKey !== getRealMediaOwnerKey(accountIdRef.current ?? '')
      ) {
        nextUrls.forEach((url) => URL.revokeObjectURL(url));
        return;
      }

      const oldUrls = ownerObjectUrlsRef.current.get(ownerKey) || [];
      ownerObjectUrlsRef.current.set(ownerKey, nextUrls);
      setMediaByOwner((prev) => ({
        ...prev,
        [ownerKey]: { avatarUrl, gallery },
      }));

      // Revoke old Object URLs after state update commits so images never flash broken
      if (oldUrls.length > 0) {
        window.setTimeout(() => {
          oldUrls.forEach((url) => URL.revokeObjectURL(url));
        }, 0);
      }
    } catch (err) {
      setMediaStorageError(
        err instanceof Error
          ? err.message
          : 'Không thể tải thư viện ảnh cục bộ từ trình duyệt.'
      );
    }
  }, []);

  // Revoke all tracked Object URLs on App unmount
  useEffect(() => {
    const refMap = ownerObjectUrlsRef.current;
    return () => {
      refMap.forEach((urls) => urls.forEach((url) => URL.revokeObjectURL(url)));
      refMap.clear();
    };
  }, []);

  // Hydrate Demo A & Demo B media from IndexedDB on initial mount
  useEffect(() => {
    if (!FEATURE_FLAGS.DEMO_MODE_ENABLED) return; // B1-FINAL: Demo tắt trên production (dữ liệu giữ nguyên)
    void refreshOwnerMediaFromDb(getDemoMediaOwnerKey('demo-a'));
    void refreshOwnerMediaFromDb(getDemoMediaOwnerKey('demo-b'));
  }, [refreshOwnerMediaFromDb]);

  // B3.2: thư viện ảnh của tài khoản thật lưu ở Backend (PostgreSQL). Khi đăng nhập / khôi phục phiên:
  //   1) tải thư viện từ server; 2) chuyển ảnh cũ trong IndexedDB của CHÍNH tài khoản này lên server
  //   (không xóa bản cục bộ; chạy lại không nhân đôi); 3) lỗi mạng ⇒ tạm hiển thị bản cục bộ, không mất ảnh.
  const applyServerMedia = useCallback(
    (ownerKey: string, forAccountId: string, media: Awaited<ReturnType<typeof fetchMyMedia>>) => {
      if (accountIdRef.current !== forAccountId) return;
      revokeUrlsForOwner(ownerKey);
      setMediaByOwner((prev) => ({
        ...prev,
        [ownerKey]: { avatarUrl: null, gallery: media.gallery.map(serverPhotoToItem) },
      }));
      setRealShowGalleryPublic(media.showGalleryPublic);
    },
    [revokeUrlsForOwner]
  );

  useEffect(() => {
    if (!authUser) return;
    const accountId = authUser.id;
    const ownerKey = getRealMediaOwnerKey(accountId);
    let cancelled = false;
    void (async () => {
      try {
        let media = await fetchMyMedia();
        if (cancelled) return;
        applyServerMedia(ownerKey, accountId, media);
        if (!isIndexedDbAvailable()) return;
        const local = await loadMediaByOwner(ownerKey);
        const prefKey = getRealGalleryPublicPrefKey(accountId);
        const plan = planLocalGalleryMigration(
          local.galleryRecords,
          ownerKey,
          new Set(media.gallery.map((p) => p.clientKey).filter((k): k is string => Boolean(k)))
        );
        const result = await runLocalGalleryMigration(
          plan,
          async ({ record, clientKey }) => {
            const compressed = await compressImageForUpload(record.blob, 'gallery');
            await uploadGalleryPhotoApi(compressed, record.fileName, clientKey);
          },
          () => !cancelled && accountIdRef.current === accountId
        );
        // Cài đặt hiện thư viện công khai cũ (localStorage) chỉ chuyển một lần, và chỉ khi người dùng từng TẮT.
        const migratedFlag = `union_media_pref_migrated:${accountId}`;
        let storage: Storage | null = null;
        try {
          storage = window.localStorage;
        } catch {
          storage = null;
        }
        let prefChanged = false;
        if (storage && storage.getItem(migratedFlag) !== '1') {
          if (storage.getItem(prefKey) === 'false' && media.showGalleryPublic) {
            await setShowGalleryPublicApi(false);
            prefChanged = true;
          }
          storage.setItem(migratedFlag, '1');
        }
        if (cancelled) return;
        if (result.uploaded > 0 || prefChanged) {
          media = await fetchMyMedia();
          if (!cancelled) applyServerMedia(ownerKey, accountId, media);
        }
      } catch {
        // Máy chủ chưa sẵn sàng: giữ ảnh cục bộ để người dùng vẫn thấy ảnh của mình.
        if (!cancelled) {
          setRealShowGalleryPublic(readRealGalleryPublicPref(accountId));
          void refreshOwnerMediaFromDb(ownerKey);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authUser?.id, applyServerMedia, refreshOwnerMediaFromDb]);

  const [standardFeedPosts, setStandardFeedPosts] = useState<FeedPost[]>(() =>
    createInitialStandardFeedPosts()
  );
  const [focusedFeedPostId, setFocusedFeedPostId] = useState<string | null>(
    null
  );
  const [standardAppNotifications, setStandardAppNotifications] = useState<
    AppNotificationItem[]
  >([]);
  const [isNotificationCenterOpen, setIsNotificationCenterOpen] =
    useState(false);
  // B2: hồ sơ người dùng thật từ Backend (Khám phá + bộ nhớ đệm hồ sơ bạn bè / người gửi lời mời). Không dùng hồ sơ mẫu.
  const [serverDiscover, setServerDiscover] = useState<{
    profiles: StudentProfile[];
    total: number;
  }>({ profiles: [], total: 0 });
  const [socialProfiles, setSocialProfiles] = useState<
    Record<string, StudentProfile>
  >({});
  const socialProfilesRef = useRef<Record<string, StudentProfile>>({});
  socialProfilesRef.current = socialProfiles;
  const discoverIdsRef = useRef<string[]>([]);
  discoverIdsRef.current = serverDiscover.profiles.map((p) => p.id);
  // B3.1: mốc tin nhắn đã đồng bộ + số tin chưa đọc theo từng người (do Backend tính) của tài khoản thật.
  const interactionSinceRef = useRef(0);
  const [unreadByPartner, setUnreadByPartner] = useState<Record<string, number>>({});

  // Solution 1 – 3-Minute Challenge (Friend-only: direct partner vs random among friends)
  const [challengeMode, setChallengeMode] = useState<ChallengeMode>(() => {
    if (typeof window === 'undefined') return 'profile';
    const urlPartner = extractChallengePartnerIdFromUrl(
      window.location.pathname,
      window.location.search
    );
    return urlPartner ? 'profile' : 'random';
  });
  const [challengePartnerId, setChallengePartnerId] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return (
      extractChallengePartnerIdFromUrl(
        window.location.pathname,
        window.location.search
      ) || ''
    );
  });
  const [challengeQuickTags, setChallengeQuickTags] = useState<string[]>(() =>
    normalizeQuickChallengeTopics(INITIAL_ME.interests)
  );
  const [challengeMatchSummary, setChallengeMatchSummary] =
    useState<string>('');
  const [challengeTopicLimitNotice, setChallengeTopicLimitNotice] = useState<
    string | null
  >(null);
  const [discussedTopics, setDiscussedTopics] = useState<string[]>([
    'Điểm chung',
  ]);

  // Solution 2 – Messages & Quiet Spaces (Isolated Standard vs Demo A/B Messaging Stores)
  const [messagesSubTab, setMessagesSubTab] = useState<MessagesSubTab>('chat');
  const [standardMessagingState, setStandardMessagingState] =
    useState<MessagingStoreState>(() => createInitialStandardMessagingState());
  const [activeChatUserId, setActiveChatUserId] = useState<string | null>(null);
  const [chatActionError, setChatActionError] = useState<string | undefined>(
    undefined
  );
  const [spaces, setSpaces] = useState<SharedSpace[]>(INITIAL_SHARED_SPACES);
  const [activeSpaceId, setActiveSpaceId] = useState<string>('space-photo');
  const [isOneTapSheetOpen, setIsOneTapSheetOpen] = useState(false);

  // Persist isolated Demo A/B snapshot in localStorage (non-sensitive demo data only)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(
        DEMO_FRIENDSHIP_STORAGE_KEY,
        serializeDemoSnapshot(demoSnapshot)
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [demoSnapshot]);

  // Auto-dismiss transient toast
  useEffect(() => {
    if (!actionToast) return;
    const timer = window.setTimeout(() => {
      setActionToast((prev) => (prev?.id === actionToast.id ? null : prev));
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [actionToast]);

  const showToast = useCallback(
    (text: string, tone: ActionToast['tone'] = 'success') => {
      setActionToast({ id: Date.now(), tone, text });
    },
    []
  );

  const navigatePath = useCallback((nextPath: string, replace = false) => {
    if (
      typeof window !== 'undefined' &&
      window.location.pathname !== nextPath
    ) {
      if (replace) {
        window.history.replaceState(null, '', nextPath);
      } else {
        window.history.pushState(null, '', nextPath);
      }
    }
    setCurrentPath(nextPath);
  }, []);

  const navigateToScreen = useCallback(
    (screen: ScreenId, customPath?: string) => {
      setCurrentScreen(screen);
      const nextPath = customPath || pathnameFromScreen(screen);
      if (
        typeof window !== 'undefined' &&
        window.location.pathname !== nextPath
      ) {
        window.history.pushState(null, '', nextPath);
        setCurrentPath(nextPath);
      }
    },
    []
  );

  // B1-T8: state mô phỏng của tài khoản thật (kết bạn, presence, tin nhắn, bảng tin, thông báo, ẩn gợi ý…) chỉ
  // thuộc về MỘT tài khoản. Đặt lại về trạng thái sạch với người xem = authUser.id khi đổi tài khoản.
  const resetRealAccountScopedState = useCallback((viewerId: string) => {
    setHiddenSuggestionIds([]);
    setDiscoverFilter(DEFAULT_DISCOVER_FILTER);
    setDiscoverIndex(0);
    setStandardFriendshipState(createInitialStandardFriendshipState());
    setStandardRealtimeState(
      createInitialStandardRealtimeState(Date.now(), viewerId)
    );
    setViewedInviteId(null);
    setDismissedModalInviteId(null);
    setBusyActionKey(null);
    setActionErrorById({});
    setStandardFeedPosts(createInitialStandardFeedPosts());
    setStandardAppNotifications([]);
    setServerDiscover({ profiles: [], total: 0 });
    setSocialProfiles({});
    setFocusedFeedPostId(null);
    setIsNotificationCenterOpen(false);
    setStandardMessagingState(createInitialStandardMessagingState());
    interactionSinceRef.current = 0;
    setUnreadByPartner({});
    setActiveChatUserId(null);
    setChatActionError(undefined);
    setSpaces(INITIAL_SHARED_SPACES);
    setActiveSpaceId('space-photo');
    setIsOneTapSheetOpen(false);
    setMessagesSubTab('chat');
    setOfflineIcebreakerTarget(null);
    setReportTarget(null);
    setMediaStorageError(null);
  }, []);

  // B1-T8: gọi ở MỌI nơi đổi tài khoản thật trên giao diện (kiểm tra phiên, đăng nhập, đăng xuất, hết phiên),
  // cùng lượt cập nhật với setAuthUser ⇒ không có khung hình nào hiển thị dữ liệu của tài khoản trước.
  // Không xóa dữ liệu lưu trữ (localStorage / IndexedDB / Demo) – chỉ đặt lại state trong bộ nhớ.
  const switchAccountContext = useCallback(
    (nextUser: AuthUser | null) => {
      const nextId = nextUser?.id ?? null;
      const previousId = lastAccountIdRef.current;
      const transition = classifyAccountTransition(previousId, nextId);
      lastAccountIdRef.current = nextId;
      accountIdRef.current = nextId;
      // B1-FINAL: mọi request sau đây gửi kèm id tài khoản này (Backend chặn ghi nhầm tài khoản khi nhiều tab).
      setExpectedAccountId(nextId);
      if (transition === 'none') return;

      resetRealAccountScopedState(resolveRealViewerId(nextUser));
      if (previousId) {
        // Giải phóng ảnh (Object URL) của tài khoản trước khỏi bộ nhớ; ảnh trong IndexedDB giữ nguyên.
        const previousKey = getRealMediaOwnerKey(previousId);
        revokeUrlsForOwner(previousKey);
        setMediaByOwner((prev) => {
          if (!(previousKey in prev)) return prev;
          const next = { ...prev };
          delete next[previousKey];
          return next;
        });
      }
      if (nextId === null) {
        setMyProfile(INITIAL_ME);
        setRealShowGalleryPublic(true);
      }
      if (shouldLeaveDemoOnTransition(transition)) {
        setDemoSnapshot((prev) =>
          prev.enabled ? { ...prev, enabled: false } : prev
        );
      }
    },
    [resetRealAccountScopedState, revokeUrlsForOwner]
  );

  // B1-T8: dữ liệu tài khoản trả về từ Backend (lưu hồ sơ, ảnh đại diện, quyền riêng tư) chỉ được áp dụng khi
  // vẫn đúng tài khoản đang đăng nhập; phản hồi đến muộn của tài khoản khác bị bỏ qua.
  const applyServerUserUpdate = useCallback((updatedUser: AuthUser): boolean => {
    if (accountIdRef.current !== updatedUser.id) return false;
    setAuthUser((prev) => applySameAccountUpdate(prev, updatedUser));
    setMyProfile((prev) =>
      prev.id === updatedUser.id ? authUserToStudentProfile(updatedUser) : prev
    );
    return true;
  }, []);

  // Sync browser online/offline status
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Listen to browser Back/Forward navigation
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = () => {
      const nextPath = window.location.pathname || '/';
      if (
        !FEATURE_FLAGS.SHARED_SPACES_ENABLED &&
        (nextPath === '/spaces' || nextPath.startsWith('/spaces/'))
      ) {
        window.history.replaceState(null, '', '/messages');
        setCurrentPath('/messages');
        setCurrentScreen('screen09');
        return;
      }
      setCurrentPath(nextPath);
      const nextScreen = screenFromPathname(nextPath);
      setCurrentScreen(nextScreen);
      if (nextScreen === 'screen06') {
        const urlPartnerId = extractChallengePartnerIdFromUrl(
          nextPath,
          window.location.search
        );
        if (urlPartnerId) {
          setChallengeMode('profile');
          setChallengePartnerId(urlPartnerId);
        } else {
          setChallengeMode('random');
        }
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Hydrate server-verified session on initial load, reload, or manual retry
  const verifyAuthSession = useCallback(async () => {
    setAuthStatus('checking');
    setAuthLoadError(null);
    try {
      const res = await fetchAuthSession();
      setCapabilities({
        emailServiceConfigured: Boolean(res.emailServiceConfigured),
        databaseProvider: res.databaseProvider || 'sqlite',
      });
      if (res.authenticated && res.user) {
        switchAccountContext(res.user);
        setAuthUser(res.user);
        const hydratedProfile = authUserToStudentProfile(res.user);
        setMyProfile(hydratedProfile);
        setChallengeQuickTags(
          normalizeQuickChallengeTopics(hydratedProfile.interests)
        );
      } else {
        switchAccountContext(null);
        setAuthUser(null);
      }
      setAuthStatus('ready');
    } catch (err) {
      switchAccountContext(null);
      setAuthUser(null);
      setAuthLoadError(
        err instanceof Error
          ? err.message
          : 'Không thể kết nối tới máy chủ UNION HUST. Vui lòng thử lại.'
      );
      setAuthStatus('ready');
    }
  }, [switchAccountContext]);

  useEffect(() => {
    void verifyAuthSession();
  }, [verifyAuthSession]);

  // F2 (B1-T7.1): sau khi xác minh email, KHÔNG dùng user trong phản hồi xác minh để đặt authUser
  // (xác minh không phải đăng nhập). Chỉ làm mới từ GET /api/auth/me theo cookie phiên hiện tại và chỉ
  // cập nhật khi phiên đó đúng là tài khoản đang đăng nhập; chưa đăng nhập ⇒ giữ nguyên trạng thái.
  const handleEmailVerified = useCallback(async () => {
    try {
      const session = await fetchAuthSession();
      setAuthUser((prev) => resolveAuthUserAfterEmailVerification(prev, session));
    } catch {
      // Không làm mới được thì giữ nguyên trạng thái hiện tại (lần tải trang sau sẽ đồng bộ lại).
    }
  }, []);

  // Handle global 401 session expiry from any authenticated API request
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleSessionExpired = () => {
      setAuthUser((prev) => {
        if (!prev) return null;
        setGuardNotice(
          'Phiên đăng nhập của bạn đã hết hạn. Vui lòng đăng nhập lại để tiếp tục.'
        );
        navigatePath('/login', true);
        return null;
      });
      // B1-T8: hết phiên ⇒ state của tài khoản cũ không còn hiển thị cho lần đăng nhập sau.
      switchAccountContext(null);
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired);
    return () =>
      window.removeEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired);
  }, [navigatePath, switchAccountContext]);

  // B1-FINAL: tab khác đã đăng nhập tài khoản khác ⇒ Backend từ chối thao tác ghi (409 ACCOUNT_MISMATCH).
  // Đồng bộ lại giao diện theo phiên thực tế (GET /api/auth/me) – không thực hiện thao tác thay tài khoản khác.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleAccountMismatch = () => {
      showToast(
        'Tài khoản đăng nhập trên trình duyệt này đã thay đổi ở một tab khác. Đã chuyển sang tài khoản đang đăng nhập; thao tác vừa rồi chưa được thực hiện.',
        'neutral'
      );
      void verifyAuthSession();
    };
    window.addEventListener(ACCOUNT_MISMATCH_EVENT, handleAccountMismatch);
    return () =>
      window.removeEventListener(ACCOUNT_MISMATCH_EVENT, handleAccountMismatch);
  }, [showToast, verifyAuthSession]);

  // Load per-user first-run quickstart banner preference (non-blocking, dismissible)
  useEffect(() => {
    if (typeof window === 'undefined' || !authUser?.id) {
      setQuickstartDismissed(true);
      return;
    }
    try {
      const dismissed =
        window.localStorage.getItem(
          `union-hust:quickstart-dismissed:${authUser.id}`
        ) === '1';
      setQuickstartDismissed(dismissed);
    } catch {
      setQuickstartDismissed(false);
    }
  }, [authUser?.id]);

  // Enforce protected route guard whenever auth state or URL path changes
  useEffect(() => {
    if (authStatus !== 'ready') return;
    const decision = resolveRouteGuard(currentPath, authUser);
    if (!decision.allowed && decision.redirectTo) {
      if (decision.notice) {
        if (authUser && decision.redirectTo === '/home') {
          showToast(decision.notice, 'neutral');
        } else {
          setGuardNotice(decision.notice);
        }
      }
      navigatePath(decision.redirectTo, true);
      if (decision.redirectTo === '/home') {
        setCurrentScreen('screen04');
      }
      return;
    }
    if (
      !FEATURE_FLAGS.SHARED_SPACES_ENABLED &&
      (currentPath === '/spaces' || currentPath.startsWith('/spaces/'))
    ) {
      navigatePath('/messages', true);
      setCurrentScreen('screen09');
    }
  }, [authStatus, authUser, currentPath, navigatePath, showToast]);

  const handleAuthenticated = useCallback(
    (
      user: AuthUser,
      meta?: {
        verificationEmailSent?: boolean;
        emailServiceConfigured?: boolean;
      }
    ) => {
      switchAccountContext(user);
      setAuthUser(user);
      const nextProfile = authUserToStudentProfile(user);
      setMyProfile(nextProfile);
      setChallengeQuickTags(
        normalizeQuickChallengeTopics(nextProfile.interests)
      );

      if (meta?.verificationEmailSent) {
        setGuardNotice(
          'Tạo tài khoản thành công! Chúng tôi đã gửi liên kết xác minh tới email của bạn.'
        );
      } else {
        setGuardNotice(null);
      }

      if (user.profileCompleted) {
        setCurrentScreen('screen04');
        navigatePath('/home', true);
      } else {
        navigatePath('/onboarding', true);
      }
    },
    [navigatePath, switchAccountContext]
  );

  const handleProfileCompleted = useCallback(
    (updatedUser: AuthUser) => {
      // B1-T8: phản hồi hoàn tất hồ sơ đến sau khi đã đăng xuất / đổi tài khoản ⇒ bỏ qua.
      if (accountIdRef.current !== updatedUser.id) return;
      setAuthUser(updatedUser);
      const nextProfile = authUserToStudentProfile(updatedUser);
      setMyProfile(nextProfile);
      setChallengeQuickTags(
        normalizeQuickChallengeTopics(nextProfile.interests)
      );
      setGuardNotice(null);
      setCurrentScreen('screen04');
      navigatePath('/home', true);
    },
    [navigatePath]
  );

  const handleLogout = useCallback(async () => {
    setIsLoggingOut(true);
    try {
      if (authUser && typeof window !== 'undefined') {
        window.localStorage.removeItem(
          getOnboardingDraftStorageKey(authUser.id)
        );
      }
      await logoutSession();
    } catch {
      // Clear client state even if network hiccups
    } finally {
      // B1-T8: đặt lại toàn bộ state theo tài khoản (danh sách trước đây nằm ở đây, nay dùng chung với
      // đăng nhập / hết phiên trong switchAccountContext → resetRealAccountScopedState).
      switchAccountContext(null);
      setAuthUser(null);
      setActionToast(null);
      setGuardNotice('Bạn đã đăng xuất khỏi tài khoản UNION HUST.');
      navigatePath('/login', true);
      setIsLoggingOut(false);
    }
  }, [authUser, navigatePath, switchAccountContext]);

  // Derived Active Viewer & Isolated Store Selection (Standard vs Demo A/B)
  // B1-FINAL: Demo chỉ hoạt động khi FEATURE_FLAGS.DEMO_MODE_ENABLED (development); production luôn là tài khoản thật.
  const isDemoMode = FEATURE_FLAGS.DEMO_MODE_ENABLED && demoSnapshot.enabled;
  const activePersona: DemoPersonaId = demoSnapshot.activePersona;
  // B1-T8: tài khoản thật dùng authUser.id (trước đây là id giả 'me'); Demo dùng 'demo-a' / 'demo-b'.
  const realViewerId = resolveRealViewerId(authUser);
  const activeViewerId = resolveActiveViewerId({
    isDemoMode,
    activePersona,
    authUser,
  });

  const realMediaOwnerKey = authUser
    ? getRealMediaOwnerKey(authUser.id)
    : 'real:guest';
  const demoAMediaKey = getDemoMediaOwnerKey('demo-a');
  const demoBMediaKey = getDemoMediaOwnerKey('demo-b');
  const activeMediaOwnerKey = isDemoMode
    ? getDemoMediaOwnerKey(activePersona)
    : realMediaOwnerKey;

  const realOwnerMedia = mediaByOwner[realMediaOwnerKey] || EMPTY_OWNER_MEDIA;
  const demoAMedia = mediaByOwner[demoAMediaKey] || EMPTY_OWNER_MEDIA;
  const demoBMedia = mediaByOwner[demoBMediaKey] || EMPTY_OWNER_MEDIA;

  const resolvedRealProfile: StudentProfile = useMemo(
    () => ({
      ...myProfile,
      galleryPhotos: realOwnerMedia.gallery,
      showGalleryOnPublicProfile: realShowGalleryPublic,
    }),
    [myProfile, realOwnerMedia.gallery, realShowGalleryPublic]
  );

  const resolvedDemoProfileA: StudentProfile = useMemo(
    () =>
      applyDemoProfileOverride(
        DEMO_ACCOUNT_PROFILES['demo-a'],
        demoSnapshot.demoProfiles?.['demo-a'],
        demoAMedia.avatarUrl,
        demoAMedia.gallery
      ),
    [demoSnapshot.demoProfiles, demoAMedia.avatarUrl, demoAMedia.gallery]
  );

  const resolvedDemoProfileB: StudentProfile = useMemo(
    () =>
      applyDemoProfileOverride(
        DEMO_ACCOUNT_PROFILES['demo-b'],
        demoSnapshot.demoProfiles?.['demo-b'],
        demoBMedia.avatarUrl,
        demoBMedia.gallery
      ),
    [demoSnapshot.demoProfiles, demoBMedia.avatarUrl, demoBMedia.gallery]
  );

  const activeViewerProfile = isDemoMode
    ? activePersona === 'demo-a'
      ? resolvedDemoProfileA
      : resolvedDemoProfileB
    : resolvedRealProfile;

  const activeViewerGalleryPhotos = isDemoMode
    ? activePersona === 'demo-a'
      ? demoAMedia.gallery
      : demoBMedia.gallery
    : realOwnerMedia.gallery;

  const activeViewerShowGalleryPublic =
    activeViewerProfile.showGalleryOnPublicProfile !== false;

  const activeFriendshipState = isDemoMode
    ? demoSnapshot.state
    : standardFriendshipState;
  const activeRealtimeState = useMemo(
    () =>
      isDemoMode
        ? demoSnapshot.realtime || createInitialDemoRealtimeState()
        : standardRealtimeState,
    [isDemoMode, demoSnapshot.realtime, standardRealtimeState]
  );
  const activeMessagingState = useMemo(
    () =>
      isDemoMode
        ? demoSnapshot.messaging || createInitialDemoMessagingState()
        : standardMessagingState,
    [isDemoMode, demoSnapshot.messaging, standardMessagingState]
  );
  const activeHiddenIds = isDemoMode ? demoHiddenIds : hiddenSuggestionIds;

  const activeBlockedIds = useMemo(() => {
    const ids = new Set<string>();
    for (const block of activeFriendshipState.blocks) {
      if (block.blockerId === activeViewerId) ids.add(block.blockedId);
      if (block.blockedId === activeViewerId) ids.add(block.blockerId);
    }
    return Array.from(ids);
  }, [activeFriendshipState.blocks, activeViewerId]);

  const getPrivacyForUserId = useCallback(
    (userId: string): AccountPrivacySettings => {
      if (userId === 'demo-a' || userId === 'demo-b') {
        const stored = demoSnapshot.demoProfiles?.[userId]?.privacy;
        return {
          showInDiscover: stored?.showInDiscover ?? true,
          showEmailOnProfile: stored?.showEmailOnProfile ?? false,
          allowChallengeInvites: stored?.allowChallengeInvites ?? true,
        };
      }
      if (authUser && isOwnAccountId(userId, authUser)) {
        return authUser.privacy;
      }
      return {
        showInDiscover: true,
        showEmailOnProfile: false,
        allowChallengeInvites: true,
      };
    },
    [authUser, demoSnapshot.demoProfiles]
  );

  const activeViewerPrivacy = useMemo(
    () => getPrivacyForUserId(activeViewerId),
    [activeViewerId, getPrivacyForUserId]
  );

  const activeFeedPostsRaw = useMemo(
    () =>
      isDemoMode
        ? demoSnapshot.feedPosts ?? createInitialDemoFeedPosts()
        : standardFeedPosts,
    [demoSnapshot.feedPosts, isDemoMode, standardFeedPosts]
  );

  const visibleFeedPosts = useMemo(
    () =>
      projectFeedPostsForViewer(
        activeFeedPostsRaw,
        activeViewerId,
        activeBlockedIds,
        nowMs
      ),
    [activeBlockedIds, activeFeedPostsRaw, activeViewerId, nowMs]
  );

  const activeAppNotificationsRaw = useMemo(
    () =>
      isDemoMode
        ? demoSnapshot.appNotifications || []
        : standardAppNotifications,
    [demoSnapshot.appNotifications, isDemoMode, standardAppNotifications]
  );

  const viewerAppNotifications = useMemo(
    () =>
      getNotificationsForViewer(
        activeAppNotificationsRaw,
        activeViewerId,
        activeBlockedIds
      ),
    [activeAppNotificationsRaw, activeBlockedIds, activeViewerId]
  );

  const unreadAppNotificationCount = useMemo(
    () =>
      getUnreadNotificationCount(
        activeAppNotificationsRaw,
        activeViewerId,
        activeBlockedIds
      ),
    [activeAppNotificationsRaw, activeBlockedIds, activeViewerId]
  );

  const activeDiscoverPool = useMemo(() => {
    if (!isDemoMode) return serverDiscover.profiles;
    const counterpartId: DemoPersonaId =
      activePersona === 'demo-a' ? 'demo-b' : 'demo-a';
    const counterpart =
      counterpartId === 'demo-b' ? resolvedDemoProfileB : resolvedDemoProfileA;
    const counterpartVisibleInDiscover =
      getPrivacyForUserId(counterpartId).showInDiscover !== false;
    const others = DISCOVER_PROFILES.filter((p) => p.id !== 'quang-huy');
    return counterpartVisibleInDiscover ? [counterpart, ...others] : others;
  }, [
    isDemoMode,
    activePersona,
    resolvedDemoProfileA,
    resolvedDemoProfileB,
    getPrivacyForUserId,
    serverDiscover.profiles,
  ]);

  const activeProfilesById = useMemo(() => {
    const map: Record<string, StudentProfile> = {
      'demo-a': resolvedDemoProfileA,
      'demo-b': resolvedDemoProfileB,
    };
    // B1-T8: hồ sơ thật được tra theo authUser.id và KHÔNG có mặt trong Demo (dữ liệu thật không lọt vào Demo).
    if (!isDemoMode) {
      map[realViewerId] = resolvedRealProfile;
    }
    if (isDemoMode) {
      DISCOVER_PROFILES.forEach((p) => {
        map[p.id] = p;
      });
    } else {
      // B2: tài khoản thật chỉ thấy hồ sơ thật do Backend trả về.
      Object.values(socialProfiles).forEach((p) => {
        map[p.id] = p;
      });
      serverDiscover.profiles.forEach((p) => {
        map[p.id] = p;
      });
      map[realViewerId] = resolvedRealProfile;
    }
    return map;
  }, [
    isDemoMode,
    realViewerId,
    resolvedRealProfile,
    resolvedDemoProfileA,
    resolvedDemoProfileB,
    socialProfiles,
    serverDiscover.profiles,
  ]);

  const excludedDiscoverIds = useMemo(
    () => [...activeBlockedIds, ...activeHiddenIds],
    [activeBlockedIds, activeHiddenIds]
  );

  const totalUnfilteredAvailable = useMemo(
    () =>
      filterDiscoverProfiles(
        activeDiscoverPool,
        DEFAULT_DISCOVER_FILTER,
        excludedDiscoverIds,
        activeViewerId,
        isDemoMode ? undefined : authUser?.email
      ),
    [
      activeDiscoverPool,
      excludedDiscoverIds,
      activeViewerId,
      isDemoMode,
      authUser?.email,
    ]
  );

  const filteredDiscoverProfiles = useMemo(
    () =>
      filterDiscoverProfiles(
        activeDiscoverPool,
        discoverFilter,
        excludedDiscoverIds,
        activeViewerId,
        isDemoMode ? undefined : authUser?.email
      ),
    [
      activeDiscoverPool,
      discoverFilter,
      excludedDiscoverIds,
      activeViewerId,
      isDemoMode,
      authUser?.email,
    ]
  );

  const safeDiscoverIndex = clampDiscoverIndex(
    discoverIndex,
    filteredDiscoverProfiles.length
  );

  // Friendship Queries for Active Viewer
  const getFriendshipStatusForUser = useCallback(
    (userId: string) =>
      resolveFriendshipStatus(activeViewerId, userId, activeFriendshipState),
    [activeViewerId, activeFriendshipState]
  );

  const getPendingRequestForUser = useCallback(
    (userId: string) =>
      findPendingRequestBetween(activeViewerId, userId, activeFriendshipState),
    [activeViewerId, activeFriendshipState]
  );

  const pendingReceivedCount = useMemo(
    () =>
      getReceivedFriendRequests(activeViewerId, activeFriendshipState).length,
    [activeViewerId, activeFriendshipState]
  );

  const pendingCountForDemoA = useMemo(
    () => getReceivedFriendRequests('demo-a', demoSnapshot.state).length,
    [demoSnapshot.state]
  );

  const pendingCountForDemoB = useMemo(
    () => getReceivedFriendRequests('demo-b', demoSnapshot.state).length,
    [demoSnapshot.state]
  );

  const activeFriendIds = useMemo(
    () => getFriendIdsForUser(activeViewerId, activeFriendshipState),
    [activeViewerId, activeFriendshipState]
  );

  const eligibleRandomFriends = useMemo(() => {
    const hiddenSet = new Set(activeHiddenIds);
    return activeDiscoverPool.filter((candidate) => {
      if (!candidate || candidate.id === activeViewerId) return false;
      if (hiddenSet.has(candidate.id)) return false;
      if (
        getBlockRelation(
          activeViewerId,
          candidate.id,
          activeFriendshipState.blocks
        ) !== 'none'
      ) {
        return false;
      }
      if (getPrivacyForUserId(candidate.id).allowChallengeInvites === false) {
        return false;
      }
      const presenceDisplay = getPresenceDisplayStatus(
        getPresenceForUser(candidate.id, activeRealtimeState)
      );
      if (presenceDisplay === 'in_challenge') return false;
      return true;
    });
  }, [
    activeViewerId,
    activeDiscoverPool,
    activeFriendshipState.blocks,
    activeHiddenIds,
    activeRealtimeState,
    getPrivacyForUserId,
  ]);

  // Messages conversations: sorted pinned-first, then newest message DESC; respects per-user deletes & read-only blocked history
  const visibleConversations = useMemo(
    () =>
      getVisibleConversationsForViewer(
        activeViewerId,
        activeFriendshipState,
        activeMessagingState,
        activeProfilesById,
        isDemoMode
      ),
    [
      activeViewerId,
      activeFriendshipState,
      activeMessagingState,
      activeProfilesById,
      isDemoMode,
    ]
  );

  const activeConversationDetail = useMemo(() => {
    if (activeChatUserId) {
      return getConversationDetailForViewer(
        activeViewerId,
        activeChatUserId,
        activeFriendshipState,
        activeMessagingState,
        activeProfilesById,
        isDemoMode
      );
    }
    return visibleConversations[0] || null;
  }, [
    activeChatUserId,
    activeViewerId,
    activeFriendshipState,
    activeMessagingState,
    activeProfilesById,
    isDemoMode,
    visibleConversations,
  ]);

  const blockedUsersForViewer = useMemo(() => {
    const records = getBlockedRecordsByViewer(
      activeViewerId,
      activeFriendshipState
    );
    return records
      .map((rec) => {
        const profile = activeProfilesById[rec.blockedId];
        return profile ? { profile, createdAt: rec.createdAt } : null;
      })
      .filter((item): item is { profile: StudentProfile; createdAt: number } =>
        Boolean(item)
      );
  }, [activeViewerId, activeFriendshipState.blocks, activeProfilesById]);

  // Apply mutation to the currently active store (isolated Standard vs Demo)
  const updateActiveFriendshipState = useCallback(
    (updater: (prev: FriendshipStoreState) => FriendshipStoreState) => {
      if (isDemoMode) {
        setDemoSnapshot((prev) => {
          const nextState = updater(prev.state);
          if (nextState === prev.state) return prev;
          return {
            ...prev,
            state: nextState,
          };
        });
      } else {
        setStandardFriendshipState((prev) => updater(prev));
      }
    },
    [isDemoMode]
  );

  const updateActiveRealtimeState = useCallback(
    (updater: (prev: RealtimeChatStoreState) => RealtimeChatStoreState) => {
      if (isDemoMode) {
        setDemoSnapshot((prev) => {
          const currentRealtime =
            prev.realtime || createInitialDemoRealtimeState();
          const nextRealtime = updater(currentRealtime);
          if (nextRealtime === prev.realtime) return prev;
          return {
            ...prev,
            realtime: nextRealtime,
          };
        });
      } else {
        setStandardRealtimeState((prev) => updater(prev));
      }
    },
    [isDemoMode]
  );

  const updateActiveMessagingState = useCallback(
    (updater: (prev: MessagingStoreState) => MessagingStoreState) => {
      if (isDemoMode) {
        setDemoSnapshot((prev) => {
          const currentMessaging =
            prev.messaging || createInitialDemoMessagingState();
          const nextMessaging = updater(currentMessaging);
          if (nextMessaging === prev.messaging) return prev;
          return {
            ...prev,
            messaging: nextMessaging,
          };
        });
      } else {
        setStandardMessagingState((prev) => updater(prev));
      }
    },
    [isDemoMode]
  );

  const updateActiveFeedPosts = useCallback(
    (updater: (prev: FeedPost[]) => FeedPost[]) => {
      if (isDemoMode) {
        setDemoSnapshot((prev) => {
          const currentFeed = prev.feedPosts ?? createInitialDemoFeedPosts();
          const nextFeed = updater(currentFeed);
          if (nextFeed === prev.feedPosts) return prev;
          return {
            ...prev,
            feedPosts: nextFeed,
          };
        });
      } else {
        setStandardFeedPosts((prev) => updater(prev));
      }
    },
    [isDemoMode]
  );

  const updateActiveAppNotifications = useCallback(
    (updater: (prev: AppNotificationItem[]) => AppNotificationItem[]) => {
      if (isDemoMode) {
        setDemoSnapshot((prev) => {
          const currentList = prev.appNotifications || [];
          const nextList = updater(currentList);
          if (nextList === currentList && prev.appNotifications) return prev;
          return {
            ...prev,
            appNotifications: nextList,
          };
        });
      } else {
        setStandardAppNotifications((prev) => updater(prev));
      }
    },
    [isDemoMode]
  );

  const emitAppNotification = useCallback(
    (input: CreateNotificationInput, now = Date.now()) => {
      updateActiveAppNotifications((prev) =>
        pushAppNotification(prev, input, now)
      );
    },
    [updateActiveAppNotifications]
  );

  // ---------- B2: đồng bộ xã hội của tài khoản thật với Backend (polling + heartbeat, tương thích Vercel) ----------
  const applySocialSnapshot = useCallback(
    (snapshot: SocialSnapshot, forAccountId: string) => {
      // Bỏ qua phản hồi đến muộn của tài khoản khác (đổi tài khoản / đăng xuất trong lúc chờ).
      if (accountIdRef.current !== forAccountId) return;
      setStandardFriendshipState(friendshipStateFromSnapshot(snapshot));
      setStandardAppNotifications((prev) =>
        mergeServerNotifications(prev, snapshot.notifications)
      );
      setStandardRealtimeState((prev) => ({
        ...prev,
        presenceByUserId: mergeServerPresence(
          prev.presenceByUserId,
          snapshot.presence,
          true
        ),
      }));
      const missing = missingProfileIds(
        snapshot.profileIds,
        socialProfilesRef.current,
        forAccountId
      );
      if (missing.length > 0) {
        void lookupProfiles(missing)
          .then((list) => {
            if (accountIdRef.current !== forAccountId) return;
            setSocialProfiles((prev) => {
              const next = { ...prev };
              list.forEach((p) => {
                next[p.id] = serverProfileToStudentProfile(p);
              });
              return next;
            });
          })
          .catch(() => undefined);
      }
    },
    []
  );

  /** Thao tác ghi cần chờ kết quả (gửi / chấp nhận / từ chối / hủy lời mời): áp dụng ảnh chụp mới của Backend. */
  const runSocialWrite = useCallback(
    async (work: () => Promise<SocialActionResult>) => {
      const accountId = accountIdRef.current;
      if (!accountId) return null;
      const result = await work();
      applySocialSnapshot(result.snapshot, accountId);
      return result;
    },
    [applySocialSnapshot]
  );

  /** Thao tác ghi đã cập nhật giao diện ngay (chặn, đọc thông báo, đổi trạng thái): lỗi ⇒ báo và đồng bộ lại từ Backend. */
  const fireSocialWrite = useCallback(
    (work: () => Promise<SocialActionResult | { presence: unknown }>) => {
      const accountId = accountIdRef.current;
      if (!accountId) return;
      work()
        .then((result) => {
          if ('snapshot' in result) applySocialSnapshot(result.snapshot, accountId);
        })
        .catch((err) => {
          showToast(
            err instanceof Error
              ? err.message
              : 'Không thể đồng bộ với máy chủ. Vui lòng thử lại.',
            'error'
          );
          fetchSocialSync(discoverIdsRef.current)
            .then((snap) => applySocialSnapshot(snap, accountId))
            .catch(() => undefined);
        });
    },
    [applySocialSnapshot, showToast]
  );

  // ---------- B3.2: Bảng tin + Ẩn gợi ý của tài khoản thật do Backend lưu (PostgreSQL) ----------
  // Đang có thao tác ghi chờ phản hồi ⇒ bỏ qua kết quả đồng bộ (tránh ghi đè cập nhật tức thì của giao diện).
  const feedPendingWritesRef = useRef(0);
  const applyFeedSnapshot = useCallback(
    (snapshot: FeedSnapshot, forAccountId: string) => {
      if (accountIdRef.current !== forAccountId) return;
      if (feedPendingWritesRef.current > 0) return;
      setStandardFeedPosts(snapshot.posts);
      setHiddenSuggestionIds(snapshot.hiddenSuggestionIds);
    },
    []
  );

  const refreshFeedFromServer = useCallback(() => {
    const accountId = accountIdRef.current;
    if (!accountId) return;
    fetchFeedSync()
      .then((snap) => applyFeedSnapshot(snap, accountId))
      .catch(() => undefined);
  }, [applyFeedSnapshot]);

  /** Thao tác ghi Bảng tin / Ẩn gợi ý đã cập nhật giao diện ngay: lỗi ⇒ báo (thông điệp của Backend) và đồng bộ lại. */
  const fireFeedWrite = useCallback(
    (work: () => Promise<unknown>) => {
      const accountId = accountIdRef.current;
      if (!accountId) return;
      feedPendingWritesRef.current += 1;
      work()
        .catch((err) => {
          showToast(
            err instanceof Error
              ? err.message
              : 'Không thể đồng bộ với máy chủ. Vui lòng thử lại.',
            'error'
          );
        })
        .finally(() => {
          feedPendingWritesRef.current = Math.max(0, feedPendingWritesRef.current - 1);
          if (feedPendingWritesRef.current === 0) {
            fetchFeedSync()
              .then((snap) => applyFeedSnapshot(snap, accountId))
              .catch(() => undefined);
          }
        });
    },
    [applyFeedSnapshot, showToast]
  );

  // Tải khi đăng nhập / F5, rồi đồng bộ định kỳ (nhanh hơn khi đang xem Bảng tin). Dừng khi đăng xuất / đổi tài khoản.
  const onFeedScreen = currentScreen === 'screen03';
  useEffect(() => {
    if (!authUser?.id || !authUser.profileCompleted) return;
    const accountId = authUser.id;
    let cancelled = false;
    const load = async () => {
      try {
        const snap = await fetchFeedSync();
        if (!cancelled) applyFeedSnapshot(snap, accountId);
      } catch {
        // Mất mạng / máy chủ tạm lỗi: giữ dữ liệu đang hiển thị, thử lại ở lượt sau.
      }
    };
    void load();
    const timer = window.setInterval(
      () => {
        if (document.visibilityState === 'visible') void load();
      },
      onFeedScreen ? 8000 : 20000
    );
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [authUser?.id, authUser?.profileCompleted, applyFeedSnapshot, onFeedScreen]);

  // ---------- B3.1: Thử thách 3 phút + Tin nhắn của tài khoản thật do Backend quyết định ----------
  const applyInteractionSnapshot = useCallback(
    (snapshot: InteractionSnapshot, forAccountId: string) => {
      // Bỏ qua phản hồi đến muộn của tài khoản khác (đổi tài khoản / đăng xuất trong lúc chờ).
      if (accountIdRef.current !== forAccountId) return;
      const clientNow = Date.now();
      setStandardRealtimeState((prev) =>
        applyRealtimeFromServer(prev, snapshot, clientNow)
      );
      setStandardMessagingState((prev) =>
        applyMessagingFromServer(prev, snapshot, forAccountId)
      );
      setUnreadByPartner(snapshot.unread);
      interactionSinceRef.current = Math.max(
        interactionSinceRef.current,
        nextMessageSince(snapshot)
      );
      setNowMs(clientNow);
      const missing = missingProfileIds(
        snapshot.profileIds,
        socialProfilesRef.current,
        forAccountId
      );
      if (missing.length > 0) {
        void lookupProfiles(missing)
          .then((list) => {
            if (accountIdRef.current !== forAccountId) return;
            setSocialProfiles((prev) => {
              const next = { ...prev };
              list.forEach((p) => {
                next[p.id] = serverProfileToStudentProfile(p);
              });
              return next;
            });
          })
          .catch(() => undefined);
      }
    },
    []
  );

  /**
   * Thao tác ghi tương tác (mời, trả lời, nhắn tin…): gọi Backend, áp dụng ảnh chụp mới. Lỗi ⇒ báo cho người dùng
   * (thông điệp tiếng Việt do Backend quyết định), đồng bộ lại và trả về null để nơi gọi dừng luồng.
   */
  const runInteractionWrite = useCallback(
    async (
      work: () => Promise<InteractionActionResult>,
      onError?: (message: string) => void
    ): Promise<InteractionActionResult | null> => {
      const accountId = accountIdRef.current;
      if (!accountId) return null;
      try {
        const result = await work();
        applyInteractionSnapshot(result.snapshot, accountId);
        return result;
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Không thể đồng bộ với máy chủ. Vui lòng thử lại.';
        onError?.(message);
        showToast(message, 'error');
        fetchInteractionSync(interactionSinceRef.current)
          .then((snap) => applyInteractionSnapshot(snap, accountId))
          .catch(() => undefined);
        return null;
      }
    },
    [applyInteractionSnapshot, showToast]
  );

  // Heartbeat (30 giây) + đồng bộ (15 giây). Chỉ khi đã hoàn thiện hồ sơ; dừng khi đăng xuất / đổi tài khoản.
  useEffect(() => {
    if (!authUser?.id || !authUser.profileCompleted) return;
    const accountId = authUser.id;
    let cancelled = false;
    const sync = async () => {
      try {
        const snap = await fetchSocialSync(discoverIdsRef.current);
        if (!cancelled) applySocialSnapshot(snap, accountId);
      } catch {
        // Mất mạng / máy chủ tạm lỗi: giữ dữ liệu đang hiển thị, thử lại ở lượt sau.
      }
    };
    const beat = async () => {
      try {
        await heartbeatApi();
      } catch {
        // như trên
      }
    };
    void beat().then(sync);
    const syncTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void sync();
    }, 15000);
    const beatTimer = window.setInterval(() => void beat(), 30000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void beat().then(sync);
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(syncTimer);
      window.clearInterval(beatTimer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [authUser?.id, authUser?.profileCompleted, applySocialSnapshot]);

  // Khám phá thật: tải lại khi đổi bộ lọc, khi có thay đổi chặn, và định kỳ 60 giây khi đang ở màn Khám phá.
  const onDiscoverScreen = currentScreen === 'screen04';
  const blockCount = standardFriendshipState.blocks.length;
  useEffect(() => {
    if (isDemoMode || !authUser?.id || !authUser.profileCompleted) return;
    const accountId = authUser.id;
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetchDiscover({
          faculty: discoverFilter.faculty,
          interest: discoverFilter.interest,
        });
        if (cancelled || accountIdRef.current !== accountId) return;
        setServerDiscover({
          profiles: res.profiles.map(serverProfileToStudentProfile),
          total: res.total,
        });
        setStandardRealtimeState((prev) => ({
          ...prev,
          presenceByUserId: mergeServerPresence(
            prev.presenceByUserId,
            Object.fromEntries(res.profiles.map((p) => [p.id, p.presence])),
            true
          ),
        }));
      } catch {
        // giữ danh sách hiện tại
      }
    };
    void load();
    const timer = onDiscoverScreen
      ? window.setInterval(() => {
          if (document.visibilityState === 'visible') void load();
        }, 60000)
      : undefined;
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearInterval(timer);
    };
  }, [
    isDemoMode,
    authUser?.id,
    authUser?.profileCompleted,
    discoverFilter.faculty,
    discoverFilter.interest,
    onDiscoverScreen,
    blockCount,
  ]);

  // Redirect legacy /spaces URL cleanly when Shared Spaces feature flag is disabled
  useEffect(() => {
    if (
      !FEATURE_FLAGS.SHARED_SPACES_ENABLED &&
      typeof window !== 'undefined' &&
      (window.location.pathname === '/spaces' ||
        window.location.pathname.startsWith('/spaces/'))
    ) {
      window.history.replaceState(null, '', '/messages');
      setCurrentPath('/messages');
      setCurrentScreen('screen09');
      showToast(
        'Không gian chung hiện đang tạm ẩn ở phiên bản này. Đã chuyển bạn sang Tin nhắn.',
        'neutral'
      );
    }
  }, [showToast]);

  const emitFinalChallengeDecisionNotifications = useCallback(
    (
      room: InstantChallengeRoom,
      outcome: 'mutual_connected' | 'closed_politely' | 'timed_out',
      atMs = Date.now()
    ) => {
      if (room.wasAlreadyFriends || room.endedReason === 'blocked') return;
      const [p1, p2] = room.participantIds;
      const pairs: [string, string][] = [
        [p1, p2],
        [p2, p1],
      ];
      pairs.forEach(([recipientId, otherId]) => {
        const otherName = activeProfilesById[otherId]?.name || 'bạn HUST';
        const dedupeKey = `challenge-decision-final:${room.id}:${recipientId}`;
        if (outcome === 'mutual_connected') {
          emitAppNotification(
            {
              dedupeKey,
              recipientId,
              actorId: otherId,
              actorName: otherName,
              type: 'challenge_mutual_connected',
              title: 'Kết nối thành công sau Thử thách 3 phút!',
              body: `Bạn và ${otherName} cùng chọn tiếp tục kết nối. Hệ thống đã mở khóa Nhắn tin!`,
              tone: 'success',
              target: {
                kind: 'messages',
                partnerId: otherId,
                targetId: room.id,
              },
            },
            atMs
          );
          return;
        }
        if (outcome === 'timed_out') {
          emitAppNotification(
            {
              dedupeKey,
              recipientId,
              actorId: otherId,
              actorName: otherName,
              type: 'challenge_decision_closed',
              title: 'Phiên kết nối sau Thử thách 3 phút đã khép lại',
              body: `Đã hết thời hạn chờ quyết định kết nối sau phiên trò chuyện với ${otherName}. Hai bạn chưa hình thành kết nối ở phiên này.`,
              tone: 'neutral',
              target: {
                kind: 'challenge_result',
                partnerId: otherId,
                targetId: room.id,
              },
            },
            atMs
          );
          return;
        }
        emitAppNotification(
          {
            dedupeKey,
            recipientId,
            actorId: otherId,
            actorName: otherName,
            type: 'challenge_decision_closed',
            title: 'Phiên kết nối sau Thử thách 3 phút đã khép lại',
            body: `Hai bạn chưa có sự đồng thuận để tiếp tục kết nối sau phiên trò chuyện với ${otherName}. Lựa chọn riêng tư của mỗi người luôn được giữ kín.`,
            tone: 'neutral',
            target: {
              kind: 'challenge_result',
              partnerId: otherId,
              targetId: room.id,
            },
          },
          atMs
        );
      });
    },
    [activeProfilesById, emitAppNotification]
  );

  // Single wall-clock ticker for invite 03:00 countdown, cooldowns, active challenge 03:00 countdown, and post-challenge 03:00 decision window
  const needsLiveTicker = useMemo(() => {
    const hasPendingInvite = activeRealtimeState.invites.some(
      (i) => i.status === 'pending'
    );
    const hasActiveCooldown = activeRealtimeState.cooldowns.some(
      (c) => c.untilAt > nowMs
    );
    const hasActiveRoom =
      activeRealtimeState.activeRoom?.status === 'active';
    const hasPendingDecisionRoom = isRoomDecisionPending(
      activeRealtimeState.activeRoom,
      nowMs
    );
    return (
      hasPendingInvite ||
      hasActiveCooldown ||
      hasActiveRoom ||
      hasPendingDecisionRoom
    );
  }, [activeRealtimeState, nowMs]);

  useEffect(() => {
    if (!needsLiveTicker) return;
    const intervalId = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(intervalId);
  }, [needsLiveTicker]);

  // Reconcile expired 03:00 invites, completed 03:00 challenge rooms, and expired 03:00 decision windows on wall-clock ticks
  useEffect(() => {
    const dueInvites = activeRealtimeState.invites.filter(
      (i) => i.status === 'pending' && nowMs >= i.expiresAt
    );
    const hasDueInvite = dueInvites.length > 0;
    const hasDueRoom =
      activeRealtimeState.activeRoom?.status === 'active' &&
      nowMs >= activeRealtimeState.activeRoom.endsAt;
    const hasExpiredCooldown = activeRealtimeState.cooldowns.some(
      (c) => nowMs >= c.untilAt
    );
    const endedRoom = activeRealtimeState.activeRoom;
    const endedDecisionExpiresAt = getRoomDecisionExpiresAt(endedRoom);
    const hasDueDecisionTimeout = Boolean(
      endedRoom &&
        endedRoom.status === 'ended' &&
        !endedRoom.wasAlreadyFriends &&
        endedRoom.endedReason !== 'blocked' &&
        !endedRoom.decisionFinalOutcome &&
        typeof endedDecisionExpiresAt === 'number' &&
        nowMs >= endedDecisionExpiresAt
    );

    if (
      !hasDueInvite &&
      !hasDueRoom &&
      !hasExpiredCooldown &&
      !hasDueDecisionTimeout
    ) {
      return;
    }

    updateActiveRealtimeState((prev) =>
      reconcileExpiredInvitesAndRooms(prev, nowMs, activeProfilesById)
    );

    if (hasDueDecisionTimeout && endedRoom) {
      const decisions = endedRoom.connectionDecisions || {};
      const [p1, p2] = endedRoom.participantIds;
      const bothDecided = Boolean(decisions[p1] && decisions[p2]);
      const outcome: 'mutual_connected' | 'closed_politely' | 'timed_out' =
        bothDecided
          ? decisions[p1] === 'connect' && decisions[p2] === 'connect'
            ? 'mutual_connected'
            : 'closed_politely'
          : 'timed_out';
      emitFinalChallengeDecisionNotifications(
        endedRoom,
        outcome,
        endedDecisionExpiresAt ?? nowMs
      );
    }

    if (hasDueInvite) {
      dueInvites.forEach((inv) => {
        const receiverName =
          activeProfilesById[inv.receiverId]?.name || 'bạn HUST';
        const senderName =
          activeProfilesById[inv.senderId]?.name || 'bạn HUST';
        emitAppNotification(
          {
            dedupeKey: `challenge-invite-expired-sender:${inv.id}`,
            recipientId: inv.senderId,
            actorId: inv.receiverId,
            actorName: receiverName,
            type: 'challenge_invite_result',
            title: 'Lời mời trò chuyện 3 phút đã hết hạn',
            body: `Lời mời gửi tới ${receiverName} đã tự khép lại sau 03:00. Bạn có thể mời lại sau khi thuận tiện.`,
            tone: 'neutral',
            target: {
              kind: 'challenge_invite',
              targetId: inv.id,
              partnerId: inv.receiverId,
            },
          },
          inv.expiresAt
        );
        emitAppNotification(
          {
            dedupeKey: `challenge-invite-expired-receiver:${inv.id}`,
            recipientId: inv.receiverId,
            actorId: inv.senderId,
            actorName: senderName,
            type: 'challenge_invite_result',
            title: 'Lời mời trò chuyện 3 phút đã hết hạn',
            body: `Lời mời trò chuyện 3 phút từ ${senderName} đã tự động hết hạn sau 03:00.`,
            tone: 'neutral',
            target: {
              kind: 'challenge_invite',
              targetId: inv.id,
              partnerId: inv.senderId,
            },
          },
          inv.expiresAt
        );
      });
    }

    if (hasDueRoom && currentScreen === 'screen07') {
      if (activeRealtimeState.activeRoom) {
        setDiscussedTopics(activeRealtimeState.activeRoom.discussedTopics);
      }
      setCurrentScreen('screen08');
    }
  }, [
    activeProfilesById,
    activeRealtimeState,
    currentScreen,
    emitAppNotification,
    emitFinalChallengeDecisionNotifications,
    nowMs,
    updateActiveRealtimeState,
  ]);

  const emitFinalChallengeDecisionNotificationsRef = useRef(
    emitFinalChallengeDecisionNotifications
  );
  emitFinalChallengeDecisionNotificationsRef.current =
    emitFinalChallengeDecisionNotifications;

  const finalizedRoomRef = useRef(activeRealtimeState.activeRoom);
  finalizedRoomRef.current = activeRealtimeState.activeRoom;

  const finalizedRoomId = activeRealtimeState.activeRoom?.id ?? null;
  const finalizedRoomStatus = activeRealtimeState.activeRoom?.status ?? null;
  const finalizedRoomOutcome =
    activeRealtimeState.activeRoom?.decisionFinalOutcome ?? null;

  // Idempotent guard: ensure finalized room notifications exist for both participants (survives reload / persona switch with zero duplicates)
  useEffect(() => {
    const room = finalizedRoomRef.current;
    if (
      !room ||
      room.status !== 'ended' ||
      !room.decisionFinalOutcome ||
      room.wasAlreadyFriends ||
      room.endedReason === 'blocked'
    ) {
      return;
    }
    emitFinalChallengeDecisionNotificationsRef.current(
      room,
      room.decisionFinalOutcome,
      room.decisionFinalizedAt ??
        room.mutualConnectedAt ??
        room.decisionExpiresAt ??
        (room.endedAt ?? room.endsAt) + DECISION_WAIT_DURATION_MS
    );
  }, [finalizedRoomId, finalizedRoomStatus, finalizedRoomOutcome, isDemoMode]);

  const getPresenceForProfile = useCallback(
    (userId: string) => getPresenceForUser(userId, activeRealtimeState),
    [activeRealtimeState]
  );

  const getInstantInviteEligibilityForUser = useCallback(
    (targetUserId: string) => {
      const targetName =
        activeProfilesById[targetUserId]?.name || 'sinh viên HUST';
      const targetAllowsChallengeInvites =
        getPrivacyForUserId(targetUserId).allowChallengeInvites;
      return checkCanSendInstantInvite(
        activeViewerId,
        targetUserId,
        activeFriendshipState,
        activeRealtimeState,
        targetName,
        nowMs,
        { targetAllowsChallengeInvites }
      );
    },
    [
      activeFriendshipState,
      activeProfilesById,
      activeRealtimeState,
      activeViewerId,
      getPrivacyForUserId,
      nowMs,
    ]
  );

  const incomingPendingInvite = useMemo(
    () =>
      getIncomingPendingInviteForUser(
        activeViewerId,
        activeRealtimeState,
        nowMs
      ),
    [activeRealtimeState, activeViewerId, nowMs]
  );

  const outgoingPendingInvite = useMemo(
    () =>
      getOutgoingPendingInviteForUser(
        activeViewerId,
        activeRealtimeState,
        nowMs
      ),
    [activeRealtimeState, activeViewerId, nowMs]
  );

  const incomingIcebreakerCards = useMemo(
    () =>
      getIncomingIcebreakerCardsForUser(
        activeViewerId,
        activeRealtimeState,
        activeFriendshipState
      ),
    [activeFriendshipState, activeRealtimeState, activeViewerId]
  );

  const sentIcebreakerCards = useMemo(
    () =>
      getSentIcebreakerCardsForUser(
        activeViewerId,
        activeRealtimeState,
        activeFriendshipState
      ),
    [activeFriendshipState, activeRealtimeState, activeViewerId]
  );

  const activeLiveRoom = useMemo(() => {
    const room = activeRealtimeState.activeRoom;
    if (
      room &&
      room.status === 'active' &&
      room.participantIds.includes(activeViewerId)
    ) {
      return room;
    }
    return null;
  }, [activeRealtimeState.activeRoom, activeViewerId]);

  const pendingDecisionEndedRoom = useMemo(() => {
    const room = activeRealtimeState.activeRoom;
    if (
      !room ||
      room.status !== 'ended' ||
      room.wasAlreadyFriends ||
      room.endedReason === 'blocked' ||
      !room.participantIds.includes(activeViewerId)
    ) {
      return null;
    }
    const view = getPrivateDecisionView(room, activeViewerId, nowMs);
    if (view.outcome !== 'undecided' && view.outcome !== 'waiting_privately') {
      return null;
    }
    const partnerId =
      room.participantIds.find((id) => id !== activeViewerId) || '';
    return {
      room,
      partnerId,
      partnerName: activeProfilesById[partnerId]?.name || 'bạn HUST',
      view,
    };
  }, [activeProfilesById, activeRealtimeState.activeRoom, activeViewerId, nowMs]);

  // B3.1: đồng bộ tương tác (polling đơn giản). 2–3 giây khi đang mở cuộc trò chuyện / thử thách / có lời mời chờ,
  // 10 giây khi nhàn rỗi, 30 giây khi tab ẩn. Mỗi vòng cũng làm mới thông báo (huy hiệu, điều hướng).
  const interactionPollContextRef = useRef({
    chatOpen: false,
    challengeActive: false,
    hasPendingInvite: false,
  });
  interactionPollContextRef.current = {
    chatOpen:
      currentScreen === 'screen09' ||
      (activeChatUserId !== null && currentScreen === 'screen11'),
    challengeActive:
      activeLiveRoom !== null ||
      currentScreen === 'screen06' ||
      currentScreen === 'screen07' ||
      currentScreen === 'screen08' ||
      pendingDecisionEndedRoom !== null,
    hasPendingInvite: activeRealtimeState.invites.some(
      (i) => i.status === 'pending'
    ),
  };
  // Vào chế độ "đang dùng" (mở trò chuyện / thử thách / có lời mời chờ) ⇒ đồng bộ ngay thay vì chờ hết chu kỳ chậm.
  const interactionPollNowRef = useRef<(() => void) | null>(null);
  const interactionFastMode =
    interactionPollIntervalMs({
      ...interactionPollContextRef.current,
      visible: true,
    }) <= 2500;
  useEffect(() => {
    if (interactionFastMode) interactionPollNowRef.current?.();
  }, [interactionFastMode]);
  useEffect(() => {
    if (!authUser?.id || !authUser.profileCompleted) return;
    const accountId = authUser.id;
    let cancelled = false;
    let timer: number | undefined;
    let round = 0;
    const tick = async () => {
      round += 1;
      const context = interactionPollContextRef.current;
      const visible = document.visibilityState === 'visible';
      const interval = interactionPollIntervalMs({ ...context, visible });
      try {
        const [interaction, social] = await Promise.all([
          fetchInteractionSync(interactionSinceRef.current),
          // Thông báo cùng nhịp (mỗi 2 vòng khi đang dùng nhanh để giảm tải).
          interval <= 2500 && round % 2 === 0
            ? Promise.resolve(null)
            : fetchSocialSync(discoverIdsRef.current).catch(() => null),
        ]);
        if (cancelled) return;
        applyInteractionSnapshot(interaction, accountId);
        if (social) applySocialSnapshot(social, accountId);
      } catch {
        // Mất mạng / máy chủ tạm lỗi: giữ dữ liệu đang hiển thị, thử lại ở lượt sau.
      }
      if (!cancelled) timer = window.setTimeout(() => void tick(), interval);
    };
    interactionSinceRef.current = 0;
    void tick();
    const pollNow = () => {
      window.clearTimeout(timer);
      void tick();
    };
    interactionPollNowRef.current = pollNow;
    const onVisible = () => {
      if (document.visibilityState === 'visible') pollNow();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      interactionPollNowRef.current = null;
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [
    authUser?.id,
    authUser?.profileCompleted,
    applyInteractionSnapshot,
    applySocialSnapshot,
  ]);

  // Mở cuộc trò chuyện có tin chưa đọc ⇒ báo Backend đánh dấu đã đọc (và các thông báo tin nhắn của người đó).
  const unreadOfOpenChat =
    !isDemoMode && activeChatUserId ? unreadByPartner[activeChatUserId] ?? 0 : 0;
  useEffect(() => {
    if (!activeChatUserId || unreadOfOpenChat <= 0) return;
    void runInteractionWrite(() => markConversationReadApi(activeChatUserId));
  }, [activeChatUserId, unreadOfOpenChat, runInteractionWrite]);

  // Reload recovery & synced ended-room redirect for both Demo A and Demo B
  useEffect(() => {
    const room = activeRealtimeState.activeRoom;
    if (!room || !room.participantIds.includes(activeViewerId)) return;

    if (room.status === 'active' && currentScreen === 'screen06') {
      const partnerId =
        room.participantIds.find((id) => id !== activeViewerId) || '';
      if (partnerId) setChallengePartnerId(partnerId);
      setCurrentScreen('screen07');
      return;
    }

    if (room.status === 'ended' && currentScreen === 'screen07') {
      const partnerId =
        room.participantIds.find((id) => id !== activeViewerId) || '';
      if (partnerId) setChallengePartnerId(partnerId);
      setDiscussedTopics(room.discussedTopics);
      setCurrentScreen('screen08');
    }
  }, [activeRealtimeState.activeRoom, activeViewerId, currentScreen]);

  const demoRealtimeState = useMemo(
    () => demoSnapshot.realtime || createInitialDemoRealtimeState(),
    [demoSnapshot.realtime]
  );

  const hasIncomingChatInviteForA = useMemo(
    () => Boolean(getIncomingPendingInviteForUser('demo-a', demoRealtimeState, nowMs)),
    [demoRealtimeState, nowMs]
  );

  const hasIncomingChatInviteForB = useMemo(
    () => Boolean(getIncomingPendingInviteForUser('demo-b', demoRealtimeState, nowMs)),
    [demoRealtimeState, nowMs]
  );

  const incomingIcebreakerCountForA = useMemo(
    () =>
      getIncomingIcebreakerCardsForUser(
        'demo-a',
        demoRealtimeState,
        demoSnapshot.state
      ).length,
    [demoRealtimeState, demoSnapshot.state]
  );

  const incomingIcebreakerCountForB = useMemo(
    () =>
      getIncomingIcebreakerCardsForUser(
        'demo-b',
        demoRealtimeState,
        demoSnapshot.state
      ).length,
    [demoRealtimeState, demoSnapshot.state]
  );

  const demoPendingInvite = useMemo(
    () =>
      demoRealtimeState.invites.find(
        (i) => i.status === 'pending' && nowMs < i.expiresAt
      ) || null,
    [demoRealtimeState.invites, nowMs]
  );

  const hasDemoCooldown = useMemo(
    () => demoRealtimeState.cooldowns.some((c) => c.untilAt > nowMs),
    [demoRealtimeState.cooldowns, nowMs]
  );

  // Presence & Instant 3-Minute Chat Invite Handlers
  const handleChangePresenceForUser = useCallback(
    (targetUserId: string, preset: PresencePreset) => {
      const now = Date.now();
      const targetName =
        activeProfilesById[targetUserId]?.name || activeViewerProfile.name;
      const result = updateUserPresence(
        activeRealtimeState,
        targetUserId,
        preset,
        targetName,
        now,
        activeProfilesById
      );
      if (result.ok) {
        updateActiveRealtimeState(() => result.state);
        setNowMs(now);
        if (result.message) {
          showToast(result.message, 'neutral');
        }
        // B2: trạng thái của chính tài khoản thật được lưu ở Backend (giữ sau F5 / đăng nhập lại).
        if (!isDemoMode && targetUserId === activeViewerId) {
          fireSocialWrite(() => setPresenceApi(preset));
        }
      }
    },
    [
      activeProfilesById,
      activeRealtimeState,
      activeViewerId,
      activeViewerProfile.name,
      fireSocialWrite,
      isDemoMode,
      showToast,
      updateActiveRealtimeState,
    ]
  );

  const handleOpenOfflineIcebreaker = useCallback(
    (partnerProfile: StudentProfile) => {
      const blockRel = getBlockRelation(
        activeViewerId,
        partnerProfile.id,
        activeFriendshipState.blocks
      );
      if (blockRel !== 'none') {
        showToast(
          'Không thể gửi thẻ câu hỏi mở lời do một trong hai người đã chặn tài khoản còn lại.',
          'error'
        );
        return;
      }
      setOfflineIcebreakerTarget(partnerProfile);
    },
    [activeFriendshipState.blocks, activeViewerId, showToast]
  );

  const handleRequestInstantChatInvite = useCallback(
    (partnerId: string) => {
      const now = Date.now();
      setNowMs(now);

      if (
        !canStartThreeMinuteChallenge(
          activeViewerId,
          partnerId,
          activeFriendshipState
        )
      ) {
        showToast(
          'Không thể gửi lời mời trò chuyện 3 phút do một trong hai người đã chặn tài khoản còn lại.',
          'error'
        );
        return;
      }

      // If already in an active room with this partner -> go straight back to room
      if (
        activeLiveRoom &&
        activeLiveRoom.participantIds.includes(partnerId)
      ) {
        setChallengeMode('profile');
        setChallengePartnerId(partnerId);
        navigateToScreen('screen07');
        return;
      }

      // If already waiting on an outgoing pending invite with this partner -> show waiting screen
      if (
        outgoingPendingInvite &&
        outgoingPendingInvite.receiverId === partnerId
      ) {
        setViewedInviteId(outgoingPendingInvite.id);
        setChallengeMode('profile');
        setChallengePartnerId(partnerId);
        navigateToScreen(
          'screen06',
          `/challenge/${encodeURIComponent(partnerId)}`
        );
        return;
      }

      const targetProfile = activeProfilesById[partnerId] || null;
      const targetName = targetProfile?.name || 'sinh viên HUST';
      const targetAllowsChallengeInvites =
        getPrivacyForUserId(partnerId).allowChallengeInvites;
      const eligibility = checkCanSendInstantInvite(
        activeViewerId,
        partnerId,
        activeFriendshipState,
        activeRealtimeState,
        targetName,
        now,
        { targetAllowsChallengeInvites }
      );

      if (!eligibility.allowed) {
        if (eligibility.canSendOfflineCard && targetProfile) {
          setOfflineIcebreakerTarget(targetProfile);
          showToast(
            `${targetName} hiện chưa thể vào phòng ngay. Bạn có thể gửi thẻ câu hỏi mở lời kèm câu trả lời ngắn.`,
            'neutral'
          );
          return;
        }
        showToast(
          eligibility.reason ||
            `Hiện chưa thể gửi lời mời trò chuyện 3 phút tới ${targetName}.`,
          'error'
        );
        return;
      }

      const finishSend = (inviteId: string, message?: string) => {
        setViewedInviteId(inviteId);
        setDismissedModalInviteId(null);
        setChallengeMode('profile');
        setChallengePartnerId(partnerId);
        setChallengeQuickTags(
          activeViewerProfile.interests.length > 0
            ? activeViewerProfile.interests
            : ['Xem phim', 'Âm nhạc']
        );
        if (currentScreen !== 'screen06') {
          setReturnScreen(currentScreen);
        }
        navigateToScreen(
          'screen06',
          `/challenge/${encodeURIComponent(partnerId)}`
        );
        showToast(
          message ||
            `Đã gửi lời mời trò chuyện 3 phút tới ${targetName}.`,
          'success'
        );
      };

      if (!isDemoMode) {
        // B3.1: tài khoản thật – Backend kiểm tra điều kiện, tạo lời mời và thông báo cho người nhận.
        void runInteractionWrite(() => sendChallengeInviteApi(partnerId)).then((res) => {
          if (res?.invite) finishSend(res.invite.id, res.message);
        });
        return;
      }

      const result = sendInstantChatInvite(
        activeRealtimeState,
        activeFriendshipState,
        activeViewerId,
        partnerId,
        targetName,
        now,
        activeProfilesById,
        { targetAllowsChallengeInvites }
      );

      if (!result.ok || !result.invite) {
        showToast(
          result.error ||
            `Hiện chưa thể gửi lời mời trò chuyện 3 phút tới ${targetName}.`,
          'error'
        );
        return;
      }

      updateActiveRealtimeState(() => result.state);
      emitAppNotification(
        {
          dedupeKey: `challenge-invite-received:${result.invite.id}`,
          recipientId: partnerId,
          actorId: activeViewerId,
          actorName: activeViewerProfile.name,
          type: 'challenge_invite_received',
          title: 'Lời mời trò chuyện 3 phút mới',
          body: `${activeViewerProfile.name} mời bạn tham gia thử thách trò chuyện 3 phút. Hết hạn sau 03:00.`,
          tone: 'info',
          target: {
            kind: 'challenge_invite',
            targetId: result.invite.id,
            partnerId: activeViewerId,
          },
        },
        now
      );
      finishSend(result.invite.id, result.message);
    },
    [
      activeFriendshipState,
      activeLiveRoom,
      activeProfilesById,
      activeRealtimeState,
      activeViewerId,
      activeViewerProfile.interests,
      activeViewerProfile.name,
      currentScreen,
      emitAppNotification,
      getPrivacyForUserId,
      isDemoMode,
      navigateToScreen,
      outgoingPendingInvite,
      runInteractionWrite,
      showToast,
      updateActiveRealtimeState,
    ]
  );

  const handleRespondInstantInvite = useCallback(
    (inviteId: string, decision: 'accept' | 'decline') => {
      const now = Date.now();
      setNowMs(now);
      const targetInvite = activeRealtimeState.invites.find(
        (i) => i.id === inviteId
      );
      const senderId = targetInvite?.senderId || '';
      const senderProfile = senderId ? activeProfilesById[senderId] : null;
      const senderName = senderProfile?.name || 'sinh viên HUST';

      if (!isDemoMode) {
        // B3.1: tài khoản thật – Backend kiểm tra hạn 03:00, tạo phòng 3 phút và thông báo cho người gửi.
        void runInteractionWrite(() =>
          respondChallengeInviteApi(inviteId, decision, challengeQuickTags)
        ).then((res) => {
          if (!res) return;
          const room = res.snapshot.realtime.activeRoom;
          if (decision === 'accept' && room && room.status === 'active') {
            setViewedInviteId(null);
            setDismissedModalInviteId(null);
            setChallengeMode('profile');
            setChallengePartnerId(senderId);
            setDiscussedTopics(room.discussedTopics);
            navigateToScreen('screen07');
            showToast(
              res.message ||
                'Đã vào thẳng phòng trò chuyện 3 phút! Đồng hồ 03:00 bắt đầu ngay.',
              'success'
            );
          } else if (decision === 'decline') {
            setDismissedModalInviteId(inviteId);
            showToast(
              res.message || `Đã từ chối nhẹ nhàng lời mời của ${senderName}.`,
              'neutral'
            );
          }
        });
        return;
      }

      const sharedCourses = getSharedCourses(
        activeViewerProfile.courses,
        senderProfile?.courses
      );
      const selectedTopics = selectTopChallengeTopics(
        activeViewerProfile.interests,
        senderProfile?.interests || [],
        challengeQuickTags,
        3,
        activeViewerProfile.courses,
        senderProfile?.courses
      );
      const initialPromptIdx = pickInitialPromptIndex(
        CHALLENGE_PROMPTS,
        selectedTopics
      );
      const initialPrompt = CHALLENGE_PROMPTS[initialPromptIdx];
      const initialPromptQuestion = buildPersonalizedPromptQuestion(
        initialPrompt,
        sharedCourses
      );
      const wasAlreadyFriends =
        resolveFriendshipStatus(
          activeViewerId,
          senderId,
          activeFriendshipState
        ) === 'friends';

      const result = respondToInstantInvite(
        activeRealtimeState,
        inviteId,
        activeViewerId,
        decision,
        activeViewerProfile.name,
        senderName,
        now,
        activeProfilesById,
        decision === 'accept'
          ? {
              initialPromptCategory: initialPrompt.category,
              initialPromptIndex: initialPromptIdx,
              initialPromptQuestion,
              selectedTopics,
              sharedCourses,
              wasAlreadyFriends,
            }
          : undefined
      );

      updateActiveRealtimeState(() => result.state);
      if (!result.ok) {
        showToast(
          result.error || 'Không thể xử lý lời mời trò chuyện này.',
          'error'
        );
        return;
      }

      if (decision === 'accept' && result.room) {
        if (senderId) {
          emitAppNotification(
            {
              dedupeKey: `challenge-invite-accepted:${inviteId}`,
              recipientId: senderId,
              actorId: activeViewerId,
              actorName: activeViewerProfile.name,
              type: 'challenge_invite_result',
              title: `${activeViewerProfile.name} đã đồng ý trò chuyện 3 phút`,
              body: 'Phòng thử thách 3 phút đã mở! Nhấn để vào trò chuyện ngay.',
              tone: 'success',
              target: {
                kind: 'challenge_invite',
                targetId: inviteId,
                partnerId: activeViewerId,
              },
            },
            now
          );
        }
        setViewedInviteId(null);
        setDismissedModalInviteId(null);
        setChallengeMode('profile');
        setChallengePartnerId(senderId);
        setDiscussedTopics(result.room.discussedTopics);
        navigateToScreen('screen07');
        showToast(
          result.message ||
            'Đã vào thẳng phòng trò chuyện 3 phút! Đồng hồ 03:00 bắt đầu ngay.',
          'success'
        );
      } else {
        if (senderId) {
          emitAppNotification(
            {
              dedupeKey: `challenge-invite-declined:${inviteId}`,
              recipientId: senderId,
              actorId: activeViewerId,
              actorName: activeViewerProfile.name,
              type: 'challenge_invite_result',
              title: 'Kết quả lời mời trò chuyện 3 phút',
              body: `${activeViewerProfile.name} hiện chưa tiện trò chuyện ngay lúc này. Bạn có thể thử lại sau hoặc khám phá thêm bạn HUST khác.`,
              tone: 'neutral',
              target: {
                kind: 'challenge_invite',
                targetId: inviteId,
                partnerId: activeViewerId,
              },
            },
            now
          );
        }
        setDismissedModalInviteId(inviteId);
        showToast(
          result.message || `Đã từ chối nhẹ nhàng lời mời của ${senderName}.`,
          'neutral'
        );
      }
    },
    [
      activeFriendshipState,
      activeProfilesById,
      activeRealtimeState,
      activeViewerId,
      activeViewerProfile.courses,
      activeViewerProfile.interests,
      activeViewerProfile.name,
      challengeQuickTags,
      emitAppNotification,
      isDemoMode,
      navigateToScreen,
      runInteractionWrite,
      showToast,
      updateActiveRealtimeState,
    ]
  );

  const handleCancelInstantInvite = useCallback(
    (inviteId: string) => {
      const now = Date.now();
      setNowMs(now);
      const targetInvite = activeRealtimeState.invites.find(
        (i) => i.id === inviteId
      );
      const receiverName =
        (targetInvite && activeProfilesById[targetInvite.receiverId]?.name) ||
        'bạn HUST';
      const senderName =
        (targetInvite && activeProfilesById[targetInvite.senderId]?.name) ||
        activeViewerProfile.name;

      if (!isDemoMode) {
        void runInteractionWrite(() => cancelChallengeInviteApi(inviteId)).then(
          (res) => {
            if (!res) return;
            setViewedInviteId(inviteId);
            showToast(res.message || 'Đã hủy lời mời trò chuyện 3 phút.', 'neutral');
          }
        );
        return;
      }

      const result = cancelInstantInvite(
        activeRealtimeState,
        inviteId,
        activeViewerId,
        receiverName,
        senderName,
        now,
        activeProfilesById
      );

      updateActiveRealtimeState(() => result.state);
      if (result.ok) {
        setViewedInviteId(inviteId);
        showToast(
          result.message || 'Đã hủy lời mời trò chuyện 3 phút.',
          'neutral'
        );
      } else if (result.error) {
        showToast(result.error, 'error');
      }
    },
    [
      activeProfilesById,
      activeRealtimeState,
      activeViewerId,
      activeViewerProfile.name,
      isDemoMode,
      runInteractionWrite,
      showToast,
      updateActiveRealtimeState,
    ]
  );

  const handleSendOfflineIcebreakerCard = useCallback(
    (payload: {
      question: string;
      category: string;
      sharedBasis?: string;
      senderAnswer: string;
    }) => {
      if (!offlineIcebreakerTarget) return;
      if (!isDemoMode) {
        const target = offlineIcebreakerTarget;
        void runInteractionWrite(() =>
          sendIcebreakerApi({ receiverId: target.id, ...payload })
        ).then((res) => {
          if (!res) return;
          setOfflineIcebreakerTarget(null);
          showToast(
            res.message || `Đã gửi thẻ câu hỏi mở lời cho ${target.name}.`,
            'success'
          );
        });
        return;
      }
      const now = Date.now();
      const result = sendOfflineIcebreakerCard(
        activeRealtimeState,
        activeFriendshipState,
        {
          senderId: activeViewerId,
          receiverId: offlineIcebreakerTarget.id,
          senderName: activeViewerProfile.name,
          receiverName: offlineIcebreakerTarget.name,
          question: payload.question,
          category: payload.category,
          sharedBasis: payload.sharedBasis,
          senderAnswer: payload.senderAnswer,
        },
        now
      );

      if (!result.ok) {
        showToast(
          result.error || 'Không thể gửi thẻ câu hỏi mở lời lúc này.',
          'error'
        );
        return;
      }

      updateActiveRealtimeState(() => result.state);
      if (result.card) {
        emitAppNotification(
          {
            dedupeKey: `icebreaker-received:${result.card.id}`,
            recipientId: offlineIcebreakerTarget.id,
            actorId: activeViewerId,
            actorName: activeViewerProfile.name,
            type: 'icebreaker_received',
            title: 'Thẻ câu hỏi mở lời mới',
            body: `${activeViewerProfile.name} đã gửi thẻ câu hỏi mở lời cho bạn: "${payload.question.slice(0, 70)}"`,
            tone: 'info',
            target: {
              kind: 'discover_icebreakers',
              targetId: result.card.id,
              partnerId: activeViewerId,
            },
          },
          now
        );
      }
      setOfflineIcebreakerTarget(null);
      showToast(
        result.message ||
          `Đã gửi thẻ câu hỏi mở lời cho ${offlineIcebreakerTarget.name}.`,
        'success'
      );
    },
    [
      activeFriendshipState,
      activeRealtimeState,
      activeViewerId,
      activeViewerProfile.name,
      emitAppNotification,
      isDemoMode,
      offlineIcebreakerTarget,
      runInteractionWrite,
      showToast,
      updateActiveRealtimeState,
    ]
  );

  const handleReplyOfflineIcebreakerCard = useCallback(
    (cardId: string, replyText: string) => {
      const now = Date.now();
      const targetCard = activeRealtimeState.icebreakerCards.find(
        (c) => c.id === cardId
      );
      const senderName =
        (targetCard && activeProfilesById[targetCard.senderId]?.name) ||
        'bạn HUST';
      if (!isDemoMode) {
        void runInteractionWrite(() => replyIcebreakerApi(cardId, replyText)).then(
          (res) => {
            if (res) {
              showToast(res.message || `Đã gửi phản hồi tới ${senderName}.`, 'success');
            }
          }
        );
        return;
      }
      const result = replyToOfflineIcebreakerCard(
        activeRealtimeState,
        activeFriendshipState,
        cardId,
        activeViewerId,
        activeViewerProfile.name,
        replyText,
        now
      );
      if (!result.ok) {
        showToast(
          result.error || 'Không thể gửi câu trả lời cho thẻ câu hỏi này.',
          'error'
        );
        return;
      }
      updateActiveRealtimeState(() => result.state);
      if (targetCard) {
        emitAppNotification(
          {
            dedupeKey: `icebreaker-replied:${cardId}`,
            recipientId: targetCard.senderId,
            actorId: activeViewerId,
            actorName: activeViewerProfile.name,
            type: 'icebreaker_replied',
            title: `${activeViewerProfile.name} đã phản hồi thẻ mở lời`,
            body: `"${replyText.trim().slice(0, 80)}"`,
            tone: 'success',
            target: {
              kind: 'discover_icebreakers',
              targetId: cardId,
              partnerId: activeViewerId,
            },
          },
          now
        );
      }
      showToast(
        result.message || `Đã gửi phản hồi tới ${senderName}.`,
        'success'
      );
    },
    [
      activeFriendshipState,
      activeProfilesById,
      activeRealtimeState,
      activeViewerId,
      activeViewerProfile.name,
      emitAppNotification,
      isDemoMode,
      runInteractionWrite,
      showToast,
      updateActiveRealtimeState,
    ]
  );

  const handleDismissOfflineIcebreakerCard = useCallback(
    (cardId: string) => {
      updateActiveRealtimeState((prev) =>
        dismissOfflineIcebreakerCard(prev, cardId, activeViewerId)
      );
      if (!isDemoMode) void runInteractionWrite(() => dismissIcebreakerApi(cardId));
      showToast('Đã ẩn thẻ câu hỏi mở lời này.', 'neutral');
    },
    [
      activeViewerId,
      isDemoMode,
      runInteractionWrite,
      showToast,
      updateActiveRealtimeState,
    ]
  );

  const handleSubmitConnectionDecision = useCallback(
    (choice: ConnectionDecisionChoice) => {
      const now = Date.now();
      setNowMs(now);
      if (!isDemoMode) {
        // B3.1: Backend lưu lựa chọn riêng tư, chốt kết quả hai chiều và tạo quan hệ bạn bè khi cả hai cùng đồng ý.
        const room = activeRealtimeState.activeRoom;
        if (!room) return;
        const partnerId =
          room.participantIds.find((id) => id !== activeViewerId) || '';
        const partnerName = activeProfilesById[partnerId]?.name || 'bạn HUST';
        void runInteractionWrite(() => submitDecisionApi(room.id, choice)).then(
          (res) => {
            if (!res) return;
            if (res.timedOut) {
              showToast(
                res.message ||
                  'Đã hết thời gian chờ 3 phút để quyết định kết nối. Phiên kết nối đã khép lại.',
                'neutral'
              );
            } else if (res.mutualJustFormed) {
              showToast(
                `Kết nối thành công! Bạn và ${partnerName} đã trở thành bạn bè và mở khóa Nhắn tin.`,
                'success'
              );
            } else if (res.closedWithoutConsensusJustNow) {
              showToast(
                'Hai bạn chưa có sự đồng thuận để tiếp tục kết nối. Phiên kết nối đã khép lại nhẹ nhàng.',
                'neutral'
              );
            } else {
              showToast(
                'Đang chờ quyết định kết nối. Lựa chọn riêng tư của bạn đã được lưu — bạn có thể rời màn hình mà không làm mất quyết định.',
                'neutral'
              );
            }
          }
        );
        return;
      }
      const result = submitRoomConnectionDecision(
        activeRealtimeState,
        activeFriendshipState,
        activeViewerId,
        choice,
        now
      );
      if (!result.ok) {
        if (result.timedOutJustNow && result.state.activeRoom) {
          updateActiveRealtimeState(() => result.state);
          emitFinalChallengeDecisionNotifications(
            result.state.activeRoom,
            'timed_out',
            now
          );
        }
        showToast(
          result.error || 'Không thể lưu lựa chọn kết nối lúc này.',
          result.timedOutJustNow ? 'neutral' : 'error'
        );
        return;
      }

      updateActiveRealtimeState(() => result.state);
      const updatedRoom = result.state.activeRoom;

      if (result.mutualJustFormed && result.partnerId && updatedRoom) {
        const partnerId = result.partnerId;
        const partnerName =
          activeProfilesById[partnerId]?.name || 'bạn HUST';
        updateActiveFriendshipState(
          (prev) =>
            establishMutualConnectionFromChallenge(
              prev,
              activeViewerId,
              partnerId,
              activeViewerProfile.name,
              partnerName,
              now
            ).state
        );
        updateActiveMessagingState((prev) =>
          ensureConversationIcebreaker(
            prev,
            activeViewerId,
            partnerId,
            'Hai bạn vừa đồng thuận tiếp tục kết nối sau Thử thách trò chuyện 3 phút!'
          )
        );
        emitFinalChallengeDecisionNotifications(
          updatedRoom,
          'mutual_connected',
          now
        );
        showToast(
          `Kết nối thành công! Bạn và ${partnerName} đã trở thành bạn bè và mở khóa Nhắn tin.`,
          'success'
        );
      } else if (result.closedWithoutConsensusJustNow && updatedRoom) {
        emitFinalChallengeDecisionNotifications(
          updatedRoom,
          'closed_politely',
          now
        );
        showToast(
          'Hai bạn chưa có sự đồng thuận để tiếp tục kết nối. Phiên kết nối đã khép lại nhẹ nhàng.',
          'neutral'
        );
      } else {
        showToast(
          'Đang chờ quyết định kết nối. Lựa chọn riêng tư của bạn đã được lưu — bạn có thể rời màn hình mà không làm mất quyết định.',
          'neutral'
        );
      }
    },
    [
      activeFriendshipState,
      activeProfilesById,
      activeRealtimeState,
      activeViewerId,
      activeViewerProfile.name,
      emitFinalChallengeDecisionNotifications,
      isDemoMode,
      runInteractionWrite,
      showToast,
      updateActiveFriendshipState,
      updateActiveMessagingState,
      updateActiveRealtimeState,
    ]
  );

  const handleDemoFastForwardDecisionTimeout = useCallback(() => {
    if (!isDemoMode) return;
    const now = Date.now();
    setNowMs(now);
    const nextRealtime = fastForwardDecisionTimeout(
      activeRealtimeState,
      now,
      activeProfilesById
    );
    updateActiveRealtimeState(() => nextRealtime);
    if (
      nextRealtime.activeRoom &&
      nextRealtime.activeRoom.decisionFinalOutcome === 'timed_out'
    ) {
      emitFinalChallengeDecisionNotifications(
        nextRealtime.activeRoom,
        'timed_out',
        now
      );
      showToast(
        'Công cụ kiểm thử Demo: Đã mô phỏng hết 03:00 chờ quyết định — phiên kết nối đã khép lại.',
        'neutral'
      );
    }
  }, [
    activeProfilesById,
    activeRealtimeState,
    emitFinalChallengeDecisionNotifications,
    isDemoMode,
    showToast,
    updateActiveRealtimeState,
  ]);

  const handleDemoSimulateInactivity = useCallback(() => {
    if (!isDemoMode) return;
    const now = Date.now();
    setNowMs(now);
    updateActiveRealtimeState((prev) => simulateRoomInactivity(prev, now));
    showToast(
      'Công cụ kiểm thử Demo: Đã mô phỏng 30 giây chưa có tin nhắn để hiển thị gợi ý nhẹ.',
      'neutral'
    );
  }, [isDemoMode, showToast, updateActiveRealtimeState]);

  const handleDemoFastForwardRoomExpiry = useCallback(() => {
    if (!isDemoMode) return;
    const now = Date.now();
    setNowMs(now);
    const currentRoom = activeRealtimeState.activeRoom;
    if (currentRoom) {
      setDiscussedTopics(currentRoom.discussedTopics);
    }
    updateActiveRealtimeState((prev) =>
      fastForwardRoomExpiry(prev, now, activeProfilesById)
    );
    setCurrentScreen('screen08');
    showToast(
      'Công cụ kiểm thử Demo: Đã mô phỏng hết trọn vẹn 03:00 và chuyển sang màn hình tổng kết.',
      'success'
    );
  }, [
    activeProfilesById,
    activeRealtimeState.activeRoom,
    isDemoMode,
    showToast,
    updateActiveRealtimeState,
  ]);

  const handleDemoFastForwardExpire = useCallback(
    (inviteId: string) => {
      if (!isDemoMode) return;
      const now = Date.now();
      setNowMs(now);
      updateActiveRealtimeState((prev) =>
        fastForwardPendingInviteExpiry(prev, inviteId, now, activeProfilesById)
      );
      setViewedInviteId(inviteId);
      showToast(
        'Công cụ kiểm thử Demo: Đã mô phỏng hết 03:00 — lời mời chuyển sang trạng thái Hết hạn.',
        'neutral'
      );
    },
    [activeProfilesById, isDemoMode, showToast, updateActiveRealtimeState]
  );

  const handleClearDemoCooldowns = useCallback(() => {
    if (!isDemoMode) return;
    updateActiveRealtimeState((prev) => clearDemoCooldowns(prev));
    showToast(
      'Công cụ kiểm thử Demo: Đã xóa thời gian chờ 5 phút để tiện kiểm thử lại.',
      'neutral'
    );
  }, [isDemoMode, showToast, updateActiveRealtimeState]);

  // Friendship Handlers (modular frontend actions ready for backend API swap)
  const handleSendFriendRequest = useCallback(
    (profile: StudentProfile) => {
      if (busyActionKey) return;
      if (isOffline) {
        setActionErrorById((prev) => ({
          ...prev,
          [profile.id]:
            'Mất kết nối mạng. Vui lòng kiểm tra đường truyền trước khi gửi lời mời kết bạn.',
        }));
        return;
      }

      setActionErrorById((prev) => {
        const next = { ...prev };
        delete next[profile.id];
        return next;
      });
      setBusyActionKey(`send:${profile.id}`);

      if (!isDemoMode) {
        // B2: tài khoản thật – Backend (PostgreSQL) là nguồn dữ liệu; thông báo cho người nhận do Backend tạo.
        void (async () => {
          try {
            const res = await runSocialWrite(() =>
              sendFriendRequestApi(profile.id)
            );
            if (res) {
              showToast(
                res.message || `Đã gửi lời mời kết bạn tới ${profile.name}.`,
                'success'
              );
            }
          } catch (err) {
            const text = err instanceof Error ? err.message : 'Không thể gửi lời mời kết bạn. Vui lòng thử lại.';
            setActionErrorById((prev) => ({ ...prev, [profile.id]: text }));
            showToast(text, 'error');
          } finally {
            setBusyActionKey(null);
          }
        })();
        return;
      }

      const result = sendFriendRequest(
        activeFriendshipState,
        activeViewerId,
        profile.id,
        profile.name
      );

      window.setTimeout(() => {
        if (result.ok) {
          updateActiveFriendshipState(() => result.state);
          const createdReq = result.state.requests[0];
          emitAppNotification(
            {
              dedupeKey: `friend-req-received:${createdReq?.id || `${activeViewerId}-${profile.id}`}`,
              recipientId: profile.id,
              actorId: activeViewerId,
              actorName: activeViewerProfile.name,
              type: 'friend_request_received',
              title: 'Lời mời kết bạn mới',
              body: `${activeViewerProfile.name} đã gửi lời mời kết bạn cho bạn.`,
              tone: 'info',
              target: {
                kind: 'friend_requests',
                targetId: createdReq?.id,
                partnerId: activeViewerId,
              },
            },
            Date.now()
          );
          showToast(
            result.message || `Đã gửi lời mời kết bạn tới ${profile.name}.`,
            'success'
          );
        } else if (result.error) {
          setActionErrorById((prev) => ({
            ...prev,
            [profile.id]: result.error!,
          }));
          showToast(result.error, 'error');
        }
        setBusyActionKey(null);
      }, 180);
    },
    [
      activeFriendshipState,
      activeViewerId,
      activeViewerProfile.name,
      busyActionKey,
      emitAppNotification,
      isDemoMode,
      isOffline,
      runSocialWrite,
      showToast,
      updateActiveFriendshipState,
    ]
  );

  const handleAcceptFriendRequest = useCallback(
    (request: FriendRequestRecord) => {
      if (busyActionKey) return;
      if (isOffline) {
        showToast(
          'Mất kết nối mạng. Vui lòng kết nối lại để chấp nhận lời mời.',
          'error'
        );
        return;
      }
      const sender = activeProfilesById[request.senderId];
      const senderName = sender?.name || 'sinh viên HUST';
      setBusyActionKey(`accept:${request.id}`);

      if (!isDemoMode) {
        void (async () => {
          try {
            const res = await runSocialWrite(() =>
              respondFriendRequestApi(request.id, 'accept')
            );
            if (res) {
              const sharedTopic = sender?.interests[0] || 'sở thích chung';
              updateActiveMessagingState((prev) =>
                ensureConversationIcebreaker(
                  prev,
                  activeViewerId,
                  request.senderId,
                  `Bạn và ${senderName} vừa kết bạn! Cùng mở lời về chủ đề ${sharedTopic} nhé.`
                )
              );
              showToast(res.message, 'success');
            }
          } catch (err) {
            showToast(err instanceof Error ? err.message : 'Không thể chấp nhận lời mời. Vui lòng thử lại.', 'error');
          } finally {
            setBusyActionKey(null);
          }
        })();
        return;
      }

      const result = acceptFriendRequest(
        activeFriendshipState,
        request.id,
        activeViewerId,
        activeViewerProfile.name,
        senderName
      );

      window.setTimeout(() => {
        if (result.ok) {
          updateActiveFriendshipState(() => result.state);
          const sharedTopic = sender?.interests[0] || 'sở thích chung';
          updateActiveMessagingState((prev) =>
            ensureConversationIcebreaker(
              prev,
              activeViewerId,
              request.senderId,
              `Bạn và ${senderName} vừa kết bạn! Cùng mở lời về chủ đề ${sharedTopic} nhé.`
            )
          );
          emitAppNotification(
            {
              dedupeKey: `friend-req-accepted:${request.id}`,
              recipientId: request.senderId,
              actorId: activeViewerId,
              actorName: activeViewerProfile.name,
              type: 'friend_request_accepted',
              title: 'Lời mời kết bạn đã được chấp nhận',
              body: `${activeViewerProfile.name} đã chấp nhận lời mời kết bạn của bạn! Đã mở khóa Nhắn tin.`,
              tone: 'success',
              target: {
                kind: 'messages',
                partnerId: activeViewerId,
              },
            },
            Date.now()
          );
          showToast(
            result.message ||
              `Bạn và ${senderName} đã trở thành bạn bè! Đã mở khóa Nhắn tin và Thử thách 3 phút.`,
            'success'
          );
        } else if (result.error) {
          showToast(result.error, 'error');
        }
        setBusyActionKey(null);
      }, 180);
    },
    [
      activeFriendshipState,
      activeProfilesById,
      activeViewerId,
      activeViewerProfile.name,
      busyActionKey,
      emitAppNotification,
      isDemoMode,
      isOffline,
      runSocialWrite,
      showToast,
      updateActiveFriendshipState,
      updateActiveMessagingState,
    ]
  );

  const handleDeclineFriendRequest = useCallback(
    (request: FriendRequestRecord) => {
      if (busyActionKey) return;
      if (isOffline) {
        showToast(
          'Mất kết nối mạng. Vui lòng kết nối lại để xử lý lời mời.',
          'error'
        );
        return;
      }
      const senderName =
        activeProfilesById[request.senderId]?.name || 'sinh viên HUST';
      setBusyActionKey(`decline:${request.id}`);

      if (!isDemoMode) {
        void (async () => {
          try {
            const res = await runSocialWrite(() =>
              respondFriendRequestApi(request.id, 'decline')
            );
            if (res) showToast(res.message, 'neutral');
          } catch (err) {
            showToast(err instanceof Error ? err.message : 'Không thể từ chối lời mời. Vui lòng thử lại.', 'error');
          } finally {
            setBusyActionKey(null);
          }
        })();
        return;
      }

      const result = declineFriendRequest(
        activeFriendshipState,
        request.id,
        activeViewerId,
        activeViewerProfile.name,
        senderName
      );

      window.setTimeout(() => {
        if (result.ok) {
          updateActiveFriendshipState(() => result.state);
          showToast(
            result.message || `Đã từ chối lời mời kết bạn của ${senderName}.`,
            'neutral'
          );
        } else if (result.error) {
          showToast(result.error, 'error');
        }
        setBusyActionKey(null);
      }, 160);
    },
    [
      activeFriendshipState,
      activeProfilesById,
      activeViewerId,
      activeViewerProfile.name,
      busyActionKey,
      isDemoMode,
      isOffline,
      runSocialWrite,
      showToast,
      updateActiveFriendshipState,
    ]
  );

  const handleCancelFriendRequest = useCallback(
    (request: FriendRequestRecord) => {
      if (busyActionKey) return;
      if (isOffline) {
        showToast(
          'Mất kết nối mạng. Vui lòng kết nối lại để hủy lời mời.',
          'error'
        );
        return;
      }
      const receiverName =
        activeProfilesById[request.receiverId]?.name || 'sinh viên HUST';
      setBusyActionKey(`cancel:${request.id}`);

      if (!isDemoMode) {
        void (async () => {
          try {
            const res = await runSocialWrite(() =>
              respondFriendRequestApi(request.id, 'cancel')
            );
            if (res) showToast(res.message, 'neutral');
          } catch (err) {
            showToast(err instanceof Error ? err.message : 'Không thể hủy lời mời. Vui lòng thử lại.', 'error');
          } finally {
            setBusyActionKey(null);
          }
        })();
        return;
      }

      const result = cancelFriendRequest(
        activeFriendshipState,
        request.id,
        activeViewerId,
        receiverName
      );

      window.setTimeout(() => {
        if (result.ok) {
          updateActiveFriendshipState(() => result.state);
          showToast(
            result.message ||
              `Đã hủy lời mời kết bạn đã gửi tới ${receiverName}.`,
            'neutral'
          );
        } else if (result.error) {
          showToast(result.error, 'error');
        }
        setBusyActionKey(null);
      }, 160);
    },
    [
      activeFriendshipState,
      activeProfilesById,
      activeViewerId,
      busyActionKey,
      isDemoMode,
      isOffline,
      runSocialWrite,
      showToast,
      updateActiveFriendshipState,
    ]
  );

  // Demo Mode Controls (Strictly isolated from real account & server DB)
  const handleEnableDemoMode = useCallback(() => {
    if (!FEATURE_FLAGS.DEMO_MODE_ENABLED) return;
    setDemoSnapshot((prev) => ({
      ...prev,
      enabled: true,
      realtime: prev.realtime || createInitialDemoRealtimeState(),
    }));
    setDiscoverFilter(DEFAULT_DISCOVER_FILTER);
    setDiscoverIndex(0);
    setActiveChatUserId(null);
    showToast(
      'Đã bật chế độ Demo A ↔ B (mô phỏng cục bộ, không ảnh hưởng tài khoản thật).',
      'neutral'
    );
  }, [showToast]);

  const handleDisableDemoMode = useCallback(() => {
    setDemoSnapshot((prev) => ({
      ...prev,
      enabled: false,
    }));
    setDiscoverFilter(DEFAULT_DISCOVER_FILTER);
    setDiscoverIndex(0);
    setActiveChatUserId(null);
    setViewedInviteId(null);
    showToast('Đã thoát chế độ Demo và quay về tài khoản của bạn.', 'neutral');
  }, [showToast]);

  const handleSwitchDemoPersona = useCallback(
    (persona: DemoPersonaId) => {
      const nextCounterpart = persona === 'demo-a' ? 'demo-b' : 'demo-a';
      setDemoSnapshot((prev) => ({
        ...prev,
        enabled: true,
        activePersona: persona,
        // IMPORTANT (Requirement II.6): NEVER mutate the other persona's Online/Ready presence on persona switch!
      }));
      setDiscoverIndex(0);
      setActiveChatUserId(null);
      setActionErrorById({});
      setDismissedModalInviteId(null);

      // Keep synced partner id when switching persona inside an active challenge, summary screen, or waiting screen
      const rt = demoSnapshot.realtime || createInitialDemoRealtimeState();
      if (
        rt.activeRoom &&
        rt.activeRoom.participantIds.includes(persona)
      ) {
        if (
          rt.activeRoom.status === 'active' &&
          (currentScreen === 'screen06' || currentScreen === 'screen07')
        ) {
          setChallengePartnerId(nextCounterpart);
          setCurrentScreen('screen07');
        } else if (
          rt.activeRoom.status === 'ended' &&
          (currentScreen === 'screen07' || currentScreen === 'screen08')
        ) {
          setChallengePartnerId(nextCounterpart);
          setCurrentScreen('screen08');
        }
      } else if (
        currentScreen === 'screen06' &&
        rt.invites.some(
          (i) =>
            (i.status === 'pending' || i.id === viewedInviteId) &&
            (i.senderId === persona || i.receiverId === persona)
        )
      ) {
        setChallengePartnerId(nextCounterpart);
      }

      showToast(
        persona === 'demo-a'
          ? 'Đã chuyển sang vai Demo A (Minh Anh). Trạng thái Online/Offline của Demo B được giữ nguyên.'
          : 'Đã chuyển sang vai Demo B (Quang Huy). Trạng thái Online/Offline của Demo A được giữ nguyên.',
        'neutral'
      );
    },
    [currentScreen, demoSnapshot.realtime, showToast, viewedInviteId]
  );

  const handleResetDemoData = useCallback(() => {
    const now = Date.now();
    setDemoSnapshot({
      enabled: true,
      activePersona: 'demo-a',
      state: createInitialDemoFriendshipState(now),
      realtime: createInitialDemoRealtimeState(now),
      messaging: createInitialDemoMessagingState(),
      demoProfiles: undefined,
      feedPosts: createInitialDemoFeedPosts(now),
      appNotifications: [],
    });
    setDemoHiddenIds([]);
    setDiscoverFilter(DEFAULT_DISCOVER_FILTER);
    setDiscoverIndex(0);
    setActiveChatUserId(null);
    setChatActionError(undefined);
    setViewedInviteId(null);
    setDismissedModalInviteId(null);
    setFocusedFeedPostId(null);
    setIsNotificationCenterOpen(false);
    setActionErrorById({});
    setMediaStorageError(null);

    // Clear all Demo A & Demo B local photos from IndexedDB and free Object URLs (real account untouched!)
    void clearAllDemoMedia()
      .then(() => {
        revokeUrlsForOwner(demoAMediaKey);
        revokeUrlsForOwner(demoBMediaKey);
        setMediaByOwner((prev) => ({
          ...prev,
          [demoAMediaKey]: { avatarUrl: null, gallery: [] },
          [demoBMediaKey]: { avatarUrl: null, gallery: [] },
        }));
      })
      .catch(() => {
        // Ignore IndexedDB cleanup error on reset
      });

    if (currentScreen === 'screen07' || currentScreen === 'screen08') {
      navigateToScreen('screen04');
    }
    showToast(
      'Đã đặt lại toàn bộ dữ liệu Demo A ↔ B về trạng thái ban đầu (hồ sơ, ảnh Demo, bảng tin, thông báo, quyền riêng tư, kết bạn, tin nhắn). Tài khoản thật không bị ảnh hưởng.',
      'success'
    );
  }, [
    currentScreen,
    demoAMediaKey,
    demoBMediaKey,
    navigateToScreen,
    revokeUrlsForOwner,
    showToast,
  ]);

  // Profile & Personal Photo Gallery Handlers (Strictly isolated between Real Account and Demo A / Demo B)
  const buildDemoProfileOverrideFrom = useCallback(
    (
      persona: DemoPersonaId,
      base: StudentProfile,
      patch: Partial<DemoProfileOverride>
    ): DemoProfileOverride => {
      const existing = demoSnapshot.demoProfiles?.[persona];
      return {
        name: patch.name ?? existing?.name ?? base.name,
        year: patch.year ?? existing?.year ?? base.year,
        faculty: patch.faculty ?? existing?.faculty ?? base.faculty,
        courses:
          patch.courses ?? existing?.courses ?? [...(base.courses || [])],
        bio: patch.bio ?? existing?.bio ?? base.bio,
        interests: patch.interests ?? existing?.interests ?? [...base.interests],
        purposes: patch.purposes ?? existing?.purposes ?? [...base.purposes],
        avatarPreset:
          'avatarPreset' in patch ? patch.avatarPreset : existing?.avatarPreset,
        hasCustomAvatarBlob:
          patch.hasCustomAvatarBlob ?? existing?.hasCustomAvatarBlob ?? false,
        showGalleryOnPublicProfile:
          patch.showGalleryOnPublicProfile ??
          existing?.showGalleryOnPublicProfile ??
          true,
        privacy:
          patch.privacy !== undefined
            ? { ...(existing?.privacy || {}), ...patch.privacy }
            : existing?.privacy,
        updatedAt: Date.now(),
      };
    },
    [demoSnapshot.demoProfiles]
  );

  const handleSaveDemoPrivacy = useCallback(
    (nextPrivacy: AccountPrivacySettings) => {
      if (!isDemoMode) return;
      const nextOverride = buildDemoProfileOverrideFrom(
        activePersona,
        DEMO_ACCOUNT_PROFILES[activePersona],
        { privacy: nextPrivacy }
      );
      setDemoSnapshot((prev) => ({
        ...prev,
        demoProfiles: {
          ...(prev.demoProfiles || {}),
          [activePersona]: nextOverride,
        },
      }));
      showToast(
        `Đã cập nhật quyền riêng tư mô phỏng cho ${activeViewerProfile.name}.`,
        'success'
      );
    },
    [
      activePersona,
      activeViewerProfile.name,
      buildDemoProfileOverrideFrom,
      isDemoMode,
      showToast,
    ]
  );

  const handleUpdateActiveProfile = useCallback(
    async ({ profile: updated, uploadedAvatarFile }: ProfileUpdatePayload) => {
      setMediaStorageError(null);
      if (isDemoMode) {
        const ownerKey = getDemoMediaOwnerKey(activePersona);
        let hasCustomAvatarBlob =
          demoSnapshot.demoProfiles?.[activePersona]?.hasCustomAvatarBlob ??
          Boolean(mediaByOwner[ownerKey]?.avatarUrl);
        let avatarPreset =
          demoSnapshot.demoProfiles?.[activePersona]?.avatarPreset;

        if (uploadedAvatarFile) {
          await saveOwnerAvatarBlob(ownerKey, uploadedAvatarFile, {
            fileName: uploadedAvatarFile.name,
            mimeType: uploadedAvatarFile.type,
          });
          await refreshOwnerMediaFromDb(ownerKey);
          hasCustomAvatarBlob = true;
          avatarPreset = undefined;
        } else if (updated.avatar.startsWith('/src/assets/')) {
          await deleteOwnerAvatarBlob(ownerKey);
          await refreshOwnerMediaFromDb(ownerKey);
          hasCustomAvatarBlob = false;
          avatarPreset = updated.avatar;
        }

        const nextOverride = buildDemoProfileOverrideFrom(
          activePersona,
          DEMO_ACCOUNT_PROFILES[activePersona],
          {
            name: updated.name,
            year: updated.year,
            faculty: updated.faculty,
            courses: updated.courses || [],
            bio: updated.bio,
            interests: updated.interests,
            purposes: updated.purposes,
            avatarPreset,
            hasCustomAvatarBlob,
          }
        );

        setDemoSnapshot((prev) => ({
          ...prev,
          demoProfiles: {
            ...(prev.demoProfiles || {}),
            [activePersona]: nextOverride,
          },
        }));
        setChallengeQuickTags(updated.interests);
        showToast(
          `Đã cập nhật hồ sơ ${updated.name} (dữ liệu mô phỏng Demo).`,
          'success'
        );
        return;
      }

      // Real account: persist via existing server API (/api/profile)
      let avatarToSave = updated.avatar;
      if (uploadedAvatarFile) {
        // B3.2: ảnh đại diện lưu ở Backend (bytea) qua API ảnh riêng, hồ sơ chỉ giữ địa chỉ ảnh.
        const compressed = await compressImageForUpload(uploadedAvatarFile, 'avatar');
        avatarToSave = (await uploadAvatarApi(compressed, uploadedAvatarFile.name)).url;
      }

      const updatedUser = await updateServerProfile({
        fullName: updated.name,
        avatar: avatarToSave,
        cohort: updated.year,
        faculty: updated.faculty,
        courses: updated.courses || [],
        interests: updated.interests,
        bio: updated.bio,
        purposes: updated.purposes,
      });
      // B1-T8: phản hồi đến muộn sau khi đã đổi tài khoản ⇒ không ghi đè tài khoản hiện tại.
      if (!applyServerUserUpdate(updatedUser)) return;
      setChallengeQuickTags(authUserToStudentProfile(updatedUser).interests);
      showToast('Đã lưu thay đổi hồ sơ tài khoản UNION HUST.', 'success');
    },
    [
      activePersona,
      applyServerUserUpdate,
      buildDemoProfileOverrideFrom,
      demoSnapshot.demoProfiles,
      isDemoMode,
      mediaByOwner,
      refreshOwnerMediaFromDb,
      showToast,
    ]
  );

  const handleQuickReplaceActiveAvatar = useCallback(
    async (file: File) => {
      setMediaStorageError(null);
      if (isDemoMode) {
        const ownerKey = getDemoMediaOwnerKey(activePersona);
        await saveOwnerAvatarBlob(ownerKey, file, {
          fileName: file.name,
          mimeType: file.type,
        });
        await refreshOwnerMediaFromDb(ownerKey);
        const nextOverride = buildDemoProfileOverrideFrom(
          activePersona,
          DEMO_ACCOUNT_PROFILES[activePersona],
          {
            avatarPreset: undefined,
            hasCustomAvatarBlob: true,
          }
        );
        setDemoSnapshot((prev) => ({
          ...prev,
          demoProfiles: {
            ...(prev.demoProfiles || {}),
            [activePersona]: nextOverride,
          },
        }));
        showToast(
          `Đã đổi ảnh đại diện chính cho ${activeViewerProfile.name} (Demo).`,
          'success'
        );
        return;
      }

      // Real account: nén ảnh, tải lên API ảnh riêng (B3.2) rồi lưu địa chỉ ảnh vào hồ sơ qua /api/profile
      const avatarPhoto = await uploadAvatarApi(
        await compressImageForUpload(file, 'avatar'),
        file.name
      );
      const updatedUser = await updateServerProfile({
        fullName: myProfile.name,
        avatar: avatarPhoto.url,
        cohort: myProfile.year,
        faculty: myProfile.faculty,
        courses: myProfile.courses || [],
        interests: myProfile.interests,
        bio: myProfile.bio,
        purposes: myProfile.purposes,
      });
      if (!applyServerUserUpdate(updatedUser)) return;
      showToast('Đã cập nhật ảnh đại diện chính của bạn.', 'success');
    },
    [
      activePersona,
      applyServerUserUpdate,
      activeViewerProfile.name,
      buildDemoProfileOverrideFrom,
      isDemoMode,
      myProfile,
      refreshOwnerMediaFromDb,
      showToast,
    ]
  );

  const handleAddGalleryPhotos = useCallback(
    async (files: File[]) => {
      setMediaStorageError(null);
      const currentCount = activeViewerGalleryPhotos.length;
      const remaining = Math.max(0, MAX_GALLERY_PHOTOS - currentCount);
      if (remaining <= 0) {
        const msg = `Thư viện đã đạt giới hạn tối đa ${MAX_GALLERY_PHOTOS}/${MAX_GALLERY_PHOTOS} ảnh phụ.`;
        setMediaStorageError(msg);
        throw new Error(msg);
      }

      const toStore = files.slice(0, remaining).map((file) => ({
        blob: file,
        fileName: file.name,
        mimeType: file.type,
      }));

      try {
        if (!isDemoMode && authUser) {
          // B3.2: nén rồi tải từng ảnh lên Backend (mỗi yêu cầu một ảnh, dưới giới hạn payload của Vercel).
          const accountId = authUser.id;
          let added = 0;
          try {
            for (const item of toStore) {
              const compressed = await compressImageForUpload(item.blob, 'gallery');
              await uploadGalleryPhotoApi(compressed, item.fileName);
              added += 1;
            }
          } finally {
            if (added > 0) {
              applyServerMedia(activeMediaOwnerKey, accountId, await fetchMyMedia());
            }
          }
          showToast(
            `Đã thêm ${added} ảnh vào thư viện của ${activeViewerProfile.name}.`,
            'success'
          );
          return;
        }
        await addGalleryPhotoBlobs(activeMediaOwnerKey, toStore, currentCount);
        await refreshOwnerMediaFromDb(activeMediaOwnerKey);
        showToast(
          `Đã thêm ${toStore.length} ảnh vào thư viện cục bộ của ${activeViewerProfile.name}.`,
          'success'
        );
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Không thể lưu ảnh vào bộ nhớ trình duyệt.';
        setMediaStorageError(msg);
        throw err;
      }
    },
    [
      activeMediaOwnerKey,
      activeViewerGalleryPhotos.length,
      activeViewerProfile.name,
      applyServerMedia,
      authUser,
      isDemoMode,
      refreshOwnerMediaFromDb,
      showToast,
    ]
  );

  const handleMoveGalleryPhoto = useCallback(
    async (photoId: string, direction: 'prev' | 'next') => {
      setMediaStorageError(null);
      const reordered = moveGalleryItem(
        activeViewerGalleryPhotos,
        photoId,
        direction
      );
      if (reordered === activeViewerGalleryPhotos) return;
      try {
        if (!isDemoMode && authUser) {
          applyServerMedia(
            activeMediaOwnerKey,
            authUser.id,
            await reorderGalleryApi(reordered.map((item) => item.id))
          );
        } else {
          await updateGalleryPhotoOrder(reordered.map((item) => item.id));
          await refreshOwnerMediaFromDb(activeMediaOwnerKey);
        }
        showToast('Đã cập nhật thứ tự ảnh trong thư viện.', 'neutral');
      } catch (err) {
        setMediaStorageError(
          err instanceof Error
            ? err.message
            : 'Không thể sắp xếp lại thứ tự ảnh.'
        );
      }
    },
    [
      activeMediaOwnerKey,
      activeViewerGalleryPhotos,
      applyServerMedia,
      authUser,
      isDemoMode,
      refreshOwnerMediaFromDb,
      showToast,
    ]
  );

  const handleSetGalleryPhotoAsAvatar = useCallback(
    async (photoId: string) => {
      setMediaStorageError(null);
      try {
        if (!isDemoMode) {
          // B3.2: ảnh phụ nằm ở Backend – tải về, nén theo cỡ ảnh đại diện, tải lên rồi lưu vào hồ sơ.
          const photo = activeViewerGalleryPhotos.find((item) => item.id === photoId);
          if (!photo) {
            setMediaStorageError('Không tìm thấy ảnh trong thư viện. Vui lòng thử tải lại trang.');
            return;
          }
          const avatarPhoto = await uploadAvatarApi(
            await compressImageForUpload(await fetchPhotoBlob(photo.url), 'avatar'),
            photo.fileName
          );
          const updatedUser = await updateServerProfile({
            fullName: myProfile.name,
            avatar: avatarPhoto.url,
            cohort: myProfile.year,
            faculty: myProfile.faculty,
            courses: myProfile.courses || [],
            interests: myProfile.interests,
            bio: myProfile.bio,
            purposes: myProfile.purposes,
          });
          if (!applyServerUserUpdate(updatedUser)) return;
          showToast('Đã đặt ảnh phụ làm ảnh đại diện chính của bạn.', 'success');
          return;
        }
        const record = await getPhotoRecordById(photoId);
        if (!record) {
          setMediaStorageError(
            'Không tìm thấy tệp ảnh trong bộ nhớ cục bộ. Vui lòng thử tải lại trang.'
          );
          return;
        }

        if (isDemoMode) {
          const ownerKey = getDemoMediaOwnerKey(activePersona);
          await saveOwnerAvatarBlob(ownerKey, record.blob, {
            fileName: record.fileName,
            mimeType: record.mimeType,
          });
          await refreshOwnerMediaFromDb(ownerKey);
          const nextOverride = buildDemoProfileOverrideFrom(
            activePersona,
            DEMO_ACCOUNT_PROFILES[activePersona],
            {
              avatarPreset: undefined,
              hasCustomAvatarBlob: true,
            }
          );
          setDemoSnapshot((prev) => ({
            ...prev,
            demoProfiles: {
              ...(prev.demoProfiles || {}),
              [activePersona]: nextOverride,
            },
          }));
          showToast(
            `Đã đặt ảnh phụ làm ảnh đại diện chính cho ${activeViewerProfile.name}.`,
            'success'
          );
          return;
        }

        const avatarDataUrl = await resizeBlobToServerAvatarDataUrl(record.blob);
        const updatedUser = await updateServerProfile({
          fullName: myProfile.name,
          avatar: avatarDataUrl,
          cohort: myProfile.year,
          faculty: myProfile.faculty,
          courses: myProfile.courses || [],
          interests: myProfile.interests,
          bio: myProfile.bio,
          purposes: myProfile.purposes,
        });
        if (!applyServerUserUpdate(updatedUser)) return;
        showToast('Đã đặt ảnh phụ làm ảnh đại diện chính của bạn.', 'success');
      } catch (err) {
        setMediaStorageError(
          err instanceof Error
            ? err.message
            : 'Không thể đặt ảnh phụ làm ảnh đại diện chính.'
        );
      }
    },
    [
      activePersona,
      activeViewerGalleryPhotos,
      activeViewerProfile.name,
      applyServerUserUpdate,
      buildDemoProfileOverrideFrom,
      isDemoMode,
      myProfile,
      refreshOwnerMediaFromDb,
      showToast,
    ]
  );

  const handleDeleteGalleryPhoto = useCallback(
    async (photoId: string) => {
      setMediaStorageError(null);
      try {
        if (!isDemoMode && authUser) {
          applyServerMedia(
            activeMediaOwnerKey,
            authUser.id,
            await deleteGalleryPhotoApi(photoId)
          );
        } else {
          await deletePhotoRecordById(photoId);
          const remainingIds = activeViewerGalleryPhotos
            .filter((item) => item.id !== photoId)
            .map((item) => item.id);
          await updateGalleryPhotoOrder(remainingIds);
          await refreshOwnerMediaFromDb(activeMediaOwnerKey);
        }
        showToast('Đã xóa ảnh khỏi thư viện cá nhân.', 'neutral');
      } catch (err) {
        setMediaStorageError(
          err instanceof Error ? err.message : 'Không thể xóa ảnh đã chọn.'
        );
      }
    },
    [
      activeMediaOwnerKey,
      activeViewerGalleryPhotos,
      applyServerMedia,
      authUser,
      isDemoMode,
      refreshOwnerMediaFromDb,
      showToast,
    ]
  );

  const handleTogglePublicGallery = useCallback(
    (next: boolean) => {
      if (isDemoMode) {
        const nextOverride = buildDemoProfileOverrideFrom(
          activePersona,
          DEMO_ACCOUNT_PROFILES[activePersona],
          { showGalleryOnPublicProfile: next }
        );
        setDemoSnapshot((prev) => ({
          ...prev,
          demoProfiles: {
            ...(prev.demoProfiles || {}),
            [activePersona]: nextOverride,
          },
        }));
        showToast(
          next
            ? `Đã bật hiển thị thư viện ảnh phụ công khai cho ${activeViewerProfile.name}.`
            : `Đã ẩn thư viện ảnh phụ của ${activeViewerProfile.name} khỏi hồ sơ công khai.`,
          'neutral'
        );
        return;
      }

      const previous = realShowGalleryPublic;
      setRealShowGalleryPublic(next);
      // B3.2: cài đặt lưu ở Backend (quyết định ai xem được ảnh phụ); lỗi ⇒ trả về giá trị cũ và báo.
      void setShowGalleryPublicApi(next).catch((err) => {
        setRealShowGalleryPublic(previous);
        showToast(
          err instanceof Error ? err.message : 'Không thể lưu cài đặt thư viện ảnh.',
          'error'
        );
      });
      if (authUser && typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(
            getRealGalleryPublicPrefKey(authUser.id),
            String(next)
          );
        } catch {
          // Ignore storage error
        }
      }
      showToast(
        next
          ? 'Đã bật hiển thị thư viện ảnh phụ trên hồ sơ công khai.'
          : 'Đã ẩn thư viện ảnh phụ khỏi hồ sơ công khai.',
        'neutral'
      );
    },
    [
      activePersona,
      activeViewerProfile.name,
      authUser,
      realShowGalleryPublic,
      buildDemoProfileOverrideFrom,
      isDemoMode,
      showToast,
    ]
  );

  // B1-FINAL: production không hiển thị thanh/nút Demo (FEATURE_FLAGS.DEMO_MODE_ENABLED = false).
  const demoBarNode = FEATURE_FLAGS.DEMO_MODE_ENABLED ? (
    <DemoModeBar
      isDemoMode={isDemoMode}
      activePersona={activePersona}
      pendingCountForA={pendingCountForDemoA}
      pendingCountForB={pendingCountForDemoB}
      hasIncomingChatInviteForA={hasIncomingChatInviteForA}
      hasIncomingChatInviteForB={hasIncomingChatInviteForB}
      incomingIcebreakerCountForA={incomingIcebreakerCountForA}
      incomingIcebreakerCountForB={incomingIcebreakerCountForB}
      presenceDemoA={getPresenceForUser('demo-a', demoRealtimeState)}
      presenceDemoB={getPresenceForUser('demo-b', demoRealtimeState)}
      hasActiveCooldown={hasDemoCooldown}
      pendingInviteId={demoPendingInvite?.id || null}
      onEnableDemoMode={handleEnableDemoMode}
      onDisableDemoMode={handleDisableDemoMode}
      onSwitchPersona={handleSwitchDemoPersona}
      onResetDemoData={handleResetDemoData}
      onChangeDemoPresence={(persona, preset) =>
        handleChangePresenceForUser(persona, preset)
      }
      onDemoFastForwardExpire={handleDemoFastForwardExpire}
      onClearDemoCooldowns={handleClearDemoCooldowns}
    />
  ) : null;

  const viewerPresenceSwitchNode = (
    <PresenceReadySwitchCard
      viewerName={activeViewerProfile.name}
      presence={getPresenceForProfile(activeViewerId)}
      isDemoMode={isDemoMode}
      onChangePreset={(preset) =>
        handleChangePresenceForUser(activeViewerId, preset)
      }
    />
  );

  const icebreakerInboxNode =
    incomingIcebreakerCards.length > 0 || sentIcebreakerCards.length > 0 ? (
      <IcebreakerCardsPanel
        currentUserId={activeViewerId}
        incomingCards={incomingIcebreakerCards}
        sentCards={sentIcebreakerCards}
        profilesById={activeProfilesById}
        onReplyCard={handleReplyOfflineIcebreakerCard}
        onDismissCard={handleDismissOfflineIcebreakerCard}
        onInviteThreeMinute={(partnerId: string) =>
          handleRequestInstantChatInvite(partnerId)
        }
        onViewProfile={(profileId: string) => {
          setSelectedOtherUserId(profileId);
          setReturnScreen(currentScreen);
          setCurrentScreen('screen05');
        }}
      />
    ) : null;

  // Profile & Challenge Resolution
  const selectedOtherProfile =
    selectedOtherUserId === activeViewerId
      ? activeViewerProfile
      : activeProfilesById[selectedOtherUserId] || null;
  const isViewingSelfProfile = selectedOtherUserId === activeViewerId;
  const selectedOtherFriendshipStatus = selectedOtherProfile
    ? getFriendshipStatusForUser(selectedOtherProfile.id)
    : 'not_friends';
  const isOtherProfileUnavailable =
    !isViewingSelfProfile &&
    (!selectedOtherProfile ||
      selectedOtherFriendshipStatus === 'blocked' ||
      activeHiddenIds.includes(selectedOtherUserId));

  // Resolve active 3-minute challenge partner (open to all non-blocked HUST students)
  const resolvedChallengePartnerId = (() => {
    if (challengePartnerId && challengePartnerId !== activeViewerId) {
      return challengePartnerId;
    }
    const activeInv =
      incomingPendingInvite ||
      outgoingPendingInvite ||
      (viewedInviteId
        ? activeRealtimeState.invites.find((i) => i.id === viewedInviteId) ||
          null
        : null);
    if (activeInv) {
      return activeInv.senderId === activeViewerId
        ? activeInv.receiverId
        : activeInv.senderId;
    }
    if (
      activeRealtimeState.activeRoom &&
      activeRealtimeState.activeRoom.participantIds.includes(activeViewerId)
    ) {
      return (
        activeRealtimeState.activeRoom.participantIds.find(
          (id) => id !== activeViewerId
        ) || ''
      );
    }
    return challengePartnerId;
  })();

  const challengePartnerCandidate = resolvedChallengePartnerId
    ? activeProfilesById[resolvedChallengePartnerId] || null
    : null;
  const isChallengePartnerAllowed = Boolean(
    challengePartnerCandidate &&
      canStartThreeMinuteChallenge(
        activeViewerId,
        challengePartnerCandidate.id,
        activeFriendshipState
      )
  );
  const effectiveChallengePartner = isChallengePartnerAllowed
    ? challengePartnerCandidate
    : null;

  const activeSpace = spaces.find((s) => s.id === activeSpaceId) || spaces[0];

  const handleSelectNavTab = (tab: NavTab) => {
    setIsOneTapSheetOpen(false);
    setIsNotificationCenterOpen(false);
    if (tab === 'feed') navigateToScreen('screen03');
    if (tab === 'discover') navigateToScreen('screen04');
    if (tab === 'requests') navigateToScreen('screen14');
    if (tab === 'messages') {
      setActiveChatUserId(null);
      navigateToScreen(
        FEATURE_FLAGS.SHARED_SPACES_ENABLED && messagesSubTab === 'spaces'
          ? 'screen10'
          : 'screen09'
      );
    }
    if (tab === 'profile') navigateToScreen('screen02');
  };

  // Community Feed CRUD handlers (strict ownership + Demo A/B persistence + Notification Center emission)
  const handleCreateFeedPost = (content: string, tag: string) => {
    if (isOffline) {
      return {
        ok: false,
        error: 'Mất kết nối mạng. Vui lòng kiểm tra đường truyền trước khi đăng bài.',
      };
    }
    const now = Date.now();
    const result = createFeedPost(
      activeFeedPostsRaw,
      {
        authorId: activeViewerId,
        authorName: activeViewerProfile.name,
        authorAvatar: activeViewerProfile.avatar,
        authorMeta: `${activeViewerProfile.year} · HUST${isDemoMode ? ' (Demo)' : ''}`,
        content,
        tag,
      },
      now
    );
    if (!result.ok) {
      return { ok: false, error: result.error };
    }
    updateActiveFeedPosts(() => result.posts);
    if (!isDemoMode) fireFeedWrite(() => createFeedPostApi(content, tag));
    showToast('Đã đăng bài viết mới lên Bảng tin HUST.', 'success');
    return { ok: true };
  };

  const handleEditFeedPost = (postId: string, content: string, tag: string) => {
    const now = Date.now();
    const result = editFeedPost(
      activeFeedPostsRaw,
      postId,
      activeViewerId,
      { content, tag },
      now
    );
    if (!result.ok) {
      return { ok: false, error: result.error };
    }
    updateActiveFeedPosts(() => result.posts);
    if (!isDemoMode) fireFeedWrite(() => editFeedPostApi(postId, content, tag));
    showToast('Đã lưu chỉnh sửa bài viết của bạn.', 'success');
    return { ok: true };
  };

  const handleDeleteFeedPost = (postId: string) => {
    const result = deleteFeedPost(activeFeedPostsRaw, postId, activeViewerId);
    if (!result.ok) {
      showToast(result.error || 'Không thể xóa bài viết này.', 'error');
      return;
    }
    updateActiveFeedPosts(() => result.posts);
    if (!isDemoMode) fireFeedWrite(() => deleteFeedPostApi(postId));
    if (focusedFeedPostId === postId) {
      setFocusedFeedPostId(null);
    }
    showToast('Đã xóa bài viết khỏi Bảng tin.', 'neutral');
  };

  const handleToggleFeedPostInterest = (postId: string) => {
    const now = Date.now();
    const result = togglePostInterestForUser(
      activeFeedPostsRaw,
      postId,
      activeViewerId
    );
    if (!result.ok || !result.post) return;
    updateActiveFeedPosts(() => result.posts);
    if (!isDemoMode) {
      // Tài khoản thật: Backend tạo thông báo cho tác giả (không phát thông báo cục bộ).
      fireFeedWrite(() => toggleFeedInterestApi(postId));
      return;
    }
    if (result.isNowInterested && result.post.authorId !== activeViewerId) {
      emitAppNotification(
        {
          dedupeKey: `feed-interest:${postId}:${activeViewerId}`,
          recipientId: result.post.authorId,
          actorId: activeViewerId,
          actorName: activeViewerProfile.name,
          type: 'feed_interest',
          title: `${activeViewerProfile.name} quan tâm bài viết của bạn`,
          body: `"${result.post.content.slice(0, 75)}"`,
          tone: 'info',
          target: {
            kind: 'feed_post',
            targetId: postId,
            partnerId: activeViewerId,
          },
        },
        now
      );
    }
  };

  const handleAddFeedComment = (postId: string, text: string) => {
    if (isOffline) {
      return {
        ok: false,
        error: 'Mất kết nối mạng. Vui lòng thử lại sau.',
      };
    }
    const now = Date.now();
    const result = addFeedComment(
      activeFeedPostsRaw,
      postId,
      {
        authorId: activeViewerId,
        authorName: activeViewerProfile.name,
        authorAvatar: activeViewerProfile.avatar,
        text,
      },
      now
    );
    if (!result.ok || !result.post || !result.comment) {
      return { ok: false, error: result.error };
    }
    updateActiveFeedPosts(() => result.posts);
    if (!isDemoMode) {
      // Tài khoản thật: Backend tạo thông báo cho tác giả (không phát thông báo cục bộ).
      fireFeedWrite(() => addFeedCommentApi(postId, result.comment!.text));
      return { ok: true };
    }
    if (result.post.authorId !== activeViewerId) {
      emitAppNotification(
        {
          dedupeKey: `feed-comment:${result.comment.id}`,
          recipientId: result.post.authorId,
          actorId: activeViewerId,
          actorName: activeViewerProfile.name,
          type: 'feed_comment',
          title: `${activeViewerProfile.name} đã bình luận bài viết của bạn`,
          body: `"${result.comment.text.slice(0, 85)}"`,
          tone: 'info',
          target: {
            kind: 'feed_post',
            targetId: postId,
            partnerId: activeViewerId,
          },
        },
        now
      );
    }
    return { ok: true };
  };

  const handleDeleteFeedComment = (postId: string, commentId: string) => {
    const result = deleteFeedComment(
      activeFeedPostsRaw,
      postId,
      commentId,
      activeViewerId
    );
    if (!result.ok) {
      showToast(result.error || 'Không thể xóa bình luận này.', 'error');
      return;
    }
    updateActiveFeedPosts(() => result.posts);
    if (!isDemoMode) fireFeedWrite(() => deleteFeedCommentApi(postId, commentId));
    showToast('Đã xóa bình luận của bạn.', 'neutral');
  };

  const handleSelectAppNotification = (item: AppNotificationItem) => {
    const now = Date.now();
    updateActiveAppNotifications((prev) =>
      markAppNotificationRead(prev, item.id, activeViewerId)
    );
    if (!isDemoMode && SERVER_NOTIFICATION_TYPES.has(item.type)) {
      fireSocialWrite(() => markNotificationReadApi(item.id));
    }
    setIsNotificationCenterOpen(false);

    const resolution = resolveNotificationNavigation(item, {
      viewerId: activeViewerId,
      feedPosts: activeFeedPostsRaw,
      friendshipState: activeFriendshipState,
      realtimeState: activeRealtimeState,
      now,
    });

    if (resolution.fallbackNotice) {
      showToast(resolution.fallbackNotice, 'neutral');
    }

    if (resolution.focusPostId) {
      setFocusedFeedPostId(resolution.focusPostId);
    }
    if (resolution.focusInviteId) {
      setViewedInviteId(resolution.focusInviteId);
      setDismissedModalInviteId(null);
      if (item.target.partnerId) {
        setChallengeMode('profile');
        setChallengePartnerId(item.target.partnerId);
      }
    }
    if (resolution.openChatUserId && resolution.targetScreen === 'screen09') {
      handleOpenDirectChat(resolution.openChatUserId);
      return;
    }
    if (resolution.targetScreen === 'screen08' && item.target.partnerId) {
      setChallengePartnerId(item.target.partnerId);
    }
    navigateToScreen(resolution.targetScreen, resolution.customPath);
  };

  const handleMarkAllAppNotificationsRead = () => {
    updateActiveAppNotifications((prev) =>
      markAllAppNotificationsRead(prev, activeViewerId)
    );
    updateActiveFriendshipState((prev) =>
      markNotificationsReadForUser(prev, activeViewerId)
    );
    if (!isDemoMode) fireSocialWrite(() => markAllNotificationsReadApi('all'));
    updateActiveRealtimeState((prev) => ({
      ...prev,
      notices: prev.notices.map((n) =>
        n.recipientId === activeViewerId ? { ...n, read: true } : n
      ),
    }));
    showToast('Đã đánh dấu tất cả thông báo là đã đọc.', 'neutral');
  };

  const handleOpenDirectChat = (userId: string) => {
    const hasReadOnlyHistory =
      getVisibleMessagesForViewer(activeMessagingState, activeViewerId, userId)
        .length > 0;
    if (
      !canOpenDirectChatWith(activeViewerId, userId, activeFriendshipState) &&
      !hasReadOnlyHistory
    ) {
      const blockRel = getBlockRelation(
        activeViewerId,
        userId,
        activeFriendshipState.blocks
      );
      if (blockRel === 'blocked_by_me') {
        showToast(
          'Bạn đã chặn người dùng này. Hãy bỏ chặn trong Cài đặt nếu muốn kết nối lại.',
          'error'
        );
      } else if (blockRel === 'blocked_by_other') {
        showToast(
          'Hiện không thể liên hệ hoặc gửi tin nhắn cho tài khoản này.',
          'error'
        );
      } else {
        showToast(
          'Bạn cần kết bạn trước khi mở Nhắn tin riêng với sinh viên này.',
          'error'
        );
      }
      return;
    }
    setChatActionError(undefined);
    setMessagesSubTab('chat');
    setActiveChatUserId(userId);
    navigateToScreen('screen09');
  };

  const handleStartFriendChallenge = (partnerId: string) => {
    handleRequestInstantChatInvite(partnerId);
  };

  const handleToggleQuickChallengeTag = (tag: string) => {
    setChallengeQuickTags((prev) => {
      const { next, limitReached } = toggleQuickChallengeTopic(prev, tag);
      if (limitReached) {
        setChallengeTopicLimitNotice(
          'Bạn có thể chọn tối đa 3 chủ đề nhanh cho phiên trò chuyện 3 phút (sở thích trên hồ sơ cá nhân vẫn giữ nguyên).'
        );
      } else {
        setChallengeTopicLimitNotice(null);
      }
      return next;
    });
  };

  const handleDismissQuickstart = () => {
    setQuickstartDismissed(true);
    if (typeof window !== 'undefined' && authUser?.id) {
      try {
        window.localStorage.setItem(
          `union-hust:quickstart-dismissed:${authUser.id}`,
          '1'
        );
      } catch {
        // Ignore storage errors
      }
    }
  };

  const handleStartRandomChallenge = (rerollCurrent = false) => {
    const baseTopics =
      challengeQuickTags.length > 0
        ? normalizeQuickChallengeTopics(challengeQuickTags)
        : normalizeQuickChallengeTopics(
            activeViewerProfile.interests.length > 0
              ? activeViewerProfile.interests
              : ['Xem phim', 'Âm nhạc']
          );

    const matchResult = selectRandomChallengeMatch({
      viewer: activeViewerProfile,
      candidates: activeDiscoverPool,
      friendshipState: activeFriendshipState,
      realtimeState: activeRealtimeState,
      hiddenIds: activeHiddenIds,
      quickTopics: baseTopics,
      getPresence: getPresenceForProfile,
      isAllowedToReceiveInvite: (id) =>
        getPrivacyForUserId(id).allowChallengeInvites !== false,
      excludePartnerId: rerollCurrent ? challengePartnerId : null,
    });

    setViewedInviteId(null);
    setChallengeMode('random');
    setChallengePartnerId(matchResult.partner ? matchResult.partner.id : '');
    setChallengeMatchSummary(matchResult.matchSummary);
    setChallengeQuickTags(baseTopics);
    setChallengeTopicLimitNotice(null);
    if (!rerollCurrent && currentScreen !== 'screen06') {
      setReturnScreen(currentScreen);
    }
    navigateToScreen('screen06', '/challenge');
  };

  const handleChangeDiscoverFilter = (nextFilter: DiscoverFilterState) => {
    setDiscoverFilter(nextFilter);
    setDiscoverIndex(0);
  };

  const handleResetDiscoverFilter = () => {
    setDiscoverFilter(DEFAULT_DISCOVER_FILTER);
    setDiscoverIndex(0);
  };

  const handleHideSuggestion = (profileId: string) => {
    const nextHidden = activeHiddenIds.includes(profileId)
      ? activeHiddenIds
      : [...activeHiddenIds, profileId];
    if (isDemoMode) {
      setDemoHiddenIds(nextHidden);
    } else {
      setHiddenSuggestionIds(nextHidden);
      fireFeedWrite(() => hideSuggestionApi(profileId));
    }
    const nextList = filterDiscoverProfiles(
      activeDiscoverPool,
      discoverFilter,
      [...activeBlockedIds, ...nextHidden],
      activeViewerId,
      isDemoMode ? undefined : authUser?.email
    );
    setDiscoverIndex((prev) => clampDiscoverIndex(prev, nextList.length));
    showToast('Đã ẩn gợi ý này khỏi danh sách Khám phá.', 'neutral');
  };

  const handleSendDirectMessage = (targetId: string, text: string) => {
    setChatActionError(undefined);
    if (!isDemoMode) {
      // B3.1: Backend kiểm tra kết bạn / chặn, lưu tin, tạo thông báo cho người nhận.
      void runInteractionWrite(
        () => sendDirectMessageApi(targetId, text),
        (message) => setChatActionError(message)
      );
      return;
    }
    const now = Date.now();
    const result = sendDirectMessage(
      activeMessagingState,
      activeFriendshipState,
      activeViewerId,
      targetId,
      text,
      now
    );
    if (!result.ok) {
      setChatActionError(result.error);
      if (result.error) showToast(result.error, 'error');
      return;
    }
    updateActiveMessagingState(() => result.state);
    if (result.message) {
      emitAppNotification(
        {
          dedupeKey: `direct-msg:${result.message.id}`,
          recipientId: targetId,
          actorId: activeViewerId,
          actorName: activeViewerProfile.name,
          type: 'direct_message_received',
          title: `Tin nhắn mới từ ${activeViewerProfile.name}`,
          body: result.message.text.slice(0, 90),
          tone: 'info',
          target: {
            kind: 'messages',
            partnerId: activeViewerId,
          },
        },
        now
      );
    }
  };

  const handleTogglePinConversation = (targetId: string) => {
    const targetName = activeProfilesById[targetId]?.name || 'cuộc trò chuyện';
    if (!isDemoMode) {
      void runInteractionWrite(() => togglePinConversationApi(targetId)).then(
        (res) => {
          if (!res) return;
          showToast(
            res.pinned
              ? `Đã ghim cuộc trò chuyện với ${targetName} lên đầu danh sách.`
              : `Đã bỏ ghim cuộc trò chuyện với ${targetName}.`,
            'success'
          );
        }
      );
      return;
    }
    const result = togglePinConversation(
      activeMessagingState,
      activeViewerId,
      targetId,
      Date.now()
    );
    updateActiveMessagingState(() => result.state);
    showToast(
      result.pinned
        ? `Đã ghim cuộc trò chuyện với ${targetName} lên đầu danh sách.`
        : `Đã bỏ ghim cuộc trò chuyện với ${targetName}.`,
      'success'
    );
  };

  const handleDeleteConversation = (targetId: string) => {
    const targetName = activeProfilesById[targetId]?.name || 'người dùng này';
    setBusyActionKey(`delete-${targetId}`);
    const now = Date.now();
    if (!isDemoMode) {
      void runInteractionWrite(() => deleteConversationApi(targetId)).then(
        (res) => {
          setBusyActionKey(null);
          if (!res) return;
          if (activeChatUserId === targetId) setActiveChatUserId(null);
          showToast(
            `Đã xóa cuộc trò chuyện với ${targetName} khỏi danh sách của bạn. Người kia vẫn giữ được nội dung phía họ.`,
            'neutral'
          );
        }
      );
      return;
    }
    updateActiveMessagingState((prev) =>
      deleteConversationForViewer(prev, activeViewerId, targetId, now)
    );
    if (activeChatUserId === targetId) {
      setActiveChatUserId(null);
    }
    setChatActionError(undefined);
    setBusyActionKey(null);
    showToast(
      `Đã xóa cuộc trò chuyện với ${targetName} khỏi danh sách của bạn. Người kia vẫn giữ được nội dung phía họ.`,
      'neutral'
    );
  };

  const handleBlockUser = (
    targetId: string,
    options?: { stayInMessages?: boolean; fromActiveChallenge?: boolean }
  ) => {
    const targetName = activeProfilesById[targetId]?.name || 'người dùng này';
    const now = Date.now();
    setBusyActionKey(`block-${targetId}`);
    updateActiveFriendshipState((prev) =>
      blockUserInState(prev, activeViewerId, targetId, now)
    );
    if (!isDemoMode) fireSocialWrite(() => blockUserApi(targetId));
    updateActiveRealtimeState((prev) =>
      cancelRealtimeActivityOnBlock(prev, activeViewerId, targetId, now)
    );
    const nextBlocked = activeBlockedIds.includes(targetId)
      ? activeBlockedIds
      : [...activeBlockedIds, targetId];
    const nextList = filterDiscoverProfiles(
      activeDiscoverPool,
      discoverFilter,
      [...nextBlocked, ...activeHiddenIds],
      activeViewerId,
      isDemoMode ? undefined : authUser?.email
    );
    setDiscoverIndex((prev) => clampDiscoverIndex(prev, nextList.length));
    setChatActionError(undefined);
    setBusyActionKey(null);

    if (options?.stayInMessages) {
      setActiveChatUserId(targetId);
      showToast(
        `Đã chặn ${targetName}. Lịch sử tin nhắn cũ được giữ ở chế độ chỉ đọc và các lời mời/phòng 3 phút đã bị hủy.`,
        'neutral'
      );
      return;
    }

    if (options?.fromActiveChallenge) {
      setCurrentScreen('screen08');
      showToast(
        `Đã chặn ${targetName} và kết thúc phòng trò chuyện 3 phút.`,
        'neutral'
      );
      return;
    }

    showToast(`Đã ẩn hồ sơ và chặn ${targetName}.`, 'neutral');
    navigateToScreen('screen04');
  };

  const handleUnblockUser = (targetId: string) => {
    const targetName = activeProfilesById[targetId]?.name || 'người dùng này';
    setBusyActionKey(`unblock-${targetId}`);
    updateActiveFriendshipState((prev) =>
      unblockUserInState(prev, activeViewerId, targetId)
    );
    if (!isDemoMode) fireSocialWrite(() => unblockUserApi(targetId));
    setChatActionError(undefined);
    setBusyActionKey(null);
    showToast(
      `Đã bỏ chặn ${targetName}. Trạng thái giữa hai bạn đã trở về chưa kết bạn — hai bạn có thể gửi lời mời kết bạn mới.`,
      'success'
    );
  };

  /** B3.1: hủy kết bạn (chỉ tài khoản thật). Backend xóa quan hệ bạn bè; lịch sử tin nhắn giữ chế độ chỉ đọc. */
  const handleUnfriendUser = (targetId: string) => {
    if (isDemoMode) return;
    const targetName = activeProfilesById[targetId]?.name || 'người dùng này';
    setBusyActionKey(`unfriend-${targetId}`);
    void runSocialWrite(() => unfriendApi(targetId))
      .then((res) => {
        if (res) {
          showToast(res.message || `Đã hủy kết bạn với ${targetName}.`, 'neutral');
        }
      })
      .catch((err) => {
        showToast(
          err instanceof Error ? err.message : 'Không thể hủy kết bạn lúc này.',
          'error'
        );
      })
      .finally(() => setBusyActionKey(null));
  };

  const handleOpenReportUser = (
    profile: StudentProfile,
    context: SafetyReportRecord['context']
  ) => {
    setReportTarget({ profile, context });
  };

  const handleSubmitSafetyReport = (payload: {
    targetId: string;
    reason: string;
    details?: string;
    context: SafetyReportRecord['context'];
    alsoBlock: boolean;
  }) => {
    if (!reportTarget) return;
    const { profile, context } = reportTarget;
    const now = Date.now();
    const result = submitSafetyReport(
      activeRealtimeState,
      {
        reporterId: activeViewerId,
        targetId: payload.targetId,
        reason: payload.reason,
        details: payload.details,
        context: payload.context,
      },
      now
    );
    updateActiveRealtimeState(() => result.state);
    if (!isDemoMode) {
      void runInteractionWrite(() =>
        submitSafetyReportApi({
          targetId: payload.targetId,
          reason: payload.reason,
          details: payload.details,
          context: payload.context,
        })
      );
    }
    setReportTarget(null);

    if (payload.alsoBlock) {
      handleBlockUser(profile.id, {
        fromActiveChallenge: context === 'challenge_room',
      });
      showToast(
        `Đã ghi nhận báo cáo và chặn ${profile.name}.`,
        'neutral'
      );
      return;
    }

    showToast(
      `Đã ghi nhận báo cáo về ${profile.name}. Cảm ơn bạn đã góp phần giữ môi trường UNION HUST an toàn.`,
      'success'
    );
  };

  const handleRetryConnection = () => {
    setIsDiscoverLoading(true);
    setIsOffline(typeof navigator !== 'undefined' ? !navigator.onLine : false);
    window.setTimeout(() => {
      setIsDiscoverLoading(false);
    }, 250);
  };

  // 1. Session verification loading gate (prevents flash of protected UI)
  if (authStatus === 'checking') {
    return (
      <div className="min-h-dvh bg-[#F8F9FC] text-[#20243A] flex flex-col items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="w-11 h-11 rounded-2xl bg-[#6C63FF] text-white font-display font-extrabold text-xl flex items-center justify-center shadow-xs">
            U
          </div>
          <div className="flex items-center gap-2 text-sm font-medium text-[#747B91]">
            <Loader2 className="w-4 h-4 animate-spin text-[#6C63FF]" />
            <span>Đang kiểm tra phiên đăng nhập UNION HUST...</span>
          </div>
        </div>
      </div>
    );
  }

  // 1b. Initial session load failure state with clear retry option
  if (authLoadError && !authUser) {
    return (
      <div
        data-testid="auth-load-error-screen"
        className="min-h-dvh bg-[#F8F9FC] text-[#20243A] flex flex-col items-center justify-center p-6"
      >
        <div className="w-full max-w-md rounded-2xl bg-white border border-[#E8EAF1] p-6 text-center space-y-4 shadow-xs">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-[#FFF2F4] text-[#D1435B] flex items-center justify-center">
            <WifiOff className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="font-display text-lg font-extrabold text-[#20243A]">
              Chưa thể tải phiên đăng nhập
            </h1>
            <p className="text-sm text-[#747B91] leading-relaxed">
              {authLoadError}
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <button
              type="button"
              data-testid="retry-auth-session-btn"
              onClick={() => void verifyAuthSession()}
              className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#6C63FF] hover:bg-[#5B52EE] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Thử kết nối lại</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthLoadError(null);
                navigatePath('/', true);
              }}
              className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#F8F9FC] border border-[#E8EAF1] hover:border-[#6C63FF] text-[#20243A] text-sm font-semibold transition-colors"
            >
              Về trang giới thiệu
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Handle /verify-email callback whether signed in or not
  const normalizedPath = currentPath.replace(/\/+$/, '') || '/';
  if (normalizedPath === '/verify-email') {
    return (
      <ForgotPasswordScreen
        mode="verify-email"
        tokenFromUrl={getQueryToken()}
        capabilities={capabilities}
        onEmailVerified={() => {
          void handleEmailVerified();
        }}
        onBackToLogin={() => {
          if (authUser) {
            navigatePath(
              authUser.profileCompleted ? '/home' : '/onboarding',
              true
            );
          } else {
            navigatePath('/login', true);
          }
        }}
      />
    );
  }

  // 2. Unauthenticated gates -> Welcome (/), Login (/login), Register (/register), Forgot/Reset Password
  if (!authUser) {
    if (normalizedPath === '/') {
      return (
        <WelcomeScreen
          onGoToLogin={() => {
            setGuardNotice(null);
            navigatePath('/login');
          }}
          onGoToRegister={() => {
            setGuardNotice(null);
            navigatePath('/register');
          }}
        />
      );
    }

    if (
      normalizedPath === '/forgot-password' ||
      normalizedPath === '/reset-password'
    ) {
      return (
        <ForgotPasswordScreen
          mode={normalizedPath === '/reset-password' ? 'reset' : 'forgot'}
          tokenFromUrl={getQueryToken()}
          capabilities={capabilities}
          onBackToLogin={() => {
            setGuardNotice(null);
            navigatePath('/login');
          }}
        />
      );
    }

    const authMode = normalizedPath === '/register' ? 'register' : 'login';
    return (
      <AuthScreen
        mode={authMode}
        guardNotice={guardNotice}
        onSwitchMode={(nextMode) => {
          setGuardNotice(null);
          navigatePath(nextMode === 'register' ? '/register' : '/login');
        }}
        onBackToWelcome={() => {
          setGuardNotice(null);
          navigatePath('/');
        }}
        onGoToForgotPassword={() => {
          setGuardNotice(null);
          navigatePath('/forgot-password');
        }}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  // 3. Authenticated but incomplete profile gate -> Strictly ProfileOnboardingScreen (/onboarding)
  if (!authUser.profileCompleted) {
    return (
      <ProfileOnboardingScreen
        user={authUser}
        guardNotice={guardNotice}
        onProfileCompleted={handleProfileCompleted}
        onLogout={handleLogout}
      />
    );
  }

  // 4. Authenticated & completed profile -> Main UNION HUST Application
  const activeNavTab: NavTab =
    currentScreen === 'screen03'
      ? 'feed'
      : currentScreen === 'screen14'
        ? 'requests'
        : currentScreen === 'screen02' || currentScreen === 'screen13'
          ? 'profile'
          : currentScreen === 'screen09' ||
              currentScreen === 'screen10' ||
              currentScreen === 'screen11' ||
              currentScreen === 'screen12'
            ? 'messages'
            : 'discover';

  const isRandomChallengeActive =
    (currentScreen === 'screen06' ||
      currentScreen === 'screen07' ||
      currentScreen === 'screen08') &&
    challengeMode === 'random';

  const isDiscoverSectionActive =
    currentScreen === 'screen04' ||
    currentScreen === 'screen05' ||
    ((currentScreen === 'screen06' ||
      currentScreen === 'screen07' ||
      currentScreen === 'screen08') &&
      challengeMode === 'profile');

  const showMobileBottomNav =
    currentScreen === 'screen02' ||
    currentScreen === 'screen13' ||
    currentScreen === 'screen03' ||
    currentScreen === 'screen04' ||
    currentScreen === 'screen14' ||
    currentScreen === 'screen09' ||
    (FEATURE_FLAGS.SHARED_SPACES_ENABLED && currentScreen === 'screen10');

  const renderScreen = () => {
    switch (currentScreen) {
      case 'screen02':
        return (
          <MyProfileScreen
            profile={activeViewerProfile}
            galleryPhotos={activeViewerGalleryPhotos}
            showEmailOnProfile={activeViewerPrivacy.showEmailOnProfile}
            showInDiscover={activeViewerPrivacy.showInDiscover}
            showGalleryOnPublicProfile={activeViewerShowGalleryPublic}
            isDemoMode={isDemoMode}
            demoBarNode={demoBarNode}
            presenceControlNode={viewerPresenceSwitchNode}
            storageError={mediaStorageError}
            onClearStorageError={() => setMediaStorageError(null)}
            onOpenSettings={() => navigateToScreen('screen13')}
            onLogout={handleLogout}
            onUpdateProfile={handleUpdateActiveProfile}
            onQuickReplaceAvatar={handleQuickReplaceActiveAvatar}
            onAddGalleryPhotos={handleAddGalleryPhotos}
            onMoveGalleryPhoto={handleMoveGalleryPhoto}
            onSetGalleryPhotoAsAvatar={handleSetGalleryPhotoAsAvatar}
            onDeleteGalleryPhoto={handleDeleteGalleryPhoto}
            onTogglePublicGallery={handleTogglePublicGallery}
          />
        );

      case 'screen13':
        return (
          <SettingsScreen
            user={authUser}
            capabilities={capabilities}
            blockedUsers={blockedUsersForViewer}
            isDemoMode={isDemoMode}
            activeViewerName={activeViewerProfile.name}
            activePrivacySettings={activeViewerPrivacy}
            showGalleryOnPublicProfile={activeViewerShowGalleryPublic}
            demoBarNode={isDemoMode ? demoBarNode : undefined}
            onSaveDemoPrivacy={handleSaveDemoPrivacy}
            onTogglePublicGallery={handleTogglePublicGallery}
            onUnblockUser={handleUnblockUser}
            onBackToProfile={() => navigateToScreen('screen02')}
            onUserUpdated={(updatedUser) => {
              // B1-T8: chỉ áp dụng khi vẫn đúng tài khoản đang đăng nhập.
              applyServerUserUpdate(updatedUser);
            }}
            onLogout={handleLogout}
          />
        );

      case 'screen03':
        return (
          <CommunityFeedScreen
            posts={visibleFeedPosts}
            myProfile={activeViewerProfile}
            activeViewerId={activeViewerId}
            isDemoMode={isDemoMode}
            isOffline={isOffline}
            focusedPostId={focusedFeedPostId}
            demoBarNode={demoBarNode}
            onClearFocusedPost={() => setFocusedFeedPostId(null)}
            onTogglePostInterest={handleToggleFeedPostInterest}
            onAddComment={handleAddFeedComment}
            onDeleteComment={handleDeleteFeedComment}
            onCreatePost={handleCreateFeedPost}
            onEditPost={handleEditFeedPost}
            onDeletePost={handleDeleteFeedPost}
            onViewAuthorProfile={(authorId) => {
              if (authorId === activeViewerId || authorId === 'me') {
                navigateToScreen('screen02');
                return;
              }
              setSelectedOtherUserId(authorId);
              setReturnScreen('screen03');
              setCurrentScreen('screen05');
            }}
          />
        );

      case 'screen14':
        return (
          <FriendRequestsScreen
            activeViewerId={activeViewerId}
            activeViewerProfile={activeViewerProfile}
            profilesById={activeProfilesById}
            friendshipState={activeFriendshipState}
            realtimeNotices={activeRealtimeState.notices}
            isOffline={isOffline}
            isDemoMode={isDemoMode}
            busyActionKey={busyActionKey}
            demoBarNode={demoBarNode}
            presenceSwitchNode={viewerPresenceSwitchNode}
            getPresenceForUser={getPresenceForProfile}
            getInviteEligibility={getInstantInviteEligibilityForUser}
            onAcceptRequest={handleAcceptFriendRequest}
            onDeclineRequest={handleDeclineFriendRequest}
            onCancelRequest={handleCancelFriendRequest}
            onViewProfile={(profileId) => {
              setSelectedOtherUserId(profileId);
              setReturnScreen('screen14');
              setCurrentScreen('screen05');
            }}
            onOpenChat={(profileId) => handleOpenDirectChat(profileId)}
            onStartFriendChallenge={(profileId) =>
              handleStartFriendChallenge(profileId)
            }
            onGoToDiscover={() => navigateToScreen('screen04')}
            onMarkNotificationsRead={() => {
              updateActiveFriendshipState((prev) =>
                markNotificationsReadForUser(prev, activeViewerId)
              );
              if (
                !isDemoMode &&
                activeFriendshipState.notifications.some(
                  (n) => n.recipientId === activeViewerId && !n.read
                )
              ) {
                fireSocialWrite(() => markAllNotificationsReadApi('friend_notices'));
              }
              updateActiveRealtimeState((prev) => ({
                ...prev,
                notices: prev.notices.map((n) =>
                  n.recipientId === activeViewerId ? { ...n, read: true } : n
                ),
              }));
            }}
          />
        );

      case 'screen04':
      case 'screen01': {
        const firstRunGuideNode =
          !isDemoMode && !quickstartDismissed ? (
            <section
              data-testid="new-user-quickstart-banner"
              aria-label="Gợi ý bắt đầu nhanh"
              className="rounded-2xl bg-gradient-to-r from-[#6C63FF]/8 via-white to-[#F4F5FA] border border-[#6C63FF]/25 p-4 shadow-2xs"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-[#6C63FF]/12 text-[#6C63FF] flex items-center justify-center shrink-0 mt-0.5">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#20243A]">
                      Chào {myProfile.name.split(' ').slice(-1)[0]}, bắt đầu làm quen tại HUST thật nhẹ nhàng
                    </p>
                    <p className="text-xs text-[#555C73] mt-0.5 leading-relaxed">
                      Xem nhanh <strong className="text-[#20243A]">sở thích & môn học chung</strong> bên dưới, gửi lời mời kết bạn, hoặc thử <strong className="text-[#6C63FF]">Trò chuyện 3 phút</strong> ngay — bạn hoàn toàn tự do khám phá mà không cần làm theo thứ tự bắt buộc.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  data-testid="dismiss-quickstart-btn"
                  onClick={handleDismissQuickstart}
                  aria-label="Đóng gợi ý bắt đầu nhanh"
                  className="min-h-[32px] min-w-[32px] rounded-lg text-[#747B91] hover:text-[#20243A] hover:bg-white/80 flex items-center justify-center shrink-0 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2 mt-3 pl-0 sm:pl-10">
                <button
                  type="button"
                  onClick={() => handleStartRandomChallenge(false)}
                  className="min-h-[34px] px-3 rounded-xl bg-[#6C63FF] hover:bg-[#5B52EE] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                  <span>Thử Trò chuyện 3 phút</span>
                </button>
                <button
                  type="button"
                  onClick={() => navigateToScreen('screen03')}
                  className="min-h-[34px] px-3 rounded-xl bg-white border border-[#E8EAF1] hover:border-[#6C63FF] text-[#20243A] text-xs font-semibold transition-colors"
                >
                  Ghé Bảng tin HUST
                </button>
                <button
                  type="button"
                  onClick={handleDismissQuickstart}
                  className="min-h-[34px] px-2.5 rounded-xl text-xs font-medium text-[#747B91] hover:text-[#20243A] transition-colors"
                >
                  Đã hiểu
                </button>
              </div>
            </section>
          ) : null;

        return (
          <DiscoverFriendsScreen
            profiles={filteredDiscoverProfiles}
            totalAvailableCount={
              isDemoMode ? totalUnfilteredAvailable.length : serverDiscover.total
            }
            hiddenCount={activeHiddenIds.length}
            myInterests={activeViewerProfile.interests}
            myCourses={activeViewerProfile.courses}
            currentIndex={safeDiscoverIndex}
            filter={discoverFilter}
            isLoading={isDiscoverLoading}
            isOffline={isOffline}
            isDemoMode={isDemoMode}
            busyActionKey={busyActionKey}
            actionErrorById={actionErrorById}
            demoBarNode={demoBarNode}
            firstRunGuideNode={firstRunGuideNode}
            icebreakerInboxNode={icebreakerInboxNode}
            getFriendshipStatus={getFriendshipStatusForUser}
            getPendingRequestForUser={getPendingRequestForUser}
            getPresenceForUser={getPresenceForProfile}
            getInviteEligibility={getInstantInviteEligibilityForUser}
            onChangeFilter={handleChangeDiscoverFilter}
            onResetFilter={handleResetDiscoverFilter}
            onPrev={() =>
              setDiscoverIndex((prev) =>
                stepDiscoverIndex(prev, 'prev', filteredDiscoverProfiles.length)
              )
            }
            onNext={() =>
              setDiscoverIndex((prev) =>
                stepDiscoverIndex(prev, 'next', filteredDiscoverProfiles.length)
              )
            }
            onRestoreHidden={() => {
              if (isDemoMode) {
                setDemoHiddenIds([]);
              } else {
                setHiddenSuggestionIds([]);
              }
              setDiscoverIndex(0);
            }}
            onHideSuggestion={handleHideSuggestion}
            onViewProfile={(profile) => {
              setSelectedOtherUserId(profile.id);
              setReturnScreen('screen04');
              setCurrentScreen('screen05');
            }}
            onSendFriendRequest={handleSendFriendRequest}
            onAcceptFriendRequest={handleAcceptFriendRequest}
            onDeclineFriendRequest={handleDeclineFriendRequest}
            onCancelFriendRequest={handleCancelFriendRequest}
            onStartFriendChallenge={(profile) =>
              handleStartFriendChallenge(profile.id)
            }
            onOpenOfflineIcebreaker={handleOpenOfflineIcebreaker}
            onStartRandomChallenge={() => handleStartRandomChallenge(false)}
            onOpenChat={(profile) => handleOpenDirectChat(profile.id)}
            onGoToFeed={() => navigateToScreen('screen03')}
            onRetryConnection={handleRetryConnection}
          />
        );
      }

      case 'screen05': {
        const selectedBlockRelation = selectedOtherProfile
          ? getBlockRelation(
              activeViewerId,
              selectedOtherProfile.id,
              activeFriendshipState.blocks
            )
          : 'none';
        return (
          <OtherUserProfileScreen
            profile={selectedOtherProfile}
            isUnavailable={isOtherProfileUnavailable}
            isSelfProfile={isViewingSelfProfile}
            myInterests={activeViewerProfile.interests}
            friendshipStatus={selectedOtherFriendshipStatus}
            blockRelation={selectedBlockRelation}
            pendingRequest={
              selectedOtherProfile
                ? getPendingRequestForUser(selectedOtherProfile.id)
                : null
            }
            presence={
              selectedOtherProfile && selectedBlockRelation === 'none'
                ? getPresenceForProfile(selectedOtherProfile.id)
                : undefined
            }
            inviteEligibility={
              selectedOtherProfile
                ? getInstantInviteEligibilityForUser(selectedOtherProfile.id)
                : undefined
            }
            isDemoMode={isDemoMode}
            showEmailOnProfile={
              selectedOtherProfile
                ? getPrivacyForUserId(selectedOtherProfile.id)
                    .showEmailOnProfile
                : false
            }
            isOffline={isOffline}
            busyActionKey={busyActionKey}
            actionError={
              selectedOtherProfile
                ? actionErrorById[selectedOtherProfile.id]
                : undefined
            }
            onBack={() => setCurrentScreen(returnScreen)}
            onGoToMyProfile={() => navigateToScreen('screen02')}
            onOpenBlockedSettings={() => navigateToScreen('screen13')}
            onSendFriendRequest={() => {
              if (selectedOtherProfile) {
                handleSendFriendRequest(selectedOtherProfile);
              }
            }}
            onAcceptFriendRequest={handleAcceptFriendRequest}
            onDeclineFriendRequest={handleDeclineFriendRequest}
            onCancelFriendRequest={handleCancelFriendRequest}
            onStartFriendChallenge={() => {
              if (selectedOtherProfile) {
                handleStartFriendChallenge(selectedOtherProfile.id);
              }
            }}
            onOpenOfflineIcebreaker={() => {
              if (selectedOtherProfile) {
                handleOpenOfflineIcebreaker(selectedOtherProfile);
              }
            }}
            onOpenChat={() => {
              if (selectedOtherProfile) {
                handleOpenDirectChat(selectedOtherProfile.id);
              }
            }}
            onBlockUser={() => {
              if (selectedOtherProfile) {
                handleBlockUser(selectedOtherProfile.id);
              }
            }}
            onReportUser={() => {
              if (selectedOtherProfile) {
                handleOpenReportUser(selectedOtherProfile, 'profile');
              }
            }}
          />
        );
      }

      case 'screen06': {
        const rawPanelInvite =
          outgoingPendingInvite ||
          (viewedInviteId
            ? activeRealtimeState.invites.find((i) => i.id === viewedInviteId) ||
              null
            : null) ||
          (effectiveChallengePartner
            ? (() => {
                const latest = getLatestInviteBetween(
                  activeViewerId,
                  effectiveChallengePartner.id,
                  activeRealtimeState
                );
                return latest &&
                  latest.status === 'pending' &&
                  latest.senderId === activeViewerId
                  ? latest
                  : null;
              })()
            : null);

        const panelInvite =
          rawPanelInvite &&
          !(
            rawPanelInvite.status === 'pending' &&
            rawPanelInvite.receiverId === activeViewerId
          )
            ? rawPanelInvite
            : null;

        const panelPartnerId = panelInvite
          ? panelInvite.senderId === activeViewerId
            ? panelInvite.receiverId
            : panelInvite.senderId
          : effectiveChallengePartner?.id || '';
        const panelPartner = panelPartnerId
          ? activeProfilesById[panelPartnerId] || null
          : null;
        const demoCounterpart: DemoPersonaId | undefined = isDemoMode
          ? activePersona === 'demo-a'
            ? 'demo-b'
            : 'demo-a'
          : undefined;
        const pairCooldown =
          panelPartner && panelInvite
            ? getActiveCooldownForPair(
                activeViewerId,
                panelPartner.id,
                activeRealtimeState,
                nowMs
              )
            : null;

        const reinviteCheck = panelPartner
          ? getInstantInviteEligibilityForUser(panelPartner.id)
          : { allowed: false };

        const inviteStatusPanelNode =
          panelInvite && panelPartner ? (
            <InviteWaitingOrReadyPanel
              invite={panelInvite}
              activeViewerId={activeViewerId}
              viewerProfile={activeViewerProfile}
              partner={panelPartner}
              nowMs={nowMs}
              isDemoMode={isDemoMode}
              demoCounterpartPersona={demoCounterpart}
              cooldownRemainingSec={
                pairCooldown
                  ? getRemainingSeconds(pairCooldown.untilAt, nowMs)
                  : 0
              }
              onCancelInvite={handleCancelInstantInvite}
              onSwitchToCounterpart={handleSwitchDemoPersona}
              onDemoFastForwardExpire={handleDemoFastForwardExpire}
              onClosePanel={() => {
                setViewedInviteId(null);
                navigateToScreen(
                  returnScreen === 'screen06' ? 'screen04' : returnScreen
                );
              }}
              canReinvite={reinviteCheck.allowed}
              reinviteDisabledReason={reinviteCheck.reason}
              onReinvite={() => handleRequestInstantChatInvite(panelPartner.id)}
            />
          ) : null;

        return (
          <ChallengeSetupScreen
            mode={challengeMode}
            partner={effectiveChallengePartner}
            partnerPresence={
              effectiveChallengePartner
                ? getPresenceForProfile(effectiveChallengePartner.id)
                : undefined
            }
            inviteEligibility={
              effectiveChallengePartner
                ? getInstantInviteEligibilityForUser(
                    effectiveChallengePartner.id
                  )
                : undefined
            }
            quickTags={challengeQuickTags}
            viewerInterests={activeViewerProfile.interests}
            viewerCourses={activeViewerProfile.courses}
            matchSummary={challengeMode === 'random' ? challengeMatchSummary : undefined}
            topicLimitNotice={challengeTopicLimitNotice}
            canReroll={eligibleRandomFriends.length > 1}
            isDemoMode={isDemoMode}
            demoBarNode={demoBarNode}
            presenceSwitchNode={viewerPresenceSwitchNode}
            inviteStatusPanelNode={inviteStatusPanelNode}
            onRerollRandomPartner={() => handleStartRandomChallenge(true)}
            onToggleQuickTag={handleToggleQuickChallengeTag}
            onStartChallenge={() => {
              if (!effectiveChallengePartner) return;
              handleRequestInstantChatInvite(effectiveChallengePartner.id);
            }}
            onOpenOfflineIcebreaker={handleOpenOfflineIcebreaker}
            onLater={() => {
              setViewedInviteId(null);
              navigateToScreen(
                returnScreen === 'screen06' ? 'screen04' : returnScreen
              );
            }}
            onViewPartnerProfile={(partnerId) => {
              setSelectedOtherUserId(partnerId);
              setReturnScreen('screen04');
              setCurrentScreen('screen05');
            }}
            onOpenFriendRequests={() => navigateToScreen('screen14')}
          />
        );
      }

      case 'screen07': {
        const roomPartnerId = activeLiveRoom
          ? activeLiveRoom.participantIds.find((id) => id !== activeViewerId) ||
            ''
          : effectiveChallengePartner?.id || '';
        const roomPartner = roomPartnerId
          ? activeProfilesById[roomPartnerId] || null
          : null;

        if (!roomPartner || !activeLiveRoom) {
          return (
            <ChallengeSetupScreen
              mode={challengeMode}
              partner={effectiveChallengePartner}
              partnerPresence={
                effectiveChallengePartner
                  ? getPresenceForProfile(effectiveChallengePartner.id)
                  : undefined
              }
              inviteEligibility={
                effectiveChallengePartner
                  ? getInstantInviteEligibilityForUser(
                      effectiveChallengePartner.id
                    )
                  : undefined
              }
              quickTags={challengeQuickTags}
              viewerInterests={activeViewerProfile.interests}
              viewerCourses={activeViewerProfile.courses}
              matchSummary={
                challengeMode === 'random' ? challengeMatchSummary : undefined
              }
              topicLimitNotice={challengeTopicLimitNotice}
              canReroll={eligibleRandomFriends.length > 1}
              isDemoMode={isDemoMode}
              demoBarNode={demoBarNode}
              presenceSwitchNode={viewerPresenceSwitchNode}
              onRerollRandomPartner={() => handleStartRandomChallenge(true)}
              onToggleQuickTag={handleToggleQuickChallengeTag}
              onStartChallenge={() => {
                if (effectiveChallengePartner) {
                  handleRequestInstantChatInvite(effectiveChallengePartner.id);
                }
              }}
              onOpenOfflineIcebreaker={handleOpenOfflineIcebreaker}
              onLater={() => navigateToScreen('screen04')}
              onViewPartnerProfile={(partnerId) => {
                setSelectedOtherUserId(partnerId);
                setReturnScreen('screen04');
                setCurrentScreen('screen05');
              }}
              onOpenFriendRequests={() => navigateToScreen('screen14')}
            />
          );
        }

        const demoCounterpart: DemoPersonaId | undefined = isDemoMode
          ? activePersona === 'demo-a'
            ? 'demo-b'
            : 'demo-a'
          : undefined;

        return (
          <ChallengeActiveScreen
            mode={challengeMode}
            viewerProfile={activeViewerProfile}
            partner={roomPartner}
            partnerPresence={getPresenceForProfile(roomPartner.id)}
            quickTags={challengeQuickTags}
            activeRoom={activeLiveRoom}
            activeViewerId={activeViewerId}
            nowMs={nowMs}
            isDemoMode={isDemoMode}
            demoCounterpartPersona={demoCounterpart}
            onSendRoomMessage={(text) => {
              updateActiveRealtimeState((prev) =>
                appendRoomMessage(prev, activeViewerId, text, Date.now())
              );
              if (!isDemoMode) {
                void runInteractionWrite(() =>
                  sendRoomMessageApi(activeLiveRoom.id, text)
                );
              }
            }}
            onChangeRoomPrompt={(nextIndex, category, question) => {
              updateActiveRealtimeState((prev) =>
                changeRoomPrompt(prev, nextIndex, category, question, Date.now())
              );
              if (!isDemoMode) {
                void runInteractionWrite(() =>
                  changeRoomPromptApi(
                    activeLiveRoom.id,
                    nextIndex,
                    category,
                    question
                  )
                );
              }
            }}
            onTogglePartnerDisconnect={(partnerId) => {
              const name = activeProfilesById[partnerId]?.name || 'Đối phương';
              updateActiveRealtimeState((prev) =>
                toggleRoomParticipantDisconnect(
                  prev,
                  partnerId,
                  name,
                  Date.now()
                )
              );
            }}
            onSimulateInactivity={
              isDemoMode ? handleDemoSimulateInactivity : undefined
            }
            onFastForwardRoomExpiry={
              isDemoMode ? handleDemoFastForwardRoomExpiry : undefined
            }
            onSwitchDemoPersona={handleSwitchDemoPersona}
            onBlockPartner={() =>
              handleBlockUser(roomPartner.id, { fromActiveChallenge: true })
            }
            onReportPartner={() =>
              handleOpenReportUser(roomPartner, 'challenge_room')
            }
            onFinishChallenge={(topics, reason = 'ended_early') => {
              setDiscussedTopics(topics);
              updateActiveRealtimeState((prev) =>
                endActiveChallengeRoom(prev, activeViewerId, reason, Date.now())
              );
              if (!isDemoMode) {
                void runInteractionWrite(() =>
                  endRoomApi(
                    activeLiveRoom.id,
                    reason === 'completed' || reason === 'partner_left'
                      ? reason
                      : 'ended_early'
                  )
                );
              }
              setCurrentScreen('screen08');
            }}
          />
        );
      }

      case 'screen08': {
        const endedRoomForViewer =
          activeRealtimeState.activeRoom &&
          activeRealtimeState.activeRoom.participantIds.includes(activeViewerId)
            ? activeRealtimeState.activeRoom
            : null;
        const resultPartnerId = endedRoomForViewer
          ? endedRoomForViewer.participantIds.find(
              (id) => id !== activeViewerId
            ) || ''
          : effectiveChallengePartner?.id || '';
        const resultPartner = resultPartnerId
          ? activeProfilesById[resultPartnerId] || null
          : null;
        if (!resultPartner) {
          return null;
        }
        const retryEligibility = getInstantInviteEligibilityForUser(
          resultPartner.id
        );
        const isAlreadyFriends =
          resolveFriendshipStatus(
            activeViewerId,
            resultPartner.id,
            activeFriendshipState
          ) === 'friends';
        const demoCounterpart: DemoPersonaId | undefined = isDemoMode
          ? activePersona === 'demo-a'
            ? 'demo-b'
            : 'demo-a'
          : undefined;
        return (
          <ChallengeResultScreen
            viewerProfile={activeViewerProfile}
            partner={resultPartner}
            myInterests={activeViewerProfile.interests}
            completedRoom={endedRoomForViewer}
            discussedTopics={discussedTopics}
            activeViewerId={activeViewerId}
            isAlreadyFriends={isAlreadyFriends}
            isDemoMode={isDemoMode}
            demoCounterpartPersona={demoCounterpart}
            nowMs={nowMs}
            demoBarNode={isDemoMode ? demoBarNode : undefined}
            canRetryInvite={retryEligibility.allowed}
            retryDisabledReason={retryEligibility.reason}
            onSubmitConnectionDecision={handleSubmitConnectionDecision}
            onSwitchDemoPersona={handleSwitchDemoPersona}
            onDemoFastForwardDecisionTimeout={
              isDemoMode ? handleDemoFastForwardDecisionTimeout : undefined
            }
            onOpenChat={() => {
              handleOpenDirectChat(resultPartner.id);
            }}
            onRetryChallenge={() => {
              handleRequestInstantChatInvite(resultPartner.id);
            }}
            onBackToFriends={() => {
              const currentDecisionView = getPrivateDecisionView(
                endedRoomForViewer,
                activeViewerId,
                nowMs
              );
              navigateToScreen('screen04');
              if (
                endedRoomForViewer &&
                !endedRoomForViewer.wasAlreadyFriends &&
                endedRoomForViewer.endedReason !== 'blocked' &&
                currentDecisionView.outcome === 'waiting_privately'
              ) {
                showToast(
                  'Quyết định của bạn đã được lưu. Hệ thống sẽ gửi thông báo khi có kết quả kết nối.',
                  'neutral'
                );
              }
            }}
            onReportPartner={() =>
              handleOpenReportUser(resultPartner, 'challenge_result')
            }
            onBlockPartner={() => handleBlockUser(resultPartner.id)}
          />
        );
      }

      case 'screen09':
        return (
          <div className="space-y-4">
            {isDemoMode && (
              <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-5">
                {demoBarNode}
              </div>
            )}
            <MessagesScreen
              subTab={messagesSubTab}
              onSelectSubTab={(tab) => {
                setMessagesSubTab(tab);
                if (tab === 'spaces') navigateToScreen('screen10');
              }}
              conversations={visibleConversations}
              activeConversation={activeConversationDetail}
              activeViewerId={activeViewerId}
              profilesById={activeProfilesById}
              activeChatUserId={activeChatUserId}
              onSelectChatUser={(userId) => {
                setChatActionError(undefined);
                setActiveChatUserId(userId);
              }}
              isDemoMode={isDemoMode}
              busyActionKey={busyActionKey}
              actionError={chatActionError}
              getPresenceForUser={getPresenceForProfile}
              getInviteEligibility={getInstantInviteEligibilityForUser}
              onInviteInstantChat={(partnerId) =>
                handleRequestInstantChatInvite(partnerId)
              }
              onSendMessage={handleSendDirectMessage}
              onViewProfile={(userId) => {
                setSelectedOtherUserId(userId);
                setReturnScreen('screen09');
                setCurrentScreen('screen05');
              }}
              onTogglePin={handleTogglePinConversation}
              onDeleteConversation={handleDeleteConversation}
              onBlockUser={(userId) =>
                handleBlockUser(userId, { stayInMessages: true })
              }
              onUnblockUser={handleUnblockUser}
              onUnfriendUser={isDemoMode ? undefined : handleUnfriendUser}
              onOpenBlockedSettings={() => navigateToScreen('screen13')}
              onGoToDiscover={() => navigateToScreen('screen04')}
              onGoToFriendRequests={() => navigateToScreen('screen14')}
              spaceCount={spaces.length}
            />
          </div>
        );

      case 'screen10':
        if (!FEATURE_FLAGS.SHARED_SPACES_ENABLED) {
          return (
            <div className="space-y-4">
              {isDemoMode && (
                <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-5">
                  {demoBarNode}
                </div>
              )}
              <MessagesScreen
                subTab="chat"
                onSelectSubTab={() => setMessagesSubTab('chat')}
                conversations={visibleConversations}
                activeConversation={activeConversationDetail}
                activeViewerId={activeViewerId}
                profilesById={activeProfilesById}
                activeChatUserId={activeChatUserId}
                onSelectChatUser={(userId) => {
                  setChatActionError(undefined);
                  setActiveChatUserId(userId);
                }}
                isDemoMode={isDemoMode}
                busyActionKey={busyActionKey}
                actionError={chatActionError}
                getPresenceForUser={getPresenceForProfile}
                getInviteEligibility={getInstantInviteEligibilityForUser}
                onInviteInstantChat={(partnerId) =>
                  handleRequestInstantChatInvite(partnerId)
                }
                onSendMessage={handleSendDirectMessage}
                onViewProfile={(userId) => {
                  setSelectedOtherUserId(userId);
                  setReturnScreen('screen09');
                  setCurrentScreen('screen05');
                }}
                onTogglePin={handleTogglePinConversation}
                onDeleteConversation={handleDeleteConversation}
                onBlockUser={(userId) =>
                  handleBlockUser(userId, { stayInMessages: true })
                }
                onUnblockUser={handleUnblockUser}
                onOpenBlockedSettings={() => navigateToScreen('screen13')}
                onGoToDiscover={() => navigateToScreen('screen04')}
                onGoToFriendRequests={() => navigateToScreen('screen14')}
                spaceCount={0}
              />
            </div>
          );
        }
        return (
          <SharedConnectionsScreen
            subTab={messagesSubTab}
            onSelectSubTab={(tab) => {
              setMessagesSubTab(tab);
              if (tab === 'chat') navigateToScreen('screen09');
            }}
            spaces={spaces}
            chatCount={visibleConversations.length}
            onOpenSpace={(spaceId) => {
              setActiveSpaceId(spaceId);
              setCurrentScreen('screen11');
            }}
            onCreateSpace={(name, originEvent, description) => {
              const newSpace: SharedSpace = {
                id: `space-${Date.now()}`,
                name,
                originEvent,
                description,
                inviteCode: `HUST${Math.floor(10 + Math.random() * 90)}`,
                coverAvatar: myProfile.avatar,
                memberCount: 1,
                members: [
                  {
                    id: 'me',
                    name: `${myProfile.name} (Bạn)`,
                    avatar: myProfile.avatar,
                    role: 'Người tạo nhóm',
                  },
                ],
                moments: [],
              };
              setSpaces((prev) => [newSpace, ...prev]);
            }}
            onJoinSpaceByCode={(code) => {
              const existing = spaces.find(
                (s) => s.inviteCode.toUpperCase() === code.toUpperCase()
              );
              if (existing) {
                setActiveSpaceId(existing.id);
                setCurrentScreen('screen11');
                return true;
              }
              if (code.toUpperCase() === 'CLB2026') {
                const joined: SharedSpace = {
                  id: 'space-clb2026',
                  name: 'Nhóm CLB Âm nhạc Acoustic HUST',
                  originEvent: 'Đêm nhạc Sinh viên Bách khoa 2026',
                  description:
                    'Chia sẻ bài hát đang nghe và khoảnh khắc thư giãn sau buổi diễn.',
                  inviteCode: 'CLB2026',
                  coverAvatar: ASSETS.quangHuy,
                  memberCount: 15,
                  members: [
                    {
                      id: 'me',
                      name: `${myProfile.name} (Bạn)`,
                      avatar: myProfile.avatar,
                      role: 'Thành viên mới',
                    },
                    {
                      id: 'quang-huy',
                      name: 'Quang Huy',
                      avatar: ASSETS.quangHuy,
                      role: 'Thành viên · SoICT',
                    },
                  ],
                  moments: [
                    {
                      id: 'mom-clb-1',
                      authorId: 'quang-huy',
                      authorName: 'Quang Huy',
                      authorAvatar: ASSETS.quangHuy,
                      statusTitle: 'Đang nghe nhạc',
                      note: 'Nghe lại bản cover tối qua ở hội trường C2 vẫn thấy chill.',
                      timeAgo: '1 giờ trước',
                      reactions: [
                        { label: 'Hay quá!', count: 2, reactedByMe: false },
                        { label: 'Đồng cảm', count: 1, reactedByMe: false },
                        { label: 'Cố lên!', count: 0, reactedByMe: false },
                        {
                          label: 'Mình cũng vậy',
                          count: 2,
                          reactedByMe: false,
                        },
                      ],
                    },
                  ],
                };
                setSpaces((prev) => [joined, ...prev]);
                setActiveSpaceId(joined.id);
                setCurrentScreen('screen11');
                return true;
              }
              return false;
            }}
          />
        );

      case 'screen11':
      case 'screen12':
        if (!FEATURE_FLAGS.SHARED_SPACES_ENABLED) {
          return (
            <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10 text-center space-y-3">
              <p className="text-sm font-semibold text-[#20243A]">
                Tính năng Không gian chung đang tạm ẩn trong phiên bản này.
              </p>
              <button
                type="button"
                onClick={() => navigateToScreen('screen09')}
                className="min-h-[44px] px-5 rounded-2xl bg-[#6C63FF] text-white text-sm font-semibold hover:bg-[#5B52EE]"
              >
                Quay về Tin nhắn
              </button>
            </div>
          );
        }
        if (!activeSpace) {
          return null;
        }
        return (
          <QuietConnectionSpaceScreen
            space={activeSpace}
            isOneTapSheetOpen={isOneTapSheetOpen}
            onOpenOneTapSheet={() => setIsOneTapSheetOpen(true)}
            onCloseOneTapSheet={() => setIsOneTapSheetOpen(false)}
            onPostMoment={(statusTitle: QuickUpdateTemplate, note?: string) => {
              setSpaces((prev) =>
                prev.map((s) =>
                  s.id === activeSpace.id
                    ? {
                        ...s,
                        moments: [
                          {
                            id: `mom-${Date.now()}`,
                            authorId: 'me',
                            authorName: myProfile.name,
                            authorAvatar: myProfile.avatar,
                            statusTitle,
                            note,
                            timeAgo: 'Vừa xong',
                            reactions: [
                              {
                                label: 'Hay quá!',
                                count: 0,
                                reactedByMe: false,
                              },
                              {
                                label: 'Đồng cảm',
                                count: 0,
                                reactedByMe: false,
                              },
                              {
                                label: 'Cố lên!',
                                count: 0,
                                reactedByMe: false,
                              },
                              {
                                label: 'Mình cũng vậy',
                                count: 0,
                                reactedByMe: false,
                              },
                            ],
                          },
                          ...s.moments,
                        ],
                      }
                    : s
                )
              );
            }}
            onToggleReaction={(momentId: string, label: ReactionLabel) => {
              setSpaces((prev) =>
                prev.map((s) =>
                  s.id === activeSpace.id
                    ? {
                        ...s,
                        moments: s.moments.map((m) =>
                          m.id === momentId
                            ? {
                                ...m,
                                reactions: toggleLightReaction(
                                  m.reactions,
                                  label
                                ),
                              }
                            : m
                        ),
                      }
                    : s
                )
              );
            }}
            onBack={() => {
              setIsOneTapSheetOpen(false);
              setMessagesSubTab('spaces');
              navigateToScreen('screen10');
            }}
            onLeaveSpace={() => {
              setSpaces((prev) => prev.filter((s) => s.id !== activeSpace.id));
              setMessagesSubTab('spaces');
              navigateToScreen('screen10');
            }}
          />
        );
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F9FC] text-[#20243A] flex flex-col">
      {/* Desktop & Tablet Web Top Bar */}
      <header className="hidden md:flex sticky top-0 z-40 h-14 px-3 lg:px-8 bg-white/95 backdrop-blur-md border-b border-[#E8EAF1] items-center justify-between gap-2 lg:gap-5">
        <a
          href="/home"
          onClick={(e) => {
            e.preventDefault();
            navigateToScreen('screen04');
          }}
          className="font-display text-base lg:text-lg font-extrabold tracking-tight text-[#20243A] whitespace-nowrap shrink-0"
        >
          UNION
        </a>

        <nav
          aria-label="Điều hướng chính"
          className="flex items-center gap-2.5 lg:gap-5 text-xs lg:text-sm font-medium"
        >
          <button
            type="button"
            data-testid="desktop-nav-feed"
            onClick={() => navigateToScreen('screen03')}
            className={`min-h-[44px] px-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              currentScreen === 'screen03'
                ? 'border-[#6C63FF] text-[#6C63FF] font-semibold'
                : 'border-transparent text-[#747B91] hover:text-[#20243A]'
            }`}
          >
            Bảng tin
          </button>

          <button
            type="button"
            data-testid="desktop-nav-discover"
            onClick={() => navigateToScreen('screen04')}
            className={`min-h-[44px] px-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              isDiscoverSectionActive
                ? 'border-[#6C63FF] text-[#6C63FF] font-semibold'
                : 'border-transparent text-[#747B91] hover:text-[#20243A]'
            }`}
          >
            Khám phá
          </button>

          <button
            type="button"
            data-testid="desktop-friend-requests-btn"
            onClick={() => navigateToScreen('screen14')}
            aria-label={
              pendingReceivedCount > 0
                ? `Lời mời kết bạn (${pendingReceivedCount} đang chờ)`
                : 'Lời mời kết bạn'
            }
            className={`min-h-[44px] px-1 border-b-2 transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
              currentScreen === 'screen14'
                ? 'border-[#6C63FF] text-[#6C63FF] font-semibold'
                : 'border-transparent text-[#747B91] hover:text-[#20243A]'
            }`}
          >
            <UserPlus className="w-3.5 h-3.5 shrink-0" />
            <span>Lời mời</span>
            {pendingReceivedCount > 0 && (
              <span
                data-testid="desktop-requests-badge"
                className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#FF6B81] text-white text-[10px] font-bold flex items-center justify-center tabular-nums"
              >
                {pendingReceivedCount}
              </span>
            )}
          </button>

          <button
            type="button"
            data-testid="desktop-nav-messages"
            onClick={() => {
              setMessagesSubTab('chat');
              navigateToScreen('screen09');
            }}
            className={`min-h-[44px] px-1 border-b-2 transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
              currentScreen === 'screen09'
                ? 'border-[#6C63FF] text-[#6C63FF] font-semibold'
                : 'border-transparent text-[#747B91] hover:text-[#20243A]'
            }`}
          >
            <span>Tin nhắn</span>
            {visibleConversations.length > 0 && (
              <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#6C63FF]/12 text-[#6C63FF] text-[10px] font-bold flex items-center justify-center tabular-nums">
                {visibleConversations.length}
              </span>
            )}
          </button>

          {FEATURE_FLAGS.SHARED_SPACES_ENABLED && (
            <button
              type="button"
              onClick={() => {
                setMessagesSubTab('spaces');
                navigateToScreen('screen10');
              }}
              className={`min-h-[44px] px-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                currentScreen === 'screen10' ||
                currentScreen === 'screen11' ||
                currentScreen === 'screen12'
                  ? 'border-[#6C63FF] text-[#6C63FF] font-semibold'
                  : 'border-transparent text-[#747B91] hover:text-[#20243A]'
              }`}
            >
              Không gian chung
            </button>
          )}

          <button
            type="button"
            data-testid="desktop-nav-profile"
            onClick={() => navigateToScreen('screen02')}
            className={`min-h-[44px] px-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              currentScreen === 'screen02' || currentScreen === 'screen13'
                ? 'border-[#6C63FF] text-[#6C63FF] font-semibold'
                : 'border-transparent text-[#747B91] hover:text-[#20243A]'
            }`}
          >
            Cá nhân
          </button>

          <button
            type="button"
            data-testid="desktop-random-challenge-btn"
            onClick={() => handleStartRandomChallenge(false)}
            className={`min-h-[36px] px-2.5 lg:px-3 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
              isRandomChallengeActive
                ? 'bg-[#6C63FF] border-[#6C63FF] text-white'
                : 'bg-[#6C63FF]/10 border-[#6C63FF]/25 text-[#6C63FF] hover:bg-[#6C63FF]/16'
            }`}
          >
            <Shuffle className="w-3.5 h-3.5 shrink-0" />
            <span className="lg:hidden">3 phút</span>
            <span className="hidden lg:inline">Trò chuyện 3 phút</span>
          </button>
        </nav>

        <div className="flex items-center gap-1.5 lg:gap-2 shrink-0">
          <span className="hidden xl:inline text-xs font-medium text-[#747B91] whitespace-nowrap mr-1">
            {isDemoMode
              ? `${activeViewerProfile.name} · Demo`
              : `${myProfile.name} · ${myProfile.year}`}
          </span>

          {/* Unified Notification Center Bell */}
          <button
            type="button"
            data-testid="desktop-notifications-btn"
            onClick={() => setIsNotificationCenterOpen((prev) => !prev)}
            aria-label={
              unreadAppNotificationCount > 0
                ? `Thông báo (${unreadAppNotificationCount} chưa đọc)`
                : 'Thông báo'
            }
            aria-expanded={isNotificationCenterOpen}
            className={`relative min-h-[38px] lg:min-h-[40px] px-2.5 lg:px-3 rounded-xl border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
              isNotificationCenterOpen
                ? 'bg-[#6C63FF]/10 border-[#6C63FF]/40 text-[#6C63FF]'
                : 'bg-[#F8F9FC] border-[#E8EAF1] text-[#20243A] hover:border-[#6C63FF]'
            }`}
          >
            <Bell className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden lg:inline">Thông báo</span>
            {unreadAppNotificationCount > 0 && (
              <span
                data-testid="desktop-notifications-badge"
                className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#FF6B81] text-white text-[10px] font-bold flex items-center justify-center tabular-nums"
              >
                {unreadAppNotificationCount > 99
                  ? '99+'
                  : unreadAppNotificationCount}
              </span>
            )}
          </button>

          <button
            type="button"
            data-testid="desktop-settings-btn"
            onClick={() => navigateToScreen('screen13')}
            aria-label="Cài đặt tài khoản"
            className={`min-h-[38px] lg:min-h-[40px] px-2.5 lg:px-3 rounded-xl border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
              currentScreen === 'screen13'
                ? 'bg-[#6C63FF]/10 border-[#6C63FF]/40 text-[#6C63FF]'
                : 'bg-[#F8F9FC] border-[#E8EAF1] text-[#20243A] hover:border-[#6C63FF]'
            }`}
          >
            <Settings className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Cài đặt</span>
          </button>

          <button
            type="button"
            data-testid="desktop-logout-btn"
            aria-label="Đăng xuất"
            onClick={() => void handleLogout()}
            disabled={isLoggingOut}
            className="min-h-[38px] lg:min-h-[40px] px-2.5 lg:px-3 rounded-xl bg-[#F8F9FC] border border-[#E8EAF1] text-xs font-semibold text-[#20243A] hover:border-[#FF6B81] hover:text-[#B4233C] flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            {isLoggingOut ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <LogOut className="w-3.5 h-3.5" />
            )}
            <span className="hidden lg:inline">Đăng xuất</span>
          </button>
        </div>
      </header>

      {/* Mobile Sticky Top Utility Bar */}
      <header className="md:hidden sticky top-0 z-40 h-14 px-4 bg-white/95 backdrop-blur-md border-b border-[#E8EAF1] flex items-center justify-between gap-2">
        <a
          href="/home"
          onClick={(e) => {
            e.preventDefault();
            navigateToScreen('screen04');
          }}
          className="font-display text-base font-extrabold tracking-tight text-[#20243A] whitespace-nowrap shrink-0 flex items-center gap-1.5"
        >
          <span>UNION</span>
          {isDemoMode && (
            <span className="px-1.5 py-0.5 rounded-md bg-[#6C63FF]/12 text-[10px] font-bold text-[#6C63FF]">
              Demo
            </span>
          )}
        </a>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            data-testid="mobile-random-challenge-btn"
            onClick={() => handleStartRandomChallenge(false)}
            className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-semibold flex items-center gap-1 whitespace-nowrap transition-colors ${
              isRandomChallengeActive
                ? 'bg-[#6C63FF] border-[#6C63FF] text-white'
                : 'bg-[#6C63FF]/10 border-[#6C63FF]/25 text-[#6C63FF]'
            }`}
          >
            <Shuffle className="w-3.5 h-3.5 shrink-0" />
            <span>3 phút</span>
          </button>

          <button
            type="button"
            data-testid="mobile-notifications-btn"
            onClick={() => setIsNotificationCenterOpen((prev) => !prev)}
            aria-label={
              unreadAppNotificationCount > 0
                ? `Thông báo (${unreadAppNotificationCount} chưa đọc)`
                : 'Thông báo'
            }
            aria-expanded={isNotificationCenterOpen}
            className={`relative w-10 h-10 rounded-xl border flex items-center justify-center transition-colors ${
              isNotificationCenterOpen
                ? 'bg-[#6C63FF]/10 border-[#6C63FF]/40 text-[#6C63FF]'
                : 'bg-[#F8F9FC] border-[#E8EAF1] text-[#20243A]'
            }`}
          >
            <Bell className="w-4 h-4" />
            {unreadAppNotificationCount > 0 && (
              <span
                data-testid="mobile-notifications-badge"
                className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#FF6B81] text-white text-[10px] font-bold flex items-center justify-center tabular-nums"
              >
                {unreadAppNotificationCount > 99
                  ? '99+'
                  : unreadAppNotificationCount}
              </span>
            )}
          </button>

          <button
            type="button"
            data-testid="mobile-settings-btn"
            onClick={() => navigateToScreen('screen13')}
            aria-label="Cài đặt tài khoản"
            className={`w-10 h-10 rounded-xl border flex items-center justify-center transition-colors ${
              currentScreen === 'screen13'
                ? 'bg-[#6C63FF]/10 border-[#6C63FF]/40 text-[#6C63FF]'
                : 'bg-[#F8F9FC] border-[#E8EAF1] text-[#20243A]'
            }`}
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Web Content */}
      <main
        className={`flex-1 ${showMobileBottomNav ? 'pb-20 md:pb-6' : ''}`}
      >
        {/* Global Offline Banner (outside Discover which already has its own inline alert) */}
        {isOffline && currentScreen !== 'screen04' && (
          <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-4">
            <div
              role="alert"
              data-testid="global-offline-banner"
              className="rounded-2xl bg-[#FF6B81]/10 border border-[#FF6B81]/30 px-4 py-3 text-xs sm:text-sm text-[#B4233C] flex flex-wrap items-center justify-between gap-2"
            >
              <span className="flex items-center gap-2 font-medium">
                <WifiOff className="w-4 h-4 shrink-0" />
                <span>
                  Bạn đang ngoại tuyến. Một số thao tác mạng cần kết nối để đồng bộ.
                </span>
              </span>
              <button
                type="button"
                onClick={handleRetryConnection}
                className="min-h-[34px] px-3 rounded-xl bg-white border border-[#FF6B81]/30 text-xs font-semibold text-[#B4233C] hover:bg-[#FFF5F7]"
              >
                Thử lại
              </button>
            </div>
          </div>
        )}

        {/* Persistent Return Banner if an Active 3-Minute Room or Pending/Ready Invite exists while browsing another screen */}
        {activeLiveRoom && currentScreen !== 'screen07' && (
          <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-4">
            <div
              data-testid="active-room-return-banner"
              className="rounded-2xl bg-[#6C63FF] text-white px-4 py-3 flex flex-wrap items-center justify-between gap-2 shadow-sm"
            >
              <span className="text-xs sm:text-sm font-semibold flex items-center gap-2">
                <Clock className="w-4 h-4 shrink-0" />
                <span>
                  Phòng Thử thách 3 phút đang diễn ra · Còn{' '}
                  <strong className="font-mono tabular-nums">
                    {formatCountdown(
                      getRemainingSeconds(activeLiveRoom.endsAt, nowMs)
                    )}
                  </strong>
                </span>
              </span>
              <button
                type="button"
                onClick={() => {
                  const partnerId =
                    activeLiveRoom.participantIds.find(
                      (id) => id !== activeViewerId
                    ) || '';
                  if (partnerId) setChallengePartnerId(partnerId);
                  setCurrentScreen('screen07');
                }}
                className="min-h-[36px] px-3.5 rounded-xl bg-white text-[#6C63FF] text-xs font-bold hover:bg-[#F8F9FC]"
              >
                Quay lại phòng
              </button>
            </div>
          </div>
        )}

        {!activeLiveRoom &&
          outgoingPendingInvite &&
          currentScreen !== 'screen06' && (
            <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-4">
              <div
                data-testid="pending-invite-return-banner"
                className="rounded-2xl bg-[#6C63FF]/10 border border-[#6C63FF]/30 text-[#20243A] px-4 py-3 flex flex-wrap items-center justify-between gap-2"
              >
                <span className="text-xs sm:text-sm font-semibold flex items-center gap-2">
                  <Clock className="w-4 h-4 text-[#6C63FF] shrink-0" />
                  <span>
                    {`Đang chờ phản hồi lời mời trò chuyện 3 phút · Còn ${formatCountdown(
                      getRemainingSeconds(
                        outgoingPendingInvite.expiresAt,
                        nowMs
                      )
                    )}`}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const partnerId = outgoingPendingInvite.receiverId;
                    setViewedInviteId(outgoingPendingInvite.id);
                    setChallengeMode('profile');
                    setChallengePartnerId(partnerId);
                    navigateToScreen(
                      'screen06',
                      `/challenge/${encodeURIComponent(partnerId)}`
                    );
                  }}
                  className="min-h-[36px] px-3.5 rounded-xl bg-[#6C63FF] text-white text-xs font-semibold hover:bg-[#5B52EE]"
                >
                  Mở màn hình chờ
                </button>
              </div>
            </div>
          )}

        {!activeLiveRoom &&
          !outgoingPendingInvite &&
          pendingDecisionEndedRoom &&
          currentScreen !== 'screen08' && (
            <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-4">
              <div
                data-testid="pending-decision-return-banner"
                className="rounded-2xl bg-[#6C63FF]/10 border border-[#6C63FF]/30 text-[#20243A] px-4 py-3 flex flex-wrap items-center justify-between gap-2"
              >
                <span className="text-xs sm:text-sm font-semibold flex items-center gap-2">
                  <Clock className="w-4 h-4 text-[#6C63FF] shrink-0" />
                  <span>
                    {pendingDecisionEndedRoom.view.outcome === 'waiting_privately'
                      ? `Đang chờ quyết định kết nối với ${pendingDecisionEndedRoom.partnerName} · Còn ${formatCountdown(
                          pendingDecisionEndedRoom.view.remainingDecisionSec
                        )}`
                      : `Thử thách 3 phút với ${pendingDecisionEndedRoom.partnerName} vừa kết thúc · Còn ${formatCountdown(
                          pendingDecisionEndedRoom.view.remainingDecisionSec
                        )} để chọn quyết định kết nối`}
                  </span>
                </span>
                <button
                  type="button"
                  data-testid="return-to-decision-result-btn"
                  onClick={() => {
                    if (pendingDecisionEndedRoom.partnerId) {
                      setChallengePartnerId(pendingDecisionEndedRoom.partnerId);
                    }
                    setCurrentScreen('screen08');
                  }}
                  className="min-h-[36px] px-3.5 rounded-xl bg-[#6C63FF] text-white text-xs font-semibold hover:bg-[#5B52EE]"
                >
                  {pendingDecisionEndedRoom.view.outcome === 'waiting_privately'
                    ? 'Xem trạng thái kết quả'
                    : 'Chọn quyết định'}
                </button>
              </div>
            </div>
          )}

        {renderScreen()}
      </main>

      {/* Incoming 3-Minute Instant Chat Invite Modal (Receiver Side) */}
      {incomingPendingInvite &&
        dismissedModalInviteId !== incomingPendingInvite.id &&
        activeProfilesById[incomingPendingInvite.senderId] && (
          <IncomingInstantInviteModal
            invite={incomingPendingInvite}
            sender={activeProfilesById[incomingPendingInvite.senderId]}
            receiverInterests={activeViewerProfile.interests}
            nowMs={nowMs}
            isDemoMode={isDemoMode}
            onAccept={(inviteId) =>
              handleRespondInstantInvite(inviteId, 'accept')
            }
            onDecline={(inviteId) =>
              handleRespondInstantInvite(inviteId, 'decline')
            }
            onDismiss={() =>
              setDismissedModalInviteId(incomingPendingInvite.id)
            }
            onDemoFastForwardExpire={
              isDemoMode ? handleDemoFastForwardExpire : undefined
            }
            onDemoSwitchToSender={
              isDemoMode &&
              (incomingPendingInvite.senderId === 'demo-a' ||
                incomingPendingInvite.senderId === 'demo-b')
                ? () =>
                    handleSwitchDemoPersona(
                      incomingPendingInvite.senderId as DemoPersonaId
                    )
                : undefined
            }
          />
        )}

      {/* Offline Icebreaker Card Composer Modal */}
      {offlineIcebreakerTarget && (
        <OfflineIcebreakerComposerModal
          me={activeViewerProfile}
          target={offlineIcebreakerTarget}
          targetStatusLabel={
            getPresenceMeta(
              getPresenceDisplayStatus(
                getPresenceForProfile(offlineIcebreakerTarget.id)
              )
            ).label
          }
          onClose={() => setOfflineIcebreakerTarget(null)}
          onSend={handleSendOfflineIcebreakerCard}
        />
      )}

      {/* Safety Report User Modal */}
      {reportTarget && (
        <ReportUserModal
          target={reportTarget.profile}
          context={reportTarget.context}
          onClose={() => setReportTarget(null)}
          onSubmitReport={handleSubmitSafetyReport}
        />
      )}

      {/* Unified Notification Center Popover (Desktop Dropdown / Mobile Bottom Sheet) */}
      <NotificationCenterPopover
        isOpen={isNotificationCenterOpen}
        notifications={viewerAppNotifications}
        unreadCount={unreadAppNotificationCount}
        isDemoMode={isDemoMode}
        activeViewerName={activeViewerProfile.name}
        nowMs={nowMs}
        onClose={() => setIsNotificationCenterOpen(false)}
        onSelectNotification={handleSelectAppNotification}
        onMarkAllRead={handleMarkAllAppNotificationsRead}
      />

      {/* Floating Action Toast Banner */}
      {actionToast && (
        <div
          role="status"
          aria-live="polite"
          data-testid="action-toast"
          className={`fixed ${
            showMobileBottomNav ? 'bottom-20' : 'bottom-4'
          } md:bottom-5 left-4 right-4 md:left-5 md:right-auto md:max-w-[300px] z-40 rounded-2xl border px-3.5 py-3 shadow-lg flex items-start gap-2.5 text-xs ${
            actionToast.tone === 'success'
              ? 'bg-white border-[#23B88A]/40 text-[#146C50]'
              : actionToast.tone === 'error'
                ? 'bg-white border-[#FF6B81]/40 text-[#B4233C]'
                : 'bg-white border-[#6C63FF]/30 text-[#20243A]'
          }`}
        >
          {actionToast.tone === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-[#23B88A] shrink-0 mt-0.5" />
          ) : (
            <Info className="w-4 h-4 text-[#6C63FF] shrink-0 mt-0.5" />
          )}
          <span className="flex-1 font-medium leading-snug">
            {actionToast.text}
          </span>
          <button
            type="button"
            onClick={() => setActionToast(null)}
            aria-label="Đóng thông báo"
            className="text-[#747B91] hover:text-[#20243A] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Mobile Responsive Bottom Navigation */}
      {showMobileBottomNav && (
        <BottomNav
          activeTab={activeNavTab}
          onSelectTab={handleSelectNavTab}
          unreadChatCount={
            isDemoMode
              ? visibleConversations.length
              : Object.values(unreadByPartner).filter((n) => n > 0).length
          }
          pendingRequestCount={pendingReceivedCount}
        />
      )}
    </div>
  );
}
