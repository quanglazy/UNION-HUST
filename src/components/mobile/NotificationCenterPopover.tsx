import React, { useEffect, useRef } from 'react';
import {
  Bell,
  CheckCheck,
  Clock,
  Heart,
  MessageCircle,
  MessageSquare,
  MessageSquareHeart,
  Sparkles,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { AppNotificationItem, AppNotificationType } from '../../types/union';
import { formatRequestTimestamp } from '../../utils/friendshipLogic';

interface NotificationCenterPopoverProps {
  isOpen: boolean;
  notifications: AppNotificationItem[];
  unreadCount: number;
  isDemoMode?: boolean;
  activeViewerName?: string;
  nowMs?: number;
  onClose: () => void;
  onSelectNotification: (item: AppNotificationItem) => void;
  onMarkAllRead: () => void;
}

function getNotificationIcon(type: AppNotificationType) {
  switch (type) {
    case 'friend_request_received':
      return <UserPlus className="w-4 h-4 text-[#6C63FF]" />;
    case 'friend_request_accepted':
      return <UserCheck className="w-4 h-4 text-[#146C50]" />;
    case 'challenge_invite_received':
    case 'challenge_invite_result':
      return <Clock className="w-4 h-4 text-[#6C63FF]" />;
    case 'icebreaker_received':
    case 'icebreaker_replied':
      return <MessageSquareHeart className="w-4 h-4 text-[#6C63FF]" />;
    case 'challenge_mutual_connected':
      return <Sparkles className="w-4 h-4 text-[#146C50]" />;
    case 'challenge_decision_closed':
      return <Clock className="w-4 h-4 text-[#6C63FF]" />;
    case 'direct_message_received':
      return <MessageSquare className="w-4 h-4 text-[#6C63FF]" />;
    case 'feed_comment':
      return <MessageCircle className="w-4 h-4 text-[#6C63FF]" />;
    case 'feed_interest':
      return <Heart className="w-4 h-4 text-[#6C63FF]" />;
    default:
      return <Bell className="w-4 h-4 text-[#6C63FF]" />;
  }
}

export const NotificationCenterPopover: React.FC<
  NotificationCenterPopoverProps
> = ({
  isOpen,
  notifications,
  unreadCount,
  isDemoMode = false,
  activeViewerName,
  nowMs = Date.now(),
  onClose,
  onSelectNotification,
  onMarkAllRead,
}) => {
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Trung tâm thông báo UNION HUST"
      data-testid="notification-center-dialog"
      className="fixed inset-0 z-50 bg-black/30 md:bg-transparent flex items-end md:items-start md:justify-end md:pt-16 md:pr-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={panelRef}
        className="w-full md:w-[400px] max-h-[82dvh] md:max-h-[540px] bg-white rounded-t-3xl md:rounded-3xl border border-[#E8EAF1] shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="md:hidden w-10 h-1.5 bg-[#E8EAF1] rounded-full mx-auto mt-2.5 shrink-0" />

        {/* Header */}
        <div className="px-4 py-3.5 border-b border-[#E8EAF1] flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-base font-bold text-[#20243A]">
                Thông báo
              </h2>
              {unreadCount > 0 && (
                <span
                  data-testid="notification-center-unread-pill"
                  className="px-2 py-0.5 rounded-full bg-[#6C63FF]/12 text-[11px] font-bold text-[#6C63FF] tabular-nums"
                >
                  {unreadCount} chưa đọc
                </span>
              )}
            </div>
            {isDemoMode && activeViewerName && (
              <p className="text-[11px] text-[#747B91] truncate mt-0.5">
                Hộp thông báo Demo · {activeViewerName}
              </p>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {unreadCount > 0 && (
              <button
                type="button"
                data-testid="notification-mark-all-read-btn"
                onClick={onMarkAllRead}
                className="min-h-[34px] px-2.5 rounded-xl text-xs font-semibold text-[#6C63FF] hover:bg-[#6C63FF]/8 flex items-center gap-1 transition-colors"
              >
                <CheckCheck className="w-3.5 h-3.5 shrink-0" />
                <span>Đọc tất cả</span>
              </button>
            )}
            <button
              type="button"
              data-testid="notification-center-close-btn"
              onClick={onClose}
              aria-label="Đóng trung tâm thông báo"
              className="w-9 h-9 rounded-xl text-[#747B91] hover:text-[#20243A] hover:bg-[#F8F9FC] flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        {notifications.length === 0 ? (
          <div
            data-testid="notification-center-empty"
            className="px-6 py-10 text-center space-y-2"
          >
            <div className="w-11 h-11 mx-auto rounded-2xl bg-[#6C63FF]/10 text-[#6C63FF] flex items-center justify-center">
              <Bell className="w-5 h-5" />
            </div>
            <p className="text-sm font-semibold text-[#20243A]">
              Chưa có thông báo mới
            </p>
            <p className="text-xs text-[#747B91] leading-relaxed">
              {isDemoMode
                ? 'Khi Demo A và Demo B gửi lời mời kết bạn, thử thách 3 phút, thẻ mở lời, nhắn tin hoặc bình luận bài viết, thông báo sẽ hiện tại đây.'
                : 'Các thông báo về lời mời kết bạn, thử thách 3 phút, tin nhắn và bình luận bài viết của bạn sẽ hiển thị tại đây.'}
            </p>
          </div>
        ) : (
          <ul
            data-testid="notification-center-list"
            className="flex-1 overflow-y-auto divide-y divide-[#E8EAF1]"
          >
            {notifications.map((item) => {
              const isUnread = !item.read;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    data-testid={`notification-item-${item.id}`}
                    data-read={item.read ? 'true' : 'false'}
                    onClick={() => onSelectNotification(item)}
                    className={`w-full px-4 py-3.5 text-left flex items-start gap-3 transition-colors hover:bg-[#F8F9FC] ${
                      isUnread ? 'bg-[#6C63FF]/[0.05]' : 'bg-white'
                    }`}
                  >
                    <div
                      className={`w-9 h-9 rounded-2xl flex items-center justify-center shrink-0 mt-0.5 ${
                        item.tone === 'success'
                          ? 'bg-[#23B88A]/12'
                          : 'bg-[#6C63FF]/10'
                      }`}
                    >
                      {getNotificationIcon(item.type)}
                    </div>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-start justify-between gap-2">
                        <p
                          className={`text-xs leading-snug ${
                            isUnread
                              ? 'font-bold text-[#20243A]'
                              : 'font-semibold text-[#474D66]'
                          }`}
                        >
                          {item.title}
                        </p>
                        {isUnread && (
                          <span
                            aria-label="Chưa đọc"
                            className="w-2 h-2 rounded-full bg-[#6C63FF] shrink-0 mt-1"
                          />
                        )}
                      </div>
                      <p className="text-xs text-[#59607A] leading-relaxed break-words">
                        {item.body}
                      </p>
                      <p className="text-[11px] text-[#747B91] pt-0.5">
                        {formatRequestTimestamp(item.createdAt, nowMs)}
                      </p>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
};
