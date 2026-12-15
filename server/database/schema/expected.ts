/**
 * Schema mong đợi SAU KHI chạy hết các migration hiện có.
 * Dùng cho db:migrate:status (phát hiện schema bị sửa tay) và kiểm thử.
 *
 * Khi thêm migration mới làm thay đổi các bảng được theo dõi, cập nhật file này trong cùng commit.
 */
import type { SchemaSpec } from '../schemaCheck.ts';
import { AUTH_BASELINE_SCHEMA, AUTH_TABLES } from './authBaseline.ts';
import { INTERACTION_SCHEMA, INTERACTION_TABLES } from './interactionSchema.ts';
import { MEDIA_SCHEMA, MEDIA_TABLES } from './mediaSchema.ts';
import { SOCIAL_SCHEMA, SOCIAL_TABLES } from './socialSchema.ts';

export const TRACKED_TABLES: readonly string[] = [...AUTH_TABLES, ...SOCIAL_TABLES, ...INTERACTION_TABLES, ...MEDIA_TABLES];

const baselineSessions = AUTH_BASELINE_SCHEMA.sessions;

export const EXPECTED_SCHEMA: SchemaSpec = {
  ...AUTH_BASELINE_SCHEMA,
  // 20261215090000000_social-foundation
  ...SOCIAL_SCHEMA,
  // 20261215150000000_interaction-foundation
  ...INTERACTION_SCHEMA,
  // 20261216090000000_feed-and-media
  ...MEDIA_SCHEMA,
  // 20261214180100000_sessions-expires-at-index
  sessions: {
    ...baselineSessions,
    indexes: {
      ...baselineSessions.indexes,
      idx_sessions_expires_at:
        'CREATE INDEX idx_sessions_expires_at ON sessions USING btree (expires_at)',
    },
  },
};
