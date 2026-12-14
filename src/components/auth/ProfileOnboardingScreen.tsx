import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Check,
  CheckCircle2,
  Loader2,
  LogOut,
  Plus,
  RotateCcw,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  ALL_INTEREST_TAGS,
  CONNECTION_PURPOSES,
  HUST_COHORTS,
  HUST_COURSES,
  HUST_SCHOOLS,
  HUST_UNIVERSITY_NAME,
} from '../../data/mockData';
import { AuthUser, OnboardingDraft } from '../../types/union';
import { ApiError, submitCompleteProfile } from '../../utils/authApi';
import {
  getOnboardingDraftStorageKey,
  MAX_ONBOARDING_COURSES,
  mergeDraftWithAuthUser,
  MIN_ONBOARDING_INTERESTS,
  parseOnboardingDraft,
  PRESET_AVATAR_OPTIONS,
  toggleCourseSelection,
  validateOnboardingInput,
  ValidationErrors,
} from '../../utils/authLogic';
import { toggleInterestSelection } from '../../utils/unionLogic';
import { SafeImage } from '../mobile/SafeImage';

interface ProfileOnboardingScreenProps {
  user: AuthUser;
  guardNotice?: string | null;
  onProfileCompleted: (updatedUser: AuthUser) => void;
  onLogout: () => Promise<void>;
}

