import React from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  Clock,
  FlaskConical,
  Hourglass,
  Sparkles,
  X,
} from 'lucide-react';
import {
  DemoPersonaId,
  InstantChatInvite,
  StudentProfile,
} from '../../types/union';
import {
  getInviteStatusLabel,
  getRemainingSeconds,
} from '../../utils/presenceInviteLogic';
import { formatCountdown, getSharedInterests } from '../../utils/unionLogic';
import { SafeImage } from './SafeImage';

export const InviteStatusBadge: React.FC<{
  status: InstantChatInvite['status'];
}> = ({ status }) => {
  const { label, tone } = getInviteStatusLabel(status);
  const styles: Record<typeof tone, string> = {
    pending: 'bg-[#6C63FF]/10 text-[#6C63FF] border-[#6C63FF]/30',
    accepted: 'bg-[#23B88A]/12 text-[#146C50] border-[#23B88A]/35',
    declined: 'bg-[#F8F9FC] text-[#5C6378] border-[#DDE1EC]',
    cancelled: 'bg-[#F8F9FC] text-[#5C6378] border-[#DDE1EC]',
    expired: 'bg-[#F59E0B]/12 text-[#9A5B13] border-[#F59E0B]/30',
  };

  return (
    <span
      data-testid="instant-invite-status-badge"
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-semibold border whitespace-nowrap ${styles[tone]}`}
    >
      {tone === 'pending' && <Hourglass className="w-3.5 h-3.5 shrink-0" />}
      {tone === 'accepted' && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
      {tone === 'expired' && <Clock className="w-3.5 h-3.5 shrink-0" />}
      {(tone === 'declined' || tone === 'cancelled') && (
        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
      )}
      <span>{label}</span>
    </span>
  );
};

interface IncomingInstantInviteModalProps {
  invite: InstantChatInvite;
  sender: StudentProfile;
  receiverInterests: string[];
  nowMs: number;
  isDemoMode: boolean;
  onAccept: (inviteId: string) => void;
  onDecline: (inviteId: string) => void;
  onDismiss: () => void;
  onDemoFastForwardExpire?: (inviteId: string) => void;
  onDemoSwitchToSender?: () => void;
}

export const IncomingInstantInviteModal: React.FC<
  IncomingInstantInviteModalProps
> = ({
  invite,
  sender,
  receiverInterests,
  nowMs,
  isDemoMode,
  onAccept,
  onDecline,
  onDismiss,
  onDemoFastForwardExpire,
  onDemoSwitchToSender,
}) => {
  const remainingSec = getRemainingSeconds(invite.expiresAt, nowMs);
  const isExpired = invite.status === 'expired' || remainingSec <= 0;
  const shared = getSharedInterests(receiverInterests, sender.interests);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Lời mời tham gia thử thách trò chuyện 3 phút"
      data-testid="incoming-instant-invite-modal"
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
    >
      <div className="w-full sm:max-w-md max-h-[90dvh] overflow-y-auto bg-white rounded-t-3xl sm:rounded-3xl border border-[#E8EAF1] p-5 sm:p-6 shadow-xl space-y-4">
        <div className="sm:hidden w-10 h-1.5 bg-[#E8EAF1] rounded-full mx-auto" />

        <div className="flex items-center justify-between gap-2">
          <InviteStatusBadge status={isExpired ? 'expired' : invite.status} />
          <div className="flex items-center gap-1.5">
            <div
              data-testid="incoming-invite-timer"
              aria-label="Thời gian phản hồi còn lại"
              className={`px-3 py-1 rounded-xl font-mono text-sm font-bold tabular-nums flex items-center gap-1.5 ${
                isExpired
                  ? 'bg-[#F59E0B]/12 text-[#9A5B13]'
                  : 'bg-[#6C63FF]/10 text-[#6C63FF]'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>{formatCountdown(remainingSec)}</span>
            </div>
            <button
              type="button"
              data-testid="dismiss-incoming-invite-modal-btn"
              onClick={onDismiss}
              aria-label="Thu gọn hộp thoại lời mời"
              title="Thu gọn (vẫn có thể mở lại trên thanh thông báo)"
              className="w-8 h-8 rounded-xl border border-[#E8EAF1] text-[#747B91] hover:text-[#20243A] hover:bg-[#F8F9FC] flex items-center justify-center shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Sender Identity */}
        <div className="flex items-center gap-3.5">
          <SafeImage
            src={sender.avatar}
            alt={sender.name}
            className="w-16 h-16 rounded-2xl object-cover object-top border border-[#E8EAF1] shrink-0"
            fallbackLabel={sender.name}
          />
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-base sm:text-lg font-bold text-[#20243A] leading-snug">
              {sender.name} mời bạn tham gia thử thách trò chuyện 3 phút
            </h2>
            <p className="text-xs text-[#747B91] mt-0.5 truncate">
              {sender.year} · {sender.faculty}
            </p>
          </div>
        </div>

        {/* Shared Interests / Courses */}
        <div className="rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] p-3.5 space-y-1.5">
          <p className="text-xs font-semibold text-[#6C63FF] flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>Điểm chung gợi ý mở lời</span>
          </p>
          <p className="text-xs text-[#20243A] leading-relaxed">
            {shared.length > 0
              ? shared.join(' · ')
              : 'Cùng là sinh viên Đại học Bách khoa Hà Nội'}
          </p>
        </div>

        {isExpired ? (
          <div className="rounded-2xl bg-[#F59E0B]/10 border border-[#F59E0B]/30 p-3.5 text-xs text-[#9A5B13] leading-relaxed">
            Lời mời trò chuyện 3 phút này đã hết thời gian phản hồi (03:00) nên không thể chấp nhận nữa.
          </div>
        ) : (
          <p className="text-xs text-[#747B91] leading-relaxed">
            Nếu bạn nhấn <strong>Đồng ý</strong>, hai bạn sẽ vào thẳng phòng trò chuyện 3 phút với đồng hồ <strong>03:00</strong> và thẻ câu hỏi gợi ý ngay lập tức. Bạn có thể từ chối nhẹ nhàng nếu chưa tiện lúc này.
          </p>
        )}

        {isDemoMode && (
          <div className="rounded-2xl bg-[#6C63FF]/6 border border-[#6C63FF]/20 px-3.5 py-2.5 space-y-2">
            <p className="text-[11px] font-semibold text-[#6C63FF] flex items-center gap-1.5">
              <FlaskConical className="w-3.5 h-3.5 shrink-0" />
              <span>Công cụ kiểm thử Demo · Lời mời mô phỏng cục bộ</span>
            </p>
            <div className="flex flex-wrap gap-2">
              {onDemoSwitchToSender && (
                <button
                  type="button"
                  data-testid="demo-switch-back-to-sender-btn"
                  onClick={onDemoSwitchToSender}
                  className="min-h-[36px] px-3 rounded-xl bg-white border border-[#6C63FF]/30 text-xs font-semibold text-[#6C63FF] hover:bg-[#6C63FF]/8 flex items-center gap-1.5"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                  <span>Đổi lại vai người gửi</span>
                </button>
              )}
              {!isExpired && onDemoFastForwardExpire && (
                <button
                  type="button"
                  data-testid="demo-expire-incoming-invite-btn"
                  onClick={() => onDemoFastForwardExpire(invite.id)}
                  className="min-h-[36px] px-3 rounded-xl bg-white border border-[#6C63FF]/30 text-xs font-semibold text-[#20243A] hover:border-[#6C63FF]"
                >
                  Mô phỏng hết 3 phút (Hết hạn)
                </button>
              )}
            </div>
          </div>
        )}

        {isExpired ? (
          <button
            type="button"
            onClick={onDismiss}
            className="w-full min-h-[46px] rounded-2xl bg-[#20243A] text-white text-sm font-semibold hover:bg-[#313756]"
          >
            Đóng thông báo
          </button>
        ) : (
          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              data-testid="decline-instant-invite-btn"
              onClick={() => onDecline(invite.id)}
              className="min-h-[48px] rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm font-semibold text-[#747B91] hover:text-[#20243A] hover:bg-white flex items-center justify-center gap-1.5"
            >
              <X className="w-4 h-4 shrink-0" />
              <span>Từ chối</span>
            </button>
            <button
              type="button"
              data-testid="accept-instant-invite-btn"
              onClick={() => onAccept(invite.id)}
              className="min-h-[48px] rounded-2xl bg-[#6C63FF] text-white text-sm font-semibold hover:bg-[#5B52EE] flex items-center justify-center gap-1.5 shadow-xs"
            >
              <Check className="w-4 h-4 shrink-0" />
              <span>Đồng ý</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

interface InviteWaitingOrReadyPanelProps {
  invite: InstantChatInvite;
  activeViewerId: string;
  viewerProfile?: StudentProfile;
  partner: StudentProfile;
  nowMs: number;
  isDemoMode: boolean;
  demoCounterpartPersona?: DemoPersonaId;
  cooldownRemainingSec?: number;
  onCancelInvite: (inviteId: string) => void;
  onConfirmEnterRoom?: (inviteId: string) => void;
  onToggleReadyDisconnect?: (inviteId: string, targetUserId: string) => void;
  onSwitchToCounterpart?: (persona: DemoPersonaId) => void;
  onDemoFastForwardExpire?: (inviteId: string) => void;
  onDemoFastForwardReadyTimeout?: (inviteId: string) => void;
  onClosePanel: () => void;
  canReinvite?: boolean;
  reinviteDisabledReason?: string;
  onReinvite?: () => void;
}

export const InviteWaitingOrReadyPanel: React.FC<
  InviteWaitingOrReadyPanelProps
> = ({
  invite,
  activeViewerId,
  viewerProfile,
  partner,
  nowMs,
  isDemoMode,
  demoCounterpartPersona,
  cooldownRemainingSec = 0,
  onCancelInvite,
  onConfirmEnterRoom,
  onToggleReadyDisconnect,
  onSwitchToCounterpart,
  onDemoFastForwardExpire,
  onDemoFastForwardReadyTimeout,
  onClosePanel,
  canReinvite = false,
  reinviteDisabledReason,
  onReinvite,
}) => {
  const remainingSec = getRemainingSeconds(invite.expiresAt, nowMs);

  // Case 1: Pending — Sender waiting screen with 03:00 countdown
  if (invite.status === 'pending') {
    return (
      <div
        data-testid="outgoing-invite-waiting-card"
        className="bg-white rounded-3xl border border-[#E8EAF1] p-6 shadow-xs space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <InviteStatusBadge status="pending" />
          <div
            data-testid="outgoing-invite-timer"
            aria-label="Đồng hồ chờ phản hồi lời mời"
            className="px-3.5 py-1.5 rounded-xl bg-[#6C63FF]/10 text-[#6C63FF] font-mono text-base font-bold tabular-nums flex items-center gap-1.5"
          >
            <Clock className="w-4 h-4" />
            <span>{formatCountdown(remainingSec)}</span>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <SafeImage
            src={partner.avatar}
            alt={partner.name}
            className="w-16 h-16 rounded-2xl object-cover object-top border border-[#E8EAF1] shrink-0"
            fallbackLabel={partner.name}
          />
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-lg font-bold text-[#20243A]">
              Đang chờ {partner.name} phản hồi lời mời trò chuyện 3 phút
            </h2>
            <p className="text-xs sm:text-sm text-[#747B91] mt-1 leading-relaxed">
              Đồng hồ chờ phản hồi đếm ngược từ 03:00. Lời mời sẽ tự động hết hạn nếu chưa có phản hồi và không gây áp lực cho đối phương.
            </p>
          </div>
        </div>

        <div className="h-2 w-full rounded-full bg-[#EEF0F7] overflow-hidden">
          <div
            className="h-full bg-[#6C63FF] transition-all duration-500"
            style={{ width: `${Math.max(0, Math.min(100, (remainingSec / 180) * 100))}%` }}
          />
        </div>

        {isDemoMode && (
          <div className="rounded-2xl bg-[#6C63FF]/6 border border-[#6C63FF]/20 p-4 space-y-2.5">
            <p className="text-xs font-semibold text-[#6C63FF] flex items-center gap-1.5">
              <FlaskConical className="w-4 h-4 shrink-0" />
              <span>Công cụ kiểm thử Demo · Chuyển vai hoặc thử hết hạn</span>
            </p>
            <p className="text-xs text-[#747B91] leading-relaxed">
              Chuyển sang vai {partner.name} để xem hộp thoại nhận lời mời (đồng hồ 03:00 tiếp tục chạy, không bị đặt lại).
            </p>
            <div className="flex flex-wrap gap-2">
              {demoCounterpartPersona && onSwitchToCounterpart && (
                <button
                  type="button"
                  data-testid="demo-switch-to-receiver-btn"
                  onClick={() => onSwitchToCounterpart(demoCounterpartPersona)}
                  className="min-h-[40px] px-3.5 rounded-xl bg-[#6C63FF] text-white text-xs font-semibold hover:bg-[#5B52EE]"
                >
                  Chuyển sang vai {partner.name} để phản hồi
                </button>
              )}
              {onDemoFastForwardExpire && (
                <button
                  type="button"
                  data-testid="demo-expire-waiting-invite-btn"
                  onClick={() => onDemoFastForwardExpire(invite.id)}
                  className="min-h-[40px] px-3.5 rounded-xl bg-white border border-[#6C63FF]/35 text-xs font-semibold text-[#20243A] hover:border-[#6C63FF]"
                >
                  Mô phỏng hết 3 phút (Hết hạn)
                </button>
              )}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-[#E8EAF1]">
          <button
            type="button"
            onClick={onClosePanel}
            className="min-h-[44px] px-4 rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm font-semibold text-[#20243A] hover:border-[#6C63FF]"
          >
            Quay lại
          </button>
          <button
            type="button"
            data-testid="cancel-instant-invite-btn"
            onClick={() => onCancelInvite(invite.id)}
            className="min-h-[44px] px-5 rounded-2xl bg-white border border-[#FF6B81]/45 text-sm font-semibold text-[#B4233C] hover:bg-[#FF6B81]/8 flex items-center gap-1.5"
          >
            <X className="w-4 h-4" />
            <span>Hủy lời mời</span>
          </button>
        </div>
      </div>
    );
  }

  // Case 2 (Đợt 7): 60-second Ready Room removed — accepting an invite opens the 3-minute room immediately.
  // Case 3: Declined / Cancelled / Expired — Calm, neutral, zero-pressure feedback
  const cancelTitle =
    invite.cancelReason === 'receiver_unavailable'
      ? `${partner.name} hiện đang tạm bận hoặc Offline`
      : 'Lời mời trò chuyện 3 phút đã được hủy';

  const cancelBody =
    invite.cancelReason === 'receiver_unavailable'
      ? 'Lời mời đã tự động đóng nhẹ nhàng khi đối phương chuyển sang Offline hoặc Đang bận. Bạn có thể gửi thẻ câu hỏi mở lời để đối phương xem khi quay lại.'
      : 'Lời mời đã được đóng gọn ở cả hai phía trước khi bắt đầu.';

  const titleByStatus: Record<'declined' | 'cancelled' | 'expired', string> = {
    declined: `${partner.name} hiện chưa tiện tham gia thử thách 3 phút`,
    cancelled: cancelTitle,
    expired: `Lời mời trò chuyện 3 phút tới ${partner.name} đã hết hạn sau 03:00`,
  };

  const bodyByStatus: Record<'declined' | 'cancelled' | 'expired', string> = {
    declined:
      'Không sao cả, có thể bạn ấy đang bận học hoặc nghỉ ngơi. Bạn có thể thoải mái khám phá sinh viên HUST khác hoặc hẹn trò chuyện vào lúc phù hợp hơn.',
    cancelled: cancelBody,
    expired:
      'Chưa có phản hồi trong vòng 3 phút nên lời mời đã tự động khép lại. Bạn có thể quay lại Khám phá hoặc gửi lời mời vào lúc cả hai rảnh hơn.',
  };

  const terminalStatus =
    invite.status === 'declined' ||
    invite.status === 'cancelled' ||
    invite.status === 'expired'
      ? invite.status
      : 'cancelled';

  return (
    <div
      data-testid={`invite-terminal-card-${terminalStatus}`}
      className="bg-white rounded-3xl border border-[#E8EAF1] p-6 shadow-xs space-y-4"
    >
      <div className="flex items-center justify-between gap-2">
        <InviteStatusBadge status={terminalStatus} />
        {cooldownRemainingSec > 0 && (
          <span
            data-testid="invite-cooldown-label"
            className="text-xs font-mono font-semibold text-[#747B91] tabular-nums"
          >
            Chờ gửi lại: {formatCountdown(cooldownRemainingSec)}
          </span>
        )}
      </div>

      <div className="space-y-1.5">
        <h2 className="font-display text-base sm:text-lg font-bold text-[#20243A]">
          {titleByStatus[terminalStatus]}
        </h2>
        <p className="text-sm text-[#747B91] leading-relaxed">
          {bodyByStatus[terminalStatus]}
        </p>
      </div>

      {!canReinvite && reinviteDisabledReason && (
        <p className="text-xs text-[#747B91] bg-[#F8F9FC] border border-[#E8EAF1] rounded-2xl px-3.5 py-2.5 leading-relaxed">
          {reinviteDisabledReason}
        </p>
      )}

      <div className="pt-1 flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={onClosePanel}
          className="min-h-[46px] px-5 rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm font-semibold text-[#20243A] hover:border-[#6C63FF]"
        >
          Quay lại
        </button>
        {onReinvite && (
          <button
            type="button"
            disabled={!canReinvite}
            data-testid="challenge-setup-send-invite-btn"
            onClick={onReinvite}
            className="min-h-[46px] px-5 rounded-2xl bg-[#6C63FF] text-white text-sm font-semibold hover:bg-[#5B52EE] disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5"
          >
            <Clock className="w-4 h-4 shrink-0" />
            <span>Mời trò chuyện 3 phút lại</span>
          </button>
        )}
      </div>
    </div>
  );
};
