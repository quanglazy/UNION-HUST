import React from 'react';
import {
  BookOpen,
  Check,
  Edit3,
  Eye,
  EyeOff,
  Mail,
  Sparkles,
  X,
  ZoomIn,
} from 'lucide-react';
import { ProfilePhotoItem, StudentProfile } from '../../types/union';
import { SafeImage } from './SafeImage';

interface ProfilePreviewModalProps {
  profile: StudentProfile;
  showEmailOnProfile: boolean;
  showGalleryOnPublicProfile: boolean;
  showInDiscover?: boolean;
  galleryPhotos: ProfilePhotoItem[];
  isDemoMode: boolean;
  onClose: () => void;
  onEditProfile: () => void;
  onOpenPhotoLightbox: (indexInAllPhotos: number) => void;
}

export const ProfilePreviewModal: React.FC<ProfilePreviewModalProps> = ({
  profile,
  showEmailOnProfile,
  showGalleryOnPublicProfile,
  showInDiscover = true,
  galleryPhotos,
  isDemoMode,
  onClose,
  onEditProfile,
  onOpenPhotoLightbox,
}) => {
  const publicGallery = showGalleryOnPublicProfile ? galleryPhotos : [];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Xem trước hồ sơ của tôi"
      data-testid="profile-preview-modal"
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-4xl max-h-[92dvh] overflow-y-auto bg-[#F8F9FC] rounded-t-3xl sm:rounded-3xl border border-[#E8EAF1] shadow-2xl p-4 sm:p-6 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Preview Banner */}
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#6C63FF]/12 text-[#6C63FF] text-xs font-semibold">
              <Eye className="w-3.5 h-3.5" />
              <span>Xem trước hồ sơ công khai</span>
            </div>
            <p className="text-xs text-[#747B91]">
              Đây là cách sinh viên HUST khác nhìn thấy hồ sơ của{' '}
              <strong className="text-[#20243A]">{profile.name}</strong> trên trang Khám phá.
              {isDemoMode ? ' (Chế độ mô phỏng Demo A ↔ B)' : ''}
            </p>
          </div>
          <button
            type="button"
            data-testid="preview-close-x-btn"
            onClick={onClose}
            aria-label="Đóng xem trước"
            className="min-w-[40px] min-h-[40px] rounded-xl bg-white border border-[#E8EAF1] text-[#747B91] hover:text-[#20243A] flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Privacy status note if profile is hidden from Discover */}
        {!isDemoMode && !showInDiscover && (
          <div className="rounded-2xl bg-[#FFB020]/12 border border-[#FFB020]/30 px-3.5 py-2.5 text-xs text-[#8A5600] flex items-center gap-2">
            <EyeOff className="w-4 h-4 shrink-0" />
            <span>
              Cài đặt hiện tại đang <strong>ẩn hồ sơ khỏi Khám phá</strong>. Bật lại trong Cài đặt nếu bạn muốn sinh viên khác tìm thấy hồ sơ này.
            </span>
          </div>
        )}

        {/* Public Card Mirroring Discover OtherUserProfileScreen */}
        <div className="bg-white rounded-3xl overflow-hidden border border-[#E8EAF1] shadow-xs grid grid-cols-1 md:grid-cols-[310px_1fr]">
          {/* Left Portrait */}
          <button
            type="button"
            onClick={() => onOpenPhotoLightbox(0)}
            aria-label="Phóng to ảnh đại diện chính"
            className="relative aspect-[4/5] md:aspect-auto md:min-h-[420px] bg-[#EEF0F7] text-left group overflow-hidden"
          >
            <SafeImage
              src={profile.avatar}
              alt={profile.name}
              className="w-full h-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.02]"
              fallbackLabel={profile.name}
            />
            <div className="absolute inset-x-0 bottom-0 h-36 bg-gradient-to-t from-black/85 via-black/45 to-transparent" />
            <span className="absolute top-3 right-3 px-2.5 py-1 rounded-lg bg-black/55 backdrop-blur-xs text-[11px] font-medium text-white flex items-center gap-1">
              <ZoomIn className="w-3 h-3" />
              <span>Xem ảnh</span>
            </span>
            <div className="absolute inset-x-5 bottom-5 text-white">
              <h2 className="font-display text-2xl font-bold">{profile.name}</h2>
              <p className="text-xs text-white/95 mt-1">{profile.year}</p>
              <p className="text-xs text-white/85 mt-0.5 leading-snug">
                {profile.university} · {profile.faculty}
              </p>
            </div>
          </button>

          {/* Right Profile Details */}
          <div className="p-5 sm:p-6 flex flex-col justify-between gap-4">
            <div className="space-y-4">
              <div className="rounded-2xl bg-[#6C63FF]/8 p-3.5">
                <p className="text-xs font-semibold text-[#6C63FF] flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>Góc nhìn người khác</span>
                </p>
                <p className="mt-1 text-xs text-[#20243A] leading-relaxed">
                  Người khác sẽ thấy ảnh đại diện, khóa học, trường/viện, môn học, giới thiệu bản thân, sở thích và mục đích kết bạn của bạn. Các nút kết bạn/nhắn tin được ẩn vì đây là hồ sơ của chính bạn.
                </p>
              </div>

              {showEmailOnProfile && profile.email && (
                <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F8F9FC] border border-[#E8EAF1] text-xs text-[#20243A]">
                  <Mail className="w-3.5 h-3.5 text-[#6C63FF]" />
                  <span>{profile.email}</span>
                </div>
              )}

              <div>
                <h3 className="text-xs font-semibold text-[#747B91]">
                  Giới thiệu bản thân
                </h3>
                <p className="mt-1 text-sm text-[#20243A] leading-relaxed">
                  {profile.bio}
                </p>
              </div>

              {profile.courses && profile.courses.length > 0 && (
                <div className="border-t border-[#E8EAF1] pt-3">
                  <h3 className="text-xs font-semibold text-[#747B91] flex items-center gap-1.5">
                    <BookOpen className="w-3.5 h-3.5 text-[#6C63FF]" />
                    <span>Môn học / lớp học ({profile.courses.length})</span>
                  </h3>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {profile.courses.map((course) => (
                      <span
                        key={course}
                        className="px-2.5 py-1 rounded-full text-xs font-medium bg-[#F8F9FC] border border-[#E8EAF1] text-[#20243A]"
                      >
                        {course}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="border-t border-[#E8EAF1] pt-3">
                <h3 className="text-xs font-semibold text-[#747B91]">
                  Sở thích ({profile.interests.length})
                </h3>
                <div className="mt-2 flex flex-wrap gap-1.5">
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

              <div className="border-t border-[#E8EAF1] pt-3">
                <h3 className="text-xs font-semibold text-[#747B91]">
                  Mục đích tìm bạn
                </h3>
                <ul className="mt-2 space-y-1.5">
                  {profile.purposes.map((purpose) => (
                    <li
                      key={purpose}
                      className="text-xs text-[#20243A] flex items-center gap-2"
                    >
                      <Check className="w-3.5 h-3.5 text-[#23B88A] shrink-0" />
                      <span>{purpose}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {/* Public Gallery Strip in Preview */}
            <div className="border-t border-[#E8EAF1] pt-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-[#747B91]">
                  Thư viện ảnh công khai ({publicGallery.length})
                </h3>
                {!showGalleryOnPublicProfile && galleryPhotos.length > 0 && (
                  <span className="text-[11px] font-medium text-[#747B91] flex items-center gap-1">
                    <EyeOff className="w-3 h-3" />
                    Đang ẩn với người khác
                  </span>
                )}
              </div>

              {publicGallery.length > 0 ? (
                <div
                  data-testid="preview-public-gallery"
                  className="grid grid-cols-4 sm:grid-cols-6 gap-2"
                >
                  {publicGallery.map((photo, idx) => (
                    <button
                      key={photo.id}
                      type="button"
                      onClick={() => onOpenPhotoLightbox(idx + 1)}
                      aria-label={`Xem ảnh công khai ${idx + 1}`}
                      className="aspect-square rounded-xl overflow-hidden border border-[#E8EAF1] bg-[#EEF0F7] hover:border-[#6C63FF] transition-colors"
                    >
                      <SafeImage
                        src={photo.url}
                        alt={photo.fileName || `Ảnh ${idx + 1}`}
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              ) : (
                <p
                  data-testid="preview-gallery-empty-note"
                  className="text-xs text-[#747B91] bg-[#F8F9FC] rounded-xl px-3 py-2.5 border border-[#E8EAF1]"
                >
                  {showGalleryOnPublicProfile
                    ? 'Chưa có ảnh phụ nào được tải lên. Người khác hiện chỉ nhìn thấy ảnh đại diện chính của bạn.'
                    : 'Bạn đang tắt chế độ công khai thư viện ảnh phụ, nên người khác sẽ không thấy các ảnh phụ của bạn.'}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Footer Actions — Strictly NO self friend-request or 3-minute challenge buttons */}
        <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            data-testid="preview-edit-profile-btn"
            onClick={onEditProfile}
            className="min-h-[44px] px-4 rounded-xl bg-[#6C63FF] text-white text-sm font-semibold hover:bg-[#5B52EE] flex items-center gap-2 transition-colors"
          >
            <Edit3 className="w-4 h-4" />
            <span>Quay lại chỉnh sửa hồ sơ</span>
          </button>
          <button
            type="button"
            data-testid="preview-close-btn"
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-xl bg-white border border-[#E8EAF1] text-sm font-semibold text-[#20243A] hover:border-[#6C63FF] transition-colors"
          >
            Đóng xem trước
          </button>
        </div>
      </div>
    </div>
  );
};
