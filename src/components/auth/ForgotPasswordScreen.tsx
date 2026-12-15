import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Info,
  Loader2,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import { AuthCapabilities } from '../../types/union';
import {
  ApiError,
  requestPasswordReset,
  submitResetPassword,
  verifyEmailTokenOnce,
} from '../../utils/authApi';
import {
  isValidHustEmail,
  validatePasswordStrength,
} from '../../utils/authLogic';

interface ForgotPasswordScreenProps {
  mode: 'forgot' | 'reset' | 'verify-email';
  tokenFromUrl: string;
  capabilities: AuthCapabilities;
  onBackToLogin: () => void;
  onEmailVerified?: () => void;
}

export const ForgotPasswordScreen: React.FC<ForgotPasswordScreenProps> = ({
  mode,
  tokenFromUrl,
  capabilities,
  onBackToLogin,
  onEmailVerified,
}) => {
  const [email, setEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // F1 (B1-T7.1): callback mới nhất giữ trong ref để effect KHÔNG chạy lại mỗi lần App re-render
  // (App truyền hàm inline ⇒ đổi tham chiếu mỗi lần render ⇒ trước đây gửi lại token đã dùng ⇒ 400).
  const onEmailVerifiedRef = useRef(onEmailVerified);
  useEffect(() => {
    onEmailVerifiedRef.current = onEmailVerified;
  }, [onEmailVerified]);
  // Token đã xác minh thành công trên trang này: lỗi đến sau không được ghi đè kết quả thành công.
  const verifiedTokenRef = useRef<string | null>(null);

  // Auto-verify email when visiting /verify-email?token=...
  useEffect(() => {
    if (mode !== 'verify-email') return;
    if (!tokenFromUrl) {
      setErrorMessage('Thiếu mã xác minh email trong đường dẫn.');
      return;
    }
    let active = true;
    const runVerify = async () => {
      setIsSubmitting(true);
      setErrorMessage(null);
      try {
        // Cùng token ⇒ cùng một request (StrictMode/re-render không gửi lại token đã dùng).
        await verifyEmailTokenOnce(tokenFromUrl);
        if (!active) return;
        const firstSuccess = verifiedTokenRef.current !== tokenFromUrl;
        verifiedTokenRef.current = tokenFromUrl;
        setErrorMessage(null);
        setSuccessMessage('Xác minh địa chỉ email thành công!');
        if (firstSuccess) onEmailVerifiedRef.current?.();
      } catch (err) {
        if (!active || verifiedTokenRef.current === tokenFromUrl) return;
        setErrorMessage(
          err instanceof Error
            ? err.message
            : 'Liên kết xác minh email không hợp lệ hoặc đã hết hạn.'
        );
      } finally {
        if (active) setIsSubmitting(false);
      }
    };
    void runVerify();
    return () => {
      active = false;
    };
  }, [mode, tokenFromUrl]);

  const handleRequestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMessage(null);
    setSuccessMessage(null);

    const trimmed = email.trim().toLowerCase();
    if (!trimmed || !isValidHustEmail(trimmed)) {
      setErrorMessage(
        'Vui lòng nhập email sinh viên HUST hợp lệ (@sis.hust.edu.vn hoặc @hust.edu.vn).'
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await requestPasswordReset(trimmed);
      setSuccessMessage(res.message);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage('Không thể gửi yêu cầu đặt lại mật khẩu lúc này.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmitReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!tokenFromUrl) {
      setErrorMessage(
        'Liên kết đặt lại mật khẩu không hợp lệ hoặc bị thiếu mã xác nhận.'
      );
      return;
    }

    const strengthError = validatePasswordStrength(newPassword);
    if (strengthError) {
      setErrorMessage(strengthError);
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setErrorMessage('Xác nhận mật khẩu mới không khớp.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await submitResetPassword({
        token: tokenFromUrl,
        newPassword,
        confirmNewPassword,
      });
      setSuccessMessage(res.message);
      setNewPassword('');
      setConfirmNewPassword('');
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Không thể đặt lại mật khẩu. Liên kết có thể đã hết hạn.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#F8F9FC] text-[#20243A] flex flex-col justify-center px-4 py-8">
      <div className="max-w-lg w-full mx-auto space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#6C63FF] text-white font-display font-extrabold text-lg flex items-center justify-center shadow-xs">
              U
            </div>
            <span className="font-display font-extrabold text-xl tracking-tight text-[#20243A]">
              UNION HUST
            </span>
          </div>
          <button
            type="button"
            onClick={onBackToLogin}
            className="min-h-[40px] px-3 rounded-xl text-xs sm:text-sm font-semibold text-[#747B91] hover:text-[#20243A] hover:bg-white border border-transparent hover:border-[#E8EAF1] flex items-center gap-1.5 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Quay về Đăng nhập</span>
          </button>
        </div>

        <div className="bg-white rounded-3xl border border-[#E8EAF1] p-6 sm:p-7 shadow-xs space-y-5">
          {mode === 'verify-email' ? (
            <div className="space-y-4 text-center">
              <div className="w-12 h-12 rounded-2xl bg-[#6C63FF]/10 text-[#6C63FF] mx-auto flex items-center justify-center">
                <Mail className="w-6 h-6" />
              </div>
              <h1 className="font-display text-xl font-bold text-[#20243A]">
                Xác minh email tài khoản
              </h1>
              {isSubmitting && (
                <div className="flex items-center justify-center gap-2 text-sm text-[#747B91]">
                  <Loader2 className="w-4 h-4 animate-spin text-[#6C63FF]" />
                  <span>Đang kiểm tra liên kết xác minh...</span>
                </div>
              )}
              {successMessage && (
                <div
                  role="status"
                  className="rounded-2xl bg-[#23B88A]/10 border border-[#23B88A]/30 px-4 py-3 text-sm text-[#146C50] flex items-center justify-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{successMessage}</span>
                </div>
              )}
              {errorMessage && (
                <div
                  role="alert"
                  className="rounded-2xl bg-[#FF6B81]/10 border border-[#FF6B81]/30 px-4 py-3 text-sm text-[#B4233C] flex items-start gap-2 text-left"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMessage}</span>
                </div>
              )}
              <button
                type="button"
                onClick={onBackToLogin}
                className="w-full min-h-[48px] rounded-2xl bg-[#6C63FF] text-white font-semibold text-sm hover:bg-[#5B52EE]"
              >
                Tiếp tục với UNION HUST
              </button>
            </div>
          ) : mode === 'forgot' ? (
            <>
              <div className="space-y-1.5">
                <h1 className="font-display text-xl sm:text-2xl font-bold text-[#20243A]">
                  Quên mật khẩu
                </h1>
                <p className="text-xs sm:text-sm text-[#747B91] leading-relaxed">
                  Nhập email sinh viên HUST đã đăng ký. Hệ thống chỉ gửi liên kết đặt lại mật khẩu dùng một lần (hiệu lực 30 phút), không bao giờ gửi lại mật khẩu cũ và không tiết lộ tài khoản nào đã tồn tại.
                </p>
              </div>

              {!capabilities.emailServiceConfigured && (
                <div
                  role="status"
                  className="rounded-2xl bg-[#6C63FF]/8 border border-[#6C63FF]/25 p-4 text-xs sm:text-sm text-[#20243A] space-y-1.5"
                >
                  <div className="flex items-center gap-2 font-semibold text-[#6C63FF]">
                    <Info className="w-4 h-4 shrink-0" />
                    <span>Dịch vụ gửi email chưa được cấu hình</span>
                  </div>
                  <p className="text-xs text-[#747B91] leading-relaxed">
                    Backend đã sẵn sàng tạo token đặt lại mật khẩu an toàn, có thời hạn và dùng một lần, nhưng máy chủ hiện chưa có biến môi trường{' '}
                    <code className="font-mono text-[#20243A]">RESEND_API_KEY</code>. Hệ thống sẽ không giả lập gửi email thành công cho đến khi dịch vụ email thực tế được cấu hình.
                  </p>
                </div>
              )}

              {errorMessage && (
                <div
                  role="alert"
                  className="rounded-2xl bg-[#FF6B81]/10 border border-[#FF6B81]/30 px-4 py-3 text-xs sm:text-sm text-[#B4233C] flex items-start gap-2.5"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMessage}</span>
                </div>
              )}

              {successMessage && (
                <div
                  role="status"
                  className="rounded-2xl bg-[#23B88A]/10 border border-[#23B88A]/30 px-4 py-3 text-xs sm:text-sm text-[#146C50] flex items-start gap-2.5"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{successMessage}</span>
                </div>
              )}

              <form onSubmit={handleRequestReset} noValidate className="space-y-4">
                <div>
                  <label
                    htmlFor="forgot-email"
                    className="block text-xs font-semibold text-[#747B91] mb-1.5"
                  >
                    Email sinh viên HUST
                  </label>
                  <input
                    id="forgot-email"
                    type="email"
                    autoComplete="email"
                    placeholder="ten.2025xxxx@sis.hust.edu.vn"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm text-[#20243A] focus:outline-none focus:bg-white focus:border-[#6C63FF]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full min-h-[48px] rounded-2xl bg-[#6C63FF] text-white font-semibold text-sm hover:bg-[#5B52EE] disabled:opacity-65 flex items-center justify-center gap-2"
                >
                  {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>
                    {isSubmitting
                      ? 'Đang gửi yêu cầu...'
                      : 'Gửi liên kết đặt lại mật khẩu'}
                  </span>
                </button>
              </form>
            </>
          ) : (
            <>
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6C63FF]">
                  <ShieldCheck className="w-4 h-4" />
                  <span>Liên kết đặt lại một lần · Hiệu lực 30 phút</span>
                </div>
                <h1 className="font-display text-xl sm:text-2xl font-bold text-[#20243A]">
                  Tạo mật khẩu mới
                </h1>
                <p className="text-xs sm:text-sm text-[#747B91]">
                  Mật khẩu mới cần ít nhất 8 ký tự, gồm chữ hoa, chữ thường và chữ số.
                </p>
              </div>

              {errorMessage && (
                <div
                  role="alert"
                  className="rounded-2xl bg-[#FF6B81]/10 border border-[#FF6B81]/30 px-4 py-3 text-xs sm:text-sm text-[#B4233C] flex items-start gap-2.5"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMessage}</span>
                </div>
              )}

              {successMessage ? (
                <div className="space-y-4">
                  <div
                    role="status"
                    className="rounded-2xl bg-[#23B88A]/10 border border-[#23B88A]/30 px-4 py-3 text-xs sm:text-sm text-[#146C50] flex items-start gap-2.5"
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{successMessage}</span>
                  </div>
                  <button
                    type="button"
                    onClick={onBackToLogin}
                    className="w-full min-h-[48px] rounded-2xl bg-[#6C63FF] text-white font-semibold text-sm hover:bg-[#5B52EE]"
                  >
                    Đăng nhập bằng mật khẩu mới
                  </button>
                </div>
              ) : (
                <form
                  onSubmit={handleSubmitReset}
                  noValidate
                  className="space-y-4"
                >
                  <div>
                    <label
                      htmlFor="reset-new-password"
                      className="block text-xs font-semibold text-[#747B91] mb-1.5"
                    >
                      Mật khẩu mới
                    </label>
                    <div className="relative">
                      <input
                        id="reset-new-password"
                        type={showNewPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        placeholder="Nhập mật khẩu mới"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        className="w-full min-h-[44px] pl-3.5 pr-11 rounded-xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm text-[#20243A] focus:outline-none focus:bg-white focus:border-[#6C63FF]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPassword((v) => !v)}
                        aria-label={
                          showNewPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'
                        }
                        className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-[#747B91]"
                      >
                        {showNewPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="reset-confirm-password"
                      className="block text-xs font-semibold text-[#747B91] mb-1.5"
                    >
                      Xác nhận mật khẩu mới
                    </label>
                    <input
                      id="reset-confirm-password"
                      type={showNewPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder="Nhập lại mật khẩu mới"
                      value={confirmNewPassword}
                      onChange={(e) => setConfirmNewPassword(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm text-[#20243A] focus:outline-none focus:bg-white focus:border-[#6C63FF]"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full min-h-[48px] rounded-2xl bg-[#6C63FF] text-white font-semibold text-sm hover:bg-[#5B52EE] disabled:opacity-65 flex items-center justify-center gap-2"
                  >
                    {isSubmitting && (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    )}
                    <span>
                      {isSubmitting
                        ? 'Đang cập nhật mật khẩu...'
                        : 'Xác nhận đặt lại mật khẩu'}
                    </span>
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
