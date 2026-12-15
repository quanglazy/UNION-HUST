/**
 * Danh sách migration mà mã nguồn hiện tại yêu cầu, theo đúng thứ tự (B1-T3).
 *
 * Ứng dụng dùng danh sách tĩnh này (không đọc thư mục lúc chạy, để chạy được trên Vercel) để
 * đối chiếu với bảng pgmigrations khi khởi động. Kiểm thử bắt buộc danh sách này khớp với
 * các file trong server/database/migrations/.
 *
 * Khi thêm migration mới: thêm tên (không có đuôi .ts) vào cuối danh sách trong cùng commit.
 */
export const MIGRATION_MANIFEST: readonly string[] = [
  '20261214180000000_auth-baseline',
  '20261214180100000_sessions-expires-at-index',
  '20261215090000000_social-foundation',
  '20261215150000000_interaction-foundation',
  '20261216090000000_feed-and-media',
  '20261217090000000_photo-tombstones',
];
