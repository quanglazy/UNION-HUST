import {
  ALL_INTEREST_TAGS,
  CONNECTION_PURPOSES,
  HUST_COHORTS,
  HUST_SCHOOLS,
} from '../data/mockData';
import {
  DemoProfileOverride,
  ProfilePhotoItem,
  StudentProfile,
} from '../types/union';
import {
  MAX_ONBOARDING_COURSES,
  MIN_ONBOARDING_INTERESTS,
  ValidationErrors,
} from './authLogic';

export const MAX_GALLERY_PHOTOS = 8;
export const MAX_PHOTO_SIZE_BYTES = 5 * 1024 * 1024; // 5MB
export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
] as const;
export const ALLOWED_IMAGE_EXTENSIONS = [
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
] as const;

export interface PhotoFileMeta {
  name: string;
  type: string;
  size: number;
  lastModified?: number;
}

export interface PhotoValidationResult {
  valid: boolean;
  error?: string;
}

export interface GalleryBatchSelectionResult<T extends PhotoFileMeta> {
  accepted: T[];
  errors: string[];
  duplicateCount: number;
  limitReached: boolean;
}

export interface ProfileEditDraft {
  name: string;
  year: string;
  faculty: string;
  courses: string[];
  bio: string;
  interests: string[];
  purposes: string[];
  avatar: string;
}

export function getPhotoFileFingerprint(file: PhotoFileMeta): string {
  return `${file.name.trim().toLowerCase()}::${file.size}::${file.lastModified ?? 0}`;
}

