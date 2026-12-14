import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  Ban,
  BookOpen,
  CheckCircle2,
  Clock,
  Flag,
  FlaskConical,
  HeartHandshake,
  Lightbulb,
  Lock,
  MessageSquare,
  MessageSquareHeart,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  Shuffle,
  Sparkles,
  UserCheck,
  Users,
  WifiOff,
} from 'lucide-react';
import { ALL_INTEREST_TAGS, CHALLENGE_PROMPTS } from '../../data/mockData';
import {
  ChallengeMode,
  ConnectionDecisionChoice,
  DemoPersonaId,
  InstantChallengeRoom,
  StudentProfile,
  UserPresenceRecord,
} from '../../types/union';
import {
  buildPersonalizedPromptQuestion,
  formatClockTime,
  formatVietnameseDuration,
  getPrivateDecisionView,
  getRemainingSeconds,
  getRoomActualDurationSeconds,
  getSharedCourses,
  InstantInviteEligibility,
  isRoomInactiveForNudge,
  pickNextNonRepeatingPromptIndex,
} from '../../utils/presenceInviteLogic';
import { formatCountdown, getSharedInterests } from '../../utils/unionLogic';
import { MAX_QUICK_CHALLENGE_TOPICS } from '../../utils/challengeMatchLogic';
import { PresenceBadge } from './PresenceBadge';
import { SafeImage } from './SafeImage';

interface ChallengeSetupScreenProps {
  mode: ChallengeMode;
  partner: StudentProfile | null;
  partnerPresence?: UserPresenceRecord;
  inviteEligibility?: InstantInviteEligibility;
  notFriendGuard?: { partner: StudentProfile } | null;
  quickTags: string[];
  viewerInterests?: string[];
  viewerCourses?: string[];
  matchSummary?: string;
  topicLimitNotice?: string | null;
  canReroll?: boolean;
  isDemoMode?: boolean;
  demoBarNode?: React.ReactNode;
  presenceSwitchNode?: React.ReactNode;
  inviteStatusPanelNode?: React.ReactNode;
  onRerollRandomPartner?: () => void;
  onToggleQuickTag: (tag: string) => void;
  onStartChallenge: () => void;
  onOpenOfflineIcebreaker?: (partner: StudentProfile) => void;
  onLater: () => void;
  onViewPartnerProfile?: (partnerId: string) => void;
  onOpenFriendRequests?: () => void;
}

