/**
 * B4 – Chống khôi phục ảnh đã xóa từ IndexedDB cũ.
 *
 * Ảnh thư viện cũ trong IndexedDB được chuyển lên server kèm khóa client (client_key). Nếu người dùng xóa ảnh
 * đó trên server, hàng user_photos biến mất và lần đăng nhập sau (hoặc ở trình duyệt khác còn bản IndexedDB cũ)
 * ảnh sẽ bị tải lên lại. Bảng này ghi lại khóa đã xóa để server bỏ qua các lần chuyển sau.
 *
 * Chỉ THÊM bảng mới. DOWN xóa bảng (mất dữ liệu) – chỉ cho phép trên database kiểm thử.
 */
import type { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
CREATE TABLE deleted_photo_keys (
  user_id    TEXT   NOT NULL,
  client_key TEXT   NOT NULL,
  deleted_at BIGINT NOT NULL,
  CONSTRAINT deleted_photo_keys_pkey PRIMARY KEY (user_id, client_key),
  CONSTRAINT deleted_photo_keys_user_id_fkey FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);
`);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql('DROP TABLE deleted_photo_keys;');
}
