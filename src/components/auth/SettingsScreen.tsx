import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LogOut,
  Mail,
  Shield,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import {
  AccountPrivacySettings,
  AuthCapabilities,
  AuthUser,
  StudentProfile,
} from '../../types/union';
import {
  ApiError,
  changeAccountPassword,
  resendVerificationEmail,
  updatePrivacySettings,
} from '../../utils/authApi';
import {
  validateChangePasswordInput,
  ValidationErrors,
} from '../../utils/authLogic';
import { SafeImage } from '../mobile/SafeImage';

export interface BlockedUserEntry {
  profile: StudentProfile;
  createdAt: number;
}

interface SettingsScreenProps {
  user: AuthUser;
  capabilities: AuthCapabilities;
  blockedUsers?: BlockedUserEntry[];
  isDemoMode?: boolean;
  activeViewerName?: string;
  activePrivacySettings?: AccountPrivacySettings;
  showGalleryOnPublicProfile: boolean;
  demoBarNode?: React.ReactNode;
  onSaveDemoPrivacy?: (nextPrivacy: AccountPrivacySettings) => void;
  onTogglePublicGallery: (next: boolean) => void;
  onUnblockUser?: (userId: string) => void;
  onBackToProfile: () => void;
  onUserUpdated: (user: AuthUser) => void;
  onLogout: () => Promise<void>;
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  user,
  capabilities,
  blockedUsers = [],
  isDemoMode = false,
  activeViewerName,
  activePrivacySettings,
  showGalleryOnPublicProfile,
  demoBarNode,
  onSaveDemoPrivacy,
  onTogglePublicGallery,
  onUnblockUser,
  onBackToProfile,
  onUserUpdated,
  onLogout,
}) => {
  const [confirmUnblockEntry, setConfirmUnblockEntry] =
    useState<BlockedUserEntry | null>(null);
  const [unblockNotice, setUnblockNotice] = useState<string | null>(null);
  // Password change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [pwFieldErrors, setPwFieldErrors] = useState<ValidationErrors>({});
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSuccess, setPwSuccess] = useState<string | null>(null);
  const [isChangingPw, setIsChangingPw] = useState(false);

  // Privacy state synced from active Demo persona (when Demo ON) or real user account
  const effectiveInitialPrivacy =
    isDemoMode && activePrivacySettings ? activePrivacySettings : user.privacy;
  const [privacy, setPrivacy] = useState<AccountPrivacySettings>(
    effectiveInitialPrivacy
  );
  const [galleryPublicDraft, setGalleryPublicDraft] = useState<boolean>(
    showGalleryOnPublicProfile
  );
  const [isSavingPrivacy, setIsSavingPrivacy] = useState(false);
  const [privacyError, setPrivacyError] = useState<string | null>(null);
  const [privacySuccess, setPrivacySuccess] = useState<string | null>(null);

  // Email verification resend state
  const [isSendingVerify, setIsSendingVerify] = useState(false);
  const [verifyNotice, setVerifyNotice] = useState<string | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  // Logout state
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  useEffect(() => {
    setPrivacy(
      isDemoMode && activePrivacySettings ? activePrivacySettings : user.privacy
    );
  }, [isDemoMode, activePrivacySettings, user.privacy]);

  useEffect(() => {
    setPrivacySuccess(null);
    setPrivacyError(null);
  }, [isDemoMode, activeViewerName]);

  useEffect(() => {
    setGalleryPublicDraft(showGalleryOnPublicProfile);
  }, [showGalleryOnPublicProfile]);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isChangingPw) return;
    setPwError(null);
    setPwSuccess(null);

    const errors = validateChangePasswordInput(
      currentPassword,
      newPassword,
      confirmNewPassword
    );
    if (Object.keys(errors).length > 0) {
      setPwFieldErrors(errors);
      return;
    }

    setPwFieldErrors({});
    setIsChangingPw(true);
    try {
      const res = await changeAccountPassword({
        currentPassword,
        newPassword,
        confirmNewPassword,
      });
      setPwSuccess(res.message);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.field) {
          setPwFieldErrors({ [err.field]: err.message });
        } else {
          setPwError(err.message);
        }
      } else {
        setPwError('Không thể đổi mật khẩu lúc này. Vui lòng thử lại.');
      }
    } finally {
      setIsChangingPw(false);
    }
  };

  const handleSavePrivacy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingPrivacy) return;
    setPrivacyError(null);
    setPrivacySuccess(null);

    if (isDemoMode && onSaveDemoPrivacy) {
      onSaveDemoPrivacy(privacy);
      if (galleryPublicDraft !== showGalleryOnPublicProfile) {
        onTogglePublicGallery(galleryPublicDraft);
      }
      setPrivacySuccess(
        `Đã lưu quyền riêng tư mô phỏng cho vai ${activeViewerName || 'Demo'}. Bạn có thể chuyển vai Demo A ↔ B để kiểm tra ngay hiệu lực.`
      );
      return;
    }

    setIsSavingPrivacy(true);
    try {
      const res = await updatePrivacySettings(privacy);
      onUserUpdated(res.user);
      if (galleryPublicDraft !== showGalleryOnPublicProfile) {
        onTogglePublicGallery(galleryPublicDraft);
      }
      setPrivacySuccess(res.message);
    } catch (err) {
      setPrivacyError(
        err instanceof Error
          ? err.message
          : 'Không thể lưu cài đặt quyền riêng tư.'
      );
    } finally {
      setIsSavingPrivacy(false);
    }
  };

  const handleResendVerification = async () => {
    if (isSendingVerify) return;
    setVerifyNotice(null);
    setVerifyError(null);
    setIsSendingVerify(true);
    try {
      const res = await resendVerificationEmail();
      setVerifyNotice(res.message);
    } catch (err) {
      setVerifyError(
        err instanceof Error
          ? err.message
          : 'Không thể gửi email xác minh lúc này.'
      );
    } finally {
      setIsSendingVerify(false);
    }
  };

  const handleLogoutClick = async () => {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    try {
      await onLogout();
    } finally {
      setIsLoggingOut(false);
    }
  };

  const createdDateText = new Date(user.createdAt).toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBackToProfile}
            className="min-h-[42px] px-3 rounded-xl bg-white border border-[#E8EAF1] text-sm font-semibold text-[#20243A] hover:border-[#6C63FF] flex items-center gap-1.5 transition-colors shrink-0 whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>Hồ sơ</span>
          </button>
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-[#20243A]">
              Cài đặt tài khoản
            </h1>
            <p className="text-xs text-[#747B91]">
              Đồng bộ trực tiếp với tài khoản UNION HUST của bạn
            </p>
          </div>
        </div>
      </div>

      {demoBarNode}

      {/* 1. Thông tin tài khoản */}
      <section className="bg-white rounded-3xl border border-[#E8EAF1] p-5 sm:p-6 shadow-xs space-y-4">
        <div className="flex items-center gap-2">
          <UserCheck className="w-4 h-4 text-[#6C63FF]" />
          <h2 className="font-display text-base font-bold text-[#20243A]">
            1. Thông tin tài khoản
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
          <div className="rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] p-3.5">
            <p className="text-[11px] font-semibold text-[#747B91]">
              Email đăng nhập
            </p>
            <p className="mt-1 font-semibold text-[#20243A] break-all">
              {user.email}
            </p>
          </div>
          <div className="rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] p-3.5">
            <p className="text-[11px] font-semibold text-[#747B91]">
              Ngày tạo tài khoản
            </p>
            <p className="mt-1 font-semibold text-[#20243A]">
              {createdDateText}
            </p>
          </div>
          <div className="rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] p-3.5">
            <p className="text-[11px] font-semibold text-[#747B91]">
              Trạng thái hồ sơ sinh viên
            </p>
            <p className="mt-1 font-semibold text-[#146C50]">
              {user.profileCompleted
                ? 'Đã hoàn thiện hồ sơ'
                : 'Chưa hoàn thiện hồ sơ'}
            </p>
          </div>
          <div className="rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] p-3.5">
            <p className="text-[11px] font-semibold text-[#747B91]">
              Xác minh email
            </p>
            <p
              className={`mt-1 font-semibold ${
                user.emailVerified ? 'text-[#146C50]' : 'text-[#747B91]'
              }`}
            >
              {user.emailVerified
                ? 'Đã xác minh email'
                : capabilities.emailServiceConfigured
                  ? 'Chưa xác minh — kiểm tra hộp thư'
                  : 'Chưa xác minh (chưa cấu hình dịch vụ email)'}
            </p>
          </div>
        </div>

        {!user.emailVerified && (
          <div className="space-y-2">
            {verifyNotice && (
              <p
                role="status"
                className="text-xs text-[#146C50] bg-[#23B88A]/10 border border-[#23B88A]/30 rounded-xl px-3.5 py-2.5"
              >
                {verifyNotice}
              </p>
            )}
            {verifyError && (
              <p
                role="alert"
                className="text-xs text-[#B4233C] bg-[#FF6B81]/10 border border-[#FF6B81]/30 rounded-xl px-3.5 py-2.5"
              >
                {verifyError}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <p className="text-xs text-[#747B91]">
                {capabilities.emailServiceConfigured
                  ? 'Bạn có thể gửi lại liên kết xác minh email thực tế.'
                  : 'Tính năng gửi email xác minh tự động chưa bật ở phiên bản thử nghiệm hiện tại; bạn vẫn có thể sử dụng đầy đủ UNION HUST.'}
              </p>
              {capabilities.emailServiceConfigured && (
                <button
                  type="button"
                  onClick={handleResendVerification}
                  disabled={isSendingVerify}
                  className="min-h-[40px] px-4 rounded-xl bg-[#F8F9FC] border border-[#E8EAF1] text-xs font-semibold text-[#6C63FF] hover:border-[#6C63FF] disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5"
                >
                  {isSendingVerify ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Mail className="w-3.5 h-3.5" />
                  )}
                  <span>Gửi lại email xác minh</span>
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {/* 2. Thay đổi mật khẩu */}
      <section className="bg-white rounded-3xl border border-[#E8EAF1] p-5 sm:p-6 shadow-xs space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[#6C63FF]" />
            <h2 className="font-display text-base font-bold text-[#20243A]">
              2. Thay đổi mật khẩu
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setShowPasswords((v) => !v)}
            className="text-xs font-semibold text-[#6C63FF] flex items-center gap-1"
          >
            {showPasswords ? (
              <>
                <EyeOff className="w-3.5 h-3.5" />
                <span>Ẩn mật khẩu</span>
              </>
            ) : (
              <>
                <Eye className="w-3.5 h-3.5" />
                <span>Hiện mật khẩu</span>
              </>
            )}
          </button>
        </div>

        {pwError && (
          <div
            role="alert"
            className="rounded-2xl bg-[#FF6B81]/10 border border-[#FF6B81]/30 px-4 py-3 text-xs sm:text-sm text-[#B4233C] flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{pwError}</span>
          </div>
        )}

        {pwSuccess && (
          <div
            role="status"
            className="rounded-2xl bg-[#23B88A]/10 border border-[#23B88A]/30 px-4 py-3 text-xs sm:text-sm text-[#146C50] flex items-start gap-2"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{pwSuccess}</span>
          </div>
        )}

        <form onSubmit={handlePasswordSubmit} noValidate className="space-y-3.5">
          <div>
            <label
              htmlFor="settings-current-password"
              className="block text-xs font-semibold text-[#747B91] mb-1"
            >
              Mật khẩu hiện tại
            </label>
            <input
              id="settings-current-password"
              type={showPasswords ? 'text' : 'password'}
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => {
                setCurrentPassword(e.target.value);
                if (pwFieldErrors.currentPassword) {
                  setPwFieldErrors((prev) => ({ ...prev, currentPassword: '' }));
                }
              }}
              className={`w-full min-h-[44px] px-3.5 rounded-xl bg-[#F8F9FC] border text-sm focus:outline-none focus:bg-white ${
                pwFieldErrors.currentPassword
                  ? 'border-[#FF6B81]'
                  : 'border-[#E8EAF1] focus:border-[#6C63FF]'
              }`}
            />
            {pwFieldErrors.currentPassword && (
              <p role="alert" className="mt-1 text-xs text-[#B4233C]">
                {pwFieldErrors.currentPassword}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label
                htmlFor="settings-new-password"
                className="block text-xs font-semibold text-[#747B91] mb-1"
              >
                Mật khẩu mới
              </label>
              <input
                id="settings-new-password"
                type={showPasswords ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="Ít nhất 8 ký tự, hoa, thường, số"
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  if (pwFieldErrors.newPassword) {
                    setPwFieldErrors((prev) => ({ ...prev, newPassword: '' }));
                  }
                }}
                className={`w-full min-h-[44px] px-3.5 rounded-xl bg-[#F8F9FC] border text-sm focus:outline-none focus:bg-white ${
                  pwFieldErrors.newPassword
                    ? 'border-[#FF6B81]'
                    : 'border-[#E8EAF1] focus:border-[#6C63FF]'
                }`}
              />
              {pwFieldErrors.newPassword && (
                <p role="alert" className="mt-1 text-xs text-[#B4233C]">
                  {pwFieldErrors.newPassword}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="settings-confirm-password"
                className="block text-xs font-semibold text-[#747B91] mb-1"
              >
                Xác nhận mật khẩu mới
              </label>
              <input
                id="settings-confirm-password"
                type={showPasswords ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmNewPassword}
                onChange={(e) => {
                  setConfirmNewPassword(e.target.value);
                  if (pwFieldErrors.confirmNewPassword) {
                    setPwFieldErrors((prev) => ({
                      ...prev,
                      confirmNewPassword: '',
                    }));
                  }
                }}
                className={`w-full min-h-[44px] px-3.5 rounded-xl bg-[#F8F9FC] border text-sm focus:outline-none focus:bg-white ${
                  pwFieldErrors.confirmNewPassword
                    ? 'border-[#FF6B81]'
                    : 'border-[#E8EAF1] focus:border-[#6C63FF]'
                }`}
              />
              {pwFieldErrors.confirmNewPassword && (
                <p role="alert" className="mt-1 text-xs text-[#B4233C]">
                  {pwFieldErrors.confirmNewPassword}
                </p>
              )}
            </div>
          </div>

          <div className="pt-1">
            <button
              type="submit"
              disabled={isChangingPw}
              className="min-h-[46px] px-5 rounded-2xl bg-[#6C63FF] text-white text-sm font-semibold hover:bg-[#5B52EE] disabled:opacity-65 flex items-center gap-2"
            >
              {isChangingPw && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>
                {isChangingPw ? 'Đang cập nhật...' : 'Cập nhật mật khẩu'}
              </span>
            </button>
          </div>
        </form>
      </section>

      {/* 3. Cài đặt quyền riêng tư & thư viện ảnh */}
      <section
        data-testid="settings-privacy-section"
        className="bg-white rounded-3xl border border-[#E8EAF1] p-5 sm:p-6 shadow-xs space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#6C63FF]" />
            <h2 className="font-display text-base font-bold text-[#20243A]">
              3. Quyền riêng tư & thư viện ảnh
            </h2>
          </div>
          {isDemoMode && activeViewerName ? (
            <span className="px-2.5 py-1 rounded-lg bg-[#6C63FF]/10 text-[11px] font-semibold text-[#6C63FF]">
              Mô phỏng cho vai {activeViewerName} (Demo)
            </span>
          ) : (
            <span className="px-2.5 py-1 rounded-lg bg-[#F8F9FC] border border-[#E8EAF1] text-[11px] font-medium text-[#747B91]">
              Lưu vào tài khoản thật (hiệu lực giữa nhiều người dùng thật sẽ đồng bộ khi nối backend realtime)
            </span>
          )}
        </div>

        {privacyError && (
          <div
            role="alert"
            className="rounded-2xl bg-[#FF6B81]/10 border border-[#FF6B81]/30 px-4 py-3 text-xs sm:text-sm text-[#B4233C] flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{privacyError}</span>
          </div>
        )}

        {privacySuccess && (
          <div
            role="status"
            data-testid="settings-privacy-success"
            className="rounded-2xl bg-[#23B88A]/10 border border-[#23B88A]/30 px-4 py-3 text-xs sm:text-sm text-[#146C50] flex items-start gap-2"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{privacySuccess}</span>
          </div>
        )}

        <form onSubmit={handleSavePrivacy} className="space-y-3">
          <label className="flex items-start justify-between gap-4 p-3.5 rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] cursor-pointer">
            <div>
              <p className="text-sm font-semibold text-[#20243A]">
                Hiển thị hồ sơ trên trang Khám phá
              </p>
              <p className="text-xs text-[#747B91] mt-0.5">
                Cho phép các sinh viên HUST khác nhìn thấy hồ sơ của bạn trong gợi ý kết bạn.
                {isDemoMode ? ' (Hiệu lực ngay khi chuyển vai Demo A ↔ B)' : ' (Mô phỏng cục bộ cho tới khi mở hệ thống người dùng thật)'}
              </p>
            </div>
            <input
              type="checkbox"
              data-testid="settings-toggle-show-in-discover"
              checked={privacy.showInDiscover}
              onChange={(e) =>
                setPrivacy((prev) => ({
                  ...prev,
                  showInDiscover: e.target.checked,
                }))
              }
              className="mt-1 h-5 w-5 accent-[#6C63FF] shrink-0"
            />
          </label>

          <label className="flex items-start justify-between gap-4 p-3.5 rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] cursor-pointer">
            <div>
              <p className="text-sm font-semibold text-[#20243A]">
                Hiển thị email HUST trên hồ sơ cá nhân
              </p>
              <p className="text-xs text-[#747B91] mt-0.5">
                Tắt tùy chọn này nếu bạn chỉ muốn hiển thị tên, khóa và khoa/viện.
              </p>
            </div>
            <input
              type="checkbox"
              data-testid="settings-toggle-show-email"
              checked={privacy.showEmailOnProfile}
              onChange={(e) =>
                setPrivacy((prev) => ({
                  ...prev,
                  showEmailOnProfile: e.target.checked,
                }))
              }
              className="mt-1 h-5 w-5 accent-[#6C63FF] shrink-0"
            />
          </label>

          <label className="flex items-start justify-between gap-4 p-3.5 rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] cursor-pointer">
            <div>
              <p className="text-sm font-semibold text-[#20243A]">
                Cho phép nhận lời mời trò chuyện 3 phút
              </p>
              <p className="text-xs text-[#747B91] mt-0.5">
                Tạm dừng nhận lời mời thử thách 3 phút mới khi bạn đang bận ôn thi.
                {isDemoMode ? ' (Hiệu lực ngay trên Khám phá, Hồ sơ và Tin nhắn khi chuyển vai Demo)' : ''}
              </p>
            </div>
            <input
              type="checkbox"
              data-testid="settings-toggle-allow-challenge"
              checked={privacy.allowChallengeInvites}
              onChange={(e) =>
                setPrivacy((prev) => ({
                  ...prev,
                  allowChallengeInvites: e.target.checked,
                }))
              }
              className="mt-1 h-5 w-5 accent-[#6C63FF] shrink-0"
            />
          </label>

          <label className="flex items-start justify-between gap-4 p-3.5 rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] cursor-pointer">
            <div>
              <p className="text-sm font-semibold text-[#20243A]">
                Hiển thị thư viện ảnh công khai trên hồ sơ
              </p>
              <p className="text-xs text-[#747B91] mt-0.5">
                Đồng bộ trực tiếp với công tắc trong trang Cá nhân. Khi tắt, sinh viên HUST khác chỉ xem ảnh đại diện chính của bạn. (Lưu cục bộ / mô phỏng)
              </p>
            </div>
            <input
              type="checkbox"
              data-testid="settings-toggle-public-gallery"
              checked={galleryPublicDraft}
              onChange={(e) => setGalleryPublicDraft(e.target.checked)}
              className="mt-1 h-5 w-5 accent-[#6C63FF] shrink-0"
            />
          </label>

          <div className="pt-1">
            <button
              type="submit"
              data-testid="settings-save-privacy-btn"
              disabled={isSavingPrivacy}
              className="min-h-[46px] px-5 rounded-2xl bg-[#6C63FF] text-white text-sm font-semibold hover:bg-[#5B52EE] disabled:opacity-65 flex items-center gap-2"
            >
              {isSavingPrivacy && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>
                {isSavingPrivacy ? 'Đang lưu cài đặt...' : 'Lưu quyền riêng tư'}
              </span>
            </button>
          </div>
        </form>
      </section>

      {/* 4. Người dùng đã chặn */}
      <section
        id="blocked-users-section"
        data-testid="settings-blocked-users-section"
        className="bg-white rounded-3xl border border-[#E8EAF1] p-5 sm:p-6 shadow-xs space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Ban className="w-4 h-4 text-[#B4233C]" />
            <h2 className="font-display text-base font-bold text-[#20243A]">
              4. Người dùng đã chặn ({blockedUsers.length})
            </h2>
          </div>
          {isDemoMode && activeViewerName && (
            <span className="px-2.5 py-1 rounded-lg bg-[#6C63FF]/10 text-[11px] font-semibold text-[#6C63FF]">
              Danh sách chặn của vai {activeViewerName} (Demo)
            </span>
          )}
        </div>

        <p className="text-xs text-[#747B91] leading-relaxed">
          Người dùng nằm trong danh sách chặn không thể nhắn tin, gửi lời mời kết bạn hoặc gửi lời mời thử thách trò chuyện 3 phút với bạn. Khi bỏ chặn, trạng thái giữa hai bạn sẽ trở về chưa kết bạn (không tự động kết bạn lại).
        </p>

        {unblockNotice && (
          <div
            role="status"
            data-testid="settings-unblock-notice"
            className="rounded-2xl bg-[#23B88A]/10 border border-[#23B88A]/35 p-3 text-xs text-[#146C50] flex items-start gap-2"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{unblockNotice}</span>
          </div>
        )}

        {blockedUsers.length === 0 ? (
          <div
            data-testid="settings-blocked-empty"
            className="rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] p-5 text-center space-y-1"
          >
            <p className="text-sm font-semibold text-[#20243A]">
              Danh sách người dùng đã chặn đang trống
            </p>
            <p className="text-xs text-[#747B91]">
              Bạn hiện chưa chặn sinh viên HUST nào.
            </p>
          </div>
        ) : (
          <ul
            data-testid="settings-blocked-list"
            className="space-y-2.5"
          >
            {blockedUsers.map((entry) => {
              const blockedDate = new Date(entry.createdAt).toLocaleDateString(
                'vi-VN',
                { day: '2-digit', month: '2-digit', year: 'numeric' }
              );
              return (
                <li
                  key={entry.profile.id}
                  data-testid={`settings-blocked-item-${entry.profile.id}`}
                  className="rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] p-3.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <SafeImage
                      src={entry.profile.avatar}
                      alt={entry.profile.name}
                      className="w-11 h-11 rounded-full object-cover object-top border border-[#E8EAF1] shrink-0 opacity-80"
                      fallbackLabel={entry.profile.name}
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#20243A] truncate">
                        {entry.profile.name}
                      </p>
                      <p className="text-xs text-[#747B91] truncate">
                        {entry.profile.year} · {entry.profile.faculty}
                      </p>
                      <p className="text-[11px] text-[#747B91] mt-0.5">
                        Đã chặn ngày {blockedDate}
                      </p>
                    </div>
                  </div>
                  {onUnblockUser && (
                    <button
                      type="button"
                      data-testid={`settings-unblock-btn-${entry.profile.id}`}
                      onClick={() => setConfirmUnblockEntry(entry)}
                      className="min-h-[40px] px-4 rounded-xl bg-white border border-[#E8EAF1] text-xs font-semibold text-[#20243A] hover:border-[#6C63FF] hover:text-[#6C63FF] transition-colors shrink-0"
                    >
                      Bỏ chặn
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* 5. Đăng xuất */}
      <section className="bg-white rounded-3xl border border-[#E8EAF1] p-5 sm:p-6 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-base font-bold text-[#20243A]">
            5. Đăng xuất tài khoản
          </h2>
          <p className="text-xs text-[#747B91] mt-0.5">
            Kết thúc phiên đăng nhập hiện tại trên thiết bị này và quay về trang Đăng nhập.
          </p>
        </div>
        <button
          type="button"
          onClick={handleLogoutClick}
          disabled={isLoggingOut}
          className="min-h-[46px] px-5 rounded-2xl bg-[#FF6B81]/10 border border-[#FF6B81]/35 text-sm font-semibold text-[#B4233C] hover:bg-[#FF6B81]/15 disabled:opacity-65 flex items-center gap-2"
        >
          {isLoggingOut ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <LogOut className="w-4 h-4" />
          )}
          <span>{isLoggingOut ? 'Đang đăng xuất...' : 'Đăng xuất'}</span>
        </button>
      </section>

      {/* Confirmation Dialog for Unblock */}
      {confirmUnblockEntry && onUnblockUser && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Xác nhận bỏ chặn ${confirmUnblockEntry.profile.name}`}
          data-testid="settings-confirm-unblock-modal"
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
        >
          <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl border border-[#E8EAF1] p-6 shadow-xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-[#23B88A]/12 text-[#146C50] flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div className="space-y-1.5">
                <h2 className="font-display text-base font-bold text-[#20243A]">
                  Bỏ chặn {confirmUnblockEntry.profile.name}?
                </h2>
                <p className="text-sm text-[#747B91] leading-relaxed">
                  Sau khi bỏ chặn, quan hệ giữa bạn và {confirmUnblockEntry.profile.name} sẽ trở về trạng thái <strong>chưa kết bạn</strong>. Hệ thống không tự động khôi phục kết bạn, lời mời cũ hay phòng 3 phút trước đó.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                data-testid="settings-confirm-unblock-cancel-btn"
                onClick={() => setConfirmUnblockEntry(null)}
                className="min-h-[46px] rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm font-semibold text-[#20243A]"
              >
                Hủy
              </button>
              <button
                type="button"
                data-testid="settings-confirm-unblock-submit-btn"
                onClick={() => {
                  const target = confirmUnblockEntry;
                  setConfirmUnblockEntry(null);
                  onUnblockUser(target.profile.id);
                  setUnblockNotice(
                    `Đã bỏ chặn ${target.profile.name}. Trạng thái giữa hai bạn đã trở về chưa kết bạn.`
                  );
                }}
                className="min-h-[46px] rounded-2xl bg-[#6C63FF] text-white text-sm font-semibold hover:bg-[#5B52EE]"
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