export const ChallengeSetupScreen: React.FC<ChallengeSetupScreenProps> = ({
  mode,
  partner,
  partnerPresence,
  inviteEligibility,
  notFriendGuard = null,
  quickTags,
  viewerInterests = [],
  viewerCourses = [],
  matchSummary,
  topicLimitNotice = null,
  canReroll = false,
  isDemoMode = false,
  demoBarNode,
  presenceSwitchNode,
  inviteStatusPanelNode,
  onRerollRandomPartner,
  onToggleQuickTag,
  onStartChallenge,
  onOpenOfflineIcebreaker,
  onLater,
  onViewPartnerProfile,
  onOpenFriendRequests,
}) => {

  // Active Waiting / Ready Room / Terminal Invite Panel takes priority when present
  if (inviteStatusPanelNode) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 space-y-5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onLater}
            className="min-h-[44px] px-3 rounded-xl text-sm font-semibold text-[#20243A] hover:bg-white border border-transparent hover:border-[#E8EAF1] flex items-center gap-2 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Quay lại</span>
          </button>
          <h1 className="font-display text-lg sm:text-xl font-bold text-[#20243A] text-center">
            Lời mời trò chuyện 3 phút
          </h1>
          <div className="w-20" />
        </div>

        {demoBarNode}
        {inviteStatusPanelNode}
      </div>
    );
  }

  // Friend-only empty state for Random Challenge when user has 0 connected friends
  if (!partner) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 space-y-5">
        {demoBarNode}
        {presenceSwitchNode}
        <div
          data-testid="challenge-no-friends-empty"
          className="bg-white rounded-3xl border border-[#E8EAF1] p-7 text-center shadow-xs space-y-3"
        >
          <div className="w-12 h-12 mx-auto rounded-2xl bg-[#6C63FF]/10 text-[#6C63FF] flex items-center justify-center">
            <Users className="w-6 h-6" />
          </div>
          <h1 className="font-display text-lg sm:text-xl font-bold text-[#20243A]">
            Chưa có sinh viên phù hợp để ghép ngẫu nhiên
          </h1>
          <p className="text-sm text-[#747B91] max-w-md mx-auto leading-relaxed">
            Bạn có thể quay lại trang Khám phá để chọn trực tiếp một sinh viên HUST và gửi lời mời trò chuyện 3 phút hoặc thẻ câu hỏi mở lời.
          </p>
          <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={onLater}
              className="min-h-[46px] px-5 rounded-2xl bg-[#6C63FF] text-white text-sm font-semibold hover:bg-[#5B52EE]"
            >
              Khám phá bạn bè HUST
            </button>
            {onOpenFriendRequests && (
              <button
                type="button"
                onClick={onOpenFriendRequests}
                className="min-h-[46px] px-5 rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm font-semibold text-[#20243A] hover:border-[#6C63FF]"
              >
                Xem lời mời kết bạn
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const canInviteNow = inviteEligibility ? inviteEligibility.allowed : false;

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 space-y-5">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onLater}
          className="min-h-[44px] px-3 rounded-xl text-sm font-semibold text-[#20243A] hover:bg-white border border-transparent hover:border-[#E8EAF1] flex items-center gap-2 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Quay lại</span>
        </button>
        <h1 className="font-display text-lg sm:text-xl font-bold text-[#20243A] text-center">
          {mode === 'random'
            ? 'Tìm bạn trò chuyện 3 phút'
            : `Mời trò chuyện 3 phút với ${partner.name}`}
        </h1>
        <div className="w-20" />
      </div>

      {demoBarNode}
      {presenceSwitchNode}

      {/* Mode Banner */}
      <div className="rounded-2xl bg-[#6C63FF]/8 border border-[#6C63FF]/20 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#6C63FF]">
          {mode === 'random' ? (
            <>
              <Shuffle className="w-4 h-4 shrink-0" />
              <span>
                Làm quen trực tiếp không cần kết bạn trước · Chọn ngẫu nhiên sinh viên HUST
              </span>
            </>
          ) : (
            <>
              <UserCheck className="w-4 h-4 shrink-0" />
              <span>
                Làm quen không áp lực · Gửi lời mời trò chuyện 3 phút trực tiếp tới {partner.name}
              </span>
            </>
          )}
        </div>

        {mode === 'random' && canReroll && onRerollRandomPartner && (
          <button
            type="button"
            onClick={onRerollRandomPartner}
            className="min-h-[36px] px-3 rounded-xl bg-white border border-[#6C63FF]/30 text-xs font-semibold text-[#6C63FF] hover:bg-[#6C63FF]/5 flex items-center gap-1.5 transition-colors"
          >
            <Shuffle className="w-3.5 h-3.5" />
            <span>Đổi bạn khác</span>
          </button>
        )}
      </div>

      {/* Partner Preview with Explicit Presence Badge & Common Ground */}
      {(() => {
        const sharedInts = getSharedInterests(
          viewerInterests,
          partner.interests
        );
        const sharedCrs = getSharedCourses(viewerCourses, partner.courses);
        return (
          <div className="bg-white rounded-3xl border border-[#E8EAF1] p-5 shadow-xs space-y-3.5">
            <div className="flex items-start gap-4">
              <SafeImage
                src={partner.avatar}
                alt={partner.name}
                className="w-16 h-16 rounded-2xl object-cover object-top shrink-0 border border-[#E8EAF1]"
                fallbackLabel={partner.name}
              />
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <h2
                      data-testid="challenge-setup-partner-name"
                      className="font-display text-base font-bold text-[#20243A] truncate"
                    >
                      {partner.name}
                    </h2>
                    {partnerPresence && (
                      <PresenceBadge
                        presence={partnerPresence}
                        compact
                        showSimulatedLabel={isDemoMode}
                        testId="challenge-setup-partner-presence"
                      />
                    )}
                  </div>
                  {onViewPartnerProfile && (
                    <button
                      type="button"
                      data-testid="challenge-setup-view-profile-btn"
                      onClick={() => onViewPartnerProfile(partner.id)}
                      className="text-xs font-semibold text-[#6C63FF] hover:underline shrink-0"
                    >
                      Xem hồ sơ
                    </button>
                  )}
                </div>
                <p className="text-xs text-[#747B91] leading-snug">
                  {partner.year} · {partner.faculty}
                </p>
                <p
                  data-testid="challenge-setup-eligibility-note"
                  className={`text-xs font-medium leading-relaxed ${
                    canInviteNow ? 'text-[#146C50]' : 'text-[#747B91]'
                  }`}
                >
                  {canInviteNow
                    ? `${partner.name} đang trực tuyến. Khi đối phương nhấn Đồng ý, hai bạn sẽ vào thẳng phòng trò chuyện 3 phút!`
                    : inviteEligibility?.reason ||
                      `${partner.name} hiện không ở trạng thái nhận lời mời tức thời.`}
                </p>
              </div>
            </div>

            {(matchSummary ||
              sharedInts.length > 0 ||
              sharedCrs.length > 0) && (
              <div
                data-testid="challenge-setup-common-ground"
                className="rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] px-3.5 py-3 space-y-2"
              >
                {matchSummary && (
                  <p className="text-xs font-medium text-[#20243A] flex items-start gap-1.5 leading-snug">
                    <Sparkles className="w-3.5 h-3.5 text-[#6C63FF] shrink-0 mt-0.5" />
                    <span>{matchSummary}</span>
                  </p>
                )}
                {(sharedInts.length > 0 || sharedCrs.length > 0) && (
                  <div className="flex flex-wrap gap-1.5">
                    {sharedCrs.map((course) => (
                      <span
                        key={course}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#23B88A]/12 text-[#146C50] border border-[#23B88A]/25"
                      >
                        <BookOpen className="w-3 h-3 shrink-0" />
                        <span>{course}</span>
                      </span>
                    ))}
                    {sharedInts.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#6C63FF]/10 text-[#6C63FF] border border-[#6C63FF]/20"
                      >
                        <span>#{tag}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })()}

      {/* Challenge Info Box */}
      <div className="bg-white rounded-3xl border border-[#E8EAF1] p-5 space-y-3.5 shadow-xs">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-[#6C63FF]">
            Quy trình trò chuyện 3 phút nhẹ nhàng
          </span>
          <span className="font-mono text-sm font-bold text-[#20243A] tabular-nums flex items-center gap-1">
            <Clock className="w-4 h-4 text-[#6C63FF]" />
            03:00
          </span>
        </div>

        <p className="text-sm text-[#20243A] leading-relaxed">
          Khi {partner.name} nhấn <strong>Đồng ý</strong>, hai bạn sẽ vào thẳng phòng trò chuyện với đồng hồ <strong>03:00</strong> và thẻ câu hỏi gợi ý theo sở thích / môn học chung. Sau khi kết thúc, mỗi người tự chọn riêng tư có muốn tiếp tục kết nối hay không.
        </p>

        <div className="rounded-2xl bg-[#23B88A]/10 px-4 py-3 flex items-center gap-2.5">
          <ShieldCheck className="w-5 h-5 text-[#168A65] shrink-0" />
          <p className="text-xs font-medium text-[#168A65] leading-snug">
            Không cần kết bạn trước · Không lộ lựa chọn riêng tư nếu chỉ một bên đồng ý · Có thể đổi câu hỏi hoặc dừng bất cứ lúc nào.
          </p>
        </div>
      </div>

      {/* Quick Interest Tags (capped at 3 for 3-minute matchmaking only) */}
      <div className="bg-white rounded-3xl border border-[#E8EAF1] p-5 space-y-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[#20243A]">
              Chọn nhanh chủ đề cho phiên trò chuyện (1–{MAX_QUICK_CHALLENGE_TOPICS} chủ đề)
            </h3>
            <p className="text-xs text-[#747B91] mt-0.5">
              Ưu tiên ghép bạn và gợi ý câu hỏi theo chủ đề bạn chọn (không giới hạn sở thích trong hồ sơ cá nhân).
            </p>
          </div>
          <span
            data-testid="challenge-quick-topics-counter"
            className="text-xs font-semibold text-[#6C63FF] bg-[#6C63FF]/8 px-2.5 py-1 rounded-full tabular-nums shrink-0"
          >
            Đã chọn {quickTags.length}/{MAX_QUICK_CHALLENGE_TOPICS}
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {ALL_INTEREST_TAGS.map((tag) => {
            const selected = quickTags.includes(tag);
            const atLimit =
              !selected && quickTags.length >= MAX_QUICK_CHALLENGE_TOPICS;
            return (
              <button
                key={tag}
                type="button"
                data-testid={`challenge-topic-${tag}`}
                aria-pressed={selected}
                onClick={() => onToggleQuickTag(tag)}
                className={`min-h-[40px] px-3.5 rounded-full text-xs font-medium border transition-colors focus-visible:outline-2 focus-visible:outline-[#6C63FF] ${
                  selected
                    ? 'bg-[#6C63FF] text-white border-[#6C63FF]'
                    : atLimit
                      ? 'bg-[#F8F9FC] text-[#9AA1B5] border-[#E8EAF1] hover:border-[#6C63FF]/30'
                      : 'bg-[#F8F9FC] text-[#20243A] border-[#E8EAF1] hover:border-[#6C63FF]/40'
                }`}
              >
                {tag}
              </button>
            );
          })}
        </div>
        {topicLimitNotice && (
          <p
            role="status"
            data-testid="challenge-topic-limit-notice"
            className="text-xs font-medium text-[#6C63FF]"
          >
            {topicLimitNotice}
          </p>
        )}
      </div>

      <div className="grid grid-cols-3 gap-3">
        <button
          type="button"
          onClick={onLater}
          className="col-span-1 min-h-[48px] rounded-2xl bg-white border border-[#E8EAF1] text-sm font-semibold text-[#747B91] hover:text-[#20243A]"
        >
          Để sau
        </button>
        {!canInviteNow &&
        inviteEligibility?.canSendOfflineCard &&
        onOpenOfflineIcebreaker ? (
          <button
            type="button"
            data-testid="challenge-setup-offline-card-btn"
            onClick={() => onOpenOfflineIcebreaker(partner)}
            className="col-span-2 min-h-[48px] px-4 rounded-2xl bg-[#6C63FF] text-white text-sm font-semibold hover:bg-[#5B52EE] flex items-center justify-center gap-2"
          >
            <MessageSquareHeart className="w-4 h-4 shrink-0" />
            <span>Gửi thẻ câu hỏi mở lời (khi Offline)</span>
          </button>
        ) : (
          <button
            type="button"
            data-testid="challenge-setup-send-invite-btn"
            onClick={onStartChallenge}
            disabled={!canInviteNow || quickTags.length === 0}
            className="col-span-2 min-h-[48px] rounded-2xl bg-[#6C63FF] text-white text-sm font-semibold hover:bg-[#5B52EE] disabled:bg-[#E8EAF1] disabled:text-[#747B91]"
          >
            {canInviteNow
              ? `Mời trò chuyện 3 phút với ${partner.name}`
              : 'Tạm chưa thể gửi lời mời'}
          </button>
        )}
      </div>
    </div>
  );
};

interface ChallengeActiveScreenProps {
  mode: ChallengeMode;
  viewerProfile: StudentProfile;
  partner: StudentProfile;
  partnerPresence?: UserPresenceRecord;
  quickTags: string[];
  activeRoom: InstantChallengeRoom;
  activeViewerId: string;
  nowMs: number;
  isDemoMode?: boolean;
  demoCounterpartPersona?: DemoPersonaId;
  onSendRoomMessage: (text: string) => void;
  onChangeRoomPrompt: (
    nextIndex: number,
    category: string,
    question: string
  ) => void;
  onTogglePartnerDisconnect?: (partnerId: string) => void;
  onSimulateInactivity?: () => void;
  onFastForwardRoomExpiry?: () => void;
  onSwitchDemoPersona?: (persona: DemoPersonaId) => void;
  onBlockPartner?: () => void;
  onReportPartner?: () => void;
  onFinishChallenge: (
    discussedTopics: string[],
    reason?: 'completed' | 'ended_early' | 'partner_left'
  ) => void;
}

export const ChallengeActiveScreen: React.FC<ChallengeActiveScreenProps> = ({
  mode,
  viewerProfile,
  partner,
  partnerPresence,
  quickTags,
  activeRoom,
  activeViewerId,
  nowMs,
  isDemoMode = false,
  demoCounterpartPersona,
  onSendRoomMessage,
  onChangeRoomPrompt,
  onTogglePartnerDisconnect,
  onSimulateInactivity,
  onFastForwardRoomExpiry,
  onSwitchDemoPersona,
  onBlockPartner,
  onReportPartner,
  onFinishChallenge,
}) => {
  const [inputText, setInputText] = useState('');
  const [showEndConfirm, setShowEndConfirm] = useState(false);
  const [showBlockConfirm, setShowBlockConfirm] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const secondsLeft = getRemainingSeconds(activeRoom.endsAt, nowMs);
  const isRoomClosed = activeRoom.status !== 'active' || secondsLeft <= 0;
  const promptIndex =
    ((activeRoom.promptIndex % CHALLENGE_PROMPTS.length) +
      CHALLENGE_PROMPTS.length) %
    CHALLENGE_PROMPTS.length;
  const currentPrompt = CHALLENGE_PROMPTS[promptIndex];
  const sharedCourses = activeRoom.sharedCourses || [];
  const currentQuestionText = buildPersonalizedPromptQuestion(
    currentPrompt,
    sharedCourses
  );
  const selectedTopics = (
    activeRoom.selectedTopics && activeRoom.selectedTopics.length > 0
      ? activeRoom.selectedTopics
      : quickTags
  ).slice(0, 3);
  const isPartnerDisconnected = activeRoom.disconnectedUserIds.includes(
    partner.id
  );
  const userMessages = activeRoom.messages.filter(
    (m) => m.senderId !== 'system'
  );
  const hasAnyUserMessage = userMessages.length > 0;
  const showInactivityNudge =
    !isRoomClosed && isRoomInactiveForNudge(activeRoom, nowMs);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [activeRoom.messages.length, showInactivityNudge]);

  const handleSendText = (rawText: string) => {
    if (isRoomClosed) return;
    const trimmed = rawText.trim();
    if (!trimmed) return;
    setInputText('');
    onSendRoomMessage(trimmed);
  };

  const handleChangeQuestion = () => {
    if (isRoomClosed) return;
    const nextIdx = pickNextNonRepeatingPromptIndex(
      CHALLENGE_PROMPTS,
      promptIndex,
      activeRoom.usedPromptIndices || [promptIndex],
      selectedTopics
    );
    const nextPrompt = CHALLENGE_PROMPTS[nextIdx];
    const nextQuestion = buildPersonalizedPromptQuestion(
      nextPrompt,
      sharedCourses
    );
    onChangeRoomPrompt(nextIdx, nextPrompt.category, nextQuestion);
  };

  const progressPercent = Math.max(0, Math.min(100, (secondsLeft / 180) * 100));

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-4 sm:py-5 space-y-3">
      {/* Clearly labeled Demo Testing Bar inside active 3-minute room */}
      {isDemoMode && (
        <div
          data-testid="room-demo-tools"
          className="rounded-2xl bg-[#6C63FF]/8 border border-[#6C63FF]/25 px-3 py-2 space-y-1.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span className="text-[11px] sm:text-xs font-semibold text-[#6C63FF] flex items-center gap-1.5">
              <FlaskConical className="w-3.5 h-3.5 shrink-0" />
              <span>
                Công cụ kiểm thử Demo · Tin nhắn mô phỏng cục bộ A ↔ B (không gửi tới thiết bị thật)
              </span>
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {demoCounterpartPersona && onSwitchDemoPersona && (
              <button
                type="button"
                data-testid="room-switch-persona-btn"
                onClick={() => onSwitchDemoPersona(demoCounterpartPersona)}
                className="min-h-[32px] px-2.5 sm:px-3 rounded-xl bg-[#6C63FF] text-white text-[11px] sm:text-xs font-semibold hover:bg-[#5B52EE]"
              >
                Chuyển sang vai {partner.name}
              </button>
            )}
            {onTogglePartnerDisconnect && (
              <button
                type="button"
                data-testid="room-toggle-disconnect-btn"
                onClick={() => onTogglePartnerDisconnect(partner.id)}
                className="min-h-[32px] px-2.5 sm:px-3 rounded-xl bg-white border border-[#E8EAF1] text-[11px] sm:text-xs font-semibold text-[#20243A] hover:border-[#6C63FF]"
              >
                {isPartnerDisconnected
                  ? 'Mô phỏng kết nối lại'
                  : 'Mô phỏng mất kết nối'}
              </button>
            )}
            {onSimulateInactivity && !showInactivityNudge && !isRoomClosed && (
              <button
                type="button"
                data-testid="room-simulate-inactivity-btn"
                onClick={onSimulateInactivity}
                className="min-h-[32px] px-2.5 sm:px-3 rounded-xl bg-white border border-[#E8EAF1] text-[11px] sm:text-xs font-semibold text-[#20243A] hover:border-[#6C63FF]"
              >
                Mô phỏng 30s chưa hoạt động
              </button>
            )}
            {onFastForwardRoomExpiry && !isRoomClosed && (
              <button
                type="button"
                data-testid="room-fast-forward-end-btn"
                onClick={onFastForwardRoomExpiry}
                className="min-h-[32px] px-2.5 sm:px-3 rounded-xl bg-white border border-[#6C63FF]/35 text-[11px] sm:text-xs font-semibold text-[#6C63FF] hover:bg-[#6C63FF]/5"
              >
                Mô phỏng hết 03:00
              </button>
            )}
          </div>
        </div>
      )}

      <div className="bg-white rounded-3xl border border-[#E8EAF1] shadow-xs overflow-hidden flex flex-col h-[calc(100dvh-8.5rem)] md:h-[calc(100dvh-10rem)] min-h-[540px]">
        {/* Header: BOTH Participants + Live Status + Independent 03:00 Timer + End Button */}
        <header className="shrink-0 bg-white border-b border-[#E8EAF1] px-4 sm:px-5 pt-3 pb-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0 sm:flex-1">
              <div
                data-testid="room-participants-avatars"
                className="flex items-center -space-x-2.5 shrink-0"
              >
                <SafeImage
                  src={viewerProfile.avatar}
                  alt={viewerProfile.name}
                  className="w-9 h-9 rounded-full object-cover object-top border-2 border-white shadow-xs"
                  fallbackLabel={viewerProfile.name}
                />
                <SafeImage
                  src={partner.avatar}
                  alt={partner.name}
                  className="w-10 h-10 rounded-full object-cover object-top border-2 border-white shadow-xs"
                  fallbackLabel={partner.name}
                />
              </div>

              <div className="min-w-0 flex-1">
                <p
                  data-testid="room-participants-names"
                  className="text-sm font-bold text-[#20243A] truncate"
                >
                  {viewerProfile.name} &amp; {partner.name}
                </p>
                <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                  {isPartnerDisconnected ? (
                    <span
                      data-testid="room-partner-status-badge"
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#F59E0B]/15 border border-[#F59E0B]/35 text-[11px] font-semibold text-[#9A5B13]"
                    >
                      <WifiOff className="w-3 h-3 shrink-0" />
                      <span>Mất kết nối</span>
                    </span>
                  ) : partnerPresence ? (
                    <PresenceBadge
                      presence={partnerPresence}
                      compact
                      showSimulatedLabel={isDemoMode}
                      testId="room-partner-status-badge"
                    />
                  ) : null}
                  <span className="text-[11px] text-[#747B91] truncate">
                    {mode === 'random' ? 'Bạn bè HUST' : 'Thử thách 3 phút'}
                    {isDemoMode ? ' · Demo' : ''}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
              <div
                data-testid="challenge-timer"
                aria-label="Đồng hồ thử thách còn lại"
                className={`px-3 py-1.5 rounded-xl font-mono text-sm font-bold tabular-nums flex items-center gap-1.5 whitespace-nowrap ${
                  secondsLeft <= 30
                    ? 'bg-[#F59E0B]/15 text-[#9A5B13]'
                    : 'bg-[#6C63FF]/10 text-[#6C63FF]'
                }`}
              >
                <Clock className="w-3.5 h-3.5 shrink-0" />
                <span>{formatCountdown(secondsLeft)}</span>
              </div>
              <button
                type="button"
                data-testid="end-challenge-btn"
                onClick={() => setShowEndConfirm(true)}
                className="min-h-[38px] px-3 rounded-xl border border-[#E8EAF1] text-xs font-semibold text-[#747B91] hover:text-[#B4233C] hover:border-[#FF6B81]/50 hover:bg-[#FFF5F7] transition-colors whitespace-nowrap"
              >
                Kết thúc thử thách
              </button>
              {onReportPartner && !isRoomClosed && (
                <button
                  type="button"
                  data-testid="room-report-partner-btn"
                  aria-label={`Báo cáo ${partner.name}`}
                  title={`Báo cáo ${partner.name}`}
                  onClick={onReportPartner}
                  className="min-w-[38px] min-h-[38px] px-2.5 rounded-xl border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 flex items-center justify-center gap-1 text-xs font-semibold transition-colors shrink-0"
                >
                  <Flag className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">Báo cáo</span>
                </button>
              )}
              {onBlockPartner && !isRoomClosed && (
                <button
                  type="button"
                  data-testid="room-block-partner-btn"
                  aria-label={`Chặn ${partner.name}`}
                  title={`Chặn ${partner.name}`}
                  onClick={() => setShowBlockConfirm(true)}
                  className="min-w-[38px] min-h-[38px] px-2.5 rounded-xl border border-[#FF6B81]/35 bg-[#FFF5F7] text-[#B4233C] hover:bg-[#FF6B81]/15 flex items-center justify-center gap-1 text-xs font-semibold transition-colors shrink-0"
                >
                  <Ban className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">Chặn</span>
                </button>
              )}
            </div>
          </div>

          <div className="mt-2.5 h-1.5 w-full rounded-full bg-[#E8EAF1] overflow-hidden">
            <div
              className={`h-full transition-all duration-500 ${
                secondsLeft <= 30 ? 'bg-[#F59E0B]' : 'bg-[#6C63FF]'
              }`}
              style={{ width: `${progressPercent}%` }}
            />
          </div>

          {/* Partner Disconnected Warning Banner */}
          {isPartnerDisconnected && (
            <div
              role="status"
              data-testid="partner-disconnected-banner"
              className="mt-2.5 rounded-2xl bg-[#F59E0B]/12 border border-[#F59E0B]/35 px-3.5 py-2.5 text-xs text-[#9A5B13] flex flex-wrap items-center justify-between gap-2"
            >
              <span className="flex items-center gap-2 font-medium">
                <WifiOff className="w-4 h-4 shrink-0" />
                <span>
                  {partner.name} tạm mất kết nối hoặc vừa rời khỏi phòng. Hệ thống không tạo tin nhắn giả — bạn có thể chờ kết nối lại hoặc kết thúc nhẹ nhàng.
                </span>
              </span>
              <button
                type="button"
                data-testid="end-room-from-disconnect-btn"
                onClick={() =>
                  onFinishChallenge(activeRoom.discussedTopics, 'partner_left')
                }
                className="min-h-[32px] px-3 rounded-lg bg-white border border-[#F59E0B]/40 text-xs font-semibold text-[#9A5B13] hover:bg-[#FFFBF2]"
              >
                Kết thúc phòng
              </button>
            </div>
          )}
        </header>

        {/* Shared Mission Card + 3 Selected Interest Topics */}
        <div className="shrink-0 px-4 sm:px-5 py-3 bg-[#F8F9FC] border-b border-[#E8EAF1]">
          <div className="bg-white rounded-2xl border border-[#E8EAF1] p-3.5 sm:p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-[#6C63FF] flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>Nhiệm vụ chung · {currentPrompt.category}</span>
                </span>
              </div>
              <button
                type="button"
                data-testid="change-question-btn"
                disabled={isRoomClosed}
                onClick={handleChangeQuestion}
                className="min-h-[36px] px-3 rounded-xl bg-[#F8F9FC] border border-[#E8EAF1] text-xs font-semibold text-[#20243A] flex items-center gap-1.5 hover:border-[#6C63FF]/50 disabled:opacity-50"
              >
                <RefreshCw className="w-3.5 h-3.5 text-[#6C63FF]" />
                <span>Đổi câu hỏi</span>
              </button>
            </div>

            <p
              data-testid="current-mission-question"
              className="font-display text-sm sm:text-base font-bold text-[#20243A] leading-snug"
            >
              {currentQuestionText}
            </p>

            {/* Shared Courses & Selected Interest Topics */}
            <div
              data-testid="room-selected-topics"
              className="flex flex-wrap items-center gap-1.5 pt-0.5"
            >
              <span className="text-[11px] font-semibold text-[#747B91] mr-0.5">
                Điểm chung:
              </span>
              {sharedCourses.map((course) => (
                <span
                  key={`course-${course}`}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-[#23B88A]/10 border border-[#23B88A]/25 text-[11px] font-semibold text-[#146C50]"
                >
                  <BookOpen className="w-3 h-3 shrink-0" />
                  <span>{course}</span>
                </span>
              ))}
              {selectedTopics
                .filter((topic) => !sharedCourses.includes(topic))
                .map((topic) => (
                  <span
                    key={topic}
                    className="px-2.5 py-0.5 rounded-lg bg-[#6C63FF]/8 border border-[#6C63FF]/20 text-[11px] font-semibold text-[#6C63FF]"
                  >
                    {topic}
                  </span>
                ))}
            </div>
          </div>
        </div>

        {/* Conversation Area */}
        <div
          data-testid="room-messages-area"
          className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-3 bg-[#F8F9FC]/60"
        >
          {activeRoom.messages.map((msg) => {
            if (msg.senderId === 'system') {
              return (
                <div key={msg.id} className="text-center py-0.5">
                  <span className="inline-block px-3 py-1 rounded-xl bg-white/80 border border-[#E8EAF1] text-[11px] text-[#747B91] leading-relaxed">
                    {msg.text}
                  </span>
                </div>
              );
            }
            const isMe = msg.senderId === activeViewerId;
            return (
              <div
                key={msg.id}
                data-testid={isMe ? 'room-msg-me' : 'room-msg-partner'}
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
                  {isMe ? `${viewerProfile.name} (Bạn)` : partner.name} ·{' '}
                  {formatClockTime(msg.createdAt)} · còn {msg.remainingLabel}
                </span>
              </div>
            );
          })}

          {/* Low-Pressure Starter Guidance Card BEFORE any user messages (eliminates empty middle void!) */}
          {!hasAnyUserMessage && !isRoomClosed && (
            <div
              data-testid="low-pressure-starter-card"
              className="mx-auto max-w-lg rounded-2xl bg-white border border-[#E8EAF1] p-4 shadow-2xs space-y-3"
            >
              <div className="flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-[#6C63FF]/10 text-[#6C63FF] flex items-center justify-center shrink-0">
                  <Lightbulb className="w-4 h-4" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-bold text-[#20243A]">
                    Không có đáp án đúng sai. Hãy bắt đầu bằng một câu đơn giản!
                  </p>
                  <p className="text-xs text-[#747B91] leading-relaxed">
                    Bạn có thể gõ tự do bên dưới hoặc chọn một gợi ý mở lời tự nguyện theo nhiệm vụ hiện tại (chỉ gửi khi bạn nhấn chọn).
                  </p>
                </div>
              </div>
              <div className="flex flex-col gap-1.5">
                {currentPrompt.quickReplies.map((reply) => (
                  <button
                    key={reply}
                    type="button"
                    data-testid="starter-suggestion-btn"
                    onClick={() => handleSendText(reply)}
                    className="text-left min-h-[38px] px-3.5 py-2 rounded-xl bg-[#F8F9FC] border border-[#E8EAF1] text-xs font-medium text-[#20243A] hover:border-[#6C63FF] hover:text-[#6C63FF] hover:bg-[#6C63FF]/4 transition-colors"
                  >
                    &ldquo;{reply}&rdquo;
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Gentle 30-Second Inactivity Nudge (optional, never auto-sends!) */}
          {showInactivityNudge && (
            <div
              role="status"
              data-testid="inactivity-nudge-card"
              className="mx-auto max-w-lg rounded-2xl bg-[#6C63FF]/6 border border-[#6C63FF]/25 p-3 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-start gap-2 flex-1 min-w-[200px]">
                  <Sparkles className="w-4 h-4 text-[#6C63FF] shrink-0 mt-0.5" />
                  <p className="text-xs text-[#20243A] leading-relaxed">
                    <strong>Gợi ý nhẹ (không bắt buộc):</strong> Đã khoảng 30 giây chưa có tin nhắn mới. Bạn có thể chọn nhanh một câu mở lời tự nguyện hoặc đổi sang nhiệm vụ khác nhé!
                  </p>
                </div>
                {!hasAnyUserMessage && (
                  <button
                    type="button"
                    onClick={handleChangeQuestion}
                    className="min-h-[32px] px-3 py-1 rounded-xl bg-white border border-[#E8EAF1] text-xs font-semibold text-[#6C63FF] hover:border-[#6C63FF] flex items-center gap-1 shrink-0"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Đổi câu hỏi khác</span>
                  </button>
                )}
              </div>
              {hasAnyUserMessage && (
                <div className="flex flex-wrap gap-1.5">
                  {currentPrompt.quickReplies.slice(0, 2).map((reply) => (
                    <button
                      key={`nudge-${reply}`}
                      type="button"
                      onClick={() => handleSendText(reply)}
                      className="min-h-[34px] px-3 py-1.5 rounded-xl bg-white border border-[#6C63FF]/30 text-xs font-medium text-[#20243A] hover:border-[#6C63FF] hover:text-[#6C63FF] text-left"
                    >
                      {reply}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={handleChangeQuestion}
                    className="min-h-[34px] px-3 py-1.5 rounded-xl bg-white border border-[#E8EAF1] text-xs font-semibold text-[#6C63FF] hover:border-[#6C63FF] flex items-center gap-1"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Đổi câu hỏi khác</span>
                  </button>
                </div>
              )}
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Voluntary Quick Reply Chips + Input Bar */}
        <div className="shrink-0 bg-white border-t border-[#E8EAF1] px-4 py-3 space-y-2.5">
          {isRoomClosed ? (
            <div
              data-testid="room-closed-notice"
              className="rounded-xl bg-[#F8F9FC] border border-[#E8EAF1] px-4 py-3 text-xs text-[#747B91] text-center"
            >
              Phiên thử thách 3 phút đã khép lại nên không thể gửi thêm tin nhắn.
            </div>
          ) : (
            <>
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                <span className="text-[11px] font-semibold text-[#747B91] whitespace-nowrap shrink-0 mr-0.5">
                  Gợi ý nhanh:
                </span>
                {currentPrompt.quickReplies.map((reply) => (
                  <button
                    key={reply}
                    type="button"
                    onClick={() => handleSendText(reply)}
                    className="min-h-[34px] px-3 rounded-full bg-[#F8F9FC] border border-[#E8EAF1] text-xs font-medium text-[#20243A] whitespace-nowrap shrink-0 hover:border-[#6C63FF] hover:text-[#6C63FF] transition-colors"
                  >
                    {reply}
                  </button>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSendText(inputText);
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  data-testid="room-message-input"
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder="Nhập tin nhắn ngắn của bạn..."
                  aria-label="Nhập tin nhắn thử thách"
                  maxLength={500}
                  className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm text-[#20243A] focus:outline-none focus:border-[#6C63FF]"
                />
                <button
                  type="submit"
                  data-testid="room-send-btn"
                  disabled={!inputText.trim()}
                  aria-label="Gửi tin nhắn"
                  className="min-w-[44px] min-h-[44px] px-4 rounded-xl bg-[#6C63FF] text-white flex items-center justify-center gap-1.5 text-sm font-semibold hover:bg-[#5B52EE] disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <Send className="w-4 h-4 shrink-0" />
                  <span className="hidden sm:inline">Gửi</span>
                </button>
              </form>
            </>
          )}
        </div>
      </div>

      {/* Short Confirmation Dialog before ending challenge early */}
      {showEndConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Xác nhận kết thúc thử thách"
          data-testid="confirm-end-challenge-modal"
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm bg-white rounded-3xl border border-[#E8EAF1] p-6 shadow-xl space-y-4">
            <div className="space-y-1.5">
              <h2 className="font-display text-lg font-bold text-[#20243A]">
                Bạn muốn kết thúc thử thách sớm?
              </h2>
              <p className="text-sm text-[#747B91] leading-relaxed">
                Phòng trò chuyện 3 phút sẽ khép lại đồng bộ ở cả hai phía và chuyển sang màn hình tổng kết. Bạn vẫn có thể chọn riêng tư có muốn tiếp tục kết nối với {partner.name} hay không.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                data-testid="confirm-end-challenge-cancel-btn"
                onClick={() => setShowEndConfirm(false)}
                className="min-h-[44px] rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm font-semibold text-[#20243A] hover:border-[#6C63FF]"
              >
                Tiếp tục nói chuyện
              </button>
              <button
                type="button"
                data-testid="confirm-end-challenge-yes-btn"
                onClick={() => {
                  setShowEndConfirm(false);
                  onFinishChallenge(activeRoom.discussedTopics, 'ended_early');
                }}
                className="min-h-[44px] rounded-2xl bg-[#6C63FF] text-white text-sm font-semibold hover:bg-[#5B52EE]"
              >
                Xác nhận kết thúc
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Dialog before blocking partner during active 3-minute room */}
      {showBlockConfirm && onBlockPartner && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Xác nhận chặn ${partner.name}`}
          data-testid="confirm-room-block-modal"
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm bg-white rounded-3xl border border-[#E8EAF1] p-6 shadow-xl space-y-4">
            <div className="space-y-1.5">
              <h2 className="font-display text-lg font-bold text-[#20243A]">
                Chặn {partner.name} ngay bây giờ?
              </h2>
              <p className="text-sm text-[#747B91] leading-relaxed">
                Phòng trò chuyện 3 phút hiện tại sẽ kết thúc ngay lập tức và hai bên sẽ không thể tiếp tục nhắn tin, kết bạn hoặc mời thử thách 3 phút cho nhau.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                data-testid="confirm-room-block-cancel-btn"
                onClick={() => setShowBlockConfirm(false)}
                className="min-h-[44px] rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm font-semibold text-[#20243A]"
              >
                Hủy
              </button>
              <button
                type="button"
                data-testid="confirm-room-block-submit-btn"
                onClick={() => {
                  setShowBlockConfirm(false);
                  onBlockPartner();
                }}
                className="min-h-[44px] rounded-2xl bg-[#D92D4A] text-white text-sm font-semibold hover:bg-[#B4233C]"
              >
                Chặn người dùng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

interface ChallengeResultScreenProps {
  viewerProfile: StudentProfile;
  partner: StudentProfile;
  myInterests: string[];
  completedRoom: InstantChallengeRoom | null;
  discussedTopics: string[];
  activeViewerId: string;
  nowMs: number;
  isAlreadyFriends: boolean;
  isDemoMode?: boolean;
  demoCounterpartPersona?: DemoPersonaId;
  demoBarNode?: React.ReactNode;
  canRetryInvite: boolean;
  retryDisabledReason?: string;
  onSubmitConnectionDecision: (choice: ConnectionDecisionChoice) => void;
  onSwitchDemoPersona?: (persona: DemoPersonaId) => void;
  onDemoFastForwardDecisionTimeout?: () => void;
  onOpenChat: () => void;
  onRetryChallenge: () => void;
  onBackToFriends: () => void;
  onReportPartner?: () => void;
  onBlockPartner?: () => void;
}

export const ChallengeResultScreen: React.FC<ChallengeResultScreenProps> = ({
  viewerProfile,
  partner,
  myInterests,
  completedRoom,
  discussedTopics,
  activeViewerId,
  nowMs,
  isAlreadyFriends,
  isDemoMode = false,
  demoCounterpartPersona,
  demoBarNode,
  canRetryInvite,
  retryDisabledReason,
  onSubmitConnectionDecision,
  onSwitchDemoPersona,
  onDemoFastForwardDecisionTimeout,
  onOpenChat,
  onRetryChallenge,
  onBackToFriends,
  onReportPartner,
  onBlockPartner,
}) => {
  const shared = getSharedInterests(myInterests, partner.interests);
  const isCompletedFull = completedRoom?.endedReason === 'completed';
  const isEndedByBlock = completedRoom?.endedReason === 'blocked';
  const endedByPartner =
    Boolean(completedRoom?.endedByUserId) &&
    completedRoom?.endedByUserId !== activeViewerId &&
    !isCompletedFull &&
    !isEndedByBlock;

  const actualDurationSec = completedRoom
    ? getRoomActualDurationSeconds(completedRoom, nowMs)
    : 180;
  const userMessageCount = completedRoom
    ? completedRoom.messages.filter((m) => m.senderId !== 'system').length
    : 0;
  const performedQuestions =
    completedRoom && completedRoom.discussedQuestions?.length > 0
      ? completedRoom.discussedQuestions
      : [
          CHALLENGE_PROMPTS[
            completedRoom
              ? completedRoom.promptIndex % CHALLENGE_PROMPTS.length
              : 0
          ].question,
        ];
  const topicsToShow =
    completedRoom && completedRoom.discussedTopics.length > 0
      ? completedRoom.discussedTopics
      : discussedTopics.length > 0
        ? discussedTopics
        : ['Điểm chung'];
  const selectedInterestTopics =
    completedRoom && completedRoom.selectedTopics?.length > 0
      ? completedRoom.selectedTopics
      : shared.slice(0, 3);

  const privateDecision = getPrivateDecisionView(
    completedRoom,
    activeViewerId,
    nowMs
  );
  const wasFriendsBeforeRoom = Boolean(completedRoom?.wasAlreadyFriends);
  const needsPrivateDecision =
    !isEndedByBlock &&
    !wasFriendsBeforeRoom &&
    (!isAlreadyFriends || privateDecision.outcome === 'mutual_connected');
  const canOpenDirectMessagesNow =
    !isEndedByBlock &&
    (isAlreadyFriends || privateDecision.outcome === 'mutual_connected');

  return (
    <div
      data-testid="challenge-result-screen"
      className="max-w-2xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-5"
    >
      {demoBarNode}

      {/* Completion / Early-End Summary Hero */}
      <div className="bg-white rounded-3xl border border-[#E8EAF1] p-6 sm:p-7 text-center shadow-xs space-y-3">
        <div className="flex items-center justify-center -space-x-2.5">
          <SafeImage
            src={viewerProfile.avatar}
            alt={viewerProfile.name}
            className="w-12 h-12 rounded-2xl object-cover object-top border-2 border-white shadow-xs"
            fallbackLabel={viewerProfile.name}
          />
          <SafeImage
            src={partner.avatar}
            alt={partner.name}
            className="w-12 h-12 rounded-2xl object-cover object-top border-2 border-white shadow-xs"
            fallbackLabel={partner.name}
          />
        </div>

        <div className="flex justify-center">
          <span
            data-testid="result-completion-badge"
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-semibold border ${
              isCompletedFull
                ? 'bg-[#23B88A]/12 text-[#146C50] border-[#23B88A]/35'
                : 'bg-[#6C63FF]/10 text-[#6C63FF] border-[#6C63FF]/25'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>
              {isCompletedFull
                ? 'Hoàn thành trọn vẹn 03:00'
                : isEndedByBlock
                  ? 'Phiên trò chuyện đã khép lại'
                  : endedByPartner
                    ? `${partner.name} đã kết thúc phiên sớm`
                    : 'Đã kết thúc thử thách sớm'}
            </span>
          </span>
        </div>

        <h1 className="font-display text-xl sm:text-2xl font-bold text-[#20243A] leading-snug">
          {isCompletedFull
            ? `Bạn và ${partner.name} đã hoàn thành thử thách trò chuyện 3 phút!`
            : `Phiên trò chuyện 3 phút với ${partner.name} đã khép lại`}
        </h1>

        <p
          data-testid="result-summary-description"
          className="text-sm text-[#747B91] leading-relaxed max-w-lg mx-auto"
        >
          {isEndedByBlock
            ? 'Phiên trò chuyện đã kết thúc và hiện không thể tiếp tục liên hệ hoặc gửi tin nhắn cho tài khoản này.'
            : wasFriendsBeforeRoom
              ? 'Mỗi cuộc trò chuyện dù dài hay ngắn đều là một bước gắn kết thoải mái — không chấm điểm, không áp lực. Hai bạn đã là bạn bè trên UNION HUST và có thể tiếp tục nhắn tin bất cứ lúc nào.'
              : 'Mỗi cuộc trò chuyện 3 phút là cơ hội làm quen nhẹ nhàng — không chấm điểm, không áp lực. Bên dưới bạn có thể chọn riêng tư có muốn tiếp tục kết nối hay không.'}
        </p>

        {/* Clean Session Metrics (Actual Duration, Messages, Missions) */}
        <div className="grid grid-cols-3 gap-2.5 pt-2">
          <div
            data-testid="result-actual-duration"
            className="rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] p-3 text-center"
          >
            <p className="text-[11px] font-semibold text-[#747B91]">
              Thời lượng thực tế
            </p>
            <p className="mt-1 font-mono text-base font-bold text-[#6C63FF] tabular-nums">
              {formatCountdown(actualDurationSec)}
            </p>
            <p className="text-[11px] text-[#747B91]">
              {formatVietnameseDuration(actualDurationSec)}
            </p>
          </div>
          <div className="rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] p-3 text-center">
            <p className="text-[11px] font-semibold text-[#747B91]">
              Nhiệm vụ đã mở
            </p>
            <p className="mt-1 font-mono text-base font-bold text-[#20243A] tabular-nums">
              {performedQuestions.length}
            </p>
            <p className="text-[11px] text-[#747B91]">nhiệm vụ HUST</p>
          </div>
          <div className="rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] p-3 text-center">
            <p className="text-[11px] font-semibold text-[#747B91]">
              Tin nhắn trao đổi
            </p>
            <p className="mt-1 font-mono text-base font-bold text-[#20243A] tabular-nums">
              {userMessageCount}
            </p>
            <p className="text-[11px] text-[#747B91]">tin nhắn</p>
          </div>
        </div>
      </div>

      {/* Đợt 7 & Đợt 10.1: Private Post-Challenge Connection Decision Card */}
      {needsPrivateDecision && (
        <section
          data-testid="private-connection-decision-card"
          data-outcome={privateDecision.outcome}
          className={`rounded-3xl border p-5 sm:p-6 shadow-xs space-y-4 ${
            privateDecision.outcome === 'mutual_connected'
              ? 'bg-[#23B88A]/8 border-[#23B88A]/35'
              : privateDecision.outcome === 'waiting_privately'
                ? 'bg-[#6C63FF]/[0.04] border-[#6C63FF]/35'
                : privateDecision.outcome === 'closed_politely'
                  ? 'bg-[#F8F7FF] border-[#6C63FF]/25'
                  : privateDecision.outcome === 'timed_out'
                    ? 'bg-[#F8F9FC] border-[#D8DCEB]'
                    : 'bg-white border-[#6C63FF]/30'
          }`}
        >
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="flex items-start gap-3 flex-1 min-w-[220px]">
              <div
                className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                  privateDecision.outcome === 'mutual_connected'
                    ? 'bg-[#23B88A] text-white'
                    : privateDecision.outcome === 'waiting_privately'
                      ? 'bg-[#6C63FF] text-white'
                      : 'bg-[#6C63FF]/12 text-[#6C63FF]'
                }`}
              >
                {privateDecision.outcome === 'mutual_connected' ? (
                  <HeartHandshake className="w-5 h-5" />
                ) : privateDecision.outcome === 'waiting_privately' ||
                  privateDecision.outcome === 'timed_out' ? (
                  <Clock className="w-5 h-5" />
                ) : privateDecision.outcome === 'closed_politely' ? (
                  <ShieldCheck className="w-5 h-5" />
                ) : (
                  <Lock className="w-5 h-5" />
                )}
              </div>
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    data-testid="decision-outcome-badge"
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg text-[11px] font-semibold border ${
                      privateDecision.outcome === 'mutual_connected'
                        ? 'bg-[#23B88A]/15 text-[#146C50] border-[#23B88A]/35'
                        : privateDecision.outcome === 'waiting_privately'
                          ? 'bg-[#6C63FF]/12 text-[#5E54EE] border-[#6C63FF]/30'
                          : privateDecision.outcome === 'closed_politely'
                            ? 'bg-white text-[#5E54EE] border-[#6C63FF]/25'
                            : privateDecision.outcome === 'timed_out'
                              ? 'bg-white text-[#5C6378] border-[#D8DCEB]'
                              : 'bg-[#6C63FF]/8 text-[#6C63FF] border-[#6C63FF]/20'
                    }`}
                  >
                    {privateDecision.outcome === 'mutual_connected'
                      ? 'Kết nối thành công'
                      : privateDecision.outcome === 'waiting_privately'
                        ? 'Đang chờ quyết định'
                        : privateDecision.outcome === 'closed_politely'
                          ? 'Chưa hình thành kết nối'
                          : privateDecision.outcome === 'timed_out'
                            ? 'Đã hết thời gian chờ'
                            : 'Quyết định riêng tư'}
                  </span>
                  {(privateDecision.outcome === 'undecided' ||
                    privateDecision.outcome === 'waiting_privately') &&
                    privateDecision.remainingDecisionSec > 0 && (
                      <span
                        data-testid="decision-countdown-badge"
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-white border border-[#6C63FF]/25 text-[11px] font-mono font-semibold text-[#5E54EE] tabular-nums"
                      >
                        <Clock className="w-3 h-3 shrink-0" />
                        <span>
                          Còn {formatCountdown(privateDecision.remainingDecisionSec)}
                        </span>
                      </span>
                    )}
                </div>

                <h2
                  data-testid="private-decision-heading"
                  className="font-display text-base sm:text-lg font-bold text-[#20243A]"
                >
                  {privateDecision.outcome === 'mutual_connected'
                    ? 'Kết nối thành công! Cả hai cùng muốn tiếp tục kết nối'
                    : privateDecision.outcome === 'waiting_privately'
                      ? 'Đang chờ quyết định kết nối'
                      : privateDecision.outcome === 'closed_politely'
                        ? 'Hai bạn chưa có sự đồng thuận để tiếp tục kết nối'
                        : privateDecision.outcome === 'timed_out'
                          ? 'Đã hết thời gian chờ · Phiên kết nối đã khép lại'
                          : `Bạn có muốn tiếp tục kết nối với ${partner.name}?`}
                </h2>
                <p
                  data-testid="private-decision-status-text"
                  className="text-xs sm:text-sm text-[#5C6378] leading-relaxed"
                >
                  {privateDecision.outcome === 'mutual_connected'
                    ? `Bạn và ${partner.name} đều chọn tiếp tục kết nối. Hệ thống đã tự động kết bạn và mở khóa Nhắn tin 1-1 cho cả hai!`
                    : privateDecision.outcome === 'waiting_privately'
                      ? `Lựa chọn riêng tư của bạn đã được ghi nhận và luôn được giữ kín. Khi đối phương hoàn tất lựa chọn hoặc hết thời hạn 03:00, hệ thống sẽ cập nhật kết quả cuối cùng và gửi thông báo cho bạn. Bạn có thể rời màn hình này mà không làm mất quyết định đã gửi.`
                      : privateDecision.outcome === 'closed_politely'
                        ? 'Hai bạn chưa có sự đồng thuận để tiếp tục kết nối sau thử thách 3 phút này. Phiên kết nối đã khép lại nhẹ nhàng, không tự động kết bạn và lựa chọn riêng tư của từng người luôn được giữ kín.'
                        : privateDecision.outcome === 'timed_out'
                          ? 'Đã hết thời hạn chờ 03:00 kể từ khi kết thúc phiên trò chuyện nên phiên kết nối đã tự động khép lại. Hai bạn chưa kết nối ở phiên này và lựa chọn riêng tư của mỗi người luôn được giữ kín.'
                          : 'Lựa chọn này hoàn toàn riêng tư — đối phương sẽ không biết lựa chọn của bạn nếu hai người không cùng đồng ý. Chỉ khi cả hai cùng đồng ý thì mới tự động kết bạn và mở khóa Nhắn tin.'}
                </p>
              </div>
            </div>
          </div>

          {privateDecision.outcome === 'undecided' && (
            <div className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  data-testid="decision-connect-btn"
                  onClick={() => onSubmitConnectionDecision('connect')}
                  className="min-h-[48px] px-4 rounded-2xl bg-[#6C63FF] text-white text-sm font-semibold hover:bg-[#5B52EE] shadow-xs flex items-center justify-center gap-2 transition-colors"
                >
                  <HeartHandshake className="w-4 h-4 shrink-0" />
                  <span>Muốn tiếp tục kết nối</span>
                </button>
                <button
                  type="button"
                  data-testid="decision-pass-btn"
                  onClick={() => onSubmitConnectionDecision('pass')}
                  className="min-h-[48px] px-4 rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm font-semibold text-[#5C6378] hover:text-[#20243A] hover:bg-white transition-colors"
                >
                  Cảm ơn &amp; hẹn dịp khác
                </button>
              </div>
              {isDemoMode && onDemoFastForwardDecisionTimeout && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    data-testid="demo-fast-forward-decision-timeout-btn"
                    onClick={onDemoFastForwardDecisionTimeout}
                    className="min-h-[32px] px-3 rounded-xl bg-[#6C63FF]/8 border border-[#6C63FF]/25 text-[#5E54EE] text-xs font-semibold hover:bg-[#6C63FF]/15 inline-flex items-center gap-1.5"
                  >
                    <FlaskConical className="w-3.5 h-3.5" />
                    <span>Mô phỏng hết 3 phút chờ</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {privateDecision.outcome === 'waiting_privately' && (
            <div
              data-testid="decision-waiting-state"
              className="rounded-2xl bg-white border border-[#6C63FF]/25 px-4 py-3.5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#5E54EE]">
                  Đang chờ quyết định kết nối · Không tiết lộ lựa chọn riêng tư của từng người
                </span>
                <button
                  type="button"
                  data-testid="decision-waiting-leave-btn"
                  onClick={onBackToFriends}
                  className="min-h-[34px] px-3 rounded-xl bg-[#F8F9FC] border border-[#E8EAF1] text-xs font-semibold text-[#20243A] hover:border-[#6C63FF] transition-colors"
                >
                  Tiếp tục khám phá trong lúc chờ
                </button>
              </div>

              {isDemoMode && (
                <div className="pt-2 border-t border-[#E8EAF1] flex flex-wrap items-center gap-2">
                  {demoCounterpartPersona && onSwitchDemoPersona && (
                    <button
                      type="button"
                      data-testid="result-switch-persona-btn"
                      onClick={() => onSwitchDemoPersona(demoCounterpartPersona)}
                      className="min-h-[36px] px-3.5 rounded-xl bg-[#6C63FF] text-white text-xs font-semibold hover:bg-[#5B52EE] inline-flex items-center gap-1.5"
                    >
                      <ArrowLeftRight className="w-3.5 h-3.5" />
                      <span>Chuyển sang vai {partner.name} để chọn</span>
                    </button>
                  )}
                  {onDemoFastForwardDecisionTimeout && (
                    <button
                      type="button"
                      data-testid="demo-fast-forward-decision-timeout-btn"
                      onClick={onDemoFastForwardDecisionTimeout}
                      className="min-h-[36px] px-3.5 rounded-xl bg-[#6C63FF]/10 border border-[#6C63FF]/30 text-[#5E54EE] text-xs font-semibold hover:bg-[#6C63FF]/15 inline-flex items-center gap-1.5"
                    >
                      <FlaskConical className="w-3.5 h-3.5" />
                      <span>Mô phỏng hết 3 phút chờ</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {privateDecision.outcome === 'closed_politely' && (
            <div
              data-testid="decision-closed-politely-state"
              className="rounded-2xl bg-white border border-[#E8EAF1] px-4 py-3.5 flex flex-wrap items-center justify-between gap-2.5"
            >
              <span className="text-xs text-[#5C6378] leading-relaxed">
                Mục Nhắn tin 1-1 không được mở khóa và hai bạn chưa kết bạn. Bạn có thể tiếp tục khám phá những người bạn HUST hợp gu khác.
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="decision-closed-discover-btn"
                  onClick={onBackToFriends}
                  className="min-h-[36px] px-3.5 rounded-xl bg-[#6C63FF] text-white text-xs font-semibold hover:bg-[#5B52EE] inline-flex items-center gap-1.5"
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>Tiếp tục khám phá</span>
                </button>
                {isDemoMode && demoCounterpartPersona && onSwitchDemoPersona && (
                  <button
                    type="button"
                    data-testid="result-switch-persona-btn"
                    onClick={() => onSwitchDemoPersona(demoCounterpartPersona)}
                    className="min-h-[36px] px-3 rounded-xl bg-white border border-[#E8EAF1] text-xs font-semibold text-[#6C63FF] hover:border-[#6C63FF] inline-flex items-center gap-1.5"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                    <span>Xem phía {partner.name}</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {privateDecision.outcome === 'timed_out' && (
            <div
              data-testid="decision-timed-out-state"
              className="rounded-2xl bg-white border border-[#E8EAF1] px-4 py-3.5 flex flex-wrap items-center justify-between gap-2.5"
            >
              <span className="text-xs text-[#5C6378] leading-relaxed">
                Phiên kết nối đã khép lại do hết thời hạn chờ 03:00. Không có quan hệ bạn bè nào được tạo tự động.
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="decision-timeout-discover-btn"
                  onClick={onBackToFriends}
                  className="min-h-[36px] px-3.5 rounded-xl bg-[#6C63FF] text-white text-xs font-semibold hover:bg-[#5B52EE] inline-flex items-center gap-1.5"
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>Tiếp tục khám phá</span>
                </button>
                {isDemoMode && demoCounterpartPersona && onSwitchDemoPersona && (
                  <button
                    type="button"
                    data-testid="result-switch-persona-btn"
                    onClick={() => onSwitchDemoPersona(demoCounterpartPersona)}
                    className="min-h-[36px] px-3 rounded-xl bg-white border border-[#E8EAF1] text-xs font-semibold text-[#6C63FF] hover:border-[#6C63FF] inline-flex items-center gap-1.5"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                    <span>Xem phía {partner.name}</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {privateDecision.outcome === 'mutual_connected' && (
            <div
              data-testid="decision-mutual-connected-state"
              className="flex flex-wrap items-center gap-2.5"
            >
              <button
                type="button"
                data-testid="result-continue-chat-btn"
                onClick={onOpenChat}
                className="flex-1 min-h-[48px] px-4 py-2.5 rounded-2xl bg-[#23B88A] text-white text-sm font-semibold hover:bg-[#1FA37A] flex items-center justify-center gap-2 shadow-xs leading-snug text-center"
              >
                <MessageSquare className="w-4 h-4 shrink-0" />
                <span>Nhắn tin với {partner.name}</span>
              </button>
              {isDemoMode && demoCounterpartPersona && onSwitchDemoPersona && (
                <button
                  type="button"
                  data-testid="result-switch-persona-btn"
                  onClick={() => onSwitchDemoPersona(demoCounterpartPersona)}
                  className="min-h-[48px] px-4 rounded-2xl bg-white border border-[#23B88A]/40 text-xs font-semibold text-[#146C50] hover:bg-[#23B88A]/10 inline-flex items-center gap-1.5"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                  <span>Kiểm tra phía {partner.name}</span>
                </button>
              )}
            </div>
          )}
        </section>
      )}

      {/* Performed Missions & Topics Card */}
      <div className="bg-white rounded-3xl border border-[#E8EAF1] p-5 sm:p-6 space-y-4 shadow-xs">
        <div>
          <h2 className="text-xs font-semibold text-[#747B91]">
            Nhiệm vụ đã thực hiện trong phiên
          </h2>
          <ul
            data-testid="result-performed-missions"
            className="mt-2 space-y-2"
          >
            {performedQuestions.map((question, idx) => (
              <li
                key={`${idx}-${question}`}
                className="rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] px-3.5 py-2.5 text-sm text-[#20243A] leading-relaxed"
              >
                {question}
              </li>
            ))}
          </ul>
        </div>

        <div className="border-t border-[#E8EAF1] pt-4 flex flex-wrap gap-4 justify-between">
          <div>
            <h2 className="text-xs font-semibold text-[#747B91]">
              Nhóm chủ đề đã trao đổi
            </h2>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {topicsToShow.map((topic) => (
                <span
                  key={topic}
                  className="px-3 py-1 rounded-xl bg-[#F8F9FC] border border-[#E8EAF1] text-xs font-medium text-[#20243A]"
                >
                  {topic}
                </span>
              ))}
            </div>
          </div>

          {selectedInterestTopics.length > 0 && (
            <div>
              <h2 className="text-xs font-semibold text-[#747B91]">
                Điểm chung của phiên
              </h2>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {selectedInterestTopics.map((tag) => (
                  <span
                    key={tag}
                    className="px-3 py-1 rounded-xl bg-[#6C63FF]/8 border border-[#6C63FF]/20 text-xs font-semibold text-[#6C63FF]"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Retry Eligibility Helper Note if Retry is currently disabled */}
      {!canRetryInvite && retryDisabledReason && (
        <p
          data-testid="result-retry-disabled-note"
          className="text-xs text-[#747B91] bg-white border border-[#E8EAF1] rounded-2xl px-4 py-3 leading-relaxed"
        >
          <strong>Thử thách lại:</strong> {retryDisabledReason}
        </p>
      )}

      {/* Post-Challenge Navigation Actions */}
      {isEndedByBlock ? (
        <div className="pt-1 flex justify-center">
          <button
            type="button"
            data-testid="result-back-to-friends-btn"
            onClick={onBackToFriends}
            className="min-h-[48px] px-6 rounded-2xl bg-[#6C63FF] text-white text-sm font-semibold flex items-center justify-center gap-1.5 hover:bg-[#5B52EE]"
          >
            <Users className="w-4 h-4 shrink-0" />
            <span>Quay lại Khám phá</span>
          </button>
        </div>
      ) : (
        <div className="space-y-3 pt-1">
          <div
            className={`grid grid-cols-1 ${
              canOpenDirectMessagesNow && wasFriendsBeforeRoom
                ? 'sm:grid-cols-3'
                : 'sm:grid-cols-2'
            } gap-2.5`}
          >
            {canOpenDirectMessagesNow && wasFriendsBeforeRoom && (
              <button
                type="button"
                data-testid="result-continue-chat-btn"
                onClick={onOpenChat}
                className="min-h-[48px] px-4 rounded-2xl bg-[#6C63FF] text-white text-sm font-semibold flex items-center justify-center gap-1.5 hover:bg-[#5B52EE]"
              >
                <MessageSquare className="w-4 h-4 shrink-0" />
                <span>Tiếp tục nhắn tin</span>
              </button>
            )}

            <button
              type="button"
              data-testid="result-retry-challenge-btn"
              disabled={!canRetryInvite}
              onClick={onRetryChallenge}
              className="min-h-[48px] px-4 rounded-2xl bg-white border border-[#6C63FF]/40 text-sm font-semibold text-[#6C63FF] flex items-center justify-center gap-1.5 hover:bg-[#6C63FF]/6 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <RotateCcw className="w-4 h-4 shrink-0" />
              <span>Thử thách 3 phút lại</span>
            </button>

            <button
              type="button"
              data-testid="result-back-to-friends-btn"
              onClick={onBackToFriends}
              className="min-h-[48px] px-4 rounded-2xl bg-white border border-[#E8EAF1] text-sm font-semibold text-[#20243A] flex items-center justify-center gap-1.5 hover:border-[#6C63FF]"
            >
              <Users className="w-4 h-4 shrink-0" />
              <span>Quay lại Khám phá</span>
            </button>
          </div>

          {/* Safety Actions Row: Report & Block */}
          {(onReportPartner || onBlockPartner) && (
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              {onReportPartner && (
                <button
                  type="button"
                  data-testid="result-report-btn"
                  onClick={onReportPartner}
                  className="min-h-[36px] px-3 rounded-xl text-xs font-semibold text-[#747B91] hover:text-amber-700 hover:bg-amber-50 inline-flex items-center gap-1.5 transition-colors"
                >
                  <Flag className="w-3.5 h-3.5" />
                  <span>Báo cáo trải nghiệm không an toàn</span>
                </button>
              )}
              {onBlockPartner && (
                <button
                  type="button"
                  data-testid="result-block-btn"
                  onClick={onBlockPartner}
                  className="min-h-[36px] px-3 rounded-xl text-xs font-semibold text-[#747B91] hover:text-[#B4233C] hover:bg-[#FFF5F7] inline-flex items-center gap-1.5 transition-colors"
                >
                  <Ban className="w-3.5 h-3.5" />
                  <span>Chặn {partner.name}</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
