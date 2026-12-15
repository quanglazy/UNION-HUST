/**
 * Danh mục hợp lệ và hàm chuẩn hóa dữ liệu hồ sơ (onboarding và sửa hồ sơ).
 * Giữ NGUYÊN hành vi từ createApp.ts trước B1-T5 (chỉ chuyển chỗ).
 */

export const HUST_COHORTS = new Set([
  'K65',
  'K66',
  'K67',
  'K68',
  'K69',
  'K70',
  'K71',
]);

export const HUST_SCHOOLS = new Set([
  'Trường Công nghệ Thông tin & Truyền thông (SoICT)',
  'Trường Điện - Điện tử (SEEE)',
  'Trường Cơ khí (SME)',
  'Trường Hóa & Khoa học Sự sống (SCLS)',
  'Trường Vật liệu (SMSE)',
  'Trường Kinh tế (SEM)',
  'Khoa Toán - Tin (FAMI)',
  'Khoa Ngoại ngữ (SOFL)',
]);

const ALL_INTEREST_TAGS = new Set([
  'Xem phim',
  'Âm nhạc',
  'Game',
  'Anime',
  'Bóng đá',
  'Cầu lông',
  'Du lịch',
  'Nhiếp ảnh',
  'Đọc sách',
  'Lập trình',
  'Học tiếng Nhật',
]);

const VALID_PURPOSES = new Set([
  'Tìm bạn trò chuyện',
  'Học nhóm cùng tiến bộ',
  'Chơi thể thao cuối tuần',
  'Đi workshop & sự kiện HUST',
  'Khám phá quán cà phê quanh Bách khoa',
]);

const PRESET_AVATARS = new Set([
  '/src/assets/images/avatar_minh_anh_1794933122152.jpg',
  '/src/assets/images/avatar_quang_huy_1794933122544.jpg',
  '/src/assets/images/avatar_duc_minh_1794933123806.jpg',
  '/src/assets/images/avatar_thao_linh_1794933124049.jpg',
]);

export const DEFAULT_AVATAR = '/src/assets/images/avatar_minh_anh_1794933122152.jpg';
const SAFE_DATA_IMAGE_REGEX =
  /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_AVATAR_DATA_URL_LENGTH = 480_000;

export function validateAvatar(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (PRESET_AVATARS.has(trimmed)) return trimmed;
  if (
    trimmed.length <= MAX_AVATAR_DATA_URL_LENGTH &&
    SAFE_DATA_IMAGE_REGEX.test(trimmed)
  ) {
    return trimmed;
  }
  return null;
}

export function sanitizeCourses(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || trimmed.length > 60) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
    if (result.length >= 10) break;
  }
  return result;
}

export function sanitizeInterests(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    if (!ALL_INTEREST_TAGS.has(item)) continue;
    if (seen.has(item)) continue;
    seen.add(item);
    result.push(item);
  }
  return result;
}

export function sanitizePurposes(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!VALID_PURPOSES.has(trimmed)) continue;
    if (seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}