async function resizeImageFileToDataUrl(file: File): Promise<string> {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    throw new Error('Chỉ hỗ trợ ảnh định dạng PNG, JPG hoặc WebP.');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Dung lượng ảnh tối đa là 5MB.');
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Không thể đọc tệp ảnh đã chọn.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Tệp ảnh không hợp lệ.'));
      img.onload = () => {
        const maxDim = 512;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Trình duyệt không hỗ trợ xử lý ảnh.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        resolve(dataUrl);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export const ProfileOnboardingScreen: React.FC<
  ProfileOnboardingScreenProps
> = ({ user, guardNotice, onProfileCompleted, onLogout }) => {
  const storageKey = getOnboardingDraftStorageKey(user.id);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const initialHydrated = (() => {
    if (typeof window === 'undefined') {
      return mergeDraftWithAuthUser(user, null);
    }
    const saved = parseOnboardingDraft(window.localStorage.getItem(storageKey));
    return mergeDraftWithAuthUser(user, saved);
  })();

  const [fullName, setFullName] = useState(initialHydrated.fullName);
  const [avatar, setAvatar] = useState(initialHydrated.avatar);
  const [cohort, setCohort] = useState(initialHydrated.cohort);
  const [faculty, setFaculty] = useState(initialHydrated.faculty);
  const [courses, setCourses] = useState<string[]>(initialHydrated.courses);
  const [customCourse, setCustomCourse] = useState('');
  const [bio, setBio] = useState(initialHydrated.bio);
  const [purposes, setPurposes] = useState<string[]>(initialHydrated.purposes);
  const [interests, setInterests] = useState<string[]>(
    initialHydrated.interests
  );
  const [restoredFromDraft, setRestoredFromDraft] = useState(
    initialHydrated.restoredFromDraft
  );

  const [avatarUploadError, setAvatarUploadError] = useState<string | null>(
    null
  );
  const [fieldErrors, setFieldErrors] = useState<ValidationErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  // Auto-save non-sensitive form draft to localStorage so reload never loses progress
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const hasProgress =
      fullName.trim().length > 0 ||
      cohort.length > 0 ||
      faculty.length > 0 ||
      courses.length > 0 ||
      interests.length > 0 ||
      purposes.length > 0 ||
      bio.trim().length > 0;

    if (!hasProgress) {
      window.localStorage.removeItem(storageKey);
      return;
    }

    const draft: OnboardingDraft = {
      fullName,
      avatar,
      cohort,
      faculty,
      courses,
      interests,
      purposes,
      bio,
      updatedAt: Date.now(),
    };

    try {
      window.localStorage.setItem(storageKey, JSON.stringify(draft));
    } catch {
      // Ignore storage quota errors gracefully
    }
  }, [
    storageKey,
    fullName,
    avatar,
    cohort,
    faculty,
    courses,
    interests,
    purposes,
    bio,
  ]);

  const clearDraft = () => {
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(storageKey);
    }
    setFullName('');
    setAvatar(PRESET_AVATAR_OPTIONS[0].src);
    setCohort('');
    setFaculty('');
    setCourses([]);
    setInterests([]);
    setPurposes([]);
    setBio('');
    setCustomCourse('');
    setRestoredFromDraft(false);
    setFieldErrors({});
  };

  const handleAvatarFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAvatarUploadError(null);
    try {
      const dataUrl = await resizeImageFileToDataUrl(file);
      setAvatar(dataUrl);
      if (fieldErrors.avatar) {
        setFieldErrors((prev) => ({ ...prev, avatar: '' }));
      }
    } catch (err) {
      setAvatarUploadError(
        err instanceof Error ? err.message : 'Không thể tải ảnh đại diện lên.'
      );
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleAddCustomCourse = () => {
    const trimmed = customCourse.trim();
    if (!trimmed) return;
    setCourses((prev) =>
      toggleCourseSelection(prev, trimmed, MAX_ONBOARDING_COURSES)
    );
    setCustomCourse('');
    if (fieldErrors.courses) {
      setFieldErrors((prev) => ({ ...prev, courses: '' }));
    }
  };

  const handleTogglePurpose = (purpose: string) => {
    setPurposes((prev) =>
      prev.includes(purpose)
        ? prev.filter((item) => item !== purpose)
        : [...prev, purpose]
    );
    if (fieldErrors.purposes) {
      setFieldErrors((prev) => ({ ...prev, purposes: '' }));
    }
  };

  const handleToggleInterest = (tag: string) => {
    setInterests((prev) => toggleInterestSelection(prev, tag));
    if (fieldErrors.interests) {
      setFieldErrors((prev) => ({ ...prev, interests: '' }));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setSubmitError(null);

    const errors = validateOnboardingInput({
      fullName,
      avatar,
      cohort,
      faculty,
      courses,
      interests,
      purposes,
      bio,
    });

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});
    setIsSubmitting(true);

    try {
      const updatedUser = await submitCompleteProfile({
        fullName: fullName.trim(),
        avatar,
        cohort,
        faculty,
        courses,
        interests,
        purposes,
        bio: bio.trim(),
      });

      if (typeof window !== 'undefined') {
        window.localStorage.removeItem(storageKey);
      }

      onProfileCompleted(updatedUser);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.field) {
          setFieldErrors({ [err.field]: err.message });
        } else {
          setSubmitError(err.message);
        }
      } else {
        setSubmitError('Không thể lưu hồ sơ lúc này. Vui lòng thử lại.');
      }
    } finally {
      setIsSubmitting(false);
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

  return (
    <div className="min-h-dvh bg-[#F8F9FC] text-[#20243A] flex flex-col">
      {/* Focused Onboarding Header */}
      <header className="sticky top-0 z-30 h-14 px-4 sm:px-6 lg:px-8 bg-white/95 backdrop-blur-md border-b border-[#E8EAF1] flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-[#6C63FF] text-white font-display font-extrabold text-base flex items-center justify-center">
            U
          </div>
          <span className="font-display font-extrabold text-lg tracking-tight text-[#20243A]">
            UNION HUST
          </span>
          <span className="hidden sm:inline text-xs text-[#747B91]">
            · Hoàn thiện hồ sơ cá nhân
          </span>
        </div>

        <button
          type="button"
          onClick={handleLogoutClick}
          disabled={isLoggingOut}
          className="min-h-[40px] px-3.5 rounded-xl bg-[#F8F9FC] border border-[#E8EAF1] text-xs font-semibold text-[#20243A] hover:border-[#FF6B81] hover:text-[#B4233C] flex items-center gap-1.5 transition-colors"
        >
          {isLoggingOut ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <LogOut className="w-3.5 h-3.5" />
          )}
          <span>Đăng xuất</span>
        </button>
      </header>

      <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-5">
        <div>
          <p className="text-xs font-semibold text-[#6C63FF]">
            Bước hoàn thiện hồ sơ · Chỉ thực hiện một lần
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#20243A] mt-1">
            Hoàn thiện hồ sơ cá nhân
          </h1>
          <p className="text-sm text-[#747B91] mt-1">
            Thông tin của bạn sẽ được lưu vào tài khoản UNION HUST để gợi ý các bạn Bách khoa cùng sở thích và môn học. Bạn có thể chỉnh sửa lại bất kỳ lúc nào.
          </p>
        </div>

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

        {/* Draft Auto-Restored Notice */}
        {restoredFromDraft && (
          <div
            role="status"
            data-testid="draft-restored-banner"
            className="rounded-2xl bg-[#23B88A]/10 border border-[#23B88A]/30 px-4 py-3 text-xs sm:text-sm text-[#146C50] flex flex-wrap items-center justify-between gap-2"
          >
            <span className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                Đã tự động khôi phục dữ liệu hồ sơ bạn đang nhập trước đó.
              </span>
            </span>
            <button
              type="button"
              onClick={clearDraft}
              className="text-xs font-semibold underline hover:no-underline flex items-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Nhập lại từ đầu</span>
            </button>
          </div>
        )}

        {/* Account Summary */}
        <section
          aria-label="Thông tin tài khoản đang đăng nhập"
          className="bg-white rounded-3xl border border-[#E8EAF1] p-4 sm:p-5 shadow-xs flex flex-wrap items-center justify-between gap-3"
        >
          <div>
            <p className="text-[11px] font-semibold text-[#747B91]">
              Tài khoản đang thiết lập hồ sơ
            </p>
            <p className="text-sm font-semibold text-[#20243A] break-all">
              {user.email}
            </p>
          </div>
          <span className="text-xs font-medium text-[#6C63FF] bg-[#6C63FF]/8 px-3 py-1.5 rounded-full">
            {HUST_UNIVERSITY_NAME}
          </span>
        </section>

        {/* Main Profile Completion Form */}
        <form
          onSubmit={handleSubmit}
          noValidate
          className="bg-white rounded-3xl border border-[#E8EAF1] p-5 sm:p-7 shadow-xs space-y-6"
        >
          {submitError && (
            <div
              role="alert"
              className="rounded-2xl bg-[#FF6B81]/10 border border-[#FF6B81]/30 px-4 py-3 text-xs sm:text-sm text-[#B4233C] flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{submitError}</span>
            </div>
          )}

          {/* Avatar Selection + Upload */}
          <div className="space-y-3">
            <label className="block text-xs font-semibold text-[#747B91]">
              Ảnh đại diện <span className="text-[#FF6B81]">*</span>
            </label>
            <div className="flex flex-col sm:flex-row sm:items-center gap-4">
              <div className="w-24 h-24 rounded-2xl overflow-hidden bg-[#EEF0F7] border border-[#E8EAF1] shrink-0">
                <SafeImage
                  src={avatar}
                  alt="Xem trước ảnh đại diện"
                  className="w-full h-full object-cover object-top"
                  fallbackLabel={fullName || 'HUST'}
                />
              </div>

              <div className="space-y-2.5 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  {PRESET_AVATAR_OPTIONS.map((option) => {
                    const selected = avatar === option.src;
                    return (
                      <button
                        key={option.src}
                        type="button"
                        onClick={() => {
                          setAvatar(option.src);
                          setAvatarUploadError(null);
                        }}
                        aria-label={`Chọn ${option.label}`}
                        aria-pressed={selected}
                        className={`w-12 h-12 rounded-xl overflow-hidden border-2 transition-all ${
                          selected
                            ? 'border-[#6C63FF] ring-2 ring-[#6C63FF]/25'
                            : 'border-[#E8EAF1] hover:border-[#6C63FF]/50'
                        }`}
                      >
                        <SafeImage
                          src={option.src}
                          alt={option.label}
                          className="w-full h-full object-cover object-top"
                        />
                      </button>
                    );
                  })}

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleAvatarFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="min-h-[44px] px-3.5 rounded-xl bg-[#F8F9FC] border border-[#E8EAF1] text-xs font-semibold text-[#6C63FF] hover:border-[#6C63FF] flex items-center gap-1.5"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Tải ảnh từ máy</span>
                  </button>
                </div>
                <p className="text-[11px] text-[#747B91]">
                  Chọn nhanh ảnh mẫu hoặc tải ảnh chân dung của bạn (PNG, JPG, WebP · tối đa 5MB).
                </p>
                {avatarUploadError && (
                  <p role="alert" className="text-xs text-[#B4233C]">
                    {avatarUploadError}
                  </p>
                )}
                {fieldErrors.avatar && (
                  <p role="alert" className="text-xs text-[#B4233C]">
                    {fieldErrors.avatar}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Full Name & Cohort */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="onboarding-fullname"
                className="block text-xs font-semibold text-[#747B91] mb-1.5"
              >
                Họ và tên <span className="text-[#FF6B81]">*</span>
              </label>
              <input
                id="onboarding-fullname"
                name="fullName"
                type="text"
                placeholder="Ví dụ: Trần Minh Tân"
                value={fullName}
                onChange={(e) => {
                  setFullName(e.target.value);
                  if (fieldErrors.fullName) {
                    setFieldErrors((prev) => ({ ...prev, fullName: '' }));
                  }
                }}
                aria-invalid={Boolean(fieldErrors.fullName)}
                className={`w-full min-h-[44px] px-3.5 rounded-xl bg-[#F8F9FC] border text-sm text-[#20243A] focus:outline-none focus:bg-white ${
                  fieldErrors.fullName
                    ? 'border-[#FF6B81]'
                    : 'border-[#E8EAF1] focus:border-[#6C63FF]'
                }`}
              />
              {fieldErrors.fullName && (
                <p role="alert" className="mt-1.5 text-xs text-[#B4233C]">
                  {fieldErrors.fullName}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="onboarding-cohort"
                className="block text-xs font-semibold text-[#747B91] mb-1.5"
              >
                Khóa học <span className="text-[#FF6B81]">*</span>
              </label>
              <select
                id="onboarding-cohort"
                name="cohort"
                value={cohort}
                onChange={(e) => {
                  setCohort(e.target.value);
                  if (fieldErrors.cohort) {
                    setFieldErrors((prev) => ({ ...prev, cohort: '' }));
                  }
                }}
                aria-invalid={Boolean(fieldErrors.cohort)}
                className={`w-full min-h-[44px] px-3.5 rounded-xl bg-[#F8F9FC] border text-sm text-[#20243A] focus:outline-none focus:bg-white ${
                  fieldErrors.cohort
                    ? 'border-[#FF6B81]'
                    : 'border-[#E8EAF1] focus:border-[#6C63FF]'
                }`}
              >
                <option value="">-- Chọn khóa học (K65 - K71) --</option>
                {HUST_COHORTS.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
              {fieldErrors.cohort && (
                <p role="alert" className="mt-1.5 text-xs text-[#B4233C]">
                  {fieldErrors.cohort}
                </p>
              )}
            </div>
          </div>

          {/* Faculty / School at HUST */}
          <div>
            <label
              htmlFor="onboarding-faculty"
              className="block text-xs font-semibold text-[#747B91] mb-1.5"
            >
              Khoa / Viện trực thuộc HUST <span className="text-[#FF6B81]">*</span>
            </label>
            <select
              id="onboarding-faculty"
              name="faculty"
              value={faculty}
              onChange={(e) => {
                setFaculty(e.target.value);
                if (fieldErrors.faculty) {
                  setFieldErrors((prev) => ({ ...prev, faculty: '' }));
                }
              }}
              aria-invalid={Boolean(fieldErrors.faculty)}
              className={`w-full min-h-[44px] px-3.5 rounded-xl bg-[#F8F9FC] border text-sm text-[#20243A] focus:outline-none focus:bg-white ${
                fieldErrors.faculty
                  ? 'border-[#FF6B81]'
                  : 'border-[#E8EAF1] focus:border-[#6C63FF]'
              }`}
            >
              <option value="">-- Chọn Trường / Khoa / Viện --</option>
              {HUST_SCHOOLS.map((school) => (
                <option key={school} value={school}>
                  {school}
                </option>
              ))}
            </select>
            {fieldErrors.faculty && (
              <p role="alert" className="mt-1.5 text-xs text-[#B4233C]">
                {fieldErrors.faculty}
              </p>
            )}
          </div>

          {/* Courses / Classes */}
          <div className="space-y-3">
            <div className="flex items-baseline justify-between gap-2">
              <label
                htmlFor="onboarding-custom-course"
                className="text-xs font-semibold text-[#747B91]"
              >
                Môn học hoặc lớp học hiện tại{' '}
                <span className="text-[#FF6B81]">*</span>
              </label>
              <span className="text-xs font-medium text-[#747B91] tabular-nums">
                Đã chọn {courses.length}/{MAX_ONBOARDING_COURSES}
              </span>
            </div>

            {courses.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {courses.map((course) => (
                  <span
                    key={course}
                    className="inline-flex items-center gap-1.5 pl-3 pr-1.5 py-1 rounded-full bg-[#23B88A]/12 text-[#146C50] text-xs font-semibold"
                  >
                    <span>{course}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setCourses((prev) => toggleCourseSelection(prev, course))
                      }
                      aria-label={`Bỏ môn ${course}`}
                      className="w-5 h-5 rounded-full hover:bg-[#23B88A]/20 flex items-center justify-center"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              {HUST_COURSES.map((course) => {
                const selected = courses.some(
                  (item) => item.toLowerCase() === course.toLowerCase()
                );
                const disabled =
                  !selected && courses.length >= MAX_ONBOARDING_COURSES;
                return (
                  <button
                    key={course}
                    type="button"
                    disabled={disabled}
                    aria-pressed={selected}
                    onClick={() => {
                      setCourses((prev) =>
                        toggleCourseSelection(
                          prev,
                          course,
                          MAX_ONBOARDING_COURSES
                        )
                      );
                      if (fieldErrors.courses) {
                        setFieldErrors((prev) => ({ ...prev, courses: '' }));
                      }
                    }}
                    className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-medium border transition-colors flex items-center gap-1.5 ${
                      selected
                        ? 'bg-[#6C63FF]/10 text-[#6C63FF] border-[#6C63FF]/40'
                        : disabled
                          ? 'bg-[#F8F9FC] text-[#747B91]/50 border-[#E8EAF1] cursor-not-allowed'
                          : 'bg-[#F8F9FC] text-[#20243A] border-[#E8EAF1] hover:border-[#6C63FF]/50 hover:bg-white'
                    }`}
                  >
                    {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                    <span>{course}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex gap-2">
              <input
                id="onboarding-custom-course"
                type="text"
                placeholder="Hoặc nhập tên/mã môn học, lớp học (VD: IT4549 - Lớp 02)"
                value={customCourse}
                onChange={(e) => setCustomCourse(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddCustomCourse();
                  }
                }}
                className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm text-[#20243A] focus:outline-none focus:bg-white focus:border-[#6C63FF]"
              />
              <button
                type="button"
                onClick={handleAddCustomCourse}
                disabled={
                  !customCourse.trim() ||
                  courses.length >= MAX_ONBOARDING_COURSES
                }
                className="min-h-[44px] px-4 rounded-xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm font-semibold text-[#6C63FF] hover:border-[#6C63FF] disabled:opacity-50 flex items-center gap-1.5 shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>Thêm</span>
              </button>
            </div>

            {fieldErrors.courses && (
              <p role="alert" className="text-xs text-[#B4233C]">
                {fieldErrors.courses}
              </p>
            )}
          </div>

          {/* Bio (Required) */}
          <div>
            <div className="flex items-baseline justify-between gap-2 mb-1.5">
              <label
                htmlFor="onboarding-bio"
                className="block text-xs font-semibold text-[#747B91]"
              >
                Giới thiệu bản thân <span className="text-[#FF6B81]">*</span>
              </label>
              <span className="text-[11px] text-[#747B91] tabular-nums">
                {bio.trim().length}/280 ký tự (tối thiểu 10)
              </span>
            </div>
            <textarea
              id="onboarding-bio"
              rows={3}
              maxLength={280}
              placeholder="Ví dụ: Mình là sinh viên SoICT thích học nhóm ở thư viện Tạ Quang Bửu, xem phim indie và chơi cầu lông cuối tuần..."
              value={bio}
              onChange={(e) => {
                setBio(e.target.value);
                if (fieldErrors.bio) {
                  setFieldErrors((prev) => ({ ...prev, bio: '' }));
                }
              }}
              aria-invalid={Boolean(fieldErrors.bio)}
              className={`w-full p-3.5 rounded-xl bg-[#F8F9FC] border text-sm text-[#20243A] focus:outline-none focus:bg-white ${
                fieldErrors.bio
                  ? 'border-[#FF6B81]'
                  : 'border-[#E8EAF1] focus:border-[#6C63FF]'
              }`}
            />
            {fieldErrors.bio && (
              <p role="alert" className="mt-1 text-xs text-[#B4233C]">
                {fieldErrors.bio}
              </p>
            )}
          </div>

          {/* Connection Purposes (Required >= 1) */}
          <div className="space-y-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-xs font-semibold text-[#747B91]">
                Mục đích kết bạn <span className="text-[#FF6B81]">*</span>
              </h2>
              <span className="text-xs font-semibold text-[#23B88A] tabular-nums">
                Đã chọn {purposes.length}
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              {CONNECTION_PURPOSES.map((purpose) => {
                const selected = purposes.includes(purpose);
                return (
                  <button
                    key={purpose}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => handleTogglePurpose(purpose)}
                    className={`min-h-[42px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium border transition-colors flex items-center gap-1.5 ${
                      selected
                        ? 'bg-[#23B88A]/12 text-[#146C50] border-[#23B88A]/45 font-semibold'
                        : 'bg-[#F8F9FC] text-[#20243A] border-[#E8EAF1] hover:border-[#23B88A]/40 hover:bg-white'
                    }`}
                  >
                    {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                    <span>{purpose}</span>
                  </button>
                );
              })}
            </div>

            {fieldErrors.purposes && (
              <p role="alert" className="text-xs text-[#B4233C]">
                {fieldErrors.purposes}
              </p>
            )}
          </div>

          {/* Interests (At least 3, unlimited upper) */}
          <div className="space-y-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-xs font-semibold text-[#747B91]">
                Sở thích của bạn (chọn ít nhất {MIN_ONBOARDING_INTERESTS} sở thích){' '}
                <span className="text-[#FF6B81]">*</span>
              </h2>
              <span
                data-testid="onboarding-interest-counter"
                className={`text-xs font-semibold tabular-nums shrink-0 ${
                  interests.length >= MIN_ONBOARDING_INTERESTS
                    ? 'text-[#146C50]'
                    : 'text-[#6C63FF]'
                }`}
              >
                Đã chọn {interests.length} (tối thiểu {MIN_ONBOARDING_INTERESTS})
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              {ALL_INTEREST_TAGS.map((tag) => {
                const selected = interests.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => handleToggleInterest(tag)}
                    className={`min-h-[44px] px-4 py-2 rounded-full text-sm font-medium transition-all duration-150 flex items-center gap-1.5 border ${
                      selected
                        ? 'bg-[#6C63FF] text-white border-[#6C63FF] shadow-xs'
                        : 'bg-[#F8F9FC] text-[#20243A] border-[#E8EAF1] hover:border-[#6C63FF]/50 hover:bg-white'
                    }`}
                  >
                    {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                    <span className="whitespace-nowrap">{tag}</span>
                  </button>
                );
              })}
            </div>

            {fieldErrors.interests && (
              <p role="alert" className="text-xs text-[#B4233C]">
                {fieldErrors.interests}
              </p>
            )}
          </div>

          <div className="pt-3 border-t border-[#E8EAF1] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs text-[#747B91]">
              Thông tin đang nhập được tự động lưu tạm nếu bạn tải lại trang.
            </p>
            <button
              type="submit"
              disabled={isSubmitting}
              className="min-h-[48px] px-7 rounded-2xl bg-[#6C63FF] text-white font-semibold text-sm hover:bg-[#5B52EE] shadow-xs transition-all duration-150 flex items-center justify-center gap-2 shrink-0 disabled:opacity-65"
            >
              {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>
                {isSubmitting ? 'Đang lưu hồ sơ...' : 'Hoàn thiện & Vào trang chủ'}
              </span>
            </button>
          </div>
        </form>
      </main>
    </div>
  );
};
