import React, { useState } from 'react';
import {
  Clock,
  FlaskConical,
  LogOut,
  RotateCcw,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import {
  DemoPersonaId,
  UserPresenceRecord,
} from '../../types/union';
import {
  getPresenceDisplayStatus,
  PresencePreset,
} from '../../utils/presenceInviteLogic';
import { PresenceBadge } from './PresenceBadge';

interface DemoModeBarProps {
  isDemoMode: boolean;
  activePersona: DemoPersonaId;
  pendingCountForA: number;
  pendingCountForB: number;
  hasIncomingChatInviteForA?: boolean;
  hasIncomingChatInviteForB?: boolean;
  incomingIcebreakerCountForA?: number;
  incomingIcebreakerCountForB?: number;
  presenceDemoA?: UserPresenceRecord;
  presenceDemoB?: UserPresenceRecord;
  hasActiveCooldown?: boolean;
  pendingInviteId?: string | null;
  onEnableDemoMode: () => void;
  onDisableDemoMode: () => void;
  onSwitchPersona: (persona: DemoPersonaId) => void;
  onResetDemoData: () => void;
  onChangeDemoPresence?: (persona: DemoPersonaId, preset: PresencePreset) => void;
  onDemoFastForwardExpire?: (inviteId: string) => void;
  onClearDemoCooldowns?: () => void;
}

const PRESENCE_OPTIONS: { id: PresencePreset; label: string }[] = [
  { id: 'ready_for_chat', label: 'Sẵn sàng' },
  { id: 'online', label: 'Online' },
  { id: 'busy', label: 'Đang bận' },
  { id: 'offline', label: 'Offline' },
];

export const DemoModeBar: React.FC<DemoModeBarProps> = ({
  isDemoMode,
  activePersona,
  pendingCountForA,
  pendingCountForB,
  hasIncomingChatInviteForA = false,
  hasIncomingChatInviteForB = false,
  incomingIcebreakerCountForA = 0,
  incomingIcebreakerCountForB = 0,
  presenceDemoA,
  presenceDemoB,
  hasActiveCooldown = false,
  pendingInviteId = null,
  onEnableDemoMode,
  onDisableDemoMode,
  onSwitchPersona,
  onResetDemoData,
  onChangeDemoPresence,
  onDemoFastForwardExpire,
  onClearDemoCooldowns,
}) => {
  const [confirmReset, setConfirmReset] = useState(false);

  if (!isDemoMode) {
    return (
      <section
        aria-label="Chế độ thử nghiệm Demo A và B"
        data-testid="demo-mode-compact-strip"
        className="rounded-2xl bg-white/80 border border-[#E8EAF1] px-3.5 py-2 flex flex-wrap items-center justify-between gap-2"
      >
        <div className="flex items-center gap-2 min-w-0">
          <FlaskConical className="w-3.5 h-3.5 text-[#6C63FF] shrink-0" />
          <p className="text-xs text-[#59607A] leading-snug">
            <span className="font-semibold text-[#20243A]">
              Chế độ thử nghiệm cục bộ
            </span>
            <span className="hidden sm:inline text-[#747B91]">
              {' '}
              · Kiểm thử luồng hai chiều Demo A ↔ B (cô lập khỏi tài khoản thật)
            </span>
          </p>
        </div>
        <button
          type="button"
          data-testid="enable-demo-mode-btn"
          onClick={onEnableDemoMode}
          className="min-h-[34px] px-3 rounded-xl bg-[#6C63FF]/8 border border-[#6C63FF]/25 text-xs font-semibold text-[#6C63FF] hover:bg-[#6C63FF]/15 transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
        >
          <Users className="w-3.5 h-3.5" />
          <span>Bật Demo A ↔ B</span>
        </button>
      </section>
    );
  }

  const renderDemoPresenceRow = (
    persona: DemoPersonaId,
    title: string,
    record?: UserPresenceRecord
  ) => {
    if (!record || !onChangeDemoPresence) return null;
    const status = getPresenceDisplayStatus(record);
    const isInChallenge = status === 'in_challenge';

    return (
      <div
        data-testid={`demo-presence-row-${persona}`}
        className="rounded-2xl bg-white/90 border border-[#6C63FF]/18 px-3 py-2.5 space-y-2"
      >
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <span className="text-xs font-bold text-[#20243A]">{title}</span>
          <PresenceBadge
            presence={record}
            compact
            testId={`demo-presence-badge-${persona}`}
          />
        </div>
        <div
          role="group"
          aria-label={`Điều chỉnh trạng thái mô phỏng của ${title}`}
          className="grid grid-cols-2 sm:grid-cols-4 gap-1"
        >
          {PRESENCE_OPTIONS.map((opt) => {
            const active = status === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={isInChallenge}
                aria-pressed={active}
                data-testid={`demo-set-${persona}-${opt.id}`}
                onClick={() => onChangeDemoPresence(persona, opt.id)}
                className={`min-h-[32px] px-2 rounded-lg text-[11px] font-semibold border transition-colors whitespace-nowrap disabled:opacity-50 ${
                  active
                    ? 'bg-[#6C63FF] text-white border-[#6C63FF]'
                    : 'bg-[#F8F9FC] text-[#20243A] border-[#E8EAF1] hover:border-[#6C63FF]/50'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <>
      <section
        aria-label="Thanh điều khiển chế độ Demo hai chiều"
        data-testid="demo-mode-banner"
        className="rounded-3xl bg-[#6C63FF]/8 border border-[#6C63FF]/30 p-3.5 sm:p-4 space-y-3"
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[#6C63FF] text-white flex items-center justify-center shrink-0">
              <FlaskConical className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold text-[#20243A]">
                Chế độ Demo thử nghiệm · Trạng thái mô phỏng cục bộ · Chưa có realtime
              </p>
              <p className="text-[11px] text-[#747B91] leading-snug">
                Đang đóng vai{' '}
                <strong className="text-[#6C63FF]">
                  {activePersona === 'demo-a'
                    ? 'Demo A (Minh Anh)'
                    : 'Demo B (Quang Huy)'}
                </strong>
                . Đổi vai không tự đổi trạng thái của người còn lại · Không ảnh hưởng tài khoản thật.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="reset-demo-btn"
              onClick={() => setConfirmReset(true)}
              className="min-h-[38px] px-3 rounded-xl bg-white border border-[#E8EAF1] text-xs font-semibold text-[#20243A] hover:border-[#6C63FF] flex items-center gap-1.5 whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5 text-[#6C63FF]" />
              <span>Đặt lại dữ liệu demo</span>
            </button>
            <button
              type="button"
              data-testid="exit-demo-mode-btn"
              onClick={onDisableDemoMode}
              className="min-h-[38px] px-3 rounded-xl bg-white border border-[#E8EAF1] text-xs font-semibold text-[#747B91] hover:text-[#20243A] flex items-center gap-1.5 whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Thoát Demo</span>
            </button>
          </div>
        </div>

        {/* Persona Switcher */}
        <div
          role="group"
          aria-label="Chuyển đổi tài khoản Demo A và Demo B"
          className="grid grid-cols-2 gap-2 bg-white/85 p-1.5 rounded-2xl border border-[#6C63FF]/20"
        >
          <button
            type="button"
            data-testid="switch-demo-a"
            aria-pressed={activePersona === 'demo-a'}
            onClick={() => onSwitchPersona('demo-a')}
            className={`min-h-[42px] px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              activePersona === 'demo-a'
                ? 'bg-[#6C63FF] text-white shadow-xs'
                : 'text-[#20243A] hover:bg-[#F8F9FC]'
            }`}
          >
            <span className="truncate">Demo A · Minh Anh</span>
            {pendingCountForA > 0 && (
              <span
                className={`min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold flex items-center justify-center tabular-nums ${
                  activePersona === 'demo-a'
                    ? 'bg-white text-[#6C63FF]'
                    : 'bg-[#FF6B81] text-white'
                }`}
              >
                {pendingCountForA}
              </span>
            )}
            {hasIncomingChatInviteForA && (
              <span
                title="Demo A có lời mời trò chuyện 3 phút đang chờ"
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold flex items-center gap-0.5 ${
                  activePersona === 'demo-a'
                    ? 'bg-white/20 text-white'
                    : 'bg-[#23B88A] text-white'
                }`}
              >
                <Clock className="w-2.5 h-2.5" />
                <span>3p</span>
              </span>
            )}
            {incomingIcebreakerCountForA > 0 && (
              <span
                title="Demo A có thẻ câu hỏi mở lời mới"
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${
                  activePersona === 'demo-a'
                    ? 'bg-white/20 text-white'
                    : 'bg-[#F59E0B] text-white'
                }`}
              >
                Thẻ ({incomingIcebreakerCountForA})
              </span>
            )}
          </button>

          <button
            type="button"
            data-testid="switch-demo-b"
            aria-pressed={activePersona === 'demo-b'}
            onClick={() => onSwitchPersona('demo-b')}
            className={`min-h-[42px] px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              activePersona === 'demo-b'
                ? 'bg-[#6C63FF] text-white shadow-xs'
                : 'text-[#20243A] hover:bg-[#F8F9FC]'
            }`}
          >
            <span className="truncate">Demo B · Quang Huy</span>
            {pendingCountForB > 0 && (
              <span
                className={`min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold flex items-center justify-center tabular-nums ${
                  activePersona === 'demo-b'
                    ? 'bg-white text-[#6C63FF]'
                    : 'bg-[#FF6B81] text-white'
                }`}
              >
                {pendingCountForB}
              </span>
            )}
            {hasIncomingChatInviteForB && (
              <span
                title="Demo B có lời mời trò chuyện 3 phút đang chờ"
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold flex items-center gap-0.5 ${
                  activePersona === 'demo-b'
                    ? 'bg-white/20 text-white'
                    : 'bg-[#23B88A] text-white'
                }`}
              >
                <Clock className="w-2.5 h-2.5" />
                <span>3p</span>
              </span>
            )}
            {incomingIcebreakerCountForB > 0 && (
              <span
                title="Demo B có thẻ câu hỏi mở lời mới"
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${
                  activePersona === 'demo-b'
                    ? 'bg-white/20 text-white'
                    : 'bg-[#F59E0B] text-white'
                }`}
              >
                Thẻ ({incomingIcebreakerCountForB})
              </span>
            )}
          </button>
        </div>

        {/* Independent Presence Controls for Demo A and Demo B */}
        {presenceDemoA && presenceDemoB && onChangeDemoPresence && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <p className="text-[11px] font-semibold text-[#20243A] flex items-center gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#6C63FF]" />
                <span>
                  Trạng thái Online/Offline độc lập (mô phỏng — Offline sẽ mở Thẻ câu hỏi mở lời)
                </span>
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {renderDemoPresenceRow('demo-a', 'Demo A · Minh Anh', presenceDemoA)}
              {renderDemoPresenceRow('demo-b', 'Demo B · Quang Huy', presenceDemoB)}
            </div>
          </div>
        )}

        {/* Clearly Labeled Demo Testing Utilities (only when relevant) */}
        {(pendingInviteId || hasActiveCooldown) && (
          <div
            data-testid="demo-testing-tools"
            className="rounded-2xl bg-white/80 border border-dashed border-[#6C63FF]/35 px-3 py-2 flex flex-wrap items-center justify-between gap-2"
          >
            <span className="text-[11px] font-semibold text-[#6C63FF]">
              Công cụ kiểm thử Demo:
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {pendingInviteId && onDemoFastForwardExpire && (
                <button
                  type="button"
                  data-testid="demo-bar-expire-invite-btn"
                  onClick={() => onDemoFastForwardExpire(pendingInviteId)}
                  className="min-h-[32px] px-2.5 rounded-lg bg-white border border-[#6C63FF]/30 text-[11px] font-semibold text-[#20243A] hover:border-[#6C63FF]"
                >
                  Mô phỏng hết 3 phút (Hết hạn)
                </button>
              )}
              {hasActiveCooldown && onClearDemoCooldowns && (
                <button
                  type="button"
                  data-testid="demo-bar-clear-cooldown-btn"
                  onClick={onClearDemoCooldowns}
                  className="min-h-[32px] px-2.5 rounded-lg bg-white border border-[#E8EAF1] text-[11px] font-semibold text-[#747B91] hover:text-[#20243A]"
                >
                  Xóa thời gian chờ 5 phút (chỉ Demo)
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {confirmReset && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Xác nhận đặt lại dữ liệu demo"
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
        >
          <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl border border-[#E8EAF1] p-6 shadow-xl space-y-4">
            <h2 className="font-display text-base font-bold text-[#20243A]">
              Đặt lại toàn bộ dữ liệu Demo A ↔ B?
            </h2>
            <p className="text-sm text-[#747B91] leading-relaxed">
              Tất cả lời mời kết bạn, trạng thái Online/Sẵn sàng, lời mời trò chuyện 3 phút, thời gian chờ và tin nhắn mô phỏng giữa Demo A và Demo B sẽ trở về trạng thái ban đầu. Tài khoản thật của bạn không bị ảnh hưởng.
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="min-h-[46px] rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm font-semibold text-[#20243A]"
              >
                Hủy
              </button>
              <button
                type="button"
                data-testid="confirm-reset-demo-btn"
                onClick={() => {
                  setConfirmReset(false);
                  onResetDemoData();
                }}
                className="min-h-[46px] rounded-2xl bg-[#6C63FF] text-white text-sm font-semibold hover:bg-[#5B52EE]"
              >
                Xác nhận đặt lại
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
