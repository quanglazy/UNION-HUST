import React from 'react';
import {
  ArrowRight,
  Clock,
  GraduationCap,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import { ASSETS } from '../../data/mockData';
import { SafeImage } from '../mobile/SafeImage';

interface WelcomeScreenProps {
  onGoToLogin: () => void;
  onGoToRegister: () => void;
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({
  onGoToLogin,
  onGoToRegister,
}) => {
  return (
    <div className="min-h-dvh bg-[#F8F9FC] text-[#20243A] flex flex-col">
      {/* Minimal Brand Bar */}
      <header className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-2 sm:gap-4">
        <div className="flex items-center gap-2 shrink-0">
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-[#6C63FF] text-white font-display font-extrabold text-base sm:text-lg flex items-center justify-center shadow-xs shrink-0">
            U
          </div>
          <span className="font-display font-extrabold text-base sm:text-xl tracking-tight text-[#20243A] whitespace-nowrap">
            UNION HUST
          </span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
          <button
            type="button"
            onClick={onGoToLogin}
            className="min-h-[40px] sm:min-h-[42px] px-2.5 sm:px-4 rounded-xl text-xs sm:text-sm font-semibold text-[#20243A] hover:bg-white border border-transparent hover:border-[#E8EAF1] transition-colors whitespace-nowrap"
          >
            Đăng nhập
          </button>
          <button
            type="button"
            onClick={onGoToRegister}
            className="min-h-[40px] sm:min-h-[42px] px-3 sm:px-4 rounded-xl bg-[#6C63FF] text-white text-xs sm:text-sm font-semibold hover:bg-[#5B52EE] shadow-xs transition-colors whitespace-nowrap"
          >
            Tạo tài khoản
          </button>
        </div>
      </header>

      {/* Main Welcome Hero */}
      <main className="flex-1 flex items-center">
        <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
            {/* Left Copy & Primary Actions */}
            <div className="lg:col-span-6 space-y-6">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#6C63FF]/10 text-[#6C63FF] text-xs font-semibold">
                <GraduationCap className="w-4 h-4 shrink-0" />
                <span>Cộng đồng kết nối bạn bè sinh viên Bách khoa Hà Nội</span>
              </div>

              <div className="space-y-3">
                <h1 className="font-display text-3xl sm:text-4xl lg:text-5xl font-extrabold leading-tight tracking-tight text-[#20243A]">
                  Kết nối từ điểm chung, duy trì tình bạn không áp lực.
                </h1>
                <p className="text-sm sm:text-base text-[#747B91] leading-relaxed max-w-xl">
                  UNION HUST giúp sinh viên Đại học Bách khoa Hà Nội tìm bạn cùng sở thích, cùng môn học và làm quen nhẹ nhàng qua thử thách trò chuyện 3 phút trước khi quyết định kết bạn.
                </p>
              </div>

              {/* Primary & Secondary CTAs */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={onGoToRegister}
                  className="min-h-[50px] px-7 rounded-2xl bg-[#6C63FF] text-white font-semibold text-sm sm:text-base hover:bg-[#5B52EE] shadow-xs transition-all flex items-center justify-center gap-2"
                >
                  <span>Tạo tài khoản</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={onGoToLogin}
                  className="min-h-[50px] px-7 rounded-2xl bg-white border border-[#E8EAF1] text-[#20243A] font-semibold text-sm sm:text-base hover:border-[#6C63FF] hover:text-[#6C63FF] transition-all flex items-center justify-center"
                >
                  Đăng nhập
                </button>
              </div>

              {/* 3 Concise Value Highlights */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4 border-t border-[#E8EAF1]">
                <div className="rounded-2xl bg-white border border-[#E8EAF1] p-3.5 space-y-1">
                  <Sparkles className="w-4 h-4 text-[#6C63FF]" />
                  <p className="text-xs font-bold text-[#20243A]">
                    Ưu tiên điểm chung
                  </p>
                  <p className="text-xs text-[#747B91] leading-snug">
                    Gợi ý bạn HUST theo sở thích, khoa/viện và môn học.
                  </p>
                </div>
                <div className="rounded-2xl bg-white border border-[#E8EAF1] p-3.5 space-y-1">
                  <Clock className="w-4 h-4 text-[#6C63FF]" />
                  <p className="text-xs font-bold text-[#20243A]">
                    Trò chuyện 3 phút
                  </p>
                  <p className="text-xs text-[#747B91] leading-snug">
                    Mở lời tự nhiên bằng nhiệm vụ chung, không áp lực.
                  </p>
                </div>
                <div className="rounded-2xl bg-white border border-[#E8EAF1] p-3.5 space-y-1">
                  <Users className="w-4 h-4 text-[#23B88A]" />
                  <p className="text-xs font-bold text-[#20243A]">
                    Tôn trọng riêng tư
                  </p>
                  <p className="text-xs text-[#747B91] leading-snug">
                    Chỉ kết bạn và mở nhắn tin khi cả hai cùng đồng ý.
                  </p>
                </div>
              </div>

              {/* 3-Step New Student Journey Overview */}
              <div
                data-testid="welcome-journey-steps"
                className="rounded-2xl bg-white border border-[#E8EAF1] px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#59607A]"
              >
                <span className="font-semibold text-[#20243A]">
                  3 bước bắt đầu:
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-5 h-5 rounded-full bg-[#6C63FF]/12 text-[#6C63FF] font-bold text-[11px] flex items-center justify-center">
                    1
                  </span>
                  <span>Lập hồ sơ HUST</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-5 h-5 rounded-full bg-[#6C63FF]/12 text-[#6C63FF] font-bold text-[11px] flex items-center justify-center">
                    2
                  </span>
                  <span>Khám phá điểm chung</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-5 h-5 rounded-full bg-[#6C63FF]/12 text-[#6C63FF] font-bold text-[11px] flex items-center justify-center">
                    3
                  </span>
                  <span>Trò chuyện 3 phút & kết bạn</span>
                </span>
              </div>
            </div>

            {/* Right Visual Card */}
            <div className="lg:col-span-6">
              <div className="bg-white rounded-3xl border border-[#E8EAF1] p-4 sm:p-5 shadow-sm space-y-4">
                <div className="rounded-2xl overflow-hidden bg-[#EEF0F7] aspect-[4/3]">
                  <SafeImage
                    src={ASSETS.welcomeIllustration}
                    alt="Sinh viên HUST kết nối bạn bè qua sở thích chung trên UNION HUST"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] px-4 py-3 flex items-start gap-2.5">
                  <ShieldCheck className="w-4 h-4 text-[#6C63FF] shrink-0 mt-0.5" />
                  <p className="text-xs text-[#747B91] leading-relaxed">
                    <span className="font-semibold text-[#20243A]">
                      Tài khoản riêng của UNION HUST:
                    </span>{' '}
                    Đăng ký bằng email sinh viên HUST với mật khẩu riêng cho UNION. Không bao giờ nhập mật khẩu tài khoản Microsoft 365 / HUST của bạn tại đây.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
