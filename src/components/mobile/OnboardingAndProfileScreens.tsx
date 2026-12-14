import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Camera,
  Check,
  CheckCircle2,
  Edit3,
  Eye,
  Loader2,
  LogOut,
  Pencil,
  Plus,
  Settings,
  Upload,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  ALL_INTEREST_TAGS,
  CONNECTION_PURPOSES,
  HUST_COHORTS,
  HUST_COURSES,
  HUST_SCHOOLS,
  HUST_UNIVERSITY_NAME,
} from '../../data/mockData';
import { ProfilePhotoItem, StudentProfile } from '../../types/union';
import {
  MAX_ONBOARDING_COURSES,
  MIN_ONBOARDING_INTERESTS,
  PRESET_AVATAR_OPTIONS,
  toggleCourseSelection,
  ValidationErrors,
} from '../../utils/authLogic';
import {
  addOrUpdateCourseList,
  hasUnsavedProfileChanges,
  MAX_GALLERY_PHOTOS,
  ProfileEditDraft,
  validatePhotoFile,
  validateProfileEditDraft,
} from '../../utils/profileGalleryLogic';
import { toggleInterestSelection } from '../../utils/unionLogic';
import { LightboxPhotoItem, PhotoLightboxModal } from './PhotoLightboxModal';
import { ProfileGallerySection } from './ProfileGallerySection';
import { ProfilePreviewModal } from './ProfilePreviewModal';
import { SafeImage } from './SafeImage';

export interface ProfileUpdatePayload {
  profile: StudentProfile;
  uploadedAvatarFile?: File | null;
}

interface MyProfileScreenProps {
  profile: StudentProfile;
  galleryPhotos: ProfilePhotoItem[];
  showEmailOnProfile?: boolean;
  showInDiscover?: boolean;
  showGalleryOnPublicProfile: boolean;
  isDemoMode?: boolean;
  demoBarNode?: React.ReactNode;
  presenceControlNode?: React.ReactNode;
  storageError?: string | null;
  onClearStorageError?: () => void;
  onUpdateProfile: (payload: ProfileUpdatePayload) => Promise<void> | void;
  onQuickReplaceAvatar: (file: File) => Promise<void>;
  onAddGalleryPhotos: (files: File[]) => Promise<void>;
  onMoveGalleryPhoto: (
    photoId: string,
    direction: 'prev' | 'next'
  ) => Promise<void>;
  onSetGalleryPhotoAsAvatar: (photoId: string) => Promise<void>;
  onDeleteGalleryPhoto: (photoId: string) => Promise<void>;
  onTogglePublicGallery: (next: boolean) => void;
  onOpenSettings?: () => void;
  onLogout?: () => Promise<void> | void;
}

function profileToEditDraft(profile: StudentProfile): ProfileEditDraft {
  return {
    name: profile.name,
    year: HUST_COHORTS.includes(profile.year) ? profile.year : 'K69',
    faculty: HUST_SCHOOLS.includes(profile.faculty)
      ? profile.faculty
      : HUST_SCHOOLS[0],
    courses: [...(profile.courses || [])],
    bio: profile.bio,
    interests: [...profile.interests],
    purposes: [...profile.purposes],
    avatar: profile.avatar,
  };
}