export function hasAllowedImageExtension(fileName: string): boolean {
  const lower = fileName.trim().toLowerCase();
  return ALLOWED_IMAGE_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export function validatePhotoFile(file: PhotoFileMeta): PhotoValidationResult {
  const mime = (file.type || '').trim().toLowerCase();
  const mimeAllowed = (ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(
    mime
  );
  const extAllowed = hasAllowedImageExtension(file.name || '');

  // Reject if MIME is explicitly unsupported, or if MIME is missing and extension is unsupported
  if ((mime && !mimeAllowed) || (!mime && !extAllowed)) {
    return {
      valid: false,
      error: `Tệp "${file.name || 'không rõ tên'}" không đúng định dạng. Chỉ hỗ trợ ảnh JPG, JPEG, PNG hoặc WebP.`,
    };
  }
  if (!extAllowed && !mimeAllowed) {
    return {
      valid: false,
      error: `Tệp "${file.name || 'không rõ tên'}" không đúng định dạng. Chỉ hỗ trợ ảnh JPG, JPEG, PNG hoặc WebP.`,
    };
  }
  if (file.size <= 0) {
    return {
      valid: false,
      error: `Tệp "${file.name || 'ảnh'}" bị rỗng hoặc hỏng, vui lòng chọn ảnh khác.`,
    };
  }
  if (file.size > MAX_PHOTO_SIZE_BYTES) {
    return {
      valid: false,
      error: `Ảnh "${file.name || 'đã chọn'}" (${formatFileSizeLabel(file.size)}) vượt quá giới hạn tối đa 5 MB mỗi ảnh.`,
    };
  }
  return { valid: true };
}

export function validateGalleryBatchSelection<T extends PhotoFileMeta>(
  existingCount: number,
  stagedFiles: PhotoFileMeta[],
  incomingFiles: T[],
  maxPhotos = MAX_GALLERY_PHOTOS
): GalleryBatchSelectionResult<T> {
  const errors: string[] = [];
  const accepted: T[] = [];
  let duplicateCount = 0;

  const remainingSlots = Math.max(
    0,
    maxPhotos - existingCount - stagedFiles.length
  );

  if (remainingSlots <= 0) {
    return {
      accepted: [],
      errors: [
        `Thư viện ảnh đã đạt tối đa ${maxPhotos}/${maxPhotos} ảnh phụ. Hãy xóa bớt ảnh cũ trước khi thêm ảnh mới.`,
      ],
      duplicateCount: 0,
      limitReached: true,
    };
  }

  const seenFingerprints = new Set<string>(
    stagedFiles.map((f) => getPhotoFileFingerprint(f))
  );
  let limitReached = false;

  for (const file of incomingFiles) {
    const check = validatePhotoFile(file);
    if (!check.valid) {
      if (check.error) errors.push(check.error);
      continue;
    }

    const fp = getPhotoFileFingerprint(file);
    if (seenFingerprints.has(fp)) {
      duplicateCount += 1;
      continue;
    }

    if (accepted.length >= remainingSlots) {
      limitReached = true;
      continue;
    }

    seenFingerprints.add(fp);
    accepted.push(file);
  }

  if (duplicateCount > 0) {
    errors.push(
      `Đã bỏ qua ${duplicateCount} tệp trùng lặp trong lần chọn này.`
    );
  }

  if (limitReached) {
    errors.push(
      `Chỉ có thể thêm tối đa ${remainingSlots} ảnh nữa (giới hạn ${maxPhotos} ảnh phụ trong thư viện).`
    );
  }

  return {
    accepted,
    errors,
    duplicateCount,
    limitReached:
      limitReached || existingCount + stagedFiles.length + accepted.length >= maxPhotos,
  };
}

export function reorderGalleryItems<T extends { id: string; order: number }>(
  items: T[],
  fromIndex: number,
  toIndex: number
): T[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length ||
    fromIndex === toIndex
  ) {
    return items;
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next.map((item, idx) => ({
    ...item,
    order: idx,
  }));
}

export function moveGalleryItem<T extends { id: string; order: number }>(
  items: T[],
  photoId: string,
  direction: 'prev' | 'next'
): T[] {
  const index = items.findIndex((item) => item.id === photoId);
  if (index === -1) return items;
  const target = direction === 'prev' ? index - 1 : index + 1;
  return reorderGalleryItems(items, index, target);
}

export function formatFileSizeLabel(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function addOrUpdateCourseList(
  current: string[],
  value: string,
  editIndex?: number,
  maxCourses = MAX_ONBOARDING_COURSES
): { courses: string[]; error?: string } {
  const trimmed = value.trim();
  if (!trimmed) {
    return {
      courses: current,
      error: 'Vui lòng nhập tên môn học hoặc mã lớp trước khi lưu.',
    };
  }
  if (trimmed.length > 60) {
    return {
      courses: current,
      error: 'Tên môn học / lớp học tối đa 60 ký tự.',
    };
  }

  const normalized = trimmed.toLowerCase();
  const duplicateIdx = current.findIndex(
    (c, idx) => idx !== editIndex && c.trim().toLowerCase() === normalized
  );
  if (duplicateIdx !== -1) {
    return {
      courses: current,
      error: `Môn học "${trimmed}" đã có trong danh sách của bạn.`,
    };
  }

  if (typeof editIndex === 'number') {
    if (editIndex < 0 || editIndex >= current.length) {
      return { courses: current };
    }
    const next = [...current];
    next[editIndex] = trimmed;
    return { courses: next };
  }

  if (current.length >= maxCourses) {
    return {
      courses: current,
      error: `Bạn có thể thêm tối đa ${maxCourses} môn học / lớp học.`,
    };
  }

  return { courses: [...current, trimmed] };
}

export function validateProfileEditDraft(
  draft: ProfileEditDraft
): ValidationErrors {
  const errors: ValidationErrors = {};

  const fullName = draft.name.trim();
  if (!fullName) {
    errors.fullName = 'Vui lòng nhập họ và tên của bạn.';
  } else if (fullName.length < 2) {
    errors.fullName = 'Họ và tên cần có ít nhất 2 ký tự.';
  } else if (fullName.length > 80) {
    errors.fullName = 'Họ và tên tối đa 80 ký tự.';
  }

  if (!draft.year || !HUST_COHORTS.includes(draft.year)) {
    errors.cohort = 'Vui lòng chọn khóa học hợp lệ tại HUST (K65 – K71).';
  }

  if (!draft.faculty || !HUST_SCHOOLS.includes(draft.faculty)) {
    errors.faculty = 'Vui lòng chọn Trường / Khoa / Viện trực thuộc HUST.';
  }

  const cleanedCourses = draft.courses
    .map((c) => c.trim())
    .filter((c) => c.length > 0);
  if (cleanedCourses.length === 0) {
    errors.courses = 'Vui lòng giữ ít nhất 1 môn học hoặc lớp học hiện tại.';
  } else if (cleanedCourses.length > MAX_ONBOARDING_COURSES) {
    errors.courses = `Tối đa ${MAX_ONBOARDING_COURSES} môn học / lớp học.`;
  }

  const bio = draft.bio.trim();
  if (!bio) {
    errors.bio = 'Vui lòng viết giới thiệu ngắn về bản thân.';
  } else if (bio.length < 10) {
    errors.bio = 'Giới thiệu bản thân cần ít nhất 10 ký tự.';
  } else if (bio.length > 280) {
    errors.bio = 'Giới thiệu bản thân tối đa 280 ký tự.';
  }

  const validPurposes = draft.purposes.filter((p) =>
    CONNECTION_PURPOSES.includes(p)
  );
  if (validPurposes.length === 0) {
    errors.purposes = 'Vui lòng chọn ít nhất 1 mục đích kết bạn.';
  }

  const validInterests = draft.interests.filter((tag) =>
    ALL_INTEREST_TAGS.includes(tag)
  );
  if (validInterests.length < MIN_ONBOARDING_INTERESTS) {
    errors.interests = `Vui lòng chọn ít nhất ${MIN_ONBOARDING_INTERESTS} sở thích (hiện có ${validInterests.length}).`;
  }

  if (!draft.avatar || !draft.avatar.trim()) {
    errors.avatar = 'Vui lòng chọn hoặc tải lên ảnh đại diện chính.';
  }

  return errors;
}

function areStringArraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function hasUnsavedProfileChanges(
  original: ProfileEditDraft,
  current: ProfileEditDraft,
  hasPendingAvatarFile = false
): boolean {
  if (hasPendingAvatarFile) return true;
  if (original.name.trim() !== current.name.trim()) return true;
  if (original.year !== current.year) return true;
  if (original.faculty !== current.faculty) return true;
  if (original.bio.trim() !== current.bio.trim()) return true;
  if (original.avatar !== current.avatar) return true;
  if (!areStringArraysEqual(original.courses, current.courses)) return true;
  if (!areStringArraysEqual(original.interests, current.interests)) return true;
  if (!areStringArraysEqual(original.purposes, current.purposes)) return true;
  return false;
}

export function applyDemoProfileOverride(
  baseProfile: StudentProfile,
  override?: DemoProfileOverride,
  customAvatarUrl?: string | null,
  galleryPhotos?: ProfilePhotoItem[]
): StudentProfile {
  const merged: StudentProfile = {
    ...baseProfile,
    name: override?.name || baseProfile.name,
    year: override?.year || baseProfile.year,
    faculty: override?.faculty || baseProfile.faculty,
    courses:
      override && Array.isArray(override.courses)
        ? [...override.courses]
        : baseProfile.courses
          ? [...baseProfile.courses]
          : [],
    bio: override?.bio || baseProfile.bio,
    interests:
      override && Array.isArray(override.interests) && override.interests.length > 0
        ? [...override.interests]
        : [...baseProfile.interests],
    purposes:
      override && Array.isArray(override.purposes) && override.purposes.length > 0
        ? [...override.purposes]
        : [...baseProfile.purposes],
    avatar:
      customAvatarUrl ||
      override?.avatarPreset ||
      baseProfile.avatar,
    showGalleryOnPublicProfile:
      typeof override?.showGalleryOnPublicProfile === 'boolean'
        ? override.showGalleryOnPublicProfile
        : baseProfile.showGalleryOnPublicProfile ?? true,
    galleryPhotos: galleryPhotos ?? baseProfile.galleryPhotos ?? [],
  };
  return merged;
}

export function getPublicGalleryPhotosForProfile(
  profile: StudentProfile
): ProfilePhotoItem[] {
  if (profile.showGalleryOnPublicProfile === false) {
    return [];
  }
  return [...(profile.galleryPhotos || [])].sort((a, b) => a.order - b.order);
}
