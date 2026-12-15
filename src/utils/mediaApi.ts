/**
 * B3.2 – Ảnh đại diện / thư viện ảnh lưu ở Backend (PostgreSQL bytea). Ảnh được nén ở trình duyệt trước khi tải
 * lên (mỗi yêu cầu một ảnh JPEG ≤ ~850 KB, không dùng Base64) nên luôn nằm dưới giới hạn payload của Vercel.
 * Hiển thị ảnh bằng địa chỉ /api/photos/:id (Backend kiểm tra quyền xem).
 */
import type { ProfilePhotoItem } from '../types/union';
import { apiRequest } from './authApi';

export interface ServerPhoto {
  id: string;
  url: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  order: number;
  createdAt: number;
  clientKey?: string;
}

export interface MyMedia {
  gallery: ServerPhoto[];
  showGalleryPublic: boolean;
  avatarPhotoId: string | null;
}

export const AVATAR_MAX_DIMENSION = 512;
export const AVATAR_MAX_BYTES = 380 * 1024; // Backend nhận tối đa 400 KB
export const GALLERY_MAX_DIMENSION = 1280;
export const GALLERY_MAX_BYTES = 850 * 1024; // Backend nhận tối đa 900 KB

export function serverPhotoToItem(photo: ServerPhoto): ProfilePhotoItem {
  return {
    id: photo.id,
    url: photo.url,
    fileName: photo.fileName,
    mimeType: photo.mimeType,
    sizeBytes: photo.sizeBytes,
    order: photo.order,
    createdAt: photo.createdAt,
    isLocalOnly: false,
  };
}

/** Kích thước đích khi thu nhỏ (giữ tỉ lệ, không phóng to). */
export function fitWithin(width: number, height: number, maxDimension: number): { width: number; height: number } {
  const scale = Math.min(1, maxDimension / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

function loadImage(blob: Blob): Promise<{ img: HTMLImageElement; revoke: () => void }> {
  const url = URL.createObjectURL(blob);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ img, revoke: () => URL.revokeObjectURL(url) });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Tệp ảnh không hợp lệ hoặc bị hỏng.'));
    };
    img.src = url;
  });
}

function canvasToJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Trình duyệt không nén được ảnh này.'))),
      'image/jpeg',
      quality
    );
  });
}

/** Nén ảnh thành JPEG nhỏ gọn (thu nhỏ rồi hạ chất lượng cho tới khi dưới giới hạn). */
export async function compressImageForUpload(blob: Blob, kind: 'avatar' | 'gallery'): Promise<Blob> {
  const maxDimension = kind === 'avatar' ? AVATAR_MAX_DIMENSION : GALLERY_MAX_DIMENSION;
  const maxBytes = kind === 'avatar' ? AVATAR_MAX_BYTES : GALLERY_MAX_BYTES;
  const { img, revoke } = await loadImage(blob);
  try {
    let dimension = maxDimension;
    for (let round = 0; round < 4; round += 1) {
      const { width, height } = fitWithin(img.naturalWidth || img.width, img.naturalHeight || img.height, dimension);
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Trình duyệt không hỗ trợ xử lý ảnh.');
      ctx.fillStyle = '#ffffff'; // ảnh PNG trong suốt không bị nền đen sau khi sang JPEG
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      for (const quality of [0.84, 0.72, 0.6, 0.48]) {
        const out = await canvasToJpeg(canvas, quality);
        if (out.size <= maxBytes) return out;
      }
      dimension = Math.round(dimension * 0.75);
    }
    throw new Error('Không thể nén ảnh xuống dung lượng cho phép. Vui lòng chọn ảnh nhẹ hơn.');
  } finally {
    revoke();
  }
}

const imageUpload = (blob: Blob, fileName: string, extra: Record<string, string> = {}): RequestInit => ({
  body: blob,
  headers: {
    'Content-Type': blob.type || 'image/jpeg',
    'X-File-Name': encodeURIComponent(fileName.slice(0, 120)),
    ...extra,
  },
});

export const fetchMyMedia = () => apiRequest<MyMedia>('/api/photos/mine', { cache: 'no-store' });

export const uploadAvatarApi = (blob: Blob, fileName: string) =>
  apiRequest<{ id: string; url: string }>('/api/photos/avatar', { method: 'PUT', ...imageUpload(blob, fileName) });

export const uploadGalleryPhotoApi = (blob: Blob, fileName: string, clientKey?: string) =>
  apiRequest<{ photo: ServerPhoto | null; created: boolean }>('/api/photos/gallery', {
    method: 'POST',
    ...imageUpload(blob, fileName, clientKey ? { 'X-Client-Key': encodeURIComponent(clientKey) } : {}),
  });

export const reorderGalleryApi = (ids: string[]) =>
  apiRequest<MyMedia>('/api/photos/gallery/order', { method: 'PUT', body: JSON.stringify({ ids }) });

export const deleteGalleryPhotoApi = (photoId: string) =>
  apiRequest<MyMedia>(`/api/photos/gallery/${encodeURIComponent(photoId)}`, { method: 'DELETE' });

export const setShowGalleryPublicApi = (showGalleryPublic: boolean) =>
  apiRequest<MyMedia>('/api/photos/settings', { method: 'PUT', body: JSON.stringify({ showGalleryPublic }) });

/** Tải nội dung một ảnh của chính mình (để đặt làm ảnh đại diện). */
export async function fetchPhotoBlob(url: string): Promise<Blob> {
  const res = await fetch(url, { credentials: 'include' });
  if (!res.ok) throw new Error('Không tải được ảnh từ máy chủ. Vui lòng thử lại.');
  return res.blob();
}