export const MyProfileScreen: React.FC<MyProfileScreenProps> = ({
  profile,
  galleryPhotos,
  showEmailOnProfile = false,
  showInDiscover = true,
  showGalleryOnPublicProfile,
  isDemoMode = false,
  demoBarNode,
  presenceControlNode,
  storageError = null,
  onClearStorageError,
  onUpdateProfile,
  onQuickReplaceAvatar,
  onAddGalleryPhotos,
  onMoveGalleryPhoto,
  onSetGalleryPhotoAsAvatar,
  onDeleteGalleryPhoto,
  onTogglePublicGallery,
  onOpenSettings,
  onLogout,
}) => {
  const quickAvatarInputRef = useRef<HTMLInputElement | null>(null);
  const editAvatarInputRef = useRef<HTMLInputElement | null>(null);

  const [isEditing, setIsEditing] = useState(false);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [lightboxPhotosOverride, setLightboxPhotosOverride] = useState<
    LightboxPhotoItem[] | null
  >(null);

  // Edit Profile Draft State
  const [initialDraft, setInitialDraft] = useState<ProfileEditDraft>(() =>
    profileToEditDraft(profile)
  );
  const [draftName, setDraftName] = useState(profile.name);
  const [draftAvatar, setDraftAvatar] = useState(profile.avatar);
  const [pendingAvatarFile, setPendingAvatarFile] = useState<File | null>(null);
  const [pendingAvatarPreviewUrl, setPendingAvatarPreviewUrl] = useState<
    string | null
  >(null);
  const [draftYear, setDraftYear] = useState(profile.year);
  const [draftFaculty, setDraftFaculty] = useState(profile.faculty);
  const [draftCourses, setDraftCourses] = useState<string[]>(
    profile.courses || []
  );
  const [customCourse, setCustomCourse] = useState('');
  const [editingCourseIndex, setEditingCourseIndex] = useState<number | null>(
    null
  );
  const [editingCourseText, setEditingCourseText] = useState('');
  const [courseInlineError, setCourseInlineError] = useState<string | null>(
    null
  );
  const [draftBio, setDraftBio] = useState(profile.bio);
  const [draftInterests, setDraftInterests] = useState<string[]>(
    profile.interests
  );
  const [draftPurposes, setDraftPurposes] = useState<string[]>(
    profile.purposes
  );
  const [fieldErrors, setFieldErrors] = useState<ValidationErrors>({});
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isQuickUploadingAvatar, setIsQuickUploadingAvatar] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [showUnsavedConfirm, setShowUnsavedConfirm] = useState(false);

  // Revoke staged avatar preview URL when replaced or unmounted
  const pendingAvatarUrlRef = useRef<string | null>(null);
  pendingAvatarUrlRef.current = pendingAvatarPreviewUrl;
  useEffect(() => {
    return () => {
      if (pendingAvatarUrlRef.current) {
        URL.revokeObjectURL(pendingAvatarUrlRef.current);
      }
    };
  }, []);

  // Close editor/preview cleanly when switching between real account / Demo A / Demo B
  useEffect(() => {
    if (pendingAvatarUrlRef.current) {
      URL.revokeObjectURL(pendingAvatarUrlRef.current);
    }
    setPendingAvatarPreviewUrl(null);
    setPendingAvatarFile(null);
    setIsEditing(false);
    setIsPreviewOpen(false);
    setShowUnsavedConfirm(false);
    setSaveError(null);
    setAvatarError(null);
    setFieldErrors({});
    setLightboxIndex(null);
    setLightboxPhotosOverride(null);
  }, [profile.id]);

  const allProfileLightboxPhotos: LightboxPhotoItem[] = useMemo(() => {
    return [
      {
        id: `avatar-${profile.id}`,
        url: profile.avatar,
        label: `Ảnh đại diện chính của ${profile.name}`,
        badge: 'Ảnh đại diện chính',
      },
      ...galleryPhotos.map((photo, idx) => ({
        id: photo.id,
        url: photo.url,
        label: photo.fileName || `Ảnh phụ #${idx + 1}`,
        badge: `Ảnh phụ #${idx + 1}`,
        meta: photo.isLocalOnly ? 'Lưu cục bộ trên trình duyệt' : undefined,
      })),
    ];
  }, [galleryPhotos, profile.avatar, profile.id, profile.name]);

  const currentDraft: ProfileEditDraft = {
    name: draftName,
    year: draftYear,
    faculty: draftFaculty,
    courses: draftCourses,
    bio: draftBio,
    interests: draftInterests,
    purposes: draftPurposes,
    avatar: pendingAvatarPreviewUrl || draftAvatar,
  };

  const isDirty = isEditing
    ? hasUnsavedProfileChanges(
        initialDraft,
        currentDraft,
        Boolean(pendingAvatarFile)
      )
    : false;

  const clearPendingAvatarFile = () => {
    if (pendingAvatarPreviewUrl) {
      URL.revokeObjectURL(pendingAvatarPreviewUrl);
    }
    setPendingAvatarPreviewUrl(null);
    setPendingAvatarFile(null);
  };

  const openEditor = () => {
    const base = profileToEditDraft(profile);
    clearPendingAvatarFile();
    setInitialDraft(base);
    setDraftName(base.name);
    setDraftAvatar(base.avatar);
    setDraftYear(base.year);
    setDraftFaculty(base.faculty);
    setDraftCourses(base.courses);
    setCustomCourse('');
    setEditingCourseIndex(null);
    setEditingCourseText('');
    setCourseInlineError(null);
    setDraftBio(base.bio);
    setDraftInterests(base.interests);
    setDraftPurposes(base.purposes);
    setFieldErrors({});
    setAvatarError(null);
    setSaveError(null);
    setShowUnsavedConfirm(false);
    setIsPreviewOpen(false);
    setIsEditing(true);
  };

  const forceCloseEditor = () => {
    clearPendingAvatarFile();
    setShowUnsavedConfirm(false);
    setIsEditing(false);
    setFieldErrors({});
    setSaveError(null);
    setAvatarError(null);
    setEditingCourseIndex(null);
    setCourseInlineError(null);
  };

  const requestCloseEditor = () => {
    if (isSaving) return;
    if (isDirty) {
      setShowUnsavedConfirm(true);
      return;
    }
    forceCloseEditor();
  };

  const handleQuickAvatarInputChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (quickAvatarInputRef.current) {
      quickAvatarInputRef.current.value = '';
    }
    if (!file) return;

    setAvatarError(null);
    onClearStorageError?.();
    const check = validatePhotoFile(file);
    if (!check.valid) {
      setAvatarError(
        check.error || 'Ảnh đại diện không hợp lệ (JPG, PNG, WebP · tối đa 5 MB).'
      );
      return;
    }

    setIsQuickUploadingAvatar(true);
    try {
      await onQuickReplaceAvatar(file);
      setSaveSuccess(
        isDemoMode
          ? `Đã cập nhật ảnh đại diện chính cho ${profile.name} (lưu cục bộ Demo).`
          : 'Đã cập nhật ảnh đại diện chính của bạn.'
      );
    } catch (err) {
      setAvatarError(
        err instanceof Error
          ? err.message
          : 'Không thể cập nhật ảnh đại diện lúc này.'
      );
    } finally {
      setIsQuickUploadingAvatar(false);
    }
  };

  const handleEditAvatarFileChange = (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (editAvatarInputRef.current) {
      editAvatarInputRef.current.value = '';
    }
    if (!file) return;

    setAvatarError(null);
    const check = validatePhotoFile(file);
    if (!check.valid) {
      setAvatarError(
        check.error || 'Chỉ hỗ trợ ảnh JPG, PNG hoặc WebP tối đa 5 MB.'
      );
      return;
    }

    if (pendingAvatarPreviewUrl) {
      URL.revokeObjectURL(pendingAvatarPreviewUrl);
    }
    const nextUrl = URL.createObjectURL(file);
    setPendingAvatarFile(file);
    setPendingAvatarPreviewUrl(nextUrl);
    if (fieldErrors.avatar) {
      setFieldErrors((prev) => ({ ...prev, avatar: '' }));
    }
  };

  const handleSelectPresetAvatar = (presetSrc: string) => {
    clearPendingAvatarFile();
    setDraftAvatar(presetSrc);
    setAvatarError(null);
    if (fieldErrors.avatar) {
      setFieldErrors((prev) => ({ ...prev, avatar: '' }));
    }
  };

  const togglePurpose = (purpose: string) => {
    setDraftPurposes((prev) =>
      prev.includes(purpose)
        ? prev.filter((p) => p !== purpose)
        : [...prev, purpose]
    );
    if (fieldErrors.purposes) {
      setFieldErrors((prev) => ({ ...prev, purposes: '' }));
    }
  };

  const handleAddCourse = () => {
    setCourseInlineError(null);
    const res = addOrUpdateCourseList(
      draftCourses,
      customCourse,
      undefined,
      MAX_ONBOARDING_COURSES
    );
    if (res.error) {
      setCourseInlineError(res.error);
      return;
    }
    setDraftCourses(res.courses);
    setCustomCourse('');
    if (fieldErrors.courses) {
      setFieldErrors((prev) => ({ ...prev, courses: '' }));
    }
  };

  const handleStartEditCourse = (idx: number) => {
    setCourseInlineError(null);
    setEditingCourseIndex(idx);
    setEditingCourseText(draftCourses[idx] || '');
  };

  const handleConfirmEditCourse = () => {
    if (editingCourseIndex === null) return;
    setCourseInlineError(null);
    const res = addOrUpdateCourseList(
      draftCourses,
      editingCourseText,
      editingCourseIndex,
      MAX_ONBOARDING_COURSES
    );
    if (res.error) {
      setCourseInlineError(res.error);
      return;
    }
    setDraftCourses(res.courses);
    setEditingCourseIndex(null);
    setEditingCourseText('');
  };

  const handleRemoveCourse = (courseToRemove: string) => {
    setCourseInlineError(null);
    setDraftCourses((prev) => prev.filter((c) => c !== courseToRemove));
    setEditingCourseIndex(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setSaveError(null);

    const validation = validateProfileEditDraft(currentDraft);
    if (Object.keys(validation).length > 0) {
      setFieldErrors(validation);
      setSaveError('Vui lòng kiểm tra lại các trường thông tin được đánh dấu bên dưới.');
      return;
    }

    setFieldErrors({});
    setIsSaving(true);
    try {
      await onUpdateProfile({
        profile: {
          ...profile,
          name: draftName.trim(),
          avatar: pendingAvatarFile ? draftAvatar : draftAvatar,
          year: draftYear.trim() || profile.year,
          university: HUST_UNIVERSITY_NAME,
          faculty: draftFaculty,
          courses: draftCourses,
          bio: draftBio.trim(),
          interests: draftInterests,
          purposes: draftPurposes,
        },
        uploadedAvatarFile: pendingAvatarFile,
      });
      clearPendingAvatarFile();
      setIsEditing(false);
      setShowUnsavedConfirm(false);
      setSaveSuccess(
        isDemoMode
          ? `Đã lưu thay đổi hồ sơ cho ${draftName.trim()} (dữ liệu mô phỏng Demo).`
          : 'Đã lưu thay đổi hồ sơ vào tài khoản UNION HUST của bạn.'
      );
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? err.message
          : 'Không thể lưu cập nhật hồ sơ lúc này.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const activeLightboxPhotos =
    lightboxPhotosOverride || allProfileLightboxPhotos;

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 space-y-5">
      {demoBarNode}

      {/* Header + Primary Actions */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="font-display text-xl sm:text-2xl font-bold text-[#20243A]">
              {isDemoMode
                ? `Hồ sơ ${profile.name}`
                : 'Hồ sơ sinh viên HUST của tôi'}
            </h1>
            {isDemoMode && (
              <span
                data-testid="profile-demo-badge"
                className="px-2.5 py-0.5 rounded-full bg-[#6C63FF]/12 text-[#6C63FF] text-xs font-semibold"
              >
                Chế độ Demo A ↔ B
              </span>
            )}
          </div>
          <p className="text-xs sm:text-sm text-[#747B91] mt-1">
            {isDemoMode
              ? 'Mọi chỉnh sửa và ảnh tải lên tại đây thuộc hồ sơ mô phỏng Demo, hoàn toàn tách biệt với tài khoản thật.'
              : showEmailOnProfile && profile.email
                ? `${profile.email} · Đại học Bách khoa Hà Nội`
                : 'Đại học Bách khoa Hà Nội · Email đang được ẩn theo cài đặt riêng tư'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            data-testid="open-profile-preview-btn"
            onClick={() => setIsPreviewOpen(true)}
            className="min-h-[42px] px-3.5 rounded-2xl bg-[#6C63FF]/10 border border-[#6C63FF]/25 text-xs sm:text-sm font-semibold text-[#6C63FF] hover:bg-[#6C63FF]/16 flex items-center gap-1.5 transition-colors"
          >
            <Eye className="w-4 h-4 shrink-0" />
            <span>Xem trước hồ sơ của tôi</span>
          </button>

          <button
            type="button"
            data-testid="open-profile-edit-btn"
            onClick={openEditor}
            className="min-h-[42px] px-3.5 rounded-2xl bg-[#6C63FF] text-white text-xs sm:text-sm font-semibold hover:bg-[#5B52EE] flex items-center gap-1.5 transition-colors"
          >
            <Edit3 className="w-4 h-4 shrink-0" />
            <span>Chỉnh sửa hồ sơ</span>
          </button>

          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="min-h-[42px] px-3.5 rounded-2xl bg-white border border-[#E8EAF1] text-xs sm:text-sm font-semibold text-[#20243A] hover:border-[#6C63FF] hover:text-[#6C63FF] flex items-center gap-1.5 transition-colors"
            >
              <Settings className="w-4 h-4 shrink-0" />
              <span>Cài đặt</span>
            </button>
          )}

          {onLogout && (
            <button
              type="button"
              onClick={() => void onLogout()}
              className="md:hidden min-h-[42px] px-3.5 rounded-2xl bg-white border border-[#E8EAF1] text-xs sm:text-sm font-semibold text-[#B4233C] hover:border-[#FF6B81] flex items-center gap-1.5 transition-colors"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>Đăng xuất</span>
            </button>
          )}
        </div>
      </div>

      {saveSuccess && (
        <div
          role="status"
          data-testid="profile-save-success"
          className="rounded-2xl bg-[#23B88A]/10 border border-[#23B88A]/30 px-4 py-3 text-xs sm:text-sm text-[#146C50] flex items-center justify-between gap-2"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{saveSuccess}</span>
          </span>
          <button
            type="button"
            onClick={() => setSaveSuccess(null)}
            aria-label="Đóng thông báo"
            className="text-xs font-semibold underline shrink-0"
          >
            Đóng
          </button>
        </div>
      )}

      {avatarError && !isEditing && (
        <div
          role="alert"
          data-testid="profile-avatar-error"
          className="rounded-2xl bg-[#FF6B81]/10 border border-[#FF6B81]/30 px-4 py-3 text-xs text-[#B4233C] flex items-center justify-between gap-2"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{avatarError}</span>
          </span>
          <button
            type="button"
            onClick={() => setAvatarError(null)}
            className="text-xs font-semibold underline shrink-0"
          >
            Đóng
          </button>
        </div>
      )}

      {presenceControlNode}

      {/* 2-Column Web Profile Summary Card */}
      <div className="bg-white rounded-3xl border border-[#E8EAF1] shadow-xs overflow-hidden grid grid-cols-1 md:grid-cols-[300px_1fr]">
        {/* Main Avatar Column (1:1 aspect ratio framed cleanly) */}
        <div className="bg-[#F8F9FC] p-5 flex flex-col justify-between gap-4 border-b md:border-b-0 md:border-r border-[#E8EAF1]">
          <div className="space-y-3">
            <div className="relative aspect-square w-full max-w-[260px] mx-auto rounded-2xl overflow-hidden bg-[#EEF0F7] border border-[#E8EAF1] group">
              <button
                type="button"
                data-testid="main-avatar-zoom-btn"
                onClick={() => {
                  setLightboxPhotosOverride(null);
                  setLightboxIndex(0);
                }}
                aria-label="Phóng to ảnh đại diện chính"
                className="w-full h-full block focus-visible:outline-2 focus-visible:outline-[#6C63FF]"
              >
                <SafeImage
                  src={profile.avatar}
                  alt={`Ảnh đại diện của ${profile.name}`}
                  className="w-full h-full object-cover object-top transition-transform duration-200 group-hover:scale-[1.03]"
                  fallbackLabel={profile.name}
                />
              </button>
              <span className="pointer-events-none absolute top-2.5 left-2.5 px-2.5 py-1 rounded-lg bg-black/60 text-white text-[11px] font-semibold">
                Ảnh đại diện chính
              </span>
              <span className="pointer-events-none absolute bottom-2.5 right-2.5 w-8 h-8 rounded-lg bg-black/55 text-white flex items-center justify-center">
                <ZoomIn className="w-4 h-4" />
              </span>
            </div>

            <div className="text-center md:text-left">
              <h2
                data-testid="profile-display-name"
                className="font-display text-xl font-bold text-[#20243A] leading-tight"
              >
                {profile.name}
              </h2>
              <p
                data-testid="profile-display-cohort"
                className="mt-1 text-xs font-semibold text-[#6C63FF]"
              >
                {profile.year} · {profile.university}
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <input
              ref={quickAvatarInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
              data-testid="quick-avatar-file-input"
              onChange={(e) => void handleQuickAvatarInputChange(e)}
              className="hidden"
            />
            <button
              type="button"
              data-testid="quick-change-avatar-btn"
              disabled={isQuickUploadingAvatar}
              onClick={() => quickAvatarInputRef.current?.click()}
              className="w-full min-h-[42px] px-3.5 rounded-xl bg-white border border-[#E8EAF1] hover:border-[#6C63FF] text-xs font-semibold text-[#20243A] hover:text-[#6C63FF] flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60"
            >
              {isQuickUploadingAvatar ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Đang cập nhật ảnh...</span>
                </>
              ) : (
                <>
                  <Camera className="w-3.5 h-3.5" />
                  <span>Thay ảnh đại diện chính</span>
                </>
              )}
            </button>
            <p className="text-[11px] text-[#747B91] text-center">
              Tỷ lệ 1:1 · JPG, PNG, WebP · Tối đa 5 MB
            </p>
          </div>
        </div>

        {/* Profile Information Column */}
        <div className="p-5 sm:p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <h3 className="text-xs font-semibold text-[#747B91]">
                Khoa / Viện trực thuộc HUST
              </h3>
              <p
                data-testid="profile-display-faculty"
                className="mt-1 text-sm font-semibold text-[#20243A] leading-snug"
              >
                {profile.faculty}
              </p>
            </div>
            <div>
              <h3 className="text-xs font-semibold text-[#747B91]">
                Khóa học & Trạng thái thư viện
              </h3>
              <p className="mt-1 text-sm font-semibold text-[#20243A]">
                {profile.year} · {galleryPhotos.length}/{MAX_GALLERY_PHOTOS} ảnh phụ
              </p>
            </div>
          </div>

          <div className="border-t border-[#E8EAF1] pt-4">
            <h3 className="text-xs font-semibold text-[#747B91]">
              Giới thiệu bản thân
            </h3>
            <p
              data-testid="profile-display-bio"
              className="mt-1.5 text-sm text-[#20243A] leading-relaxed"
            >
              {profile.bio}
            </p>
          </div>

          <div className="border-t border-[#E8EAF1] pt-4">
            <h3 className="text-xs font-semibold text-[#747B91] flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5 text-[#6C63FF]" />
              <span>
                Môn học / lớp học hiện tại ({profile.courses?.length || 0})
              </span>
            </h3>
            {profile.courses && profile.courses.length > 0 ? (
              <div
                data-testid="profile-display-courses"
                className="mt-2 flex flex-wrap gap-1.5"
              >
                {profile.courses.map((course) => (
                  <span
                    key={course}
                    className="px-3 py-1 rounded-full text-xs font-medium bg-[#F8F9FC] border border-[#E8EAF1] text-[#20243A]"
                  >
                    {course}
                  </span>
                ))}
              </div>
            ) : (
              <p className="mt-1.5 text-xs text-[#747B91]">
                Chưa cập nhật môn học. Nhấn &ldquo;Chỉnh sửa hồ sơ&rdquo; để bổ sung.
              </p>
            )}
          </div>

          <div className="border-t border-[#E8EAF1] pt-4">
            <h3 className="text-xs font-semibold text-[#747B91]">
              Sở thích ({profile.interests.length})
            </h3>
            <div
              data-testid="profile-display-interests"
              className="mt-2 flex flex-wrap gap-2"
            >
              {profile.interests.map((tag) => (
                <span
                  key={tag}
                  className="px-3 py-1.5 rounded-full text-xs font-semibold bg-[#6C63FF]/10 text-[#6C63FF] border border-[#6C63FF]/20"
                >
                  {tag}
                </span>
              ))}
            </div>
          </div>

          <div className="border-t border-[#E8EAF1] pt-4">
            <h3 className="text-xs font-semibold text-[#747B91]">
              Mục đích kết bạn tại HUST
            </h3>
            <ul
              data-testid="profile-display-purposes"
              className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-1.5"
            >
              {profile.purposes.map((purpose) => (
                <li
                  key={purpose}
                  className="text-xs sm:text-sm text-[#20243A] flex items-center gap-2"
                >
                  <Check className="w-4 h-4 text-[#23B88A] shrink-0" />
                  <span>{purpose}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      {/* Personal Photo Gallery ("Ảnh của tôi") */}
      <ProfileGallerySection
        photos={galleryPhotos}
        maxPhotos={MAX_GALLERY_PHOTOS}
        showGalleryOnPublicProfile={showGalleryOnPublicProfile}
        onTogglePublicGallery={onTogglePublicGallery}
        isDemoMode={isDemoMode}
        activeOwnerLabel={profile.name}
        storageError={storageError}
        onClearStorageError={() => onClearStorageError?.()}
        onConfirmAddPhotos={onAddGalleryPhotos}
        onMovePhoto={onMoveGalleryPhoto}
        onSetAsMainAvatar={onSetGalleryPhotoAsAvatar}
        onDeletePhoto={onDeleteGalleryPhoto}
        onOpenLightbox={(galleryIdx) => {
          setLightboxPhotosOverride(null);
          // Index 0 is main avatar, so gallery index maps to galleryIdx + 1
          setLightboxIndex(galleryIdx + 1);
        }}
      />

      {/* Profile Preview Modal */}
      {isPreviewOpen && (
        <ProfilePreviewModal
          profile={profile}
          showEmailOnProfile={showEmailOnProfile}
          showGalleryOnPublicProfile={showGalleryOnPublicProfile}
          showInDiscover={showInDiscover}
          galleryPhotos={galleryPhotos}
          isDemoMode={isDemoMode}
          onClose={() => setIsPreviewOpen(false)}
          onEditProfile={openEditor}
          onOpenPhotoLightbox={(idx) => {
            const previewPhotos: LightboxPhotoItem[] = [
              {
                id: `preview-avatar-${profile.id}`,
                url: profile.avatar,
                label: `Ảnh đại diện chính của ${profile.name}`,
                badge: 'Ảnh đại diện chính',
              },
              ...(showGalleryOnPublicProfile
                ? galleryPhotos.map((p, i) => ({
                    id: p.id,
                    url: p.url,
                    label: p.fileName || `Ảnh công khai #${i + 1}`,
                    badge: `Ảnh công khai #${i + 1}`,
                  }))
                : []),
            ];
            setLightboxPhotosOverride(previewPhotos);
            setLightboxIndex(idx);
          }}
        />
      )}

      {/* Edit Profile Modal */}
      {isEditing && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Chỉnh sửa hồ sơ sinh viên HUST"
          data-testid="edit-profile-modal"
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
          onClick={requestCloseEditor}
        >
          <form
            onSubmit={handleSave}
            noValidate
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-2xl bg-white rounded-t-3xl sm:rounded-3xl max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl border border-[#E8EAF1]"
          >
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-[#E8EAF1] flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold text-[#20243A]">
                  Chỉnh sửa hồ sơ {isDemoMode ? `(${profile.name})` : 'HUST'}
                </h2>
                <p className="text-xs text-[#747B91]">
                  Thông tin hiện tại đã được điền sẵn · Chỉnh sửa các mục bạn muốn cập nhật.
                </p>
              </div>
              <button
                type="button"
                data-testid="edit-profile-close-x"
                onClick={requestCloseEditor}
                aria-label="Đóng cửa sổ chỉnh sửa"
                className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-[#747B91] hover:bg-[#F8F9FC]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="p-5 overflow-y-auto space-y-5">
              {saveError && (
                <div
                  role="alert"
                  data-testid="edit-profile-submit-error"
                  className="rounded-2xl bg-[#FF6B81]/10 border border-[#FF6B81]/30 p-3 text-xs text-[#B4233C] flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{saveError}</span>
                </div>
              )}

              {/* Avatar Upload + Preset Picker */}
              <div className="rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] p-4 space-y-3">
                <span className="block text-xs font-semibold text-[#20243A]">
                  Ảnh đại diện chính
                </span>
                <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                  <div className="w-20 h-20 rounded-2xl overflow-hidden border-2 border-[#6C63FF]/30 bg-white shrink-0">
                    <SafeImage
                      src={pendingAvatarPreviewUrl || draftAvatar}
                      alt="Xem trước ảnh đại diện"
                      className="w-full h-full object-cover object-top"
                    />
                  </div>

                  <div className="space-y-2.5 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={editAvatarInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
                        data-testid="edit-avatar-file-input"
                        onChange={handleEditAvatarFileChange}
                        className="hidden"
                      />
                      <button
                        type="button"
                        data-testid="edit-avatar-upload-btn"
                        onClick={() => editAvatarInputRef.current?.click()}
                        className="min-h-[38px] px-3.5 rounded-xl bg-white border border-[#E8EAF1] hover:border-[#6C63FF] text-xs font-semibold text-[#6C63FF] flex items-center gap-1.5"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>Tải ảnh từ thiết bị</span>
                      </button>
                      {pendingAvatarFile && (
                        <span className="text-[11px] font-medium text-[#23B88A] truncate max-w-[180px]">
                          Đã chọn: {pendingAvatarFile.name}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[11px] text-[#747B91]">
                        Hoặc chọn mẫu sẵn:
                      </span>
                      {PRESET_AVATAR_OPTIONS.map((opt) => {
                        const selected =
                          !pendingAvatarFile && draftAvatar === opt.src;
                        return (
                          <button
                            key={opt.src}
                            type="button"
                            onClick={() => handleSelectPresetAvatar(opt.src)}
                            aria-label={`Chọn ${opt.label}`}
                            className={`relative w-10 h-10 rounded-xl overflow-hidden border-2 transition-all ${
                              selected
                                ? 'border-[#6C63FF] ring-2 ring-[#6C63FF]/25'
                                : 'border-[#E8EAF1] hover:border-[#6C63FF]/50'
                            }`}
                          >
                            <SafeImage
                              src={opt.src}
                              alt={opt.label}
                              className="w-full h-full object-cover object-top"
                            />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
                {(avatarError || fieldErrors.avatar) && (
                  <p
                    role="alert"
                    data-testid="edit-error-avatar"
                    className="text-xs text-[#B4233C] flex items-center gap-1.5"
                  >
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{avatarError || fieldErrors.avatar}</span>
                  </p>
                )}
              </div>

              {/* Name & Cohort */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <label className="block">
                  <span className="text-xs font-semibold text-[#20243A]">
                    Họ và tên <span className="text-[#FF6B81]">*</span>
                  </span>
                  <input
                    type="text"
                    data-testid="edit-profile-name"
                    value={draftName}
                    onChange={(e) => {
                      setDraftName(e.target.value);
                      if (fieldErrors.fullName) {
                        setFieldErrors((prev) => ({ ...prev, fullName: '' }));
                      }
                    }}
                    aria-invalid={Boolean(fieldErrors.fullName)}
                    className={`mt-1.5 w-full min-h-[44px] px-3.5 rounded-xl bg-[#F8F9FC] border text-sm text-[#20243A] focus:outline-none ${
                      fieldErrors.fullName
                        ? 'border-[#FF6B81]'
                        : 'border-[#E8EAF1] focus:border-[#6C63FF]'
                    }`}
                  />
                  {fieldErrors.fullName && (
                    <p
                      data-testid="edit-error-fullName"
                      className="mt-1 text-xs text-[#B4233C]"
                    >
                      {fieldErrors.fullName}
                    </p>
                  )}
                </label>

                <label className="block">
                  <span className="text-xs font-semibold text-[#20243A]">
                    Khóa học <span className="text-[#FF6B81]">*</span>
                  </span>
                  <select
                    data-testid="edit-profile-cohort"
                    value={draftYear}
                    onChange={(e) => {
                      setDraftYear(e.target.value);
                      if (fieldErrors.cohort) {
                        setFieldErrors((prev) => ({ ...prev, cohort: '' }));
                      }
                    }}
                    className={`mt-1.5 w-full min-h-[44px] px-3.5 rounded-xl bg-[#F8F9FC] border text-sm text-[#20243A] focus:outline-none ${
                      fieldErrors.cohort
                        ? 'border-[#FF6B81]'
                        : 'border-[#E8EAF1] focus:border-[#6C63FF]'
                    }`}
                  >
                    {HUST_COHORTS.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  {fieldErrors.cohort && (
                    <p
                      data-testid="edit-error-cohort"
                      className="mt-1 text-xs text-[#B4233C]"
                    >
                      {fieldErrors.cohort}
                    </p>
                  )}
                </label>
              </div>

              {/* Faculty */}
              <label className="block">
                <span className="text-xs font-semibold text-[#20243A]">
                  Khoa / Viện trực thuộc HUST{' '}
                  <span className="text-[#FF6B81]">*</span>
                </span>
                <select
                  data-testid="edit-profile-faculty"
                  value={draftFaculty}
                  onChange={(e) => {
                    setDraftFaculty(e.target.value);
                    if (fieldErrors.faculty) {
                      setFieldErrors((prev) => ({ ...prev, faculty: '' }));
                    }
                  }}
                  className={`mt-1.5 w-full min-h-[44px] px-3.5 rounded-xl bg-[#F8F9FC] border text-sm text-[#20243A] focus:outline-none ${
                    fieldErrors.faculty
                      ? 'border-[#FF6B81]'
                      : 'border-[#E8EAF1] focus:border-[#6C63FF]'
                  }`}
                >
                  {HUST_SCHOOLS.map((school) => (
                    <option key={school} value={school}>
                      {school}
                    </option>
                  ))}
                </select>
                {fieldErrors.faculty && (
                  <p
                    data-testid="edit-error-faculty"
                    className="mt-1 text-xs text-[#B4233C]"
                  >
                    {fieldErrors.faculty}
                  </p>
                )}
              </label>

              {/* Courses: Add, Inline Edit, Remove */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#20243A]">
                    Môn học / lớp học ({draftCourses.length}/
                    {MAX_ONBOARDING_COURSES}){' '}
                    <span className="text-[#FF6B81]">*</span>
                  </span>
                  <span className="text-[11px] text-[#747B91]">
                    Nhấn biểu tượng bút để sửa tên môn học
                  </span>
                </div>

                {/* Current Selected Courses with Edit & Delete */}
                {draftCourses.length > 0 && (
                  <div
                    data-testid="edit-courses-list"
                    className="flex flex-wrap gap-2"
                  >
                    {draftCourses.map((course, idx) =>
                      editingCourseIndex === idx ? (
                        <div
                          key={`edit-${idx}`}
                          className="flex items-center gap-1.5 bg-[#6C63FF]/8 border border-[#6C63FF]/35 rounded-xl px-2 py-1"
                        >
                          <input
                            type="text"
                            data-testid="edit-course-inline-input"
                            value={editingCourseText}
                            onChange={(e) =>
                              setEditingCourseText(e.target.value)
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleConfirmEditCourse();
                              } else if (e.key === 'Escape') {
                                setEditingCourseIndex(null);
                              }
                            }}
                            className="w-40 px-2 py-1 text-xs rounded-lg bg-white border border-[#E8EAF1] text-[#20243A] focus:outline-none focus:border-[#6C63FF]"
                          />
                          <button
                            type="button"
                            data-testid="edit-course-inline-save"
                            onClick={handleConfirmEditCourse}
                            aria-label="Lưu tên môn học"
                            className="w-7 h-7 rounded-lg bg-[#6C63FF] text-white flex items-center justify-center"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingCourseIndex(null)}
                            aria-label="Hủy sửa môn học"
                            className="w-7 h-7 rounded-lg bg-white border border-[#E8EAF1] text-[#747B91] flex items-center justify-center"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <span
                          key={course}
                          className="inline-flex items-center gap-1.5 pl-3 pr-1.5 py-1 rounded-full text-xs font-semibold bg-[#6C63FF]/10 text-[#6C63FF] border border-[#6C63FF]/25"
                        >
                          <span>{course}</span>
                          <button
                            type="button"
                            data-testid={`edit-course-btn-${idx}`}
                            onClick={() => handleStartEditCourse(idx)}
                            aria-label={`Sửa môn học ${course}`}
                            className="w-5 h-5 rounded-full hover:bg-[#6C63FF]/20 flex items-center justify-center"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            data-testid={`remove-course-btn-${idx}`}
                            onClick={() => handleRemoveCourse(course)}
                            aria-label={`Xóa môn học ${course}`}
                            className="w-5 h-5 rounded-full hover:bg-[#FF6B81]/20 hover:text-[#B4233C] flex items-center justify-center"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      )
                    )}
                  </div>
                )}

                {/* Quick Suggestions */}
                <div className="flex flex-wrap gap-1.5">
                  {HUST_COURSES.filter((c) => !draftCourses.includes(c))
                    .slice(0, 6)
                    .map((course) => (
                      <button
                        key={course}
                        type="button"
                        onClick={() => {
                          setCourseInlineError(null);
                          setDraftCourses((prev) =>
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
                        className="px-2.5 py-1 rounded-full text-xs font-medium bg-[#F8F9FC] border border-[#E8EAF1] text-[#59607A] hover:border-[#6C63FF] hover:text-[#6C63FF] transition-colors"
                      >
                        + {course}
                      </button>
                    ))}
                </div>

                {/* Add Custom Course */}
                <div className="flex gap-2">
                  <input
                    type="text"
                    data-testid="edit-custom-course-input"
                    value={customCourse}
                    onChange={(e) => {
                      setCustomCourse(e.target.value);
                      setCourseInlineError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddCourse();
                      }
                    }}
                    placeholder="Thêm mã lớp hoặc môn học mới (VD: IT4409)..."
                    className="flex-1 min-h-[40px] px-3 rounded-xl bg-[#F8F9FC] border border-[#E8EAF1] text-xs text-[#20243A] focus:outline-none focus:border-[#6C63FF]"
                  />
                  <button
                    type="button"
                    data-testid="edit-add-course-btn"
                    onClick={handleAddCourse}
                    className="min-h-[40px] px-3.5 rounded-xl bg-[#F8F9FC] border border-[#E8EAF1] text-xs font-semibold text-[#20243A] hover:border-[#6C63FF] hover:text-[#6C63FF] flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Thêm</span>
                  </button>
                </div>

                {(courseInlineError || fieldErrors.courses) && (
                  <p
                    data-testid="edit-error-courses"
                    className="text-xs text-[#B4233C]"
                  >
                    {courseInlineError || fieldErrors.courses}
                  </p>
                )}
              </div>

              {/* Bio */}
              <label className="block">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#20243A]">
                    Giới thiệu bản thân{' '}
                    <span className="text-[#FF6B81]">*</span>
                  </span>
                  <span className="text-[11px] text-[#747B91] tabular-nums">
                    {draftBio.trim().length}/280 ký tự
                  </span>
                </div>
                <textarea
                  rows={3}
                  maxLength={280}
                  data-testid="edit-profile-bio"
                  value={draftBio}
                  onChange={(e) => {
                    setDraftBio(e.target.value);
                    if (fieldErrors.bio) {
                      setFieldErrors((prev) => ({ ...prev, bio: '' }));
                    }
                  }}
                  aria-invalid={Boolean(fieldErrors.bio)}
                  className={`mt-1.5 w-full p-3 rounded-xl bg-[#F8F9FC] border text-sm text-[#20243A] focus:outline-none resize-none ${
                    fieldErrors.bio
                      ? 'border-[#FF6B81]'
                      : 'border-[#E8EAF1] focus:border-[#6C63FF]'
                  }`}
                />
                {fieldErrors.bio && (
                  <p
                    data-testid="edit-error-bio"
                    className="mt-1 text-xs text-[#B4233C]"
                  >
                    {fieldErrors.bio}
                  </p>
                )}
              </label>

              {/* Purposes */}
              <div>
                <span className="block text-xs font-semibold text-[#20243A]">
                  Mục đích kết bạn <span className="text-[#FF6B81]">*</span>
                </span>
                <div className="mt-2 flex flex-wrap gap-2">
                  {CONNECTION_PURPOSES.map((purpose) => {
                    const selected = draftPurposes.includes(purpose);
                    return (
                      <button
                        key={purpose}
                        type="button"
                        onClick={() => togglePurpose(purpose)}
                        className={`min-h-[38px] px-3 rounded-full text-xs font-medium border transition-colors ${
                          selected
                            ? 'bg-[#6C63FF] text-white border-[#6C63FF]'
                            : 'bg-white text-[#20243A] border-[#E8EAF1] hover:border-[#6C63FF]'
                        }`}
                      >
                        {purpose}
                      </button>
                    );
                  })}
                </div>
                {fieldErrors.purposes && (
                  <p
                    data-testid="edit-error-purposes"
                    className="mt-1.5 text-xs text-[#B4233C]"
                  >
                    {fieldErrors.purposes}
                  </p>
                )}
              </div>

              {/* Interests */}
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#20243A]">
                    Sở thích (tối thiểu {MIN_ONBOARDING_INTERESTS} mục){' '}
                    <span className="text-[#FF6B81]">*</span>
                  </span>
                  <span
                    className={`text-xs font-semibold ${
                      draftInterests.length >= MIN_ONBOARDING_INTERESTS
                        ? 'text-[#23B88A]'
                        : 'text-[#B4233C]'
                    }`}
                  >
                    Đã chọn {draftInterests.length}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {ALL_INTEREST_TAGS.map((tag) => {
                    const selected = draftInterests.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        data-testid={`edit-interest-${tag}`}
                        onClick={() => {
                          setDraftInterests((prev) =>
                            toggleInterestSelection(prev, tag)
                          );
                          if (fieldErrors.interests) {
                            setFieldErrors((prev) => ({
                              ...prev,
                              interests: '',
                            }));
                          }
                        }}
                        className={`min-h-[38px] px-3 rounded-full text-xs font-medium border transition-colors ${
                          selected
                            ? 'bg-[#6C63FF] text-white border-[#6C63FF]'
                            : 'bg-white text-[#20243A] border-[#E8EAF1] hover:border-[#6C63FF]'
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
                {fieldErrors.interests && (
                  <p
                    data-testid="edit-error-interests"
                    className="mt-1.5 text-xs text-[#B4233C]"
                  >
                    {fieldErrors.interests}
                  </p>
                )}
              </div>
            </div>

            {/* Modal Footer: Cancel + Save */}
            <div className="p-4 border-t border-[#E8EAF1] bg-white flex items-center justify-end gap-2.5">
              <button
                type="button"
                data-testid="edit-profile-cancel-btn"
                onClick={requestCloseEditor}
                disabled={isSaving}
                className="min-h-[44px] px-5 rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm font-semibold text-[#20243A] hover:border-[#6C63FF]"
              >
                Hủy
              </button>
              <button
                type="submit"
                data-testid="edit-profile-save-btn"
                disabled={isSaving}
                className="min-h-[44px] px-6 rounded-2xl bg-[#6C63FF] text-white font-semibold text-sm hover:bg-[#5B52EE] disabled:opacity-60 flex items-center justify-center gap-2"
              >
                {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{isSaving ? 'Đang lưu...' : 'Lưu thay đổi'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Unsaved Changes Confirmation Dialog */}
      {showUnsavedConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Xác nhận bỏ thay đổi chưa lưu"
          data-testid="unsaved-changes-modal"
          className="fixed inset-0 z-[60] bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
        >
          <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl border border-[#E8EAF1] p-6 shadow-2xl space-y-4">
            <h3 className="font-display text-base font-bold text-[#20243A]">
              Bỏ các thay đổi chưa lưu?
            </h3>
            <p className="text-sm text-[#747B91] leading-relaxed">
              Bạn đã chỉnh sửa một số thông tin trong hồ sơ nhưng chưa nhấn &ldquo;Lưu thay đổi&rdquo;. Nếu thoát ngay bây giờ, các chỉnh sửa này sẽ không được lưu lại.
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                data-testid="unsaved-keep-editing-btn"
                onClick={() => setShowUnsavedConfirm(false)}
                className="min-h-[44px] rounded-2xl bg-[#6C63FF] text-white text-sm font-semibold hover:bg-[#5B52EE]"
              >
                Tiếp tục sửa
              </button>
              <button
                type="button"
                data-testid="unsaved-discard-btn"
                onClick={forceCloseEditor}
                className="min-h-[44px] rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm font-semibold text-[#B4233C] hover:border-[#FF6B81]"
              >
                Bỏ thay đổi
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Lightbox Modal (for Main Avatar, Gallery & Preview) */}
      {lightboxIndex !== null && activeLightboxPhotos.length > 0 && (
        <PhotoLightboxModal
          photos={activeLightboxPhotos}
          initialIndex={lightboxIndex}
          title={profile.name}
          onClose={() => {
            setLightboxIndex(null);
            setLightboxPhotosOverride(null);
          }}
        />
      )}
    </div>
  );
};
