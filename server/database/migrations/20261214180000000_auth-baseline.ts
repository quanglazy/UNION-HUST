/**
 * Migration baseline – schema tài khoản hiện tại (B1-T2).
 *
 * Tạo 4 bảng users, sessions, auth_tokens, auth_rate_limits với ĐÚNG kiểu dữ liệu, khóa chính,
 * khóa ngoại (ON DELETE CASCADE), unique, giá trị mặc định và index như PostgresAccountStore.init()
 * trong server/db.ts đang tạo. Tên ràng buộc được đặt tường minh, trùng tên PostgreSQL tự sinh.
 *
 * Ba trường hợp khi chạy UP:
 *   1. Chưa có bảng nào trong 4 bảng      -> tạo mới.
 *   2. Đã có đủ 4 bảng, khớp hoàn toàn     -> TIẾP NHẬN: không đổi cấu trúc, không đụng dữ liệu,
 *                                             chỉ ghi nhận migration đã chạy.
 *   3. Thiếu một phần hoặc có sai lệch      -> DỪNG, ném lỗi liệt kê từng khác biệt. Giao dịch bị
 *                                             rollback, migration KHÔNG được ghi nhận.
 * KHÔNG dùng "IF NOT EXISTS" để tránh che giấu sai lệch schema.
 *
 * DOWN xóa 4 bảng (MẤT DỮ LIỆU). Công cụ scripts/db-migrate.ts chỉ cho phép down trên database
 * có tên kết thúc bằng "_test", trừ khi chủ động thêm cờ --allow-destructive (không bao giờ ở production).
 * Không dùng CASCADE: nếu sau này có bảng khác tham chiếu users, down sẽ dừng thay vì xóa lan.
 *
 * Yêu cầu chạy trong một giao dịch (scripts/db-migrate.ts luôn bật singleTransaction).
 */
import type { MigrationBuilder } from 'node-pg-migrate';
import { diffSchema, inspectSchema, listExistingTables, SchemaMismatchError } from '../schemaCheck.ts';
import { AUTH_BASELINE_SCHEMA, AUTH_TABLES } from '../schema/authBaseline.ts';

const CREATE_AUTH_TABLES = `
CREATE TABLE users (
  id                      TEXT    NOT NULL,
  email                   TEXT    NOT NULL,
  password_salt           TEXT    NOT NULL,
  password_hash           TEXT    NOT NULL,
  email_verified          BOOLEAN NOT NULL DEFAULT FALSE,
  profile_completed       BOOLEAN NOT NULL DEFAULT FALSE,
  full_name               TEXT    NOT NULL DEFAULT '',
  cohort                  TEXT    NOT NULL DEFAULT '',
  faculty                 TEXT    NOT NULL DEFAULT '',
  courses_json            TEXT    NOT NULL DEFAULT '[]',
  interests_json          TEXT    NOT NULL DEFAULT '[]',
  bio                     TEXT    NOT NULL DEFAULT '',
  purposes_json           TEXT    NOT NULL DEFAULT '[]',
  avatar                  TEXT    NOT NULL DEFAULT '',
  show_in_discover        BOOLEAN NOT NULL DEFAULT TRUE,
  show_email_on_profile   BOOLEAN NOT NULL DEFAULT FALSE,
  allow_challenge_invites BOOLEAN NOT NULL DEFAULT TRUE,
  created_at              BIGINT  NOT NULL,
  updated_at              BIGINT  NOT NULL,
  CONSTRAINT users_pkey PRIMARY KEY (id),
  CONSTRAINT users_email_key UNIQUE (email)
);

CREATE TABLE sessions (
  token_hash TEXT   NOT NULL,
  user_id    TEXT   NOT NULL,
  expires_at BIGINT NOT NULL,
  created_at BIGINT NOT NULL,
  CONSTRAINT sessions_pkey PRIMARY KEY (token_hash),
  CONSTRAINT sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);
CREATE INDEX idx_sessions_user_id ON sessions (user_id);

CREATE TABLE auth_tokens (
  token_hash TEXT   NOT NULL,
  user_id    TEXT   NOT NULL,
  purpose    TEXT   NOT NULL,
  expires_at BIGINT NOT NULL,
  used_at    BIGINT,
  created_at BIGINT NOT NULL,
  CONSTRAINT auth_tokens_pkey PRIMARY KEY (token_hash),
  CONSTRAINT auth_tokens_user_id_fkey FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);
CREATE INDEX idx_auth_tokens_user_purpose ON auth_tokens (user_id, purpose);

CREATE TABLE auth_rate_limits (
  limit_key     TEXT    NOT NULL,
  attempts      INTEGER NOT NULL,
  window_start  BIGINT  NOT NULL,
  blocked_until BIGINT  NOT NULL DEFAULT 0,
  CONSTRAINT auth_rate_limits_pkey PRIMARY KEY (limit_key)
);
`;

export async function up(pgm: MigrationBuilder): Promise<void> {
  const present = await listExistingTables(pgm.db, AUTH_TABLES);

  if (present.length === 0) {
    pgm.sql(CREATE_AUTH_TABLES);
    return;
  }

  // Đã có bảng (do cơ chế tự tạo bảng cũ). Chỉ tiếp nhận khi khớp HOÀN TOÀN với baseline.
  const actual = await inspectSchema(pgm.db, AUTH_TABLES);
  const differences = diffSchema(AUTH_BASELINE_SCHEMA, actual);
  if (differences.length > 0) {
    throw new SchemaMismatchError(
      `Schema auth hiện có (${present.join(', ')}) KHÔNG tương thích với baseline. ` +
        'Migration bị dừng, không thay đổi cấu trúc hay dữ liệu. Các khác biệt:',
      differences
    );
  }
  // Khớp hoàn toàn: không thay đổi gì, runner chỉ ghi nhận migration đã chạy.
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
DROP TABLE auth_rate_limits;
DROP TABLE auth_tokens;
DROP TABLE sessions;
DROP TABLE users;
`);
}
