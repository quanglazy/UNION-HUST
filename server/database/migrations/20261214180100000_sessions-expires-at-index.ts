/**
 * Bổ sung index sessions(expires_at) (B1-T2).
 *
 * Lý do: mỗi lần đăng nhập, createSession() chạy "DELETE FROM sessions WHERE expires_at < $1"
 * để dọn phiên hết hạn; findSession() cũng so sánh expires_at. Không có index, câu lệnh này phải
 * quét toàn bảng sessions khi số phiên tăng. Index không thay đổi dữ liệu hay hành vi nghiệp vụ.
 *
 * Các index còn lại đã đủ:
 *   - users(email): unique users_email_key (tra cứu đăng nhập/đăng ký).
 *   - sessions(user_id): idx_sessions_user_id (đăng xuất mọi phiên, xóa cascade).
 *   - auth_tokens(user_id, purpose): idx_auth_tokens_user_purpose (hủy token cũ; cascade).
 *   - auth_tokens.token_hash, sessions.token_hash, auth_rate_limits.limit_key: khóa chính.
 */
import type { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql('CREATE INDEX idx_sessions_expires_at ON sessions (expires_at);');
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql('DROP INDEX idx_sessions_expires_at;');
}
