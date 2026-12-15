/**
 * B3.1 – Tương tác trực tiếp giữa người dùng thật: Thử thách 3 phút và Tin nhắn.
 *
 * Chỉ THÊM bảng mới (không đổi bảng auth/xã hội). Mọi khóa ngoại tới users(id) đều ON DELETE CASCADE.
 * Thời hạn / trạng thái thử thách do Backend xác định (mọi mốc thời gian là mili-giây theo đồng hồ server).
 *
 *   challenge_invites   – lời mời trò chuyện 3 phút (data = bản ghi InstantChatInvite đầy đủ)
 *   challenge_cooldowns – thời gian chờ 5 phút sau khi bị từ chối / hết hạn, theo cặp (người gửi, người nhận)
 *   challenge_rooms     – phòng 3 phút (data = InstantChallengeRoom: tin nhắn trong phòng, quyết định kết nối…)
 *   icebreaker_cards    – thẻ câu hỏi mở lời gửi khi đối phương offline / bận
 *   safety_reports      – báo cáo an toàn
 *   direct_messages     – tin nhắn trực tiếp giữa bạn bè
 *   conversation_prefs  – ghim / xóa một phía / mốc đã đọc của từng người cho từng cuộc trò chuyện
 *   conversation_icebreakers – câu mở đầu của cuộc trò chuyện (theo cặp)
 *
 * DOWN xóa các bảng (MẤT DỮ LIỆU) – chỉ cho phép trên database kiểm thử (xem scripts/db-migrate.ts).
 */
