import React, { useState } from 'react';
import {
  Bell,
  Check,
  Clock,
  Compass,
  Loader2,
  MessageCircle,
  Sparkles,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  FriendNotificationRecord,
  FriendRequestRecord,
  FriendRequestStatus,
  FriendshipStoreState,
  StudentProfile,
  UserPresenceRecord,
} from '../../types/union';
import {
  formatRequestTimestamp,
  getFriendIdsForUser,
  getReceivedFriendRequests,
  getSentFriendRequests,
} from '../../utils/friendshipLogic';
import { InstantInviteEligibility } from '../../utils/presenceInviteLogic';
import { getSharedInterests } from '../../utils/unionLogic';
import { PresenceBadge } from './PresenceBadge';
import { SafeImage } from './SafeImage';

interface FriendRequestsScreenProps {
  activeViewerId: string;
  activeViewerProfile: StudentProfile;
  profilesById: Record<string, StudentProfile>;
  friendshipState: FriendshipStoreState;
  realtimeNotices?: FriendNotificationRecord[];
  isOffline: boolean;
  isDemoMode?: boolean;
  busyActionKey: string | null;
  demoBarNode?: React.ReactNode;
  presenceSwitchNode?: React.ReactNode;
  getPresenceForUser: (userId: string) => UserPresenceRecord;
  getInviteEligibility: (userId: string) => InstantInviteEligibility;
  onAcceptRequest: (request: FriendRequestRecord) => void;
  onDeclineRequest: (request: FriendRequestRecord) => void;
  onCancelRequest: (request: FriendRequestRecord) => void;
  onViewProfile: (profileId: string) => void;
  onOpenChat: (profileId: string) => void;
  onStartFriendChallenge: (profileId: string) => void;
  onGoToDiscover: () => void;
  onMarkNotificationsRead: () => void;
}

type RequestsTab = 'received' | 'sent';

function sentStatusPresentation(status: FriendRequestStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'pending':
      return {
        label: 'Đang chờ chấp nhận',
        className: 'bg-[#6C63FF]/10 text-[#6C63FF] border-[#6C63FF]/25',
      };
    case 'accepted':
      return {
        label: 'Đã chấp nhận',
        className: 'bg-[#23B88A]/12 text-[#146C50] border-[#23B88A]/30',
      };
    case 'declined':
      return {
        label: 'Đã khép lại',
        className: 'bg-[#F8F9FC] text-[#747B91] border-[#E8EAF1]',
      };
    case 'cancelled':
      return {
        label: 'Đã hủy lời mời',
        className: 'bg-[#F8F9FC] text-[#747B91] border-[#E8EAF1]',
      };
  }
}

