/**
 * B3.2 – Hoàn thiện dữ liệu xã hội: Bảng tin, ảnh, Ẩn gợi ý.
 *
 * Chỉ THÊM bảng mới (không đổi bảng cũ). Mọi khóa ngoại tới users(id) đều ON DELETE CASCADE.
 *
 *   feed_posts        – bài viết Bảng tin (tên / ảnh tác giả luôn lấy từ hồ sơ hiện tại)
 *   feed_comments     – bình luận
 *   feed_interests    – "Quan tâm" (mỗi người một lần cho mỗi bài)
 *   hidden_suggestions – "Ẩn gợi ý này" của Khám phá (theo từng người)
 *   user_photos       – ảnh đã nén (bytea): ảnh đại diện (role 'avatar') và thư viện ảnh (role 'gallery').
 *                       client_key giúp chuyển ảnh cũ từ IndexedDB lên server an toàn (chạy lại không nhân đôi).
 *   user_media_prefs  – cho phép hiện thư viện ảnh trên hồ sơ công khai
 *
 * DOWN xóa các bảng (MẤT DỮ LIỆU) – chỉ cho phép trên database kiểm thử (xem scripts/db-migrate.ts).
 */
import type { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
CREATE TABLE feed_posts (
  id         TEXT    NOT NULL,
  author_id  TEXT    NOT NULL,
  content    TEXT    NOT NULL,
  tag        TEXT    NOT NULL,
  created_at BIGINT  NOT NULL,
  updated_at BIGINT,
  is_edited  BOOLEAN NOT NULL DEFAULT FALSE,
  CONSTRAINT feed_posts_pkey PRIMARY KEY (id),
  CONSTRAINT feed_posts_author_id_fkey FOREIGN KEY (author_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT feed_posts_content_length CHECK (char_length(content) BETWEEN 1 AND 500),
  CONSTRAINT feed_posts_tag_length CHECK (char_length(tag) BETWEEN 1 AND 40)
);
CREATE INDEX idx_feed_posts_created ON feed_posts (created_at DESC);
CREATE INDEX idx_feed_posts_author ON feed_posts (author_id, created_at DESC);

CREATE TABLE feed_comments (
  id         TEXT   NOT NULL,
  post_id    TEXT   NOT NULL,
  author_id  TEXT   NOT NULL,
  text       TEXT   NOT NULL,
  created_at BIGINT NOT NULL,
  CONSTRAINT feed_comments_pkey PRIMARY KEY (id),
  CONSTRAINT feed_comments_post_id_fkey FOREIGN KEY (post_id) REFERENCES feed_posts (id) ON DELETE CASCADE,
  CONSTRAINT feed_comments_author_id_fkey FOREIGN KEY (author_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT feed_comments_text_length CHECK (char_length(text) BETWEEN 1 AND 280)
);
CREATE INDEX idx_feed_comments_post ON feed_comments (post_id, created_at);
CREATE INDEX idx_feed_comments_author ON feed_comments (author_id);

CREATE TABLE feed_interests (
  post_id    TEXT   NOT NULL,
  user_id    TEXT   NOT NULL,
  created_at BIGINT NOT NULL,
  CONSTRAINT feed_interests_pkey PRIMARY KEY (post_id, user_id),
  CONSTRAINT feed_interests_post_id_fkey FOREIGN KEY (post_id) REFERENCES feed_posts (id) ON DELETE CASCADE,
  CONSTRAINT feed_interests_user_id_fkey FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);
CREATE INDEX idx_feed_interests_user ON feed_interests (user_id);

CREATE TABLE hidden_suggestions (
  user_id        TEXT   NOT NULL,
  hidden_user_id TEXT   NOT NULL,
  created_at     BIGINT NOT NULL,
  CONSTRAINT hidden_suggestions_pkey PRIMARY KEY (user_id, hidden_user_id),
  CONSTRAINT hidden_suggestions_user_id_fkey FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT hidden_suggestions_hidden_user_id_fkey FOREIGN KEY (hidden_user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT hidden_suggestions_not_self CHECK (user_id <> hidden_user_id)
);

CREATE TABLE user_photos (
  id         TEXT    NOT NULL,
  user_id    TEXT    NOT NULL,
  role       TEXT    NOT NULL,
  mime_type  TEXT    NOT NULL,
  size_bytes INTEGER NOT NULL,
  data       BYTEA   NOT NULL,
  file_name  TEXT    NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  client_key TEXT,
  created_at BIGINT  NOT NULL,
  CONSTRAINT user_photos_pkey PRIMARY KEY (id),
  CONSTRAINT user_photos_user_id_fkey FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT user_photos_role_check CHECK (role IN ('avatar', 'gallery')),
  CONSTRAINT user_photos_mime_check CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  CONSTRAINT user_photos_size_check CHECK (size_bytes > 0 AND size_bytes <= 1048576)
);
CREATE INDEX idx_user_photos_owner ON user_photos (user_id, role, sort_order, created_at);
CREATE UNIQUE INDEX idx_user_photos_client_key ON user_photos (user_id, client_key) WHERE client_key IS NOT NULL;

CREATE TABLE user_media_prefs (
  user_id             TEXT    NOT NULL,
  show_gallery_public BOOLEAN NOT NULL DEFAULT TRUE,
  CONSTRAINT user_media_prefs_pkey PRIMARY KEY (user_id),
  CONSTRAINT user_media_prefs_user_id_fkey FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);
`);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
DROP TABLE user_media_prefs;
DROP TABLE user_photos;
DROP TABLE hidden_suggestions;
DROP TABLE feed_interests;
DROP TABLE feed_comments;
DROP TABLE feed_posts;
`);
}
