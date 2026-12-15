/**
 * B3.2 – Địa chỉ ảnh đại diện trong dữ liệu công khai (Khám phá, hồ sơ, Bảng tin).
 *
 * Ảnh đại diện cũ lưu dạng data URL (base64) trong cột users.avatar. Để không trả hàng loạt Base64 trong JSON,
 * dữ liệu công khai trả địa chỉ API ảnh riêng (/api/avatars/:userId). Ảnh có sẵn (preset) và ảnh đã lưu ở
 * bảng user_photos (/api/photos/:id) được giữ nguyên. Dữ liệu cũ trong database KHÔNG bị sửa.
 */
export function publicAvatarUrl(userId: string, avatar: string): string {
  if (avatar.startsWith('data:')) return `/api/avatars/${encodeURIComponent(userId)}`;
  return avatar;
}