import type { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
CREATE TABLE challenge_invites (
  id          TEXT   NOT NULL,
  sender_id   TEXT   NOT NULL,
  receiver_id TEXT   NOT NULL,
  status      TEXT   NOT NULL,
  created_at  BIGINT NOT NULL,
  expires_at  BIGINT NOT NULL,
  data        JSONB  NOT NULL,
  CONSTRAINT challenge_invites_pkey PRIMARY KEY (id),
  CONSTRAINT challenge_invites_sender_id_fkey FOREIGN KEY (sender_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT challenge_invites_receiver_id_fkey FOREIGN KEY (receiver_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT challenge_invites_status_check CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled', 'expired')),
  CONSTRAINT challenge_invites_not_self CHECK (sender_id <> receiver_id)
);
CREATE INDEX idx_challenge_invites_sender ON challenge_invites (sender_id, created_at DESC);
CREATE INDEX idx_challenge_invites_receiver ON challenge_invites (receiver_id, created_at DESC);

CREATE TABLE challenge_cooldowns (
  sender_id   TEXT   NOT NULL,
  receiver_id TEXT   NOT NULL,
  until_at    BIGINT NOT NULL,
  reason      TEXT   NOT NULL,
  CONSTRAINT challenge_cooldowns_pkey PRIMARY KEY (sender_id, receiver_id),
  CONSTRAINT challenge_cooldowns_sender_id_fkey FOREIGN KEY (sender_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT challenge_cooldowns_receiver_id_fkey FOREIGN KEY (receiver_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT challenge_cooldowns_reason_check CHECK (reason IN ('declined', 'expired'))
);

CREATE TABLE challenge_rooms (
  id         TEXT   NOT NULL,
  invite_id  TEXT   NOT NULL,
  user_a     TEXT   NOT NULL,
  user_b     TEXT   NOT NULL,
  status     TEXT   NOT NULL,
  started_at BIGINT NOT NULL,
  ends_at    BIGINT NOT NULL,
  data       JSONB  NOT NULL,
  CONSTRAINT challenge_rooms_pkey PRIMARY KEY (id),
  CONSTRAINT challenge_rooms_invite_id_key UNIQUE (invite_id),
  CONSTRAINT challenge_rooms_user_a_fkey FOREIGN KEY (user_a) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT challenge_rooms_user_b_fkey FOREIGN KEY (user_b) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT challenge_rooms_status_check CHECK (status IN ('active', 'ended'))
);
CREATE INDEX idx_challenge_rooms_user_a ON challenge_rooms (user_a, started_at DESC);
CREATE INDEX idx_challenge_rooms_user_b ON challenge_rooms (user_b, started_at DESC);

CREATE TABLE icebreaker_cards (
  id          TEXT   NOT NULL,
  sender_id   TEXT   NOT NULL,
  receiver_id TEXT   NOT NULL,
  status      TEXT   NOT NULL,
  created_at  BIGINT NOT NULL,
  data        JSONB  NOT NULL,
  CONSTRAINT icebreaker_cards_pkey PRIMARY KEY (id),
  CONSTRAINT icebreaker_cards_sender_id_fkey FOREIGN KEY (sender_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT icebreaker_cards_receiver_id_fkey FOREIGN KEY (receiver_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT icebreaker_cards_status_check CHECK (status IN ('sent', 'replied', 'dismissed'))
);
CREATE INDEX idx_icebreaker_cards_receiver ON icebreaker_cards (receiver_id, created_at DESC);
CREATE INDEX idx_icebreaker_cards_sender ON icebreaker_cards (sender_id, created_at DESC);

CREATE TABLE safety_reports (
  id          TEXT   NOT NULL,
  reporter_id TEXT   NOT NULL,
  target_id   TEXT   NOT NULL,
  created_at  BIGINT NOT NULL,
  data        JSONB  NOT NULL,
  CONSTRAINT safety_reports_pkey PRIMARY KEY (id),
  CONSTRAINT safety_reports_reporter_id_fkey FOREIGN KEY (reporter_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT safety_reports_target_id_fkey FOREIGN KEY (target_id) REFERENCES users (id) ON DELETE CASCADE
);
CREATE INDEX idx_safety_reports_target ON safety_reports (target_id);

CREATE TABLE direct_messages (
  id          TEXT   NOT NULL,
  pair_key    TEXT   NOT NULL,
  sender_id   TEXT   NOT NULL,
  receiver_id TEXT   NOT NULL,
  text        TEXT   NOT NULL,
  created_at  BIGINT NOT NULL,
  CONSTRAINT direct_messages_pkey PRIMARY KEY (id),
  CONSTRAINT direct_messages_sender_id_fkey FOREIGN KEY (sender_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT direct_messages_receiver_id_fkey FOREIGN KEY (receiver_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT direct_messages_not_self CHECK (sender_id <> receiver_id),
  CONSTRAINT direct_messages_text_length CHECK (char_length(text) BETWEEN 1 AND 2000)
);
CREATE INDEX idx_direct_messages_pair ON direct_messages (pair_key, created_at);
CREATE INDEX idx_direct_messages_sender ON direct_messages (sender_id);
CREATE INDEX idx_direct_messages_receiver ON direct_messages (receiver_id);

CREATE TABLE conversation_prefs (
  user_id           TEXT    NOT NULL,
  partner_id        TEXT    NOT NULL,
  pinned            BOOLEAN NOT NULL DEFAULT FALSE,
  pinned_at         BIGINT,
  deleted_before_at BIGINT,
  last_read_at      BIGINT  NOT NULL DEFAULT 0,
  CONSTRAINT conversation_prefs_pkey PRIMARY KEY (user_id, partner_id),
  CONSTRAINT conversation_prefs_user_id_fkey FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT conversation_prefs_partner_id_fkey FOREIGN KEY (partner_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE TABLE conversation_icebreakers (
  pair_key   TEXT   NOT NULL,
  text       TEXT   NOT NULL,
  created_at BIGINT NOT NULL,
  CONSTRAINT conversation_icebreakers_pkey PRIMARY KEY (pair_key)
);
`);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
DROP TABLE conversation_icebreakers;
DROP TABLE conversation_prefs;
DROP TABLE direct_messages;
DROP TABLE safety_reports;
DROP TABLE icebreaker_cards;
DROP TABLE challenge_rooms;
DROP TABLE challenge_cooldowns;
DROP TABLE challenge_invites;
`);
}