export const FriendRequestsScreen: React.FC<FriendRequestsScreenProps> = ({
  activeViewerId,
  activeViewerProfile,
  profilesById,
  friendshipState,
  realtimeNotices = [],
  isOffline,
  isDemoMode = false,
  busyActionKey,
  demoBarNode,
  presenceSwitchNode,
  getPresenceForUser,
  getInviteEligibility,
  onAcceptRequest,
  onDeclineRequest,
  onCancelRequest,
  onViewProfile,
  onOpenChat,
  onStartFriendChallenge,
  onGoToDiscover,
  onMarkNotificationsRead,
}) => {
  const [activeTab, setActiveTab] = useState<RequestsTab>('received');
  const [confirmDecline, setConfirmDecline] =
    useState<FriendRequestRecord | null>(null);
  const [confirmCancel, setConfirmCancel] =
    useState<FriendRequestRecord | null>(null);

  const receivedRequests = getReceivedFriendRequests(
    activeViewerId,
    friendshipState
  );
  const sentRequests = getSentFriendRequests(activeViewerId, friendshipState);
  const friendIds = getFriendIdsForUser(activeViewerId, friendshipState);
  const connectedFriends = friendIds
    .map((id) => profilesById[id])
    .filter((p): p is StudentProfile => Boolean(p));

  const viewerNotifications: FriendNotificationRecord[] = [
    ...realtimeNotices.filter((n) => n.recipientId === activeViewerId),
    ...friendshipState.notifications.filter(
      (n) => n.recipientId === activeViewerId
    ),
  ].sort((a, b) => b.createdAt - a.createdAt);
  const unreadNotificationCount = viewerNotifications.filter(
    (n) => !n.read
  ).length;

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[#20243A]">
            Lời mời kết bạn
          </h1>
          <p className="text-xs sm:text-sm text-[#747B91] mt-0.5">
            Quản lý lời mời đã nhận, đã gửi và danh sách bạn bè HUST đã kết nối · Lời mời thông thường không tự hết hạn sau 3 phút
          </p>
        </div>

        <button
          type="button"
          onClick={onGoToDiscover}
          className="min-h-[42px] px-4 rounded-2xl bg-white border border-[#E8EAF1] text-xs sm:text-sm font-semibold text-[#6C63FF] hover:border-[#6C63FF] flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <Compass className="w-4 h-4" />
          <span>Khám phá thêm</span>
        </button>
      </div>

      {/* Inline Demo Mode Bar */}
      {demoBarNode}

      {/* Ready-for-Chat 3-Minute Presence Switch */}
      {presenceSwitchNode}

      {/* Recent Relationship Notifications for Active Viewer */}
      {viewerNotifications.length > 0 && (
        <section
          aria-label="Thông báo kết bạn gần đây"
          data-testid="friend-notifications-box"
          className="bg-white rounded-3xl border border-[#E8EAF1] p-4 shadow-xs space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold text-[#20243A] flex items-center gap-1.5">
              <Bell className="w-4 h-4 text-[#6C63FF]" />
              <span>
                Thông báo kết bạn ({viewerNotifications.length})
              </span>
            </h2>
            {unreadNotificationCount > 0 && (
              <button
                type="button"
                onClick={onMarkNotificationsRead}
                className="text-xs font-semibold text-[#6C63FF] hover:underline"
              >
                Đánh dấu đã đọc
              </button>
            )}
          </div>
          <div className="space-y-2">
            {viewerNotifications.slice(0, 4).map((item) => (
              <div
                key={item.id}
                className={`rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed border flex items-start justify-between gap-3 ${
                  item.tone === 'success'
                    ? 'bg-[#23B88A]/8 border-[#23B88A]/25 text-[#146C50]'
                    : 'bg-[#F8F9FC] border-[#E8EAF1] text-[#20243A]'
                }`}
              >
                <span>{item.text}</span>
                <span className="text-[11px] text-[#747B91] whitespace-nowrap shrink-0">
                  {formatRequestTimestamp(item.createdAt)}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Two Main Tabs: Received vs Sent */}
      <div
        role="tablist"
        aria-label="Danh mục lời mời kết bạn"
        className="bg-white rounded-2xl border border-[#E8EAF1] p-1.5 grid grid-cols-2 gap-1.5 shadow-xs"
      >
        <button
          type="button"
          role="tab"
          data-testid="tab-received-requests"
          aria-selected={activeTab === 'received'}
          onClick={() => setActiveTab('received')}
          className={`min-h-[44px] px-4 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
            activeTab === 'received'
              ? 'bg-[#6C63FF] text-white shadow-xs'
              : 'text-[#747B91] hover:text-[#20243A] hover:bg-[#F8F9FC]'
          }`}
        >
          <span>Lời mời đã nhận</span>
          <span
            data-testid="received-tab-count"
            className={`min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-bold flex items-center justify-center tabular-nums ${
              activeTab === 'received'
                ? 'bg-white/20 text-white'
                : receivedRequests.length > 0
                  ? 'bg-[#FF6B81] text-white'
                  : 'bg-[#EEF0F7] text-[#747B91]'
            }`}
          >
            {receivedRequests.length}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          data-testid="tab-sent-requests"
          aria-selected={activeTab === 'sent'}
          onClick={() => setActiveTab('sent')}
          className={`min-h-[44px] px-4 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
            activeTab === 'sent'
              ? 'bg-[#6C63FF] text-white shadow-xs'
              : 'text-[#747B91] hover:text-[#20243A] hover:bg-[#F8F9FC]'
          }`}
        >
          <span>Lời mời đã gửi</span>
          <span
            data-testid="sent-tab-count"
            className={`min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-bold flex items-center justify-center tabular-nums ${
              activeTab === 'sent'
                ? 'bg-white/20 text-white'
                : 'bg-[#EEF0F7] text-[#747B91]'
            }`}
          >
            {sentRequests.length}
          </span>
        </button>
      </div>

      {/* Tab Panel 1: Received Friend Requests */}
      {activeTab === 'received' && (
        <section
          aria-label="Danh sách lời mời kết bạn đã nhận"
          className="space-y-3"
        >
          {receivedRequests.length === 0 ? (
            <div className="bg-white rounded-3xl border border-[#E8EAF1] p-8 text-center shadow-xs space-y-3">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-[#6C63FF]/10 text-[#6C63FF] flex items-center justify-center">
                <UserPlus className="w-6 h-6" />
              </div>
              <h2 className="font-display text-base sm:text-lg font-bold text-[#20243A]">
                Chưa có lời mời kết bạn nào đang chờ
              </h2>
              <p className="text-xs sm:text-sm text-[#747B91] max-w-md mx-auto leading-relaxed">
                Khi sinh viên HUST khác gửi lời mời kết bạn cho bạn, lời mời sẽ hiển thị tại đây để bạn chủ động chấp nhận hoặc từ chối.
              </p>
              <div className="pt-1">
                <button
                  type="button"
                  onClick={onGoToDiscover}
                  className="min-h-[46px] px-5 rounded-2xl bg-[#6C63FF] text-white text-sm font-semibold hover:bg-[#5B52EE]"
                >
                  Khám phá bạn bè HUST
                </button>
              </div>
            </div>
          ) : (
            receivedRequests.map((req) => {
              const sender = profilesById[req.senderId];
              if (!sender) return null;
              const shared = getSharedInterests(
                activeViewerProfile.interests,
                sender.interests
              );
              const isAccepting = busyActionKey === `accept:${req.id}`;
              const isDeclining = busyActionKey === `decline:${req.id}`;
              const isBusy = Boolean(busyActionKey);

              return (
                <article
                  key={req.id}
                  data-testid={`received-request-card-${sender.id}`}
                  className="bg-white rounded-3xl border border-[#E8EAF1] p-5 shadow-xs space-y-4"
                >
                  <div className="flex items-start gap-4">
                    <button
                      type="button"
                      onClick={() => onViewProfile(sender.id)}
                      className="shrink-0 rounded-2xl focus-visible:outline-2 focus-visible:outline-[#6C63FF]"
                    >
                      <SafeImage
                        src={sender.avatar}
                        alt={sender.name}
                        className="w-16 h-16 rounded-2xl object-cover object-top border border-[#E8EAF1]"
                        fallbackLabel={sender.name}
                      />
                    </button>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onViewProfile(sender.id)}
                          className="font-display text-base font-bold text-[#20243A] hover:text-[#6C63FF] text-left truncate"
                        >
                          {sender.name}
                        </button>
                        <span className="text-xs text-[#747B91] flex items-center gap-1 shrink-0">
                          <Clock className="w-3.5 h-3.5" />
                          <span>{formatRequestTimestamp(req.createdAt)}</span>
                        </span>
                      </div>

                      <p className="text-xs text-[#747B91] leading-snug">
                        {sender.year} · {sender.faculty}
                      </p>

                      {shared.length > 0 ? (
                        <p className="text-xs font-medium text-[#6C63FF] flex items-center gap-1 pt-0.5">
                          <Sparkles className="w-3.5 h-3.5 shrink-0" />
                          <span>Sở thích chung: {shared.join(', ')}</span>
                        </p>
                      ) : (
                        <p className="text-xs text-[#747B91] pt-0.5">
                          Cùng là sinh viên Đại học Bách khoa Hà Nội
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E8EAF1]">
                    <button
                      type="button"
                      data-testid={`accept-request-${sender.id}`}
                      disabled={isBusy || isOffline}
                      onClick={() => onAcceptRequest(req)}
                      className="flex-1 min-w-[130px] min-h-[44px] px-4 rounded-2xl bg-[#23B88A] text-white text-xs sm:text-sm font-semibold hover:bg-[#1FA37A] disabled:opacity-50 flex items-center justify-center gap-1.5 transition-colors"
                    >
                      {isAccepting ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Check className="w-4 h-4" />
                      )}
                      <span>Chấp nhận</span>
                    </button>

                    <button
                      type="button"
                      data-testid={`decline-request-${sender.id}`}
                      disabled={isBusy || isOffline}
                      onClick={() => setConfirmDecline(req)}
                      className="flex-1 min-w-[110px] min-h-[44px] px-4 rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] text-xs sm:text-sm font-semibold text-[#747B91] hover:text-[#20243A] hover:bg-white disabled:opacity-50 flex items-center justify-center gap-1.5 transition-colors"
                    >
                      {isDeclining ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <X className="w-4 h-4" />
                      )}
                      <span>Từ chối</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onViewProfile(sender.id)}
                      className="min-h-[44px] px-4 rounded-2xl bg-white border border-[#E8EAF1] text-xs sm:text-sm font-semibold text-[#6C63FF] hover:border-[#6C63FF] transition-colors whitespace-nowrap"
                    >
                      Xem hồ sơ
                    </button>
                  </div>
                </article>
              );
            })
          )}
        </section>
      )}

      {/* Tab Panel 2: Sent Friend Requests */}
      {activeTab === 'sent' && (
        <section
          aria-label="Danh sách lời mời kết bạn đã gửi"
          className="space-y-3"
        >
          {sentRequests.length === 0 ? (
            <div className="bg-white rounded-3xl border border-[#E8EAF1] p-8 text-center shadow-xs space-y-3">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-[#6C63FF]/10 text-[#6C63FF] flex items-center justify-center">
                <UserPlus className="w-6 h-6" />
              </div>
              <h2 className="font-display text-base sm:text-lg font-bold text-[#20243A]">
                Bạn chưa gửi lời mời kết bạn nào
              </h2>
              <p className="text-xs sm:text-sm text-[#747B91] max-w-md mx-auto leading-relaxed">
                Ghé trang Khám phá để làm quen các bạn sinh viên HUST cùng sở thích và gửi lời mời kết bạn đầu tiên.
              </p>
              <div className="pt-1">
                <button
                  type="button"
                  onClick={onGoToDiscover}
                  className="min-h-[46px] px-5 rounded-2xl bg-[#6C63FF] text-white text-sm font-semibold hover:bg-[#5B52EE]"
                >
                  Khám phá bạn bè HUST
                </button>
              </div>
            </div>
          ) : (
            sentRequests.map((req) => {
              const receiver = profilesById[req.receiverId];
              if (!receiver) return null;
              const statusUI = sentStatusPresentation(req.status);
              const isCancelling = busyActionKey === `cancel:${req.id}`;
              const isBusy = Boolean(busyActionKey);

              return (
                <article
                  key={req.id}
                  data-testid={`sent-request-card-${receiver.id}`}
                  className="bg-white rounded-3xl border border-[#E8EAF1] p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="flex items-start gap-3.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => onViewProfile(receiver.id)}
                      className="shrink-0 rounded-2xl focus-visible:outline-2 focus-visible:outline-[#6C63FF]"
                    >
                      <SafeImage
                        src={receiver.avatar}
                        alt={receiver.name}
                        className="w-14 h-14 rounded-2xl object-cover object-top border border-[#E8EAF1]"
                        fallbackLabel={receiver.name}
                      />
                    </button>

                    <div className="min-w-0 space-y-1">
                      <button
                        type="button"
                        onClick={() => onViewProfile(receiver.id)}
                        className="font-display text-base font-bold text-[#20243A] hover:text-[#6C63FF] text-left truncate block"
                      >
                        {receiver.name}
                      </button>
                      <p className="text-xs text-[#747B91] leading-snug">
                        {receiver.year} · {receiver.faculty}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${statusUI.className}`}
                        >
                          {statusUI.label}
                        </span>
                        <span className="text-[11px] text-[#747B91]">
                          Gửi lúc {formatRequestTimestamp(req.createdAt)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onViewProfile(receiver.id)}
                      className="min-h-[42px] px-3.5 rounded-xl bg-[#F8F9FC] border border-[#E8EAF1] text-xs font-semibold text-[#20243A] hover:border-[#6C63FF] whitespace-nowrap"
                    >
                      Xem hồ sơ
                    </button>
                    {req.status === 'pending' && (
                      <button
                        type="button"
                        data-testid={`cancel-sent-request-${receiver.id}`}
                        disabled={isBusy || isOffline}
                        onClick={() => setConfirmCancel(req)}
                        className="min-h-[42px] px-3.5 rounded-xl bg-white border border-[#FF6B81]/40 text-xs font-semibold text-[#B4233C] hover:bg-[#FF6B81]/8 disabled:opacity-50 flex items-center gap-1.5 whitespace-nowrap"
                      >
                        {isCancelling ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <X className="w-3.5 h-3.5" />
                        )}
                        <span>Hủy lời mời</span>
                      </button>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </section>
      )}

      {/* Connected Friends Section — Direct Access to Chat & 3-Minute Challenge */}
      <section
        aria-label="Bạn bè đã kết nối"
        className="bg-white rounded-3xl border border-[#E8EAF1] p-5 shadow-xs space-y-3.5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
          <h2 className="font-display text-base font-bold text-[#20243A] flex items-center gap-2">
            <Users className="w-4 h-4 text-[#23B88A] shrink-0" />
            <span>Bạn bè đã kết nối ({connectedFriends.length})</span>
          </h2>
          <span className="text-xs text-[#747B91]">
            Đã mở khóa Nhắn tin & Thử thách 3 phút
          </span>
        </div>

        {connectedFriends.length === 0 ? (
          <p className="text-xs sm:text-sm text-[#747B91] bg-[#F8F9FC] rounded-2xl p-4 border border-[#E8EAF1]">
            Bạn chưa kết bạn với sinh viên HUST nào. Hãy gửi hoặc chấp nhận lời mời kết bạn để mở khóa Nhắn tin và Thử thách 3 phút.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {connectedFriends.map((friend) => {
              const friendPresence = getPresenceForUser(friend.id);
              const eligibility = getInviteEligibility(friend.id);
              return (
                <div
                  key={friend.id}
                  data-testid={`connected-friend-card-${friend.id}`}
                  className="rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] p-3.5 space-y-3"
                >
                  <div className="flex items-start gap-3">
                    <SafeImage
                      src={friend.avatar}
                      alt={friend.name}
                      className="w-12 h-12 rounded-xl object-cover object-top border border-[#E8EAF1] shrink-0"
                      fallbackLabel={friend.name}
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-sm font-bold text-[#20243A] truncate">
                        {friend.name}
                      </p>
                      <p className="text-xs text-[#747B91] truncate">
                        {friend.year} · {friend.faculty}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#146C50]">
                          <UserCheck className="w-3 h-3" />
                          <span>Đã kết bạn</span>
                        </span>
                        <PresenceBadge
                          presence={friendPresence}
                          compact
                          showSimulatedLabel={isDemoMode}
                          testId={`friend-presence-${friend.id}`}
                        />
                      </div>
                    </div>
                  </div>

                  {!eligibility.allowed && eligibility.reason && (
                    <p
                      data-testid={`friend-invite-reason-${friend.id}`}
                      className="text-[11px] text-[#747B91] leading-snug bg-white rounded-xl border border-[#E8EAF1] px-2.5 py-2"
                    >
                      {eligibility.reason}
                    </p>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenChat(friend.id)}
                      className="min-h-[40px] px-3 rounded-xl bg-[#23B88A] text-white text-xs font-semibold hover:bg-[#1FA37A] flex items-center justify-center gap-1.5"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>Nhắn tin</span>
                    </button>
                    <button
                      type="button"
                      disabled={!eligibility.allowed}
                      data-testid={`invite-3min-friend-${friend.id}`}
                      onClick={() => onStartFriendChallenge(friend.id)}
                      className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                        eligibility.allowed
                          ? 'bg-[#6C63FF] text-white hover:bg-[#5B52EE]'
                          : 'bg-[#EEF0F7] text-[#646B82] cursor-not-allowed opacity-80'
                      }`}
                    >
                      <Clock className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">Mời trò chuyện 3 phút</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Confirm Decline Request Dialog */}
      {confirmDecline && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Xác nhận từ chối lời mời kết bạn"
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
        >
          <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl border border-[#E8EAF1] p-6 shadow-xl space-y-4">
            <h2 className="font-display text-base font-bold text-[#20243A]">
              Từ chối lời mời của{' '}
              {profilesById[confirmDecline.senderId]?.name || 'người này'}?
            </h2>
            <p className="text-sm text-[#747B91] leading-relaxed">
              Lời mời sẽ được khép lại nhẹ nhàng và hai bạn sẽ không trở thành bạn bè.
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmDecline(null)}
                className="min-h-[46px] rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm font-semibold text-[#20243A]"
              >
                Giữ lại
              </button>
              <button
                type="button"
                data-testid="confirm-decline-request-btn"
                onClick={() => {
                  const req = confirmDecline;
                  setConfirmDecline(null);
                  onDeclineRequest(req);
                }}
                className="min-h-[46px] rounded-2xl bg-[#20243A] text-white text-sm font-semibold hover:bg-[#313756]"
              >
                Xác nhận từ chối
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Cancel Sent Request Dialog */}
      {confirmCancel && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Xác nhận hủy lời mời kết bạn đã gửi"
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
        >
          <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl border border-[#E8EAF1] p-6 shadow-xl space-y-4">
            <h2 className="font-display text-base font-bold text-[#20243A]">
              Hủy lời mời đã gửi tới{' '}
              {profilesById[confirmCancel.receiverId]?.name || 'người này'}?
            </h2>
            <p className="text-sm text-[#747B91] leading-relaxed">
              Lời mời kết bạn sẽ bị thu hồi khỏi danh sách chờ của đối phương. Bạn có thể gửi lại sau nếu muốn.
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmCancel(null)}
                className="min-h-[46px] rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm font-semibold text-[#20243A]"
              >
                Quay lại
              </button>
              <button
                type="button"
                data-testid="confirm-cancel-request-btn"
                onClick={() => {
                  const req = confirmCancel;
                  setConfirmCancel(null);
                  onCancelRequest(req);
                }}
                className="min-h-[46px] rounded-2xl bg-[#FF6B81] text-white text-sm font-semibold hover:bg-[#E85B71]"
              >
                Xác nhận hủy lời mời
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
