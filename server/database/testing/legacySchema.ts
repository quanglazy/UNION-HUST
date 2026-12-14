/**
 * FIXTURE KIỂM THỬ – DDL của cơ chế tự tạo bảng CŨ (PostgresAccountStore.init() trước B1-T3).
 *
 * Sao chép NGUYÊN VĂN từ server/db.ts tại tag b1-t2. Từ B1-T3 ứng dụng không còn chạy đoạn này;
 * nó chỉ được giữ để kiểm thử việc migration baseline tiếp nhận database do phiên bản cũ tạo ra.
 * KHÔNG SỬA.
 */
export const LEGACY_AUTH_SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    password_salt TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    email_verified BOOLEAN NOT NULL DEFAULT FALSE,
    profile_completed BOOLEAN NOT NULL DEFAULT FALSE,
    full_name TEXT NOT NULL DEFAULT '',
    cohort TEXT NOT NULL DEFAULT '',
    faculty TEXT NOT NULL DEFAULT '',
    courses_json TEXT NOT NULL DEFAULT '[]',
    interests_json TEXT NOT NULL DEFAULT '[]',
    bio TEXT NOT NULL DEFAULT '',
    purposes_json TEXT NOT NULL DEFAULT '[]',
    avatar TEXT NOT NULL DEFAULT '',
    show_in_discover BOOLEAN NOT NULL DEFAULT TRUE,
    show_email_on_profile BOOLEAN NOT NULL DEFAULT FALSE,
    allow_challenge_invites BOOLEAN NOT NULL DEFAULT TRUE,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at BIGINT NOT NULL,
    created_at BIGINT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);

  CREATE TABLE IF NOT EXISTS auth_tokens (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    purpose TEXT NOT NULL,
    expires_at BIGINT NOT NULL,
    used_at BIGINT,
    created_at BIGINT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_auth_tokens_user_purpose ON auth_tokens(user_id, purpose);

  CREATE TABLE IF NOT EXISTS auth_rate_limits (
    limit_key TEXT PRIMARY KEY,
    attempts INTEGER NOT NULL,
    window_start BIGINT NOT NULL,
    blocked_until BIGINT NOT NULL DEFAULT 0
  );
`;
