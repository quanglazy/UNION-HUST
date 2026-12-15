/**
 * B2 – Nền tảng xã hội của người dùng thật: lời mời kết bạn, bạn bè, chặn, thông báo, presence.
 *
 * Chỉ THÊM bảng mới (không đổi 4 bảng auth). Mọi khóa ngoại tới users(id) đều ON DELETE CASCADE.
 *   friend_requests – lời mời; pair_key (id nhỏ::id lớn) + chỉ mục duy nhất "pending" ⇒ mỗi cặp tối đa 1 lời mời đang chờ.
 *   friendships     – cặp bạn bè (user_a < user_b), pair_key là khóa chính.
 *   user_blocks     – người chặn → người bị chặn.
 *   notifications   – thông báo của người nhận; (recipient_id, dedupe_key) duy nhất để không tạo trùng.
 *   user_presence   – trạng thái người dùng chọn + lần heartbeat cuối (hiển thị Offline nếu heartbeat quá cũ).
 *
 * DOWN xóa 5 bảng (MẤT DỮ LIỆU) – chỉ cho phép trên database kiểm thử (xem scripts/db-migrate.ts).
 */
import type { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
CREATE TABLE friend_requests (
  id          TEXT   NOT NULL,
  sender_id   TEXT   NOT NULL,
  receiver_id TEXT   NOT NULL,
  pair_key    TEXT   NOT NULL,
  status      TEXT   NOT NULL,
  created_at  BIGINT NOT NULL,
  updated_at  BIGINT NOT NULL,
  CONSTRAINT friend_requests_pkey PRIMARY KEY (id),
  CONSTRAINT friend_requests_sender_id_fkey FOREIGN KEY (sender_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT friend_requests_receiver_id_fkey FOREIGN KEY (receiver_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT friend_requests_status_check CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled')),
  CONSTRAINT friend_requests_not_self CHECK (sender_id <> receiver_id)
);
CREATE UNIQUE INDEX uq_friend_requests_pending_pair ON friend_requests (pair_key) WHERE status = 'pending';
CREATE INDEX idx_friend_requests_receiver ON friend_requests (receiver_id, status);
CREATE INDEX idx_friend_requests_sender ON friend_requests (sender_id, status);

CREATE TABLE friendships (
  pair_key   TEXT   NOT NULL,
  user_a     TEXT   NOT NULL,
  user_b     TEXT   NOT NULL,
  created_at BIGINT NOT NULL,
  CONSTRAINT friendships_pkey PRIMARY KEY (pair_key),
  CONSTRAINT friendships_user_a_fkey FOREIGN KEY (user_a) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT friendships_user_b_fkey FOREIGN KEY (user_b) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT friendships_order_check CHECK (user_a < user_b)
);
CREATE INDEX idx_friendships_user_a ON friendships (user_a);
CREATE INDEX idx_friendships_user_b ON friendships (user_b);

CREATE TABLE user_blocks (
  blocker_id TEXT   NOT NULL,
  blocked_id TEXT   NOT NULL,
  created_at BIGINT NOT NULL,
  CONSTRAINT user_blocks_pkey PRIMARY KEY (blocker_id, blocked_id),
  CONSTRAINT user_blocks_blocker_id_fkey FOREIGN KEY (blocker_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT user_blocks_blocked_id_fkey FOREIGN KEY (blocked_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT user_blocks_not_self CHECK (blocker_id <> blocked_id)
);
CREATE INDEX idx_user_blocks_blocked ON user_blocks (blocked_id);

CREATE TABLE notifications (
  id           TEXT    NOT NULL,
  recipient_id TEXT    NOT NULL,
  dedupe_key   TEXT    NOT NULL,
  actor_id     TEXT,
  actor_name   TEXT,
  type         TEXT    NOT NULL,
  title        TEXT    NOT NULL,
  body         TEXT    NOT NULL,
  tone         TEXT    NOT NULL DEFAULT 'info',
  target_kind  TEXT    NOT NULL,
  target_id    TEXT,
  partner_id   TEXT,
  is_read      BOOLEAN NOT NULL DEFAULT FALSE,
  created_at   BIGINT  NOT NULL,
  CONSTRAINT notifications_pkey PRIMARY KEY (id),
  CONSTRAINT notifications_recipient_id_fkey FOREIGN KEY (recipient_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT notifications_recipient_dedupe_key UNIQUE (recipient_id, dedupe_key)
);
CREATE INDEX idx_notifications_recipient_created ON notifications (recipient_id, created_at DESC);

CREATE TABLE user_presence (
  user_id      TEXT   NOT NULL,
  status       TEXT   NOT NULL DEFAULT 'online',
  last_seen_at BIGINT NOT NULL,
  updated_at   BIGINT NOT NULL,
  CONSTRAINT user_presence_pkey PRIMARY KEY (user_id),
  CONSTRAINT user_presence_user_id_fkey FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT user_presence_status_check CHECK (status IN ('offline', 'online', 'ready_for_chat', 'busy'))
);
`);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
DROP TABLE user_presence;
DROP TABLE notifications;
DROP TABLE user_blocks;
DROP TABLE friendships;
DROP TABLE friend_requests;
`);
}
