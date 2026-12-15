import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  Eye,
  EyeOff,
  ImagePlus,
  Info,
  Loader2,
  Star,
  Trash2,
  X,
  ZoomIn,
} from 'lucide-react';
import { ProfilePhotoItem } from '../../types/union';
import {
  formatFileSizeLabel,
  MAX_GALLERY_PHOTOS,
  validateGalleryBatchSelection,
} from '../../utils/profileGalleryLogic';
import { SafeImage } from './SafeImage';

interface StagedGalleryItem {
  id: string;
  file: File;
  previewUrl: string;
}

interface ProfileGallerySectionProps {
  photos: ProfilePhotoItem[];
  maxPhotos?: number;
  showGalleryOnPublicProfile: boolean;
  onTogglePublicGallery: (next: boolean) => void;
  isDemoMode: boolean;
  activeOwnerLabel: string;
  storageError: string | null;
  onClearStorageError: () => void;
  onConfirmAddPhotos: (files: File[]) => Promise<void>;
  onMovePhoto: (photoId: string, direction: 'prev' | 'next') => Promise<void>;
  onSetAsMainAvatar: (photoId: string) => Promise<void>;
  onDeletePhoto: (photoId: string) => Promise<void>;
  onOpenLightbox: (galleryIndex: number) => void;
}

