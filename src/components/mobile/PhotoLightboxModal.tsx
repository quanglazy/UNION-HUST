import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { SafeImage } from './SafeImage';

export interface LightboxPhotoItem {
  id: string;
  url: string;
  label?: string;
  badge?: string;
  meta?: string;
}

interface PhotoLightboxModalProps {
  photos: LightboxPhotoItem[];
  initialIndex: number;
  title?: string;
  onClose: () => void;
}

export const PhotoLightboxModal: React.FC<PhotoLightboxModalProps> = ({
  photos,
  initialIndex,
  title,
  onClose,
}) => {
  const safeInitial =
    photos.length > 0
      ? Math.min(Math.max(0, initialIndex), photos.length - 1)
      : 0;
  const [currentIndex, setCurrentIndex] = useState(safeInitial);

  useEffect(() => {
    setCurrentIndex(safeInitial);
  }, [safeInitial, photos.length]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowLeft' && photos.length > 1) {
        e.preventDefault();
        setCurrentIndex((prev) => (prev - 1 + photos.length) % photos.length);
      } else if (e.key === 'ArrowRight' && photos.length > 1) {
        e.preventDefault();
        setCurrentIndex((prev) => (prev + 1) % photos.length);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, photos.length]);

  if (photos.length === 0) return null;

  const activePhoto = photos[currentIndex] || photos[0];
  const hasMultiple = photos.length > 1;

  const handlePrev = () => {
    setCurrentIndex((prev) => (prev - 1 + photos.length) % photos.length);
  };

  const handleNext = () => {
    setCurrentIndex((prev) => (prev + 1) % photos.length);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title || 'Xem ảnh phóng to'}
      data-testid="photo-lightbox-modal"
      className="fixed inset-0 z-50 bg-black/88 backdrop-blur-xs flex flex-col justify-between p-4 sm:p-6"
      onClick={onClose}
    >
      {/* Top Bar */}
      <div
        className="max-w-5xl w-full mx-auto flex items-center justify-between gap-3 text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span
              data-testid="lightbox-counter"
              className="px-2.5 py-1 rounded-lg bg-white/15 text-xs font-semibold tabular-nums"
            >
              {currentIndex + 1} / {photos.length}
            </span>
            {activePhoto.badge && (
              <span className="px-2.5 py-1 rounded-lg bg-[#6C63FF] text-white text-xs font-semibold">
                {activePhoto.badge}
              </span>
            )}
            {title && (
              <span className="text-sm font-semibold truncate">{title}</span>
            )}
          </div>
          {(activePhoto.label || activePhoto.meta) && (
            <p className="text-xs text-white/75 mt-1 truncate">
              {[activePhoto.label, activePhoto.meta].filter(Boolean).join(' · ')}
            </p>
          )}
        </div>

        <button
          type="button"
          data-testid="lightbox-close-btn"
          onClick={onClose}
          aria-label="Đóng xem ảnh"
          className="min-w-[44px] min-h-[44px] rounded-xl bg-white/12 hover:bg-white/22 text-white flex items-center justify-center transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-white"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Center Image Stage */}
      <div
        className="relative flex-1 max-w-5xl w-full mx-auto my-4 flex items-center justify-center min-h-0"
        onClick={(e) => e.stopPropagation()}
      >
        {hasMultiple && (
          <button
            type="button"
            data-testid="lightbox-prev-btn"
            onClick={handlePrev}
            aria-label="Ảnh trước"
            className="absolute left-0 sm:left-2 z-10 min-w-[44px] min-h-[44px] rounded-full bg-black/55 hover:bg-black/75 border border-white/20 text-white flex items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-white"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}

        <div className="w-full max-w-3xl max-h-[72vh] flex items-center justify-center px-12 sm:px-16">
          <SafeImage
            src={activePhoto.url}
            alt={activePhoto.label || title || 'Ảnh hồ sơ'}
            className="max-h-[72vh] max-w-full min-h-[160px] w-auto h-auto rounded-2xl object-contain shadow-2xl bg-black/30"
            fallbackLabel={activePhoto.label || title}
          />
        </div>

        {hasMultiple && (
          <button
            type="button"
            data-testid="lightbox-next-btn"
            onClick={handleNext}
            aria-label="Ảnh tiếp theo"
            className="absolute right-0 sm:right-2 z-10 min-w-[44px] min-h-[44px] rounded-full bg-black/55 hover:bg-black/75 border border-white/20 text-white flex items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-white"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Bottom Thumbnail Strip */}
      <div
        className="max-w-5xl w-full mx-auto flex flex-col items-center gap-2"
        onClick={(e) => e.stopPropagation()}
      >
        {hasMultiple && (
          <div className="flex items-center gap-2 overflow-x-auto max-w-full py-1 px-1">
            {photos.map((photo, idx) => (
              <button
                key={photo.id}
                type="button"
                onClick={() => setCurrentIndex(idx)}
                aria-label={`Xem ảnh ${idx + 1}`}
                className={`w-12 h-12 rounded-xl overflow-hidden border-2 shrink-0 transition-all ${
                  idx === currentIndex
                    ? 'border-[#6C63FF] scale-105'
                    : 'border-white/20 opacity-65 hover:opacity-100'
                }`}
              >
                <SafeImage
                  src={photo.url}
                  alt={photo.label || `Ảnh ${idx + 1}`}
                  className="w-full h-full object-cover"
                />
              </button>
            ))}
          </div>
        )}
        <p className="text-[11px] text-white/60 text-center">
          Nhấn Esc hoặc dấu X để đóng
          {hasMultiple ? ' · Dùng phím mũi tên ← / → để chuyển ảnh' : ''}
        </p>
      </div>
    </div>
  );
};
