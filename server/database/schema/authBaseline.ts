/**
 * SCHEMA AUTH BASELINE – ĐÃ ĐÓNG BĂNG (B1-T2).
 *
 * Mô tả chính xác schema PostgreSQL mà PostgresAccountStore.init() trong server/db.ts tạo ra
 * (đã đối chiếu bằng catalog thực tế của PostgreSQL 17). Migration
 * 20261214180000000_auth-baseline dùng mô tả này để quyết định:
 *   - database trống  -> tạo mới 4 bảng;
 *   - đã có đủ 4 bảng và khớp hoàn toàn -> tiếp nhận, giữ nguyên dữ liệu;
 *   - còn lại -> dừng, liệt kê khác biệt, không ghi nhận migration.
 *
 * KHÔNG SỬA FILE NÀY. Mọi thay đổi schema về sau phải là migration MỚI và cập nhật
 * server/database/schema/expected.ts (schema mong đợi sau migration mới nhất).
 */
import type { SchemaSpec } from '../schemaCheck.ts';

export const AUTH_TABLES = ['users', 'sessions', 'auth_tokens', 'auth_rate_limits'] as const;

const text = (def: string | null = null) => ({ type: 'text', nullable: false, default: def });
const bool = (def: 'true' | 'false') => ({ type: 'boolean', nullable: false, default: def });
const bigint = (nullable = false, def: string | null = null) => ({
  type: 'bigint',
  nullable,
  default: def,
});

export const AUTH_BASELINE_SCHEMA: SchemaSpec = {
  users: {
    columns: {
      id: text(),
      email: text(),
      password_salt: text(),
      password_hash: text(),
      email_verified: bool('false'),
      profile_completed: bool('false'),
      full_name: text("''::text"),
      cohort: text("''::text"),
      faculty: text("''::text"),
      courses_json: text("'[]'::text"),
      interests_json: text("'[]'::text"),
      bio: text("''::text"),
      purposes_json: text("'[]'::text"),
      avatar: text("''::text"),
      show_in_discover: bool('true'),
      show_email_on_profile: bool('false'),
      allow_challenge_invites: bool('true'),
      created_at: bigint(),
      updated_at: bigint(),
    },
    constraints: {
      users_pkey: { type: 'p', definition: 'PRIMARY KEY (id)' },
      users_email_key: { type: 'u', definition: 'UNIQUE (email)' },
    },
    indexes: {
      users_pkey: 'CREATE UNIQUE INDEX users_pkey ON users USING btree (id)',
      users_email_key: 'CREATE UNIQUE INDEX users_email_key ON users USING btree (email)',
    },
    triggers: [],
  },

  sessions: {
    columns: {
      token_hash: text(),
      user_id: text(),
      expires_at: bigint(),
      created_at: bigint(),
    },
    constraints: {
      sessions_pkey: { type: 'p', definition: 'PRIMARY KEY (token_hash)' },
      sessions_user_id_fkey: {
        type: 'f',
        definition: 'FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE',
      },
    },
    indexes: {
      sessions_pkey: 'CREATE UNIQUE INDEX sessions_pkey ON sessions USING btree (token_hash)',
      idx_sessions_user_id: 'CREATE INDEX idx_sessions_user_id ON sessions USING btree (user_id)',
    },
    triggers: [],
  },

  auth_tokens: {
    columns: {
      token_hash: text(),
      user_id: text(),
      purpose: text(),
      expires_at: bigint(),
      used_at: bigint(true),
      created_at: bigint(),
    },
    constraints: {
      auth_tokens_pkey: { type: 'p', definition: 'PRIMARY KEY (token_hash)' },
      auth_tokens_user_id_fkey: {
        type: 'f',
        definition: 'FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE',
      },
    },
    indexes: {
      auth_tokens_pkey:
        'CREATE UNIQUE INDEX auth_tokens_pkey ON auth_tokens USING btree (token_hash)',
      idx_auth_tokens_user_purpose:
        'CREATE INDEX idx_auth_tokens_user_purpose ON auth_tokens USING btree (user_id, purpose)',
    },
    triggers: [],
  },

  auth_rate_limits: {
    columns: {
      limit_key: text(),
      attempts: { type: 'integer', nullable: false, default: null },
      window_start: bigint(),
      blocked_until: bigint(false, '0'),
    },
    constraints: {
      auth_rate_limits_pkey: { type: 'p', definition: 'PRIMARY KEY (limit_key)' },
    },
    indexes: {
      auth_rate_limits_pkey:
        'CREATE UNIQUE INDEX auth_rate_limits_pkey ON auth_rate_limits USING btree (limit_key)',
    },
    triggers: [],
  },
};
