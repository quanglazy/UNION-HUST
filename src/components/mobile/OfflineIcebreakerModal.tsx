import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Flag,
  MessageSquareHeart,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Timer,
  X,
} from 'lucide-react';
import { CHALLENGE_PROMPTS } from '../../data/mockData';
import {
  OfflineIcebreakerCard,
  SafetyReportRecord,
  StudentProfile,
} from '../../types/union';
import {
  buildPersonalizedPromptQuestion,
  getSharedCourses,
  pickInitialPromptIndex,
  selectTopChallengeTopics,
} from '../../utils/presenceInviteLogic';
import { getSharedInterests } from '../../utils/unionLogic';
import { formatRequestTimestamp } from '../../utils/friendshipLogic';

// ── 1. Composer Modal: Send an Offline Icebreaker Card ───────────────────────

interface OfflineIcebreakerComposerModalProps {
  me: StudentProfile;
  target: StudentProfile;
  targetStatusLabel: string;
  onSend: (payload: {
    question: string;
    category: string;
    sharedBasis?: string;
    senderAnswer: string;
  }) => void;
  onClose: () => void;
}

export const OfflineIcebreakerComposerModal: React.FC<
  OfflineIcebreakerComposerModalProps
> = ({ me, target, targetStatusLabel, onSend, onClose }) => {
  const sharedCourses = useMemo(
    () => getSharedCourses(me.courses, target.courses),
    [me.courses, target.courses]
  );
  const sharedInterests = useMemo(
    () => getSharedInterests(me.interests, target.interests),
    [me.interests, target.interests]
  );
  const selectedTopics = useMemo(
    () =>
      selectTopChallengeTopics(
        me.interests,
        target.interests,
        [],
        3,
        me.courses || [],
        target.courses || []
      ),
    [me.interests, target.interests, me.courses, target.courses]
  );

  const initialIdx = useMemo(
    () => pickInitialPromptIndex(CHALLENGE_PROMPTS, selectedTopics),
    [selectedTopics]
  );

  const [promptIndex, setPromptIndex] = useState<number>(initialIdx);
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState<string | null>(null);

  const activePrompt = CHALLENGE_PROMPTS[promptIndex % CHALLENGE_PROMPTS.length];
  const activeQuestion = buildPersonalizedPromptQuestion(
    activePrompt,
    sharedCourses
  );

  const sharedBasis = useMemo(() => {
    if (sharedCourses.length > 0 && sharedInterests.length > 0) {
      return `Chung môn ${sharedCourses[0]} · ${sharedInterests[0]}`;
    }
    if (sharedCourses.length > 0) {
      return `Cùng học môn ${sharedCourses[0]}`;
    }
    if (sharedInterests.length > 0) {
      return `Chung sở thích ${sharedInterests.slice(0, 2).join(', ')}`;
    }
    return `Cùng sinh viên HUST`;
  }, [sharedCourses, sharedInterests]);

  const handleCycleQuestion = () => {
    setPromptIndex((prev) => (prev + 1) % CHALLENGE_PROMPTS.length);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = answer.trim();
    if (clean.length < 2) {
      setError('Hãy viết câu trả lời ngắn của bạn (tối thiểu 2 ký tự) để đối phương dễ bắt chuyện hơn.');
      return;
    }
    setError(null);
    onSend({
      question: activeQuestion,
      category: activePrompt.category,
      sharedBasis,
      senderAnswer: clean,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Gửi thẻ câu hỏi mở lời"
    >
      <div className="w-full max-w-[460px] rounded-[26px] bg-white border border-purple-100 shadow-[0_24px_60px_rgba(30,27,75,0.28)] overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="bg-gradient-to-r from-[#6C63FF] via-[#7A72FF] to-[#8C84FF] px-5 py-4 text-white flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={target.avatar}
              alt={target.name}
              className="w-11 h-11 rounded-2xl object-cover ring-2 ring-white/40 shrink-0"
            />
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-white/85 flex items-center gap-1">
                <MessageSquareHeart className="w-3.5 h-3.5" />
                Thẻ câu hỏi mở lời ({targetStatusLabel})
              </p>
              <h3 className="text-[16px] font-bold truncate mt-0.5">
                Gửi tới {target.name}
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại gửi thẻ mở lời"
            className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center text-white transition shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="rounded-2xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-[12px] text-slate-600 leading-relaxed">
            <span className="font-semibold text-slate-800">{target.name}</span>{' '}
            hiện không ở trạng thái nhận trò chuyện tức thời. Gửi một thẻ câu hỏi kèm câu trả lời ngắn của bạn để{' '}
            <span className="font-semibold text-[#5E54EE]">
              đối phương xem và phản hồi khi quay lại ứng dụng
            </span>
            .
          </div>

          {/* Question Card */}
          <div className="rounded-2xl bg-[#F6F5FF] border border-purple-200 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white text-[#5E54EE] border border-purple-100 text-[11px] font-bold">
                  <Sparkles className="w-3 h-3" />
                  {activePrompt.category}
                </span>
                <span className="text-[11px] font-semibold text-slate-500">
                  {sharedBasis}
                </span>
              </div>
              <button
                type="button"
                onClick={handleCycleQuestion}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white text-[11.5px] font-bold text-[#6C63FF] border border-purple-200 hover:bg-purple-50 transition"
              >
                <RefreshCw className="w-3 h-3" />
                Đổi câu hỏi
              </button>
            </div>
            <p className="text-[14px] font-bold text-slate-900 leading-snug">
              “{activeQuestion}”
            </p>
          </div>

          {/* Quick answer chips */}
          <div>
            <p className="text-[11.5px] font-semibold text-slate-500 mb-2">
              Gợi ý trả lời nhanh (chạm để điền sẵn, bạn có thể sửa thêm):
            </p>
            <div className="flex flex-wrap gap-1.5">
              {activePrompt.quickReplies.map((reply) => (
                <button
                  key={reply}
                  type="button"
                  onClick={() => {
                    setAnswer(reply);
                    setError(null);
                  }}
                  className="text-left px-3 py-1.5 rounded-xl bg-slate-50 hover:bg-purple-50 border border-slate-200 hover:border-purple-200 text-[12px] text-slate-700 font-medium transition"
                >
                  {reply}
                </button>
              ))}
            </div>
          </div>

          {/* Short answer input */}
          <div>
            <label
              htmlFor="icebreaker-answer-input"
              className="block text-[12.5px] font-bold text-slate-800 mb-1.5"
            >
              Câu trả lời mở lời của bạn
            </label>
            <textarea
              id="icebreaker-answer-input"
              value={answer}
              onChange={(e) => {
                setAnswer(e.target.value);
                if (error) setError(null);
              }}
              rows={3}
              maxLength={280}
              placeholder="Chia sẻ ngắn gọn câu trả lời của bạn để đối phương dễ tiếp lời..."
              className="w-full rounded-2xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-[13.5px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#6C63FF] focus:bg-white resize-none"
            />
            <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
              <span>Không yêu cầu đối phương đang Online</span>
              <span>{answer.trim().length}/280</span>
            </div>
            {error && (
              <p className="mt-1.5 text-[12px] font-semibold text-rose-600">
                {error}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 h-11 rounded-2xl border border-slate-200 text-slate-600 font-bold text-[13px] hover:bg-slate-50 transition"
            >
              Để sau
            </button>
            <button
              type="submit"
              className="flex-[1.5] h-11 rounded-2xl bg-[#6C63FF] text-white font-bold text-[13.5px] shadow-[0_10px_22px_rgba(108,99,255,0.28)] hover:bg-[#5E54EE] transition flex items-center justify-center gap-1.5"
            >
              <Send className="w-4 h-4" />
              Gửi thẻ câu hỏi mở lời
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ── 2. Incoming & Sent Icebreaker Cards Inbox Panel ──────────────────────────

interface IcebreakerCardsPanelProps {
  currentUserId: string;
  incomingCards: OfflineIcebreakerCard[];
  sentCards: OfflineIcebreakerCard[];
  profilesById: Record<string, StudentProfile>;
  onReplyCard: (cardId: string, replyText: string) => void;
  onDismissCard: (cardId: string) => void;
  onInviteThreeMinute: (partnerId: string) => void;
  onViewProfile: (partnerId: string) => void;
  compact?: boolean;
}

export const IcebreakerCardsPanel: React.FC<IcebreakerCardsPanelProps> = ({
  incomingCards,
  sentCards,
  profilesById,
  onReplyCard,
  onDismissCard,
  onInviteThreeMinute,
  onViewProfile,
  compact = false,
}) => {
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [activeReplyCardId, setActiveReplyCardId] = useState<string | null>(
    null
  );

  const pendingIncoming = incomingCards.filter((c) => c.status === 'sent');
  const repliedIncoming = incomingCards.filter((c) => c.status === 'replied');
  const visibleSent = sentCards.slice(0, 3);

  if (
    pendingIncoming.length === 0 &&
    repliedIncoming.length === 0 &&
    visibleSent.length === 0
  ) {
    return null;
  }

  return (
    <section
      className={`rounded-3xl bg-white border border-purple-200/80 shadow-[0_8px_24px_rgba(108,99,255,0.08)] ${
        compact ? 'p-4' : 'p-5'
      } space-y-3.5`}
      aria-label="Thẻ câu hỏi mở lời"
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-purple-100 text-[#6C63FF] flex items-center justify-center shrink-0">
            <MessageSquareHeart className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-[14px] font-bold text-slate-900">
              Thẻ câu hỏi mở lời (khi Offline)
            </h3>
            <p className="text-[11.5px] text-slate-500">
              Xem và phản hồi tự nhiên bất cứ lúc nào bạn quay lại ứng dụng.
            </p>
          </div>
        </div>
        {pendingIncoming.length > 0 && (
          <span className="px-2.5 py-1 rounded-full bg-[#6C63FF] text-white text-[11px] font-bold">
            {pendingIncoming.length} thẻ mới cần phản hồi
          </span>
        )}
      </div>

      {/* Incoming Cards */}
      {incomingCards.map((card) => {
        const sender = profilesById[card.senderId];
        if (!sender) return null;
        const draft = replyDrafts[card.id] || '';
        const isReplying = activeReplyCardId === card.id || card.status === 'sent';

        return (
          <div
            key={card.id}
            className="rounded-2xl bg-[#F8F7FF] border border-purple-100 p-3.5 space-y-2.5"
          >
            <div className="flex items-start justify-between gap-2">
              <button
                type="button"
                onClick={() => onViewProfile(sender.id)}
                className="flex items-center gap-2.5 text-left min-w-0 group"
              >
                <img
                  src={sender.avatar}
                  alt={sender.name}
                  className="w-10 h-10 rounded-xl object-cover ring-2 ring-purple-100 shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-[13px] font-bold text-slate-900 group-hover:text-[#6C63FF] truncate">
                    {sender.name}
                  </p>
                  <p className="text-[11px] text-slate-500 truncate">
                    {card.sharedBasis || card.category} ·{' '}
                    {formatRequestTimestamp(card.createdAt)}
                  </p>
                </div>
              </button>
              <span
                className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold shrink-0 ${
                  card.status === 'replied'
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-purple-100 text-[#5E54EE]'
                }`}
              >
                {card.status === 'replied' ? 'Đã phản hồi' : 'Chờ bạn trả lời'}
              </span>
            </div>

            <div className="rounded-xl bg-white border border-purple-100 px-3 py-2.5 space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#6C63FF]">
                Câu hỏi · {card.category}
              </p>
              <p className="text-[13px] font-bold text-slate-900 leading-snug">
                “{card.question}”
              </p>
              <div className="pt-1 border-t border-slate-100">
                <p className="text-[11px] font-semibold text-slate-500">
                  Câu trả lời của {sender.name}:
                </p>
                <p className="text-[13px] text-slate-800 mt-0.5 leading-relaxed">
                  {card.senderAnswer}
                </p>
              </div>
            </div>

            {card.status === 'replied' && card.receiverReply ? (
              <div className="space-y-2">
                <div className="rounded-xl bg-emerald-50/80 border border-emerald-200 px-3 py-2">
                  <p className="text-[11px] font-bold text-emerald-800">
                    Phản hồi của bạn:
                  </p>
                  <p className="text-[12.5px] text-emerald-900 mt-0.5">
                    {card.receiverReply}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onInviteThreeMinute(sender.id)}
                    className="h-9 px-3.5 rounded-xl bg-[#6C63FF] text-white text-[12px] font-bold hover:bg-[#5E54EE] transition inline-flex items-center gap-1.5"
                  >
                    <Timer className="w-3.5 h-3.5" />
                    Mời trò chuyện 3 phút
                  </button>
                  <button
                    type="button"
                    onClick={() => onDismissCard(card.id)}
                    className="h-9 px-3 rounded-xl bg-white border border-slate-200 text-slate-600 text-[12px] font-semibold hover:bg-slate-50 transition"
                  >
                    Ẩn thẻ
                  </button>
                </div>
              </div>
            ) : (
              isReplying && (
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={draft}
                      onFocus={() => setActiveReplyCardId(card.id)}
                      onChange={(e) =>
                        setReplyDrafts((prev) => ({
                          ...prev,
                          [card.id]: e.target.value,
                        }))
                      }
                      placeholder={`Viết phản hồi ngắn cho ${sender.name}...`}
                      maxLength={280}
                      className="flex-1 h-10 rounded-xl bg-white border border-slate-200 px-3 text-[12.5px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#6C63FF]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!draft.trim()) return;
                        onReplyCard(card.id, draft);
                        setReplyDrafts((prev) => ({ ...prev, [card.id]: '' }));
                        setActiveReplyCardId(null);
                      }}
                      disabled={draft.trim().length < 2}
                      className="h-10 px-3.5 rounded-xl bg-[#6C63FF] text-white text-[12px] font-bold hover:bg-[#5E54EE] disabled:opacity-45 transition inline-flex items-center gap-1 shrink-0"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Phản hồi
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onInviteThreeMinute(sender.id)}
                      className="text-[11.5px] font-bold text-[#6C63FF] hover:underline inline-flex items-center gap-1"
                    >
                      <Timer className="w-3.5 h-3.5" />
                      Hoặc mời trò chuyện 3 phút ngay
                    </button>
                    <button
                      type="button"
                      onClick={() => onDismissCard(card.id)}
                      className="text-[11.5px] font-semibold text-slate-400 hover:text-slate-600"
                    >
                      Bỏ qua nhẹ nhàng
                    </button>
                  </div>
                </div>
              )
            )}
          </div>
        );
      })}

      {/* Sent Cards Status (Sender sees replies clearly!) */}
      {visibleSent.length > 0 && (
        <div className="space-y-2 pt-1">
          <p className="text-[11.5px] font-bold uppercase tracking-wide text-slate-500">
            Thẻ mở lời bạn đã gửi ({sentCards.length})
          </p>
          {visibleSent.map((card) => {
            const receiver = profilesById[card.receiverId];
            if (!receiver) return null;
            return (
              <div
                key={card.id}
                className="rounded-2xl bg-slate-50 border border-slate-200/80 p-3 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <img
                      src={receiver.avatar}
                      alt={receiver.name}
                      className="w-7 h-7 rounded-lg object-cover shrink-0"
                    />
                    <p className="text-[12.5px] font-bold text-slate-800 truncate">
                      Gửi tới {receiver.name}
                    </p>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold shrink-0 ${
                      card.status === 'replied'
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-amber-50 text-amber-700 border border-amber-200'
                    }`}
                  >
                    {card.status === 'replied'
                      ? 'Đối phương đã phản hồi'
                      : 'Chờ đối phương quay lại'}
                  </span>
                </div>
                <p className="text-[12px] text-slate-600 line-clamp-2">
                  <span className="font-semibold text-slate-700">Câu hỏi:</span>{' '}
                  {card.question}
                </p>
                <p className="text-[12px] text-slate-700">
                  <span className="font-semibold">Bạn đã mở lời:</span>{' '}
                  {card.senderAnswer}
                </p>
                {card.status === 'replied' && card.receiverReply && (
                  <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 space-y-2">
                    <p className="text-[12px] text-emerald-900">
                      <span className="font-bold">{receiver.name} phản hồi:</span>{' '}
                      {card.receiverReply}
                    </p>
                    <button
                      type="button"
                      onClick={() => onInviteThreeMinute(receiver.id)}
                      className="h-8 px-3 rounded-xl bg-[#6C63FF] text-white text-[11.5px] font-bold hover:bg-[#5E54EE] transition inline-flex items-center gap-1"
                    >
                      <Timer className="w-3.5 h-3.5" />
                      Mời trò chuyện 3 phút tiếp nối
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};

// ── 3. Safety Report Modal ───────────────────────────────────────────────────

const REPORT_REASONS = [
  'Ngôn từ thiếu tôn trọng hoặc gây khó chịu',
  'Quấy rối hoặc làm phiền lặp lại',
  'Thông tin hồ sơ giả mạo sinh viên HUST',
  'Nội dung không phù hợp với môi trường sinh viên',
];

interface ReportUserModalProps {
  target: StudentProfile;
  context: SafetyReportRecord['context'];
  onSubmitReport: (payload: {
    targetId: string;
    reason: string;
    details?: string;
    context: SafetyReportRecord['context'];
    alsoBlock: boolean;
  }) => void;
  onClose: () => void;
}

export const ReportUserModal: React.FC<ReportUserModalProps> = ({
  target,
  context,
  onSubmitReport,
  onClose,
}) => {
  const [selectedReason, setSelectedReason] = useState(REPORT_REASONS[0]);
  const [details, setDetails] = useState('');
  const [alsoBlock, setAlsoBlock] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmitReport({
      targetId: target.id,
      reason: selectedReason,
      details: details.trim() || undefined,
      context,
      alsoBlock,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Báo cáo ${target.name}`}
    >
      <div className="w-full max-w-[420px] rounded-[26px] bg-white border border-rose-100 shadow-[0_24px_60px_rgba(30,27,75,0.28)] overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        <div className="px-5 py-4 bg-rose-50 border-b border-rose-100 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
              <Flag className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-[15px] font-bold text-slate-900 truncate">
                Báo cáo {target.name}
              </h3>
              <p className="text-[11.5px] text-slate-500">
                Giữ môi trường UNION HUST an toàn & tôn trọng
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại báo cáo"
            className="w-8 h-8 rounded-full bg-white text-slate-500 hover:bg-rose-100 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="space-y-2">
            <p className="text-[12.5px] font-bold text-slate-800">
              Chọn lý do báo cáo:
            </p>
            {REPORT_REASONS.map((reason) => {
              const active = selectedReason === reason;
              return (
                <button
                  key={reason}
                  type="button"
                  onClick={() => setSelectedReason(reason)}
                  className={`w-full text-left px-3.5 py-2.5 rounded-2xl border text-[12.5px] font-medium transition flex items-center justify-between gap-2 ${
                    active
                      ? 'bg-rose-50 border-rose-300 text-rose-800 font-semibold'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span>{reason}</span>
                  {active && (
                    <CheckCircle2 className="w-4 h-4 text-rose-600 shrink-0" />
                  )}
                </button>
              );
            })}
          </div>

          <div>
            <label
              htmlFor="report-details-input"
              className="block text-[12px] font-semibold text-slate-700 mb-1"
            >
              Mô tả thêm (không bắt buộc)
            </label>
            <textarea
              id="report-details-input"
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              rows={2}
              maxLength={300}
              placeholder="Ghi chú ngắn giúp đội ngũ kiểm duyệt nắm rõ tình huống..."
              className="w-full rounded-2xl bg-slate-50 border border-slate-200 px-3 py-2 text-[12.5px] text-slate-800 focus:outline-none focus:border-rose-400 resize-none"
            />
          </div>

          <label className="flex items-start gap-2.5 rounded-2xl bg-slate-50 border border-slate-200 p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={alsoBlock}
              onChange={(e) => setAlsoBlock(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
            />
            <span className="text-[12px] text-slate-700 leading-relaxed">
              <strong className="text-slate-900">Đồng thời chặn {target.name}</strong>{' '}
              — dừng ngay mọi lời mời, thẻ mở lời và không thể nhắn tin với nhau.
            </span>
          </label>

          <div className="rounded-xl bg-amber-50 border border-amber-200/80 px-3 py-2 text-[11.5px] text-amber-800 flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span>
              Chế độ Demo: Báo cáo được ghi nhận cục bộ để kiểm thử luồng an toàn; danh tính người báo cáo luôn được bảo mật.
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 h-10 rounded-2xl border border-slate-200 text-slate-600 text-[13px] font-bold hover:bg-slate-50 transition"
            >
              Hủy
            </button>
            <button
              type="submit"
              className="flex-[1.3] h-10 rounded-2xl bg-rose-600 text-white text-[13px] font-bold hover:bg-rose-700 transition"
            >
              Gửi báo cáo an toàn
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