export const ProfileGallerySection: React.FC<ProfileGallerySectionProps> = ({
  photos,
  maxPhotos = MAX_GALLERY_PHOTOS,
  showGalleryOnPublicProfile,
  onTogglePublicGallery,
  isDemoMode,
  activeOwnerLabel,
  storageError,
  onClearStorageError,
  onConfirmAddPhotos,
  onMovePhoto,
  onSetAsMainAvatar,
  onDeletePhoto,
  onOpenLightbox,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [stagedItems, setStagedItems] = useState<StagedGalleryItem[]>([]);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [isAdding, setIsAdding] = useState(false);
  const [busyPhotoId, setBusyPhotoId] = useState<string | null>(null);
  const [confirmDeletePhoto, setConfirmDeletePhoto] =
    useState<ProfilePhotoItem | null>(null);

  // Revoke any remaining staged preview object URLs on unmount
  const stagedRef = useRef<StagedGalleryItem[]>([]);
  stagedRef.current = stagedItems;
  useEffect(() => {
    return () => {
      stagedRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    };
  }, []);

  // Reset staged selection when switching owner (e.g., Demo A <-> Demo B)
  useEffect(() => {
    setStagedItems((prev) => {
      prev.forEach((item) => URL.revokeObjectURL(item.previewUrl));
      return [];
    });
    setValidationErrors([]);
    setConfirmDeletePhoto(null);
  }, [activeOwnerLabel]);

  const isAtLimit = photos.length >= maxPhotos;
  const remainingSlots = Math.max(0, maxPhotos - photos.length - stagedItems.length);

  const handleSelectFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    onClearStorageError();
    const incoming = Array.from(fileList);
    const result = validateGalleryBatchSelection(
      photos.length,
      stagedItems.map((s) => s.file),
      incoming,
      maxPhotos
    );

    setValidationErrors(result.errors);

    if (result.accepted.length > 0) {
      const nextStaged: StagedGalleryItem[] = result.accepted.map((file, idx) => ({
        id: `staged-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
        file,
        previewUrl: URL.createObjectURL(file),
      }));
      setStagedItems((prev) => [...prev, ...nextStaged]);
    }

    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleRemoveStaged = (stagedId: string) => {
    setStagedItems((prev) => {
      const target = prev.find((item) => item.id === stagedId);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((item) => item.id !== stagedId);
    });
  };

  const handleCancelStaged = () => {
    stagedItems.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    setStagedItems([]);
    setValidationErrors([]);
  };

  const handleConfirmUpload = async () => {
    if (stagedItems.length === 0 || isAdding) return;
    setIsAdding(true);
    setValidationErrors([]);
    onClearStorageError();
    try {
      await onConfirmAddPhotos(stagedItems.map((item) => item.file));
      stagedItems.forEach((item) => URL.revokeObjectURL(item.previewUrl));
      setStagedItems([]);
    } catch (err) {
      setValidationErrors([
        err instanceof Error
          ? err.message
          : 'Không thể lưu ảnh vào thư viện cục bộ. Vui lòng thử lại.',
      ]);
    } finally {
      setIsAdding(false);
    }
  };

  const handleActionWithBusy = async (
    photoId: string,
    fn: () => Promise<void>
  ) => {
    if (busyPhotoId) return;
    setBusyPhotoId(photoId);
    onClearStorageError();
    try {
      await fn();
    } finally {
      setBusyPhotoId(null);
    }
  };

  return (
    <section
      data-testid="profile-gallery-section"
      aria-labelledby="my-photos-heading"
      className="bg-white rounded-3xl border border-[#E8EAF1] p-5 sm:p-6 shadow-xs space-y-4"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h2
              id="my-photos-heading"
              className="font-display text-base font-bold text-[#20243A]"
            >
              Ảnh của tôi
            </h2>
            <span
              data-testid="gallery-count-badge"
              className={`px-2.5 py-0.5 rounded-full text-xs font-semibold tabular-nums ${
                isAtLimit
                  ? 'bg-[#FFB020]/15 text-[#9A6300]'
                  : 'bg-[#6C63FF]/10 text-[#6C63FF]'
              }`}
            >
              {photos.length}/{maxPhotos} ảnh phụ
            </span>
          </div>
          <p className="text-xs text-[#747B91] mt-1">
            Tải tối đa {maxPhotos} ảnh phụ (JPG, PNG, WebP · tối đa 5 MB/ảnh) để giới thiệu hoạt động học tập, CLB hoặc sở thích tại HUST.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
            data-testid="gallery-file-input"
            onChange={handleSelectFiles}
            className="hidden"
          />
          <button
            type="button"
            data-testid="gallery-add-btn"
            disabled={isAtLimit || remainingSlots <= 0}
            onClick={() => fileInputRef.current?.click()}
            className={`min-h-[42px] px-4 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors ${
              isAtLimit || remainingSlots <= 0
                ? 'bg-[#EEF0F7] text-[#8E95AA] cursor-not-allowed'
                : 'bg-[#6C63FF] text-white hover:bg-[#5B52EE]'
            }`}
          >
            <ImagePlus className="w-4 h-4 shrink-0" />
            <span>{isAtLimit ? 'Đã đủ 8/8 ảnh' : 'Thêm ảnh'}</span>
          </button>
        </div>
      </div>

      {/* Honest Local Storage Notice + Public Visibility Toggle */}
      <div className="rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2 text-xs text-[#59607A] leading-relaxed">
          <Info className="w-4 h-4 text-[#6C63FF] shrink-0 mt-0.5" />
          <span>
            {isDemoMode ? (
              <>
                Ảnh của <strong>{activeOwnerLabel}</strong> được lưu cục bộ trên trình duyệt (IndexedDB), tách biệt hoàn toàn với tài khoản thật và chưa đồng bộ lên máy chủ.
              </>
            ) : (
              <>
                Thư viện ảnh phụ được <strong>lưu trên máy chủ</strong> và xem được trên mọi thiết bị của bạn. Ảnh được nén trước khi tải lên; ảnh cũ lưu trên trình duyệt này được chuyển lên và vẫn được giữ nguyên trên máy.
              </>
            )}
          </span>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={showGalleryOnPublicProfile}
          data-testid="toggle-public-gallery"
          onClick={() => onTogglePublicGallery(!showGalleryOnPublicProfile)}
          className={`shrink-0 min-h-[40px] px-3.5 rounded-xl border text-xs font-semibold flex items-center gap-2 transition-colors ${
            showGalleryOnPublicProfile
              ? 'bg-[#6C63FF]/10 border-[#6C63FF]/35 text-[#6C63FF]'
              : 'bg-white border-[#E8EAF1] text-[#747B91]'
          }`}
        >
          {showGalleryOnPublicProfile ? (
            <>
              <Eye className="w-3.5 h-3.5 shrink-0" />
              <span>Công khai trên Khám phá: Bật</span>
            </>
          ) : (
            <>
              <EyeOff className="w-3.5 h-3.5 shrink-0" />
              <span>Công khai trên Khám phá: Ẩn</span>
            </>
          )}
        </button>
      </div>

      {/* Limit Reached Banner */}
      {isAtLimit && (
        <div
          data-testid="gallery-limit-notice"
          className="rounded-2xl bg-[#FFB020]/10 border border-[#FFB020]/30 px-3.5 py-2.5 text-xs text-[#8A5600] flex items-center gap-2"
        >
          <Info className="w-4 h-4 shrink-0" />
          <span>
            Bạn đã đạt giới hạn tối đa {maxPhotos}/{maxPhotos} ảnh phụ. Hãy xóa bớt một ảnh cũ nếu muốn thêm ảnh mới.
          </span>
        </div>
      )}

      {/* Validation & Storage Errors */}
      {(validationErrors.length > 0 || storageError) && (
        <div
          role="alert"
          data-testid="gallery-validation-error"
          className="rounded-2xl bg-[#FF6B81]/10 border border-[#FF6B81]/30 p-3.5 text-xs text-[#B4233C] space-y-1.5"
        >
          {storageError && (
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{storageError}</span>
            </div>
          )}
          {validationErrors.map((err, idx) => (
            <div key={`${err}-${idx}`} className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{err}</span>
            </div>
          ))}
        </div>
      )}

      {/* Staged Preview Before Confirming Upload */}
      {stagedItems.length > 0 && (
        <div
          data-testid="gallery-staged-preview"
          className="rounded-2xl bg-[#6C63FF]/6 border border-[#6C63FF]/30 p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-[#20243A]">
                Xem trước ảnh chuẩn bị thêm ({stagedItems.length} ảnh)
              </p>
              <p className="text-[11px] text-[#747B91]">
                Kiểm tra lại danh sách bên dưới rồi nhấn xác nhận để lưu vào thư viện của bạn.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="gallery-cancel-staged-btn"
                onClick={handleCancelStaged}
                disabled={isAdding}
                className="min-h-[38px] px-3 rounded-xl bg-white border border-[#E8EAF1] text-xs font-semibold text-[#20243A] hover:border-[#6C63FF]"
              >
                Hủy chọn
              </button>
              <button
                type="button"
                data-testid="gallery-confirm-add-btn"
                onClick={() => void handleConfirmUpload()}
                disabled={isAdding}
                className="min-h-[38px] px-4 rounded-xl bg-[#6C63FF] text-white text-xs font-semibold hover:bg-[#5B52EE] flex items-center gap-1.5 disabled:opacity-60"
              >
                {isAdding ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Đang lưu...</span>
                  </>
                ) : (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Xác nhận thêm ({stagedItems.length})</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {stagedItems.map((item) => (
              <div
                key={item.id}
                className="relative rounded-2xl overflow-hidden border border-[#6C63FF]/25 bg-white"
              >
                <div className="aspect-square bg-[#EEF0F7]">
                  <img
                    src={item.previewUrl}
                    alt={item.file.name}
                    className="w-full h-full object-cover"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => handleRemoveStaged(item.id)}
                  aria-label={`Bỏ ảnh ${item.file.name}`}
                  className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/80"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
                <div className="px-2 py-1.5 text-[11px] text-[#59607A] truncate flex items-center justify-between gap-1">
                  <span className="truncate">{item.file.name}</span>
                  <span className="shrink-0 text-[#8E95AA] tabular-nums">
                    {formatFileSizeLabel(item.file.size)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Gallery Grid or Empty Placeholder */}
      {photos.length === 0 ? (
        <div
          data-testid="gallery-empty-state"
          className="rounded-2xl border border-dashed border-[#D6DAEA] bg-[#F8F9FC] p-7 text-center space-y-3"
        >
          <div className="w-12 h-12 rounded-2xl bg-[#6C63FF]/10 text-[#6C63FF] mx-auto flex items-center justify-center">
            <Camera className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-semibold text-[#20243A]">
              Chưa có ảnh phụ nào trong thư viện
            </p>
            <p className="text-xs text-[#747B91] max-w-md mx-auto leading-relaxed">
              Thêm những khoảnh khắc ở giảng đường, thư viện Tạ Quang Bửu hay hoạt động CLB để hồ sơ UNION HUST của bạn sinh động hơn.
            </p>
          </div>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="min-h-[42px] px-4 rounded-xl bg-white border border-[#E8EAF1] text-xs font-semibold text-[#6C63FF] hover:border-[#6C63FF] inline-flex items-center gap-1.5 transition-colors"
          >
            <ImagePlus className="w-4 h-4" />
            <span>Chọn ảnh từ thiết bị</span>
          </button>
        </div>
      ) : (
        <div
          data-testid="gallery-photo-grid"
          className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3"
        >
          {photos.map((photo, index) => {
            const isBusy = busyPhotoId === photo.id;
            return (
              <div
                key={photo.id}
                data-testid={`gallery-photo-card-${index}`}
                className="rounded-2xl border border-[#E8EAF1] bg-[#F8F9FC] overflow-hidden flex flex-col"
              >
                <button
                  type="button"
                  data-testid={`gallery-photo-zoom-${index}`}
                  onClick={() => onOpenLightbox(index)}
                  className="relative aspect-square w-full bg-[#EEF0F7] group overflow-hidden focus-visible:outline-2 focus-visible:outline-[#6C63FF]"
                  aria-label={`Phóng to ảnh ${index + 1}: ${photo.fileName}`}
                >
                  <SafeImage
                    src={photo.url}
                    alt={photo.fileName || `Ảnh phụ ${index + 1}`}
                    className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                  />
                  <span className="absolute top-2 left-2 px-2 py-0.5 rounded-lg bg-black/60 text-white text-[10px] font-bold tabular-nums">
                    #{index + 1}
                  </span>
                  <span className="absolute bottom-2 right-2 w-7 h-7 rounded-lg bg-black/55 text-white flex items-center justify-center opacity-85 group-hover:opacity-100">
                    <ZoomIn className="w-3.5 h-3.5" />
                  </span>
                </button>

                <div className="p-2.5 bg-white space-y-2 flex-1 flex flex-col justify-between">
                  <div className="flex items-center justify-between gap-1 text-[11px] text-[#747B91]">
                    <span className="truncate" title={photo.fileName}>
                      {photo.fileName}
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {formatFileSizeLabel(photo.sizeBytes)}
                    </span>
                  </div>

                  {/* Action Controls */}
                  <div className="space-y-1.5">
                    <button
                      type="button"
                      data-testid={`gallery-set-avatar-${index}`}
                      disabled={isBusy}
                      onClick={() =>
                        void handleActionWithBusy(photo.id, () =>
                          onSetAsMainAvatar(photo.id)
                        )
                      }
                      className="w-full min-h-[34px] px-2 rounded-xl bg-[#6C63FF]/8 hover:bg-[#6C63FF]/15 text-[#6C63FF] text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors disabled:opacity-50"
                    >
                      {isBusy ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Star className="w-3 h-3 shrink-0" />
                      )}
                      <span>Đặt làm ảnh chính</span>
                    </button>

                    <div className="grid grid-cols-3 gap-1">
                      <button
                        type="button"
                        data-testid={`gallery-move-prev-${index}`}
                        disabled={index === 0 || isBusy}
                        onClick={() =>
                          void handleActionWithBusy(photo.id, () =>
                            onMovePhoto(photo.id, 'prev')
                          )
                        }
                        aria-label={`Di chuyển ảnh ${index + 1} lên trước`}
                        title="Đưa lên trước"
                        className="min-h-[32px] rounded-lg border border-[#E8EAF1] bg-[#F8F9FC] text-[#20243A] hover:border-[#6C63FF] hover:text-[#6C63FF] disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        data-testid={`gallery-move-next-${index}`}
                        disabled={index === photos.length - 1 || isBusy}
                        onClick={() =>
                          void handleActionWithBusy(photo.id, () =>
                            onMovePhoto(photo.id, 'next')
                          )
                        }
                        aria-label={`Di chuyển ảnh ${index + 1} ra sau`}
                        title="Đưa ra sau"
                        className="min-h-[32px] rounded-lg border border-[#E8EAF1] bg-[#F8F9FC] text-[#20243A] hover:border-[#6C63FF] hover:text-[#6C63FF] disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center"
                      >
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        data-testid={`gallery-delete-${index}`}
                        disabled={isBusy}
                        onClick={() => setConfirmDeletePhoto(photo)}
                        aria-label={`Xóa ảnh ${index + 1}`}
                        title="Xóa ảnh"
                        className="min-h-[32px] rounded-lg border border-[#E8EAF1] bg-[#F8F9FC] text-[#B4233C] hover:border-[#FF6B81] hover:bg-[#FF6B81]/8 disabled:opacity-40 flex items-center justify-center"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Delete Photo Confirmation Modal */}
      {confirmDeletePhoto && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Xác nhận xóa ảnh khỏi thư viện"
          data-testid="gallery-delete-confirm-modal"
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
        >
          <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl border border-[#E8EAF1] p-6 shadow-xl space-y-4">
            <h3 className="font-display text-base font-bold text-[#20243A]">
              Xóa ảnh này khỏi thư viện?
            </h3>
            <div className="flex items-center gap-3 rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] p-2.5">
              <SafeImage
                src={confirmDeletePhoto.url}
                alt={confirmDeletePhoto.fileName}
                className="w-14 h-14 rounded-xl object-cover shrink-0"
              />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#20243A] truncate">
                  {confirmDeletePhoto.fileName}
                </p>
                <p className="text-[11px] text-[#747B91] mt-0.5">
                  Ảnh sẽ bị xóa khỏi thư viện cục bộ trên trình duyệt này và không thể hoàn tác.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                data-testid="gallery-delete-cancel-btn"
                onClick={() => setConfirmDeletePhoto(null)}
                className="min-h-[44px] rounded-2xl bg-[#F8F9FC] border border-[#E8EAF1] text-sm font-semibold text-[#20243A]"
              >
                Hủy
              </button>
              <button
                type="button"
                data-testid="gallery-delete-confirm-btn"
                onClick={() => {
                  const target = confirmDeletePhoto;
                  setConfirmDeletePhoto(null);
                  void handleActionWithBusy(target.id, () =>
                    onDeletePhoto(target.id)
                  );
                }}
                className="min-h-[44px] rounded-2xl bg-[#FF6B81] text-white text-sm font-semibold hover:bg-[#E85B71]"
              >
                Xác nhận xóa
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
