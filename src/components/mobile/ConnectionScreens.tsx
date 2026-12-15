import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  Check,
  Clock,
  KeyRound,
  LogOut,
  MessageSquareOff,
  MoreVertical,
  Pin,
  PinOff,
  Plus,
  Send,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  User,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import { FEATURE_FLAGS } from '../../config/featureFlags';
import {
  LIGHT_REACTION_LABELS,
  QUICK_UPDATE_OPTIONS,
} from '../../data/mockData';
import {
  ConversationListItem,
  MessagesSubTab,
  QuickUpdateTemplate,
  ReactionLabel,
  SharedSpace,
  StudentProfile,
  UserPresenceRecord,
} from '../../types/union';
import { InstantInviteEligibility } from '../../utils/presenceInviteLogic';
import { PresenceBadge } from './PresenceBadge';
import { SafeImage } from './SafeImage';

interface MessagesAndSpacesHeaderProps {
  subTab: MessagesSubTab;
  onSelectSubTab: (tab: MessagesSubTab) => void;
  spaceCount: number;
  chatCount: number;
}

const MobileSubTabs: React.FC<MessagesAndSpacesHeaderProps> = ({
  subTab,
  onSelectSubTab,
  spaceCount,
  chatCount,
}) => (
  <div
    role="tablist"
    aria-label="Chuyển giữa tin nhắn và không gian chung"
    className="md:hidden grid grid-cols-2 gap-1 p-1 rounded-2xl bg-white border border-[#E8EAF1] mb-4"
  >
    <button
      type="button"
      role="tab"
      aria-selected={subTab === 'chat'}
      onClick={() => onSelectSubTab('chat')}
      className={`min-h-[40px] rounded-xl text-xs font-semibold transition-all tabular-nums ${
        subTab === 'chat'
          ? 'bg-[#6C63FF] text-white'
          : 'text-[#747B91] hover:text-[#20243A]'
      }`}
    >
      Tin nhắn ({chatCount})
    </button>
    <button
      type="button"
      role="tab"
      aria-selected={subTab === 'spaces'}
      onClick={() => onSelectSubTab('spaces')}
      className={`min-h-[40px] rounded-xl text-xs font-semibold transition-all tabular-nums ${
        subTab === 'spaces'
          ? 'bg-[#6C63FF] text-white'
          : 'text-[#747B91] hover:text-[#20243A]'
      }`}
    >
      Không gian chung ({spaceCount})
    </button>
  </div>
);

interface FloatingMenuState {
  partnerId: string;
  source: 'row' | 'header';
  top: number;
  left: number;
}

interface MessagesScreenProps {
  subTab: MessagesSubTab;
  onSelectSubTab: (tab: MessagesSubTab) => void;
  conversations: ConversationListItem[];
  activeConversation: ConversationListItem | null;
  activeViewerId: string;
  profilesById: Record<string, StudentProfile>;
  activeChatUserId: string | null;
  onSelectChatUser: (userId: string | null) => void;
  onSendMessage: (userId: string, text: string) => void;
  onViewProfile: (userId: string) => void;
  onTogglePin: (userId: string) => void;
  onDeleteConversation: (userId: string) => void;
  onBlockUser: (userId: string) => void;
  onUnblockUser: (userId: string) => void;
  /** B3.1: hủy kết bạn (chỉ hiện cho tài khoản thật đang là bạn bè). */
  onUnfriendUser?: (userId: string) => void;
  onOpenBlockedSettings: () => void;
  onGoToDiscover?: () => void;
  onGoToFriendRequests?: () => void;
  spaceCount: number;
  isDemoMode?: boolean;
  busyActionKey?: string | null;
  actionError?: string;
  getPresenceForUser?: (userId: string) => UserPresenceRecord;
  getInviteEligibility?: (userId: string) => InstantInviteEligibility;
  onInviteInstantChat?: (userId: string) => void;
}

