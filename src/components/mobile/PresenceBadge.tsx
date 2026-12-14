import React from 'react';
import {
  CheckCircle2,
  CircleDot,
  Clock,
  MinusCircle,
  Radio,
  WifiOff,
} from 'lucide-react';
import {
  PresenceDisplayStatus,
  UserPresenceRecord,
} from '../../types/union';
import {
  getPresenceDisplayStatus,
  getPresenceMeta,
  PresencePreset,
} from '../../utils/presenceInviteLogic';

interface PresenceBadgeProps {
  presence: UserPresenceRecord;
  compact?: boolean;
  showSimulatedLabel?: boolean;
  testId?: string;
}

export const PresenceBadge: React.FC<PresenceBadgeProps> = ({
  presence,
  compact = false,
  showSimulatedLabel = false,
  testId,
}) => {
  const status = getPresenceDisplayStatus(presence);
  const meta = getPresenceMeta(status, showSimulatedLabel && Boolean(presence.isSimulated));

  const styleByStatus: Record<PresenceDisplayStatus, string> = {
    ready_for_chat:
      'text-[#146C50] bg-[#23B88A]/10 border-[#23B88A]/30',
    online:
      'text-[#2D4EA2] bg-[#6C63FF]/8 border-[#6C63FF]/25',
    busy:
      'text-[#9A5B13] bg-[#F59E0B]/12 border-[#F59E0B]/30',
    in_challenge:
      'text-[#6C63FF] bg-[#6C63FF]/12 border-[#6C63FF]/35',
    offline:
      'text-[#646B82] bg-[#F1F3F9] border-[#DDE1EC]',
  };

  const renderIcon = () => {
    switch (status) {
      case 'ready_for_chat':
        return <Radio className="w-3.5 h-3.5 shrink-0 text-[#168A65]" aria-hidden="true" />;
      case 'online':
        return <CircleDot className="w-3.5 h-3.5 shrink-0 text-[#6C63FF]" aria-hidden="true" />;
      case 'busy':
        return <MinusCircle className="w-3.5 h-3.5 shrink-0 text-[#B4690E]" aria-hidden="true" />;
      case 'in_challenge':
        return <Clock className="w-3.5 h-3.5 shrink-0 text-[#6C63FF]" aria-hidden="true" />;
      case 'offline':
      default:
        return <WifiOff className="w-3.5 h-3.5 shrink-0 text-[#747B91]" aria-hidden="true" />;
    }
  };

  return (
    <span
      data-testid={testId}
      title={meta.description}
      className={`inline-flex items-center gap-1.5 rounded-xl border font-semibold whitespace-nowrap ${
        compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'
      } ${styleByStatus[status]}`}
    >
      {renderIcon()}
      <span>{compact ? meta.shortLabel : meta.label}</span>
    </span>
  );
};

interface PresenceReadySwitchCardProps {
  viewerName: string;
  presence: UserPresenceRecord;
  isDemoMode: boolean;
  onChangePreset: (preset: PresencePreset) => void;
}

export const PresenceReadySwitchCard: React.FC<PresenceReadySwitchCardProps> = ({
  viewerName,
  presence,
  isDemoMode,
  onChangePreset,
}) => {
  const status = getPresenceDisplayStatus(presence);
  const isReady = status === 'ready_for_chat';
  const isInChallenge = status === 'in_challenge';

  const handleToggleReady = () => {
    if (isInChallenge) return;
    onChangePreset(isReady ? 'online' : 'ready_for_chat');
  };

  return (
    <section
      aria-label="Trạng thái trực tuyến và Sẵn sàng trò chuyện 3 phút"
      data-testid="presence-ready-card"
      className="bg-white rounded-3xl border border-[#E8EAF1] p-4 sm:p-5 shadow-xs space-y-3.5"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-sm sm:text-base font-bold text-[#20243A]">
              Sẵn sàng trò chuyện 3 phút
            </h2>
            <PresenceBadge
              presence={presence}
              compact
              showSimulatedLabel={isDemoMode}
              testId="viewer-presence-badge"
            />
          </div>
          <p className="text-xs text-[#747B91] leading-relaxed">
            {isInChallenge
              ? 'Bạn đang ở trong phòng Thử thách 3 phút nên tạm ngừng nhận lời mời mới.'
              : isReady
                ? `${viewerName} đang mở nhận lời mời trò chuyện 3 phút tức thời từ sinh viên HUST.`
                : 'Khi Online, bạn có thể nhận lời mời trò chuyện 3 phút. Chuyển sang Đang bận hoặc Offline nếu chỉ muốn nhận thẻ câu hỏi mở lời bất đồng bộ.'}
            {isDemoMode
              ? ' (Trạng thái Demo là mô phỏng cục bộ, không phải kết nối realtime thực tế.)'
              : ''}
          </p>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={isReady}
          aria-label="Công tắc Sẵn sàng trò chuyện 3 phút"
          data-testid="ready-for-chat-switch"
          disabled={isInChallenge}
          onClick={handleToggleReady}
          className={`min-h-[44px] px-4 rounded-2xl border text-xs sm:text-sm font-semibold flex items-center justify-center gap-2.5 shrink-0 transition-colors disabled:opacity-50 ${
            isReady
              ? 'bg-[#23B88A] border-[#23B88A] text-white hover:bg-[#1FA37A]'
              : 'bg-[#F8F9FC] border-[#E8EAF1] text-[#20243A] hover:border-[#6C63FF]'
          }`}
        >
          <span
            aria-hidden="true"
            className={`w-9 h-5 rounded-full p-0.5 flex items-center transition-colors ${
              isReady ? 'bg-white/30 justify-end' : 'bg-[#CBD0DE] justify-start'
            }`}
          >
            <span className="w-4 h-4 rounded-full bg-white shadow-xs block" />
          </span>
          <span className="whitespace-nowrap">
            {isReady ? 'Đang bật' : 'Đang tắt'}
          </span>
        </button>
      </div>

      {/* Explicit Status Selector (Online / Sẵn sàng / Đang bận / Offline) */}
      <div className="pt-3 border-t border-[#E8EAF1] flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-[#747B91]">
          Trạng thái hiển thị:
        </span>
        <div
          role="group"
          aria-label="Chọn trạng thái trực tuyến"
          className="flex flex-wrap items-center gap-1.5"
        >
          {(
            [
              { id: 'ready_for_chat', label: 'Sẵn sàng trò chuyện' },
              { id: 'online', label: 'Online' },
              { id: 'busy', label: 'Đang bận' },
              { id: 'offline', label: 'Offline' },
            ] as const
          ).map((opt) => {
            const active = status === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={isInChallenge}
                aria-pressed={active}
                data-testid={`viewer-presence-opt-${opt.id}`}
                onClick={() => onChangePreset(opt.id)}
                className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold border transition-colors flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 ${
                  active
                    ? 'bg-[#6C63FF] text-white border-[#6C63FF]'
                    : 'bg-[#F8F9FC] text-[#20243A] border-[#E8EAF1] hover:border-[#6C63FF]/50'
                }`}
              >
                {active && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
};
