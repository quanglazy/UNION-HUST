import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Eye,
  EyeOff,
  GraduationCap,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { ASSETS } from '../../data/mockData';
import { AuthUser } from '../../types/union';
import {
  ApiError,
  loginWithUnionCredentials,
  registerUnionAccount,
} from '../../utils/authApi';
import {
  evaluatePasswordStrength,
  validateLoginInput,
  validateRegisterInput,
  ValidationErrors,
} from '../../utils/authLogic';
import { SafeImage } from '../mobile/SafeImage';

interface AuthScreenProps {
  mode: 'login' | 'register';
  guardNotice?: string | null;
  onSwitchMode: (mode: 'login' | 'register') => void;
  onBackToWelcome: () => void;
  onGoToForgotPassword: () => void;
  onAuthenticated: (
    user: AuthUser,
    meta?: { verificationEmailSent?: boolean; emailServiceConfigured?: boolean }
  ) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  mode,
  guardNotice,
  onSwitchMode,
  onBackToWelcome,
  onGoToForgotPassword,
  onAuthenticated,
}) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [fieldErrors, setFieldErrors] = useState<ValidationErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    setFieldErrors({});
    setFormError(null);
    setPassword('');
    setConfirmPassword('');
  }, [mode]);

  const strength = evaluatePasswordStrength(password);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setFormError(null);

    const errors =
      mode === 'login'
        ? validateLoginInput(email, password)
        : validateRegisterInput(email, password, confirmPassword);

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});
    setIsSubmitting(true);

    try {
      if (mode === 'login') {
        const user = await loginWithUnionCredentials(email, password);
        onAuthenticated(user);
      } else {
        const res = await registerUnionAccount(
          email,
          password,
          confirmPassword
        );
        onAuthenticated(res.user, {
          verificationEmailSent: res.verificationEmailSent,
          emailServiceConfigured: res.emailServiceConfigured,
        });
      }
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.field) {
          setFieldErrors({ [err.field]: err.message });
        } else {
          setFormError(err.message);
        }
      } else {
        setFormError('Không thể kết nối máy chủ xác thực. Vui lòng thử lại.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#F8F9FC] text-[#20243A] flex flex-col justify-center">
      <div className="max-w-5xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-10">
        {/* Top Brand + Back to Welcome */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6 lg:mb-8">
          <button
            type="button"
            onClick={onBackToWelcome}
            className="flex items-center gap-2.5 group"
          >
            <div className="w-9 h-9 rounded-xl bg-[#6C63FF] text-white font-display font-extrabold text-lg flex items-center justify-center shadow-xs">
              U
            </div>
            <span className="font-display font-extrabold text-xl tracking-tight text-[#20243A] group-hover:text-[#6C63FF] transition-colors">
              UNION HUST
            </span>
          </button>

          <button
            type="button"
            onClick={onBackToWelcome}
            className="min-h-[40px] px-3 rounded-xl text-xs sm:text-sm font-semibold text-[#747B91] hover:text-[#20243A] hover:bg-white border border-transparent hover:border-[#E8EAF1] flex items-center gap-1.5 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Trang chào mừng</span>
          </button>
        </div>

        {/* 2-Column Responsive Auth Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-center">
          {/* Left Context Panel */}
          <div className="lg:col-span-5 space-y-5">
            <div>
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6C63FF] mb-2">
                <GraduationCap className="w-4 h-4 shrink-0" />
                <span>Dành cho sinh viên Đại học Bách khoa Hà Nội</span>
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold leading-tight text-[#20243A]">
                {mode === 'login'
                  ? 'Đăng nhập vào UNION HUST'
                  : 'Tạo tài khoản UNION HUST'}
              </h1>
              <p className="mt-2.5 text-sm text-[#747B91] leading-relaxed">
                {mode === 'login'
                  ? 'Tiếp tục khám phá bạn Bách khoa cùng sở thích và tham gia trò chuyện 3 phút không áp lực.'
                  : 'Tạo tài khoản riêng trên UNION HUST bằng email sinh viên HUST, sau đó hoàn thiện hồ sơ cá nhân ở bước kế tiếp.'}
              </p>
            </div>

            <div className="rounded-3xl overflow-hidden bg-white border border-[#E8EAF1] shadow-xs">
              <SafeImage
                src={ASSETS.welcomeIllustration}
                alt="Sinh viên HUST kết nối bạn bè qua sở thích chung"
                className="w-full h-44 sm:h-52 lg:h-60 object-cover"
              />
            </div>

            <div className="rounded-2xl bg-white border border-[#E8EAF1] p-4 flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-[#6C63FF] shrink-0 mt-0.5" />
              <p className="text-xs text-[#747B91] leading-relaxed">
                UNION HUST là tài khoản độc lập, không phải cổng đăng nhập chính thức của nhà trường. Vui lòng tạo mật khẩu riêng, không sử dụng mật khẩu tài khoản HUST / Microsoft 365.
              </p>
            </div>
          </div>

          {/* Right Form Card */}
          <div className="lg:col-span-7 bg-white rounded-3xl border border-[#E8EAF1] p-5 sm:p-7 shadow-xs space-y-5">
            {/* Route Guard Notice */}
            {guardNotice && (
              <div
                role="status"
                className="rounded-2xl bg-[#6C63FF]/8 border border-[#6C63FF]/20 px-4 py-3 text-xs sm:text-sm text-[#20243A] flex items-start gap-2.5"
              >
                <ShieldCheck className="w-4 h-4 text-[#6C63FF] shrink-0 mt-0.5" />
                <span>{guardNotice}</span>
              </div>
            )}

            {/* Mode Switch */}
            <div
              role="tablist"
              aria-label="Chọn đăng nhập hoặc tạo tài khoản"
              className="grid grid-cols-2 p-1 rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                onClick={() => onSwitchMode('login')}
                className={`min-h-[44px] rounded-xl text-sm font-semibold transition-colors ${
                  mode === 'login'
                    ? 'bg-white text-[#20243A] shadow-xs'
                    : 'text-[#747B91] hover:text-[#20243A]'
                }`}
              >
                Đăng nhập
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'register'}
                onClick={() => onSwitchMode('register')}
                className={`min-h-[44px] rounded-xl text-sm font-semibold transition-colors ${
                  mode === 'register'
                    ? 'bg-white text-[#20243A] shadow-xs'
                    : 'text-[#747B91] hover:text-[#20243A]'
                }`}
              >
                Tạo tài khoản
              </button>
            </div>

            {/* Server / General Error */}
            {formError && (
              <div
                role="alert"
                className="rounded-2xl bg-[#FF6B81]/10 border border-[#FF6B81]/30 px-4 py-3 text-xs sm:text-sm text-[#B4233C] flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              {/* Email */}
              <div>
                <label
                  htmlFor="union-auth-email"
                  className="block text-xs font-semibold text-[#747B91] mb-1.5"
                >
                  Email sinh viên HUST <span className="text-[#FF6B81]">*</span>
                </label>
                <input
                  id="union-auth-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder="ten.2025xxxx@sis.hust.edu.vn"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (fieldErrors.email) {
                      setFieldErrors((prev) => ({ ...prev, email: '' }));
                    }
                  }}
                  aria-invalid={Boolean(fieldErrors.email)}
                  aria-describedby={
                    fieldErrors.email ? 'union-auth-email-error' : undefined
                  }
                  className={`w-full min-h-[44px] px-3.5 rounded-xl bg-[#F8F9FC] border text-sm text-[#20243A] focus:outline-none focus:bg-white ${
                    fieldErrors.email
                      ? 'border-[#FF6B81] focus:border-[#FF6B81]'
                      : 'border-[#E8EAF1] focus:border-[#6C63FF]'
                  }`}
                />
                {fieldErrors.email && (
                  <p
                    id="union-auth-email-error"
                    role="alert"
                    className="mt-1.5 text-xs text-[#B4233C]"
                  >
                    {fieldErrors.email}
                  </p>
                )}
              </div>

              {/* Password */}
              <div>
                <div className="flex items-baseline justify-between gap-2 mb-1.5">
                  <label
                    htmlFor="union-auth-password"
                    className="block text-xs font-semibold text-[#747B91]"
                  >
                    Mật khẩu tài khoản UNION HUST{' '}
                    <span className="text-[#FF6B81]">*</span>
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={onGoToForgotPassword}
                      className="text-xs font-semibold text-[#6C63FF] hover:underline"
                    >
                      Quên mật khẩu?
                    </button>
                  )}
                </div>

                <div className="relative">
                  <input
                    id="union-auth-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={
                      mode === 'login' ? 'current-password' : 'new-password'
                    }
                    placeholder={
                      mode === 'login'
                        ? 'Nhập mật khẩu tài khoản UNION HUST'
                        : 'Tạo mật khẩu riêng cho UNION HUST'
                    }
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (fieldErrors.password) {
                        setFieldErrors((prev) => ({ ...prev, password: '' }));
                      }
                    }}
                    aria-invalid={Boolean(fieldErrors.password)}
                    className={`w-full min-h-[44px] pl-3.5 pr-11 rounded-xl bg-[#F8F9FC] border text-sm text-[#20243A] focus:outline-none focus:bg-white ${
                      fieldErrors.password
                        ? 'border-[#FF6B81] focus:border-[#FF6B81]'
                        : 'border-[#E8EAF1] focus:border-[#6C63FF]'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-[#747B91] hover:text-[#20243A]"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>

                {fieldErrors.password && (
                  <p role="alert" className="mt-1.5 text-xs text-[#B4233C]">
                    {fieldErrors.password}
                  </p>
                )}

                {/* Live Password Strength Checklist on Register */}
                {mode === 'register' && (
                  <div className="mt-2.5 rounded-xl bg-[#F8F9FC] border border-[#E8EAF1] p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[#747B91] font-medium">
                        Độ mạnh mật khẩu:
                      </span>
                      <span
                        className={`font-semibold ${
                          strength.isStrong
                            ? 'text-[#146C50]'
                            : strength.score >= 2
                              ? 'text-[#6C63FF]'
                              : 'text-[#747B91]'
                        }`}
                      >
                        {password ? strength.label : 'Chưa nhập'}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                      <span
                        className={`flex items-center gap-1 ${
                          strength.hasMinLength
                            ? 'text-[#146C50] font-semibold'
                            : 'text-[#747B91]'
                        }`}
                      >
                        <Check className="w-3 h-3 shrink-0" />
                        <span>Ít nhất 8 ký tự</span>
                      </span>
                      <span
                        className={`flex items-center gap-1 ${
                          strength.hasUppercase
                            ? 'text-[#146C50] font-semibold'
                            : 'text-[#747B91]'
                        }`}
                      >
                        <Check className="w-3 h-3 shrink-0" />
                        <span>Có chữ in hoa (A-Z)</span>
                      </span>
                      <span
                        className={`flex items-center gap-1 ${
                          strength.hasLowercase
                            ? 'text-[#146C50] font-semibold'
                            : 'text-[#747B91]'
                        }`}
                      >
                        <Check className="w-3 h-3 shrink-0" />
                        <span>Có chữ thường (a-z)</span>
                      </span>
                      <span
                        className={`flex items-center gap-1 ${
                          strength.hasDigit
                            ? 'text-[#146C50] font-semibold'
                            : 'text-[#747B91]'
                        }`}
                      >
                        <Check className="w-3 h-3 shrink-0" />
                        <span>Có chữ số (0-9)</span>
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Confirm Password (Register only) */}
              {mode === 'register' && (
                <div>
                  <label
                    htmlFor="union-auth-confirm-password"
                    className="block text-xs font-semibold text-[#747B91] mb-1.5"
                  >
                    Xác nhận mật khẩu <span className="text-[#FF6B81]">*</span>
                  </label>
                  <div className="relative">
                    <input
                      id="union-auth-confirm-password"
                      name="confirmPassword"
                      type={showConfirmPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder="Nhập lại mật khẩu tài khoản UNION HUST"
                      value={confirmPassword}
                      onChange={(e) => {
                        setConfirmPassword(e.target.value);
                        if (fieldErrors.confirmPassword) {
                          setFieldErrors((prev) => ({
                            ...prev,
                            confirmPassword: '',
                          }));
                        }
                      }}
                      aria-invalid={Boolean(fieldErrors.confirmPassword)}
                      className={`w-full min-h-[44px] pl-3.5 pr-11 rounded-xl bg-[#F8F9FC] border text-sm text-[#20243A] focus:outline-none focus:bg-white ${
                        fieldErrors.confirmPassword
                          ? 'border-[#FF6B81] focus:border-[#FF6B81]'
                          : 'border-[#E8EAF1] focus:border-[#6C63FF]'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword((prev) => !prev)}
                      aria-label={
                        showConfirmPassword
                          ? 'Ẩn mật khẩu xác nhận'
                          : 'Hiện mật khẩu xác nhận'
                      }
                      className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-[#747B91] hover:text-[#20243A]"
                    >
                      {showConfirmPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                  {fieldErrors.confirmPassword && (
                    <p role="alert" className="mt-1.5 text-xs text-[#B4233C]">
                      {fieldErrors.confirmPassword}
                    </p>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full min-h-[48px] px-6 rounded-2xl bg-[#6C63FF] text-white font-semibold text-sm hover:bg-[#5B52EE] shadow-xs transition-all duration-150 flex items-center justify-center gap-2 disabled:opacity-65 disabled:cursor-not-allowed"
              >
                {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {isSubmitting
                    ? mode === 'login'
                      ? 'Đang đăng nhập...'
                      : 'Đang tạo tài khoản...'
                    : mode === 'login'
                      ? 'Đăng nhập'
                      : 'Tạo tài khoản'}
                </span>
              </button>
            </form>

            {/* Footer Mode Switch Link */}
            <div className="pt-3 border-t border-[#E8EAF1] text-center text-xs sm:text-sm text-[#747B91]">
              {mode === 'login' ? (
                <span>
                  Chưa có tài khoản UNION HUST?{' '}
                  <button
                    type="button"
                    onClick={() => onSwitchMode('register')}
                    className="font-semibold text-[#6C63FF] hover:underline"
                  >
                    Tạo tài khoản
                  </button>
                </span>
              ) : (
                <span>
                  Đã có tài khoản?{' '}
                  <button
                    type="button"
                    onClick={() => onSwitchMode('login')}
                    className="font-semibold text-[#6C63FF] hover:underline"
                  >
                    Đăng nhập
                  </button>
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