export const MessagesScreen: React.FC<MessagesScreenProps> = ({
  subTab,
  onSelectSubTab,
  conversations,
  activeConversation,
  activeViewerId,
  profilesById,
  activeChatUserId,
  onSelectChatUser,
  onSendMessage,
  onViewProfile,
  onTogglePin,
  onDeleteConversation,
  onBlockUser,
  onUnblockUser,
  onUnfriendUser,
  onOpenBlockedSettings,
  onGoToDiscover,
  onGoToFriendRequests,
  spaceCount,
  isDemoMode = false,
  busyActionKey = null,
  actionError,
  getPresenceForUser,
  getInviteEligibility,
  onInviteInstantChat,
}) => {
  const [draft, setDraft] = useState('');
  const [openMenu, setOpenMenu] = useState<FloatingMenuState | null>(null);
  const [confirmDeleteUserId, setConfirmDeleteUserId] = useState<string | null>(
    null
  );
  const [confirmBlockUserId, setConfirmBlockUserId] = useState<string | null>(
    null
  );
  const [confirmUnblockUserId, setConfirmUnblockUserId] = useState<
    string | null
  >(null);
  const [confirmUnfriendUserId, setConfirmUnfriendUserId] = useState<
    string | null
  >(null);

  const menuRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const effectiveConversation =
    activeConversation || conversations[0] || null;
  const effectiveActiveUserId = effectiveConversation?.partnerId || null;
  const activePartner = effectiveActiveUserId
    ? profilesById[effectiveActiveUserId]
    : null;

  const showMobileThreadOnly = Boolean(activeChatUserId && activeConversation);
  const pinnedCount = conversations.filter((c) => c.pinned).length;

  // Auto-scroll smoothly when switching thread or receiving/sending messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'end',
    });
  }, [effectiveActiveUserId, effectiveConversation?.messages.length]);

  // Close 3-dot menu on outside click, Escape, or viewport resize
  useEffect(() => {
    if (!openMenu) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (
        menuRef.current &&
        !menuRef.current.contains(event.target as Node)
      ) {
        setOpenMenu(null);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenMenu(null);
      }
    };
    const handleViewportChange = () => setOpenMenu(null);

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleViewportChange);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleViewportChange);
    };
  }, [openMenu]);

  const handleOpenMenu = (
    event: React.MouseEvent<HTMLButtonElement>,
    partnerId: string,
    source: 'row' | 'header'
  ) => {
    event.stopPropagation();
    if (
      openMenu &&
      openMenu.partnerId === partnerId &&
      openMenu.source === source
    ) {
      setOpenMenu(null);
      return;
    }

    const rect = event.currentTarget.getBoundingClientRect();
    const menuWidth = 236;
    const menuHeight = 208;
    const padding = 8;

    let left = rect.right - menuWidth;
    if (left < padding) left = padding;
    if (left + menuWidth > window.innerWidth - padding) {
      left = Math.max(padding, window.innerWidth - menuWidth - padding);
    }

    let top = rect.bottom + 6;
    if (top + menuHeight > window.innerHeight - padding) {
      top = Math.max(padding, rect.top - menuHeight - 6);
    }

    setOpenMenu({ partnerId, source, top, left });
  };

  const menuConversation = openMenu
    ? conversations.find((c) => c.partnerId === openMenu.partnerId) ||
      (effectiveConversation?.partnerId === openMenu.partnerId
        ? effectiveConversation
        : null)
    : null;
  const menuPartner = openMenu ? profilesById[openMenu.partnerId] : null;

  const confirmDeletePartner = confirmDeleteUserId
    ? profilesById[confirmDeleteUserId]
    : null;
  const confirmBlockPartner = confirmBlockUserId
    ? profilesById[confirmBlockUserId]
    : null;
  const confirmUnblockPartner = confirmUnblockUserId
    ? profilesById[confirmUnblockUserId]
    : null;
  const confirmUnfriendPartner = confirmUnfriendUserId
    ? profilesById[confirmUnfriendUserId]
    : null;

  const isComposerLocked = Boolean(
    !effectiveConversation ||
      effectiveConversation.blockRelation !== 'none' ||
      !effectiveConversation.isFriend
  );

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-4">
      {FEATURE_FLAGS.SHARED_SPACES_ENABLED && (
        <MobileSubTabs
          subTab={subTab}
          onSelectSubTab={onSelectSubTab}
          spaceCount={spaceCount}
          chatCount={conversations.length}
        />
      )}

      <div className="mb-3">
        <h1 className="font-display text-xl sm:text-2xl font-bold text-[#20243A]">
          Tin nhắn kết nối hai chiều
        </h1>
        <p className="text-xs sm:text-sm text-[#747B91] mt-0.5">
          Chỉ những sinh viên HUST đã đồng thuận hai chiều mới có thể trò chuyện riêng tại đây. Bạn có thể ghim, xóa một phía hoặc quản lý chặn ngay trong menu tùy chọn.
        </p>
      </div>

      <div
        className={`bg-white rounded-3xl border border-[#E8EAF1] shadow-xs overflow-hidden grid grid-cols-1 md:grid-cols-[320px_1fr] min-h-[460px] ${
          isDemoMode ? 'md:h-[490px]' : 'md:h-[calc(100dvh-12rem)]'
        }`}
      >
        {/* Left: Conversations list */}
        <div
          data-testid="messages-conversation-list"
          className={`border-r border-[#E8EAF1] p-3 flex flex-col min-h-0 ${
            showMobileThreadOnly ? 'hidden md:flex' : 'flex'
          }`}
        >
          <div className="px-2 pt-1 pb-2 flex items-center justify-between gap-2 shrink-0">
            <p className="text-xs font-semibold text-[#747B91]">
              Cuộc trò chuyện ({conversations.length})
            </p>
            {pinnedCount > 0 && (
              <span
                data-testid="messages-pinned-count"
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#6C63FF]/10 text-[11px] font-semibold text-[#6C63FF]"
              >
                <Pin className="w-3 h-3" />
                <span>{pinnedCount} đã ghim</span>
              </span>
            )}
          </div>

          {conversations.length === 0 ? (
            <div
              data-testid="messages-empty-list"
              className="m-auto px-3 py-8 text-center space-y-3"
            >
              <div className="w-12 h-12 mx-auto rounded-2xl bg-[#6C63FF]/10 text-[#6C63FF] flex items-center justify-center">
                <MessageSquareOff className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-bold text-[#20243A]">
                  Chưa có cuộc trò chuyện nào
                </p>
                <p className="text-xs text-[#747B91] leading-relaxed">
                  Hãy kết nối với sinh viên HUST ở trang Khám phá hoặc chấp nhận lời mời kết bạn để bắt đầu trò chuyện.
                </p>
              </div>
              <div className="flex flex-col gap-2 pt-1">
                {onGoToDiscover && (
                  <button
                    type="button"
                    onClick={onGoToDiscover}
                    className="min-h-[40px] px-4 rounded-xl bg-[#6C63FF] text-white text-xs font-semibold hover:bg-[#5B52EE]"
                  >
                    Khám phá bạn bè HUST
                  </button>
                )}
                {onGoToFriendRequests && (
                  <button
                    type="button"
                    onClick={onGoToFriendRequests}
                    className="min-h-[40px] px-4 rounded-xl bg-[#F8F9FC] border border-[#E8EAF1] text-xs font-semibold text-[#20243A] hover:border-[#6C63FF]"
                  >
                    Xem lời mời kết bạn
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div
              className="flex-1 overflow-y-auto space-y-1.5 pr-0.5"
              onScroll={() => {
                if (openMenu?.source === 'row') setOpenMenu(null);
              }}
            >
              {conversations.map((item) => {
                const person = profilesById[item.partnerId];
                if (!person) return null;
                const isSelected = effectiveActiveUserId === item.partnerId;
                const personPresence =
                  item.blockRelation === 'none' && getPresenceForUser
                    ? getPresenceForUser(item.partnerId)
                    : null;

                let previewText = item.lastMessage
                  ? item.lastMessage.senderId === activeViewerId
                    ? `Bạn: ${item.lastMessage.text}`
                    : item.lastMessage.text
                  : `Gợi ý: ${item.icebreaker}`;

                if (item.blockRelation === 'blocked_by_me') {
                  previewText = 'Bạn đã chặn người dùng này';
                } else if (item.blockRelation === 'blocked_by_other') {
                  previewText = 'Hiện không thể liên hệ';
                }

                return (
                  <div
                    key={item.partnerId}
                    data-testid={`conversation-item-${item.partnerId}`}
                    data-pinned={item.pinned ? 'true' : 'false'}
                    className={`group relative rounded-2xl flex items-center gap-1 pr-1.5 transition-colors border ${
                      isSelected
                        ? 'bg-[#6C63FF]/8 border-[#6C63FF]/30'
                        : item.pinned
                          ? 'bg-[#F8F7FF] border-[#6C63FF]/15 hover:bg-[#6C63FF]/6'
                          : 'border-transparent hover:bg-[#F8F9FC]'
                    }`}
                  >
                    <button
                      type="button"
                      data-testid={`conversation-row-${item.partnerId}`}
                      onClick={() => onSelectChatUser(item.partnerId)}
                      className="flex-1 min-w-0 min-h-[72px] p-2.5 flex items-center gap-3 text-left rounded-2xl focus-visible:outline-2 focus-visible:outline-[#6C63FF]"
                    >
                      <SafeImage
                        src={person.avatar}
                        alt={person.name}
                        className={`w-11 h-11 rounded-full object-cover object-top border border-[#E8EAF1] shrink-0 ${
                          item.blockRelation !== 'none' ? 'opacity-65 grayscale-[30%]' : ''
                        }`}
                        fallbackLabel={person.name}
                      />
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-sm font-bold text-[#20243A] truncate flex items-center gap-1.5">
                            <span className="truncate">{person.name}</span>
                            {item.pinned && (
                              <span
                                data-testid={`conversation-pinned-badge-${item.partnerId}`}
                                title="Cuộc trò chuyện đã ghim"
                                aria-label="Đã ghim"
                                className="inline-flex items-center justify-center w-4 h-4 rounded-md bg-[#6C63FF]/15 text-[#6C63FF] shrink-0"
                              >
                                <Pin className="w-2.5 h-2.5" />
                              </span>
                            )}
                          </span>
                          <span className="text-[11px] text-[#747B91] tabular-nums shrink-0">
                            {item.lastMessage
                              ? item.lastMessage.timeLabel
                              : 'Mới'}
                          </span>
                        </div>

                        {personPresence && (
                          <div className="pt-0.5">
                            <PresenceBadge
                              presence={personPresence}
                              compact
                              testId={`chat-list-presence-${item.partnerId}`}
                            />
                          </div>
                        )}

                        {item.blockRelation === 'blocked_by_me' && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#B4233C]">
                            <Ban className="w-3 h-3 shrink-0" />
                            <span>Đã chặn</span>
                          </span>
                        )}

                        <p className="text-xs text-[#747B91] truncate">
                          {previewText}
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      data-testid={`conversation-row-menu-btn-${item.partnerId}`}
                      aria-label={`Tùy chọn cuộc trò chuyện với ${person.name}`}
                      aria-haspopup="menu"
                      aria-expanded={
                        openMenu?.partnerId === item.partnerId &&
                        openMenu?.source === 'row'
                      }
                      onClick={(e) => handleOpenMenu(e, item.partnerId, 'row')}
                      className="min-w-[36px] min-h-[36px] rounded-xl flex items-center justify-center text-[#747B91] hover:text-[#20243A] hover:bg-white border border-transparent hover:border-[#E8EAF1] shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-[#6C63FF]"
                    >
                      <MoreVertical className="w-4 h-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Active Chat Conversation */}
        <div
          className={`flex flex-col min-h-0 ${
            showMobileThreadOnly ? 'flex' : 'hidden md:flex'
          }`}
        >
          {effectiveConversation && activePartner ? (
            <>
              <header className="shrink-0 px-3.5 sm:px-4 py-2.5 bg-white border-b border-[#E8EAF1] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => onSelectChatUser(null)}
                      aria-label="Quay lại danh sách tin nhắn"
                      className="md:hidden min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl text-[#20243A] hover:bg-[#F8F9FC] shrink-0"
                    >
                      <ArrowLeft className="w-5 h-5" />
                    </button>
                    <SafeImage
                      src={activePartner.avatar}
                      alt={activePartner.name}
                      className={`w-10 h-10 rounded-full object-cover object-top border border-[#E8EAF1] shrink-0 ${
                        effectiveConversation.blockRelation !== 'none'
                          ? 'opacity-65 grayscale-[30%]'
                          : ''
                      }`}
                      fallbackLabel={activePartner.name}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <h2 className="text-sm font-bold text-[#20243A] truncate">
                          {activePartner.name}
                        </h2>
                        {effectiveConversation.pinned && (
                          <span
                            data-testid="chat-header-pinned-badge"
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#6C63FF]/10 text-[10px] font-semibold text-[#6C63FF] shrink-0"
                          >
                            <Pin className="w-2.5 h-2.5" />
                            <span>Đã ghim</span>
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#747B91] truncate mt-0.5">
                        {activePartner.year} · {activePartner.faculty}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {onInviteInstantChat &&
                      effectiveConversation.isFriend &&
                      effectiveConversation.blockRelation === 'none' &&
                      (() => {
                        const eligibility = getInviteEligibility
                          ? getInviteEligibility(activePartner.id)
                          : { allowed: true };
                        return (
                          <button
                            type="button"
                            disabled={!eligibility.allowed}
                            data-testid={`chat-header-invite-3min-${activePartner.id}`}
                            onClick={() => onInviteInstantChat(activePartner.id)}
                            title={
                              eligibility.reason || 'Mời trò chuyện 3 phút'
                            }
                            className={`min-h-[38px] px-2.5 sm:px-3 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                              eligibility.allowed
                                ? 'bg-[#6C63FF] text-white hover:bg-[#5B52EE]'
                                : 'bg-[#EEF0F7] text-[#646B82] cursor-not-allowed opacity-80'
                            }`}
                          >
                            <Clock className="w-3.5 h-3.5 shrink-0" />
                            <span className="hidden sm:inline">
                              Mời trò chuyện 3 phút
                            </span>
                            <span className="sm:hidden">3 phút</span>
                          </button>
                        );
                      })()}

                    <button
                      type="button"
                      data-testid="chat-header-menu-btn"
                      aria-label={`Tùy chọn cuộc trò chuyện với ${activePartner.name}`}
                      aria-haspopup="menu"
                      aria-expanded={
                        openMenu?.partnerId === activePartner.id &&
                        openMenu?.source === 'header'
                      }
                      onClick={(e) =>
                        handleOpenMenu(e, activePartner.id, 'header')
                      }
                      className="min-w-[38px] min-h-[38px] rounded-xl border border-[#E8EAF1] bg-[#F8F9FC] text-[#20243A] hover:border-[#6C63FF]/50 hover:text-[#6C63FF] flex items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-[#6C63FF] shrink-0"
                    >
                      <MoreVertical className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {effectiveConversation.blockRelation === 'none' &&
                  getPresenceForUser && (
                    <div className="flex flex-wrap items-center gap-1.5 pl-1">
                      <PresenceBadge
                        presence={getPresenceForUser(activePartner.id)}
                        compact
                        showSimulatedLabel={isDemoMode}
                        testId={`chat-header-presence-${activePartner.id}`}
                      />
                    </div>
                  )}
              </header>

              {/* Chat Messages Area */}
              <div
                data-testid="chat-messages-scroll-area"
                className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3 bg-[#F8F9FC]/60"
              >
                {effectiveConversation.messages.length === 0 ? (
                  <div
                    data-testid="chat-thread-empty-state"
                    className="bg-white rounded-3xl border border-[#E8EAF1] p-6 text-center max-w-md mx-auto my-8 space-y-1.5"
                  >
                    <p className="text-sm font-semibold text-[#20243A]">
                      {typeof effectiveConversation.deletedBeforeAt === 'number'
                        ? 'Lịch sử tin nhắn cũ đã được xóa ở phía bạn'
                        : 'Hai bạn đã sẵn sàng trò chuyện!'}
                    </p>
                    <p className="text-xs text-[#747B91] leading-relaxed">
                      {typeof effectiveConversation.deletedBeforeAt === 'number'
                        ? 'Bạn có thể gửi tin nhắn mới bất cứ lúc nào — cuộc trò chuyện sẽ bắt đầu lại từ tin nhắn mới.'
                        : 'Bạn có thể dùng gợi ý mở lời bên dưới để bắt đầu trò chuyện tự nhiên cùng bạn bè HUST.'}
                    </p>
                  </div>
                ) : (
                  effectiveConversation.messages.map((msg) => {
                    const isMe = msg.senderId === activeViewerId;
                    return (
                      <div
                        key={msg.id}
                        data-testid={isMe ? 'dm-msg-me' : 'dm-msg-partner'}
                        className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
                      >
                        <div
                          className={`max-w-[82%] sm:max-w-[76%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed break-words whitespace-pre-wrap ${
                            isMe
                              ? 'bg-[#6C63FF] text-white rounded-br-sm'
                              : 'bg-white border border-[#E8EAF1] text-[#20243A] rounded-bl-sm shadow-2xs'
                          }`}
                        >
                          {msg.text}
                        </div>
                        <span className="mt-1 text-[11px] text-[#747B91] tabular-nums">
                          {msg.timeLabel}
                        </span>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Footer: Composer or Locked Blocked / Non-Friend State */}
              <div className="shrink-0 bg-white border-t border-[#E8EAF1] p-4 space-y-2.5">
                {actionError && (
                  <div
                    role="alert"
                    data-testid="chat-action-error"
                    className="rounded-xl bg-[#FF6B81]/10 border border-[#FF6B81]/30 px-3.5 py-2.5 text-xs text-[#B4233C] flex items-center gap-2"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{actionError}</span>
                  </div>
                )}

                {effectiveConversation.blockRelation === 'blocked_by_me' ? (
                  <div
                    data-testid="chat-blocked-by-me-banner"
                    className="rounded-2xl bg-[#FFF5F7] border border-[#FF6B81]/35 p-3.5 space-y-2.5"
                  >
                    <div className="flex items-start gap-2.5">
                      <Ban className="w-4 h-4 text-[#B4233C] shrink-0 mt-0.5" />
                      <div className="space-y-0.5">
                        <p className="text-xs font-bold text-[#B4233C]">
                          Bạn đã chặn người dùng này
                        </p>
                        <p className="text-xs text-[#747B91] leading-relaxed">
                          Lịch sử tin nhắn cũ vẫn được giữ ở chế độ chỉ đọc. Hai bên không thể nhắn tin, kết bạn hoặc mời thử thách 3 phút cho tới khi bạn bỏ chặn.
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        data-testid="chat-banner-unblock-btn"
                        onClick={() =>
                          setConfirmUnblockUserId(activePartner.id)
                        }
                        className="min-h-[36px] px-3.5 rounded-xl bg-white border border-[#E8EAF1] text-xs font-semibold text-[#20243A] hover:border-[#6C63FF] hover:text-[#6C63FF]"
                      >
                        Bỏ chặn
                      </button>
                      <button
                        type="button"
                        data-testid="chat-banner-open-settings-btn"
                        onClick={onOpenBlockedSettings}
                        className="min-h-[36px] px-3.5 rounded-xl bg-white border border-[#E8EAF1] text-xs font-semibold text-[#747B91] hover:text-[#20243A] flex items-center gap-1.5"
                      >
                        <Settings className="w-3.5 h-3.5" />
                        <span>Quản lý trong Cài đặt</span>
                      </button>
                    </div>
                  </div>
                ) : effectiveConversation.blockRelation ===
                  'blocked_by_other' ? (
                  <div
                    data-testid="chat-blocked-by-other-banner"
                    className="rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] p-3.5 flex items-start gap-2.5"
                  >
                    <ShieldAlert className="w-4 h-4 text-[#747B91] shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <p className="text-xs font-semibold text-[#20243A]">
                        Hiện không thể liên hệ hoặc gửi tin nhắn cho tài khoản này.
                      </p>
                      <p className="text-xs text-[#747B91] leading-relaxed">
                        Bạn vẫn có thể xem lại các tin nhắn cũ ở chế độ chỉ đọc hoặc xóa cuộc trò chuyện khỏi danh sách của mình.
                      </p>
                    </div>
                  </div>
                ) : !effectiveConversation.isFriend ? (
                  <div
                    data-testid="chat-not-friends-banner"
                    className="rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] p-3.5 flex flex-wrap items-center justify-between gap-2.5"
                  >
                    <p className="text-xs text-[#747B91] leading-relaxed flex-1 min-w-[200px]">
                      Hai bạn hiện chưa kết bạn trên UNION HUST. Lịch sử cũ ở chế độ chỉ đọc — hãy gửi lời mời kết bạn lại để tiếp tục nhắn tin.
                    </p>
                    <button
                      type="button"
                      onClick={() => onViewProfile(activePartner.id)}
                      className="min-h-[36px] px-3.5 rounded-xl bg-[#6C63FF] text-white text-xs font-semibold hover:bg-[#5B52EE] shrink-0"
                    >
                      Xem hồ sơ
                    </button>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => setDraft(effectiveConversation.icebreaker)}
                      className="w-full min-h-[40px] px-3.5 py-2 rounded-2xl bg-[#6C63FF]/8 text-left text-xs text-[#6C63FF] font-medium flex items-center gap-2 hover:bg-[#6C63FF]/12 transition-colors"
                    >
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">
                        Gợi ý mở lời: &ldquo;{effectiveConversation.icebreaker}&rdquo;
                      </span>
                    </button>

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!draft.trim() || isComposerLocked) return;
                        onSendMessage(activePartner.id, draft.trim());
                        setDraft('');
                      }}
                      className="flex items-center gap-2"
                    >
                      <input
                        type="text"
                        data-testid="dm-message-input"
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        placeholder="Nhắn tin cho bạn HUST..."
                        aria-label="Nhập nội dung tin nhắn"
                        maxLength={1000}
                        disabled={isComposerLocked}
                        className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm text-[#20243A] focus:outline-none focus:border-[#6C63FF] disabled:opacity-55 disabled:cursor-not-allowed"
                      />
                      <button
                        type="submit"
                        data-testid="dm-send-btn"
                        aria-label="Gửi tin nhắn"
                        disabled={!draft.trim() || isComposerLocked}
                        className="min-w-[44px] min-h-[44px] px-4 rounded-xl bg-[#6C63FF] text-white flex items-center justify-center hover:bg-[#5B52EE] disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        <Send className="w-4 h-4" />
                      </button>
                    </form>
                  </>
                )}
              </div>
            </>
          ) : (
            <div className="m-auto p-6 text-center max-w-sm space-y-2">
              <p className="text-sm font-semibold text-[#20243A]">
                {conversations.length === 0
                  ? 'Danh sách tin nhắn đang trống'
                  : 'Chọn một cuộc trò chuyện'}
              </p>
              <p className="text-xs text-[#747B91] leading-relaxed">
                {conversations.length === 0
                  ? 'Khi bạn và một sinh viên HUST đồng ý kết bạn hoặc gửi tin nhắn mới, cuộc trò chuyện sẽ xuất hiện tại đây.'
                  : 'Chọn một người bạn ở cột bên trái để bắt đầu nhắn tin hoặc quản lý cuộc trò chuyện.'}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Viewport-clamped Fixed 3-Dot Dropdown Menu (never clips in split-pane or mobile) */}
      {openMenu && menuConversation && menuPartner && (
        <div
          ref={menuRef}
          role="menu"
          data-testid="conversation-action-menu"
          aria-label={`Tùy chọn cuộc trò chuyện với ${menuPartner.name}`}
          style={{ top: `${openMenu.top}px`, left: `${openMenu.left}px` }}
          className="fixed z-50 w-[236px] bg-white rounded-2xl border border-[#E8EAF1] shadow-xl p-1.5 space-y-0.5"
        >
          <button
            type="button"
            role="menuitem"
            data-testid="menu-action-view-profile"
            onClick={() => {
              const targetId = menuPartner.id;
              setOpenMenu(null);
              onViewProfile(targetId);
            }}
            className="w-full min-h-[42px] px-3 rounded-xl text-left text-xs font-semibold text-[#20243A] hover:bg-[#F8F9FC] flex items-center gap-2.5 transition-colors"
          >
            <User className="w-4 h-4 text-[#747B91] shrink-0" />
            <span>Xem hồ sơ</span>
          </button>

          <button
            type="button"
            role="menuitem"
            data-testid="menu-action-toggle-pin"
            onClick={() => {
              const targetId = menuPartner.id;
              setOpenMenu(null);
              onTogglePin(targetId);
            }}
            className="w-full min-h-[42px] px-3 rounded-xl text-left text-xs font-semibold text-[#20243A] hover:bg-[#6C63FF]/8 hover:text-[#6C63FF] flex items-center gap-2.5 transition-colors"
          >
            {menuConversation.pinned ? (
              <>
                <PinOff className="w-4 h-4 text-[#6C63FF] shrink-0" />
                <span>Bỏ ghim cuộc trò chuyện</span>
              </>
            ) : (
              <>
                <Pin className="w-4 h-4 text-[#6C63FF] shrink-0" />
                <span>Ghim cuộc trò chuyện</span>
              </>
            )}
          </button>

          <div className="my-1 border-t border-[#E8EAF1]" />

          <button
            type="button"
            role="menuitem"
            data-testid="menu-action-delete"
            onClick={() => {
              const targetId = menuPartner.id;
              setOpenMenu(null);
              setConfirmDeleteUserId(targetId);
            }}
            className="w-full min-h-[42px] px-3 rounded-xl text-left text-xs font-semibold text-[#B4233C] hover:bg-[#FFF5F7] flex items-center gap-2.5 transition-colors"
          >
            <Trash2 className="w-4 h-4 shrink-0" />
            <span>Xóa cuộc trò chuyện</span>
          </button>

          {onUnfriendUser && menuConversation.isFriend && (
            <button
              type="button"
              role="menuitem"
              data-testid="menu-action-unfriend"
              onClick={() => {
                const targetId = menuPartner.id;
                setOpenMenu(null);
                setConfirmUnfriendUserId(targetId);
              }}
              className="w-full min-h-[42px] px-3 rounded-xl text-left text-xs font-semibold text-[#B4233C] hover:bg-[#FFF5F7] flex items-center gap-2.5 transition-colors"
            >
              <UserMinus className="w-4 h-4 shrink-0" />
              <span>Hủy kết bạn</span>
            </button>
          )}

          {menuConversation.blockRelation === 'blocked_by_me' ? (
            <button
              type="button"
              role="menuitem"
              data-testid="menu-action-unblock"
              onClick={() => {
                const targetId = menuPartner.id;
                setOpenMenu(null);
                setConfirmUnblockUserId(targetId);
              }}
              className="w-full min-h-[42px] px-3 rounded-xl text-left text-xs font-semibold text-[#146C50] hover:bg-[#23B88A]/10 flex items-center gap-2.5 transition-colors"
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Bỏ chặn người dùng</span>
            </button>
          ) : (
            <button
              type="button"
              role="menuitem"
              data-testid="menu-action-block"
              onClick={() => {
                const targetId = menuPartner.id;
                setOpenMenu(null);
                setConfirmBlockUserId(targetId);
              }}
              className="w-full min-h-[42px] px-3 rounded-xl text-left text-xs font-semibold text-[#B4233C] hover:bg-[#FFF5F7] flex items-center gap-2.5 transition-colors"
            >
              <Ban className="w-4 h-4 shrink-0" />
              <span>Chặn người dùng</span>
            </button>
          )}
        </div>
      )}

      {/* Confirmation Modal 1: Delete Conversation (One-sided ONLY) */}
      {confirmDeleteUserId && confirmDeletePartner && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Xác nhận xóa cuộc trò chuyện với ${confirmDeletePartner.name}`}
          data-testid="confirm-delete-conversation-modal"
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
        >
          <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl border border-[#E8EAF1] p-6 shadow-xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-[#FFF5F7] text-[#B4233C] flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h2 className="font-display text-base font-bold text-[#20243A]">
                  Xóa cuộc trò chuyện với {confirmDeletePartner.name}?
                </h2>
                <p className="text-sm text-[#20243A] leading-relaxed">
                  Cuộc trò chuyện sẽ bị xóa khỏi danh sách của bạn. Người kia vẫn giữ được nội dung phía họ.
                </p>
                <p className="text-xs text-[#747B91] leading-relaxed pt-0.5">
                  Hành động này không hủy kết bạn và không xóa lịch sử phòng thử thách 3 phút. Nếu có tin nhắn mới sau này, cuộc trò chuyện sẽ xuất hiện lại chỉ từ tin nhắn mới.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                data-testid="confirm-delete-cancel-btn"
                onClick={() => setConfirmDeleteUserId(null)}
                className="min-h-[46px] rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm font-semibold text-[#20243A] hover:border-[#6C63FF]"
              >
                Hủy
              </button>
              <button
                type="button"
                data-testid="confirm-delete-submit-btn"
                disabled={busyActionKey === `delete-${confirmDeleteUserId}`}
                onClick={() => {
                  const targetId = confirmDeleteUserId;
                  setConfirmDeleteUserId(null);
                  onDeleteConversation(targetId);
                }}
                className="min-h-[46px] rounded-2xl bg-[#D92D4A] text-white text-sm font-semibold hover:bg-[#B4233C] disabled:opacity-55"
              >
                Xóa cuộc trò chuyện
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal 2: Block User */}
      {confirmBlockUserId && confirmBlockPartner && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Xác nhận chặn ${confirmBlockPartner.name}`}
          data-testid="confirm-block-user-modal"
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
        >
          <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl border border-[#E8EAF1] p-6 shadow-xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-[#FFF5F7] text-[#B4233C] flex items-center justify-center shrink-0">
                <Ban className="w-5 h-5" />
              </div>
              <div className="space-y-1.5">
                <h2 className="font-display text-base font-bold text-[#20243A]">
                  Chặn {confirmBlockPartner.name}?
                </h2>
                <p className="text-sm text-[#747B91] leading-relaxed">
                  Khi chặn, hai bên sẽ không thể nhắn tin, gửi lời mời kết bạn hoặc gửi lời mời thử thách trò chuyện 3 phút cho nhau. Mọi lời mời đang chờ hoặc phòng 3 phút đang diễn ra giữa hai người cũng sẽ được hủy/kết thúc ngay.
                </p>
                <p className="text-xs text-[#747B91] leading-relaxed">
                  Lịch sử tin nhắn cũ không tự động bị xóa và sẽ chuyển sang chế độ chỉ đọc. Bạn có thể bỏ chặn bất cứ lúc nào trong <strong>Cài đặt → Người dùng đã chặn</strong>.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                data-testid="confirm-block-cancel-btn"
                onClick={() => setConfirmBlockUserId(null)}
                className="min-h-[46px] rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm font-semibold text-[#20243A] hover:border-[#6C63FF]"
              >
                Hủy
              </button>
              <button
                type="button"
                data-testid="confirm-block-submit-btn"
                disabled={busyActionKey === `block-${confirmBlockUserId}`}
                onClick={() => {
                  const targetId = confirmBlockUserId;
                  setConfirmBlockUserId(null);
                  onBlockUser(targetId);
                }}
                className="min-h-[46px] rounded-2xl bg-[#D92D4A] text-white text-sm font-semibold hover:bg-[#B4233C] disabled:opacity-55"
              >
                Chặn người dùng
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal 4: Unfriend (B3.1) */}
      {onUnfriendUser && confirmUnfriendUserId && confirmUnfriendPartner && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Xác nhận hủy kết bạn với ${confirmUnfriendPartner.name}`}
          data-testid="confirm-unfriend-modal"
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
        >
          <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl border border-[#E8EAF1] p-6 shadow-xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-[#FFF5F7] text-[#B4233C] flex items-center justify-center shrink-0">
                <UserMinus className="w-5 h-5" />
              </div>
              <div className="space-y-1.5">
                <h2 className="font-display text-base font-bold text-[#20243A]">
                  Hủy kết bạn với {confirmUnfriendPartner.name}?
                </h2>
                <p className="text-sm text-[#747B91] leading-relaxed">
                  Hai bạn sẽ không còn nhắn tin được cho nhau. Lịch sử tin nhắn cũ vẫn được giữ ở chế độ chỉ đọc và hai bạn có thể kết bạn lại bất cứ lúc nào.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                data-testid="confirm-unfriend-cancel-btn"
                onClick={() => setConfirmUnfriendUserId(null)}
                className="min-h-[46px] rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm font-semibold text-[#20243A] hover:border-[#6C63FF]"
              >
                Giữ kết bạn
              </button>
              <button
                type="button"
                data-testid="confirm-unfriend-submit-btn"
                disabled={busyActionKey === `unfriend-${confirmUnfriendUserId}`}
                onClick={() => {
                  const targetId = confirmUnfriendUserId;
                  setConfirmUnfriendUserId(null);
                  onUnfriendUser(targetId);
                }}
                className="min-h-[46px] rounded-2xl bg-[#D92D4A] text-white text-sm font-semibold hover:bg-[#B4233C] disabled:opacity-55"
              >
                Hủy kết bạn
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal 3: Unblock User */}
      {confirmUnblockUserId && confirmUnblockPartner && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Xác nhận bỏ chặn ${confirmUnblockPartner.name}`}
          data-testid="confirm-unblock-user-modal"
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
        >
          <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl border border-[#E8EAF1] p-6 shadow-xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-[#23B88A]/12 text-[#146C50] flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div className="space-y-1.5">
                <h2 className="font-display text-base font-bold text-[#20243A]">
                  Bỏ chặn {confirmUnblockPartner.name}?
                </h2>
                <p className="text-sm text-[#747B91] leading-relaxed">
                  Sau khi bỏ chặn, trạng thái giữa hai bạn sẽ trở về <strong>chưa kết bạn</strong> (hệ thống không tự động khôi phục kết bạn, lời mời cũ hay phòng 3 phút trước đó). Hai bạn có thể gửi lời mời kết bạn mới khi sẵn sàng.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                data-testid="confirm-unblock-cancel-btn"
                onClick={() => setConfirmUnblockUserId(null)}
                className="min-h-[46px] rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm font-semibold text-[#20243A]"
              >
                Hủy
              </button>
              <button
                type="button"
                data-testid="confirm-unblock-submit-btn"
                disabled={busyActionKey === `unblock-${confirmUnblockUserId}`}
                onClick={() => {
                  const targetId = confirmUnblockUserId;
                  setConfirmUnblockUserId(null);
                  onUnblockUser(targetId);
                }}
                className="min-h-[46px] rounded-2xl bg-[#6C63FF] text-white text-sm font-semibold hover:bg-[#5B52EE] disabled:opacity-55"
              >
                Xác nhận bỏ chặn
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

interface SharedConnectionsScreenProps {
  subTab: MessagesSubTab;
  onSelectSubTab: (tab: MessagesSubTab) => void;
  spaces: SharedSpace[];
  chatCount: number;
  onOpenSpace: (spaceId: string) => void;
  onCreateSpace: (name: string, originEvent: string, description: string) => void;
  onJoinSpaceByCode: (code: string) => boolean;
}

export const SharedConnectionsScreen: React.FC<SharedConnectionsScreenProps> = ({
  subTab,
  onSelectSubTab,
  spaces,
  chatCount,
  onOpenSpace,
  onCreateSpace,
  onJoinSpaceByCode,
}) => {
  const [modalMode, setModalMode] = useState<'create' | 'join' | null>(null);
  const [spaceName, setSpaceName] = useState('');
  const [originEvent, setOriginEvent] = useState('');
  const [description, setDescription] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [joinFeedback, setJoinFeedback] = useState<string | null>(null);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!spaceName.trim() || !originEvent.trim()) return;
    onCreateSpace(
      spaceName.trim(),
      originEvent.trim(),
      description.trim() || 'Không gian giữ kết nối nhẹ nhàng sau hoạt động chung tại HUST.'
    );
    setSpaceName('');
    setOriginEvent('');
    setDescription('');
    setModalMode(null);
  };

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteCode.trim()) return;
    const found = onJoinSpaceByCode(inviteCode.trim());
    if (!found) {
      setJoinFeedback('Không tìm thấy mã mời này. Bạn thử mã PHOTO24 hoặc CLB2026 nhé.');
      return;
    }
    setInviteCode('');
    setJoinFeedback(null);
    setModalMode(null);
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-5">
      <MobileSubTabs
        subTab={subTab}
        onSelectSubTab={onSelectSubTab}
        spaceCount={spaces.length}
        chatCount={chatCount}
      />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[#20243A]">
            Không gian kết nối chung (Quiet Connection)
          </h1>
          <p className="text-xs sm:text-sm text-[#747B91] mt-0.5">
            Duy trì cảm giác gắn bó sau sự kiện HUST bằng cập nhật nhẹ nhàng, không áp lực nhắn tin liên tục.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setModalMode('create')}
            className="min-h-[44px] px-4 rounded-2xl bg-[#6C63FF] text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 hover:bg-[#5B52EE]"
          >
            <Plus className="w-4 h-4" />
            <span>Tạo không gian</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setJoinFeedback(null);
              setModalMode('join');
            }}
            className="min-h-[44px] px-4 rounded-2xl bg-white border border-[#E8EAF1] text-[#20243A] text-xs sm:text-sm font-semibold flex items-center gap-1.5 hover:border-[#6C63FF]"
          >
            <KeyRound className="w-4 h-4 text-[#6C63FF]" />
            <span>Nhập mã mời</span>
          </button>
        </div>
      </div>

      {/* Spaces Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {spaces.map((space) => {
          const latest = space.moments[0];
          return (
            <button
              key={space.id}
              type="button"
              onClick={() => onOpenSpace(space.id)}
              className="w-full bg-white rounded-3xl border border-[#E8EAF1] p-5 text-left hover:border-[#6C63FF]/50 transition-colors shadow-xs space-y-3"
            >
              <div className="flex items-center gap-3.5">
                <SafeImage
                  src={space.coverAvatar}
                  alt={space.name}
                  className="w-12 h-12 rounded-2xl object-cover border border-[#E8EAF1] shrink-0"
                  fallbackLabel={space.name}
                />
                <div className="min-w-0 flex-1">
                  <h2 className="font-display text-base font-bold text-[#20243A] truncate">
                    {space.name}
                  </h2>
                  <p className="text-xs text-[#747B91] truncate mt-0.5">
                    {space.originEvent} · {space.memberCount} thành viên HUST
                  </p>
                </div>
              </div>

              {latest && (
                <div className="rounded-2xl bg-[#F8F9FC] px-4 py-3">
                  <p className="text-xs text-[#20243A] truncate">
                    <span className="font-semibold">{latest.authorName}:</span>{' '}
                    &ldquo;{latest.statusTitle}&rdquo;
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#747B91]">
                    Cập nhật {latest.timeAgo}
                  </p>
                </div>
              )}
            </button>
          );
        })}
      </div>

      {/* Create / Join Modal */}
      {modalMode && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={
            modalMode === 'create'
              ? 'Tạo không gian kết nối chung'
              : 'Tham gia không gian bằng mã mời'
          }
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end md:items-center md:justify-center md:p-4"
        >
          <div className="w-full md:max-w-lg bg-white rounded-t-3xl md:rounded-3xl p-5 space-y-4 shadow-xl">
            <div className="md:hidden w-10 h-1.5 bg-[#E8EAF1] rounded-full mx-auto" />
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[#20243A]">
                {modalMode === 'create'
                  ? 'Tạo không gian sau sự kiện HUST'
                  : 'Tham gia bằng mã mời'}
              </h2>
              <button
                type="button"
                onClick={() => setModalMode(null)}
                aria-label="Đóng hộp thoại"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-[#747B91]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {modalMode === 'create' ? (
              <form onSubmit={handleCreate} className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-[#747B91] mb-1">
                    Tên không gian
                  </label>
                  <input
                    type="text"
                    value={spaceName}
                    onChange={(e) => setSpaceName(e.target.value)}
                    placeholder="Ví dụ: Nhóm CLB Cầu lông Bách khoa"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E8EAF1] text-sm focus:outline-none focus:border-[#6C63FF]"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#747B91] mb-1">
                    Sự kiện hoặc hoạt động gốc
                  </label>
                  <input
                    type="text"
                    value={originEvent}
                    onChange={(e) => setOriginEvent(e.target.value)}
                    placeholder="Ví dụ: Giao lưu cầu lông liên viện HUST"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E8EAF1] text-sm focus:outline-none focus:border-[#6C63FF]"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#747B91] mb-1">
                    Lời giới thiệu nhẹ nhàng
                  </label>
                  <input
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Chia sẻ khoảnh khắc khi rảnh, không áp lực"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E8EAF1] text-sm focus:outline-none focus:border-[#6C63FF]"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full min-h-[48px] rounded-2xl bg-[#6C63FF] text-white font-semibold text-sm hover:bg-[#5B52EE]"
                >
                  Tạo không gian riêng
                </button>
              </form>
            ) : (
              <form onSubmit={handleJoin} className="space-y-3">
                <p className="text-xs text-[#747B91] leading-relaxed">
                  Chỉ sinh viên HUST từng tham gia sự kiện có mã mời mới có thể tham gia. Thử mã mẫu: <strong className="text-[#20243A]">CLB2026</strong>.
                </p>
                <input
                  type="text"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                  placeholder="Nhập mã mời (ví dụ: CLB2026)"
                  aria-label="Mã mời không gian chung"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E8EAF1] text-sm font-mono uppercase focus:outline-none focus:border-[#6C63FF]"
                  required
                />
                {joinFeedback && (
                  <p className="text-xs text-[#FF6B81] font-medium">{joinFeedback}</p>
                )}
                <button
                  type="submit"
                  className="w-full min-h-[48px] rounded-2xl bg-[#6C63FF] text-white font-semibold text-sm hover:bg-[#5B52EE]"
                >
                  Tham gia không gian
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

interface QuietConnectionSpaceScreenProps {
  space: SharedSpace;
  isOneTapSheetOpen: boolean;
  onOpenOneTapSheet: () => void;
  onCloseOneTapSheet: () => void;
  onPostMoment: (statusTitle: QuickUpdateTemplate, note?: string) => void;
  onToggleReaction: (momentId: string, label: ReactionLabel) => void;
  onBack: () => void;
  onLeaveSpace: () => void;
}

export const QuietConnectionSpaceScreen: React.FC<QuietConnectionSpaceScreenProps> = ({
  space,
  isOneTapSheetOpen,
  onOpenOneTapSheet,
  onCloseOneTapSheet,
  onPostMoment,
  onToggleReaction,
  onBack,
  onLeaveSpace,
}) => {
  const [showMembers, setShowMembers] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<QuickUpdateTemplate>(
    'Hôm nay mình vui'
  );
  const [customNote, setCustomNote] = useState('');

  const handleConfirmMoment = (e: React.FormEvent) => {
    e.preventDefault();
    onPostMoment(selectedTemplate, customNote.trim() || undefined);
    setCustomNote('');
    onCloseOneTapSheet();
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] px-3 rounded-xl text-sm font-semibold text-[#20243A] hover:bg-white border border-transparent hover:border-[#E8EAF1] flex items-center gap-2 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Không gian chung</span>
        </button>

        <button
          type="button"
          onClick={() => setShowMembers(true)}
          className="min-h-[44px] px-3.5 rounded-xl bg-white border border-[#E8EAF1] text-xs font-semibold text-[#6C63FF] hover:border-[#6C63FF] flex items-center gap-2"
        >
          <Users className="w-4 h-4" />
          <span>Thành viên ({space.memberCount})</span>
        </button>
      </div>

      {/* Intro + One-Tap Trigger */}
      <div className="bg-white rounded-3xl border border-[#E8EAF1] p-5 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-xl font-bold text-[#20243A]">
            {space.name}
          </h1>
          <p className="text-xs text-[#747B91]">
            {space.originEvent} · Mã mời <span className="font-mono font-semibold text-[#20243A]">{space.inviteCode}</span>
          </p>
          <p className="text-sm text-[#747B91] leading-relaxed pt-1">
            {space.description}
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenOneTapSheet}
          className="min-h-[48px] px-5 rounded-2xl bg-[#6C63FF] text-white text-sm font-semibold hover:bg-[#5B52EE] flex items-center justify-center gap-2 transition-colors shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Cập nhật khoảnh khắc một chạm</span>
        </button>
      </div>

      {/* Moments Feed */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
        {space.moments.map((moment) => (
          <article
            key={moment.id}
            className="bg-white rounded-3xl border border-[#E8EAF1] p-5 shadow-xs space-y-3"
          >
            <div className="flex items-center gap-3">
              <SafeImage
                src={moment.authorAvatar}
                alt={moment.authorName}
                className="w-10 h-10 rounded-full object-cover border border-[#E8EAF1] shrink-0"
                fallbackLabel={moment.authorName}
              />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-[#20243A] truncate">
                  {moment.authorName}
                </p>
                <p className="text-xs text-[#747B91]">{moment.timeAgo}</p>
              </div>
            </div>

            <div className="rounded-2xl bg-[#F8F9FC] px-4 py-3">
              <p className="text-sm font-semibold text-[#20243A]">
                {moment.statusTitle}
              </p>
              {moment.note && (
                <p className="mt-1 text-xs text-[#747B91] leading-relaxed">
                  {moment.note}
                </p>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {LIGHT_REACTION_LABELS.map((label) => {
                const reaction = moment.reactions.find(
                  (r) => r.label === label
                ) || { label, count: 0, reactedByMe: false };
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => onToggleReaction(moment.id, label)}
                    aria-pressed={reaction.reactedByMe}
                    className={`min-h-[38px] px-3 rounded-full text-xs font-medium border transition-colors flex items-center gap-1.5 ${
                      reaction.reactedByMe
                        ? 'bg-[#6C63FF]/12 text-[#6C63FF] border-[#6C63FF]/40 font-semibold'
                        : 'bg-white text-[#747B91] border-[#E8EAF1] hover:text-[#20243A]'
                    }`}
                  >
                    <span>{label}</span>
                    {reaction.count > 0 && (
                      <span className="tabular-nums text-[11px]">
                        {reaction.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </article>
        ))}
      </div>

      {/* Screen 12 – One-Tap Update Modal / Bottom Sheet */}
      {isOneTapSheetOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Cập nhật khoảnh khắc một chạm"
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end md:items-center md:justify-center md:p-4"
        >
          <form
            onSubmit={handleConfirmMoment}
            className="w-full md:max-w-lg max-h-[88dvh] bg-white rounded-t-3xl md:rounded-3xl flex flex-col overflow-hidden shadow-xl"
          >
            <div className="md:hidden w-10 h-1.5 bg-[#E8EAF1] rounded-full mx-auto mt-3" />
            <div className="px-5 py-3.5 border-b border-[#E8EAF1] flex items-center justify-between">
              <div>
                <h2 className="font-display text-base font-bold text-[#20243A]">
                  Cập nhật nhanh bằng một chạm
                </h2>
                <p className="text-xs text-[#747B91]">
                  Không cần viết dài · Chỉ chia sẻ khi bạn thấy thoải mái
                </p>
              </div>
              <button
                type="button"
                onClick={onCloseOneTapSheet}
                aria-label="Đóng bảng cập nhật khoảnh khắc"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-[#747B91]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-3">
              <div className="grid grid-cols-1 gap-2">
                {QUICK_UPDATE_OPTIONS.map((option) => {
                  const selected = selectedTemplate === option.title;
                  return (
                    <button
                      key={option.title}
                      type="button"
                      onClick={() => setSelectedTemplate(option.title)}
                      aria-pressed={selected}
                      className={`min-h-[54px] px-4 py-2.5 rounded-2xl border text-left flex items-center justify-between gap-3 transition-colors ${
                        selected
                          ? 'bg-[#6C63FF]/8 border-[#6C63FF]'
                          : 'bg-[#F8F9FC] border-[#E8EAF1] hover:border-[#6C63FF]/40'
                      }`}
                    >
                      <div>
                        <p className="text-sm font-semibold text-[#20243A]">
                          {option.title}
                        </p>
                        <p className="text-xs text-[#747B91]">
                          {option.subtitle}
                        </p>
                      </div>
                      {selected && (
                        <Check className="w-5 h-5 text-[#6C63FF] shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="pt-1">
                <label className="block text-xs font-semibold text-[#747B91] mb-1">
                  Ghi chú thêm (không bắt buộc)
                </label>
                <input
                  type="text"
                  value={customNote}
                  onChange={(e) => setCustomNote(e.target.value)}
                  placeholder="Thêm một câu ngắn nếu bạn muốn..."
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E8EAF1] text-sm focus:outline-none focus:border-[#6C63FF]"
                />
              </div>
            </div>

            <div className="p-4 border-t border-[#E8EAF1] bg-white">
              <button
                type="submit"
                className="w-full min-h-[48px] rounded-2xl bg-[#6C63FF] text-white font-semibold text-sm hover:bg-[#5B52EE]"
              >
                Chia sẻ vào không gian chung
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Members & Leave Space Modal */}
      {showMembers && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Thành viên không gian chung"
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end md:items-center md:justify-center md:p-4"
        >
          <div className="w-full md:max-w-md bg-white rounded-t-3xl md:rounded-3xl p-5 space-y-4 shadow-xl">
            <div className="md:hidden w-10 h-1.5 bg-[#E8EAF1] rounded-full mx-auto" />
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[#20243A]">
                Thành viên HUST ({space.memberCount})
              </h2>
              <button
                type="button"
                onClick={() => setShowMembers(false)}
                aria-label="Đóng danh sách thành viên"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-[#747B91]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-[#747B91]">
              Mã mời không gian: <strong className="font-mono text-[#20243A]">{space.inviteCode}</strong>
            </p>

            <ul className="space-y-2.5 max-h-56 overflow-y-auto">
              {space.members.map((m) => (
                <li key={m.id} className="flex items-center gap-3">
                  <SafeImage
                    src={m.avatar}
                    alt={m.name}
                    className="w-10 h-10 rounded-full object-cover border border-[#E8EAF1]"
                    fallbackLabel={m.name}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-[#20243A] truncate">
                      {m.name}
                    </p>
                    <p className="text-xs text-[#747B91]">{m.role}</p>
                  </div>
                </li>
              ))}
            </ul>

            <button
              type="button"
              onClick={() => {
                setShowMembers(false);
                onLeaveSpace();
              }}
              className="w-full min-h-[48px] rounded-2xl border border-[#FF6B81]/40 text-[#FF6B81] text-sm font-semibold flex items-center justify-center gap-2 hover:bg-[#FF6B81]/8"
            >
              <LogOut className="w-4 h-4" />
              <span>Rời không gian chung</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
