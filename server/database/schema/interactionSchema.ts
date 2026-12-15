/**
 * Schema mong đợi của các bảng tương tác (migration 20261215150000000_interaction-foundation, B3.1).
 * Giá trị lấy từ catalog PostgreSQL thực tế sau khi migrate (pg_get_constraintdef / pg_indexes).
 */
import type { SchemaSpec } from '../schemaCheck.ts';

export const INTERACTION_TABLES = ["challenge_invites","challenge_cooldowns","challenge_rooms","icebreaker_cards","safety_reports","direct_messages","conversation_prefs","conversation_icebreakers"] as const;

export const INTERACTION_SCHEMA: SchemaSpec = {
  "challenge_invites": {
    "columns": {
      "id": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "sender_id": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "receiver_id": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "status": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "created_at": {
        "type": "bigint",
        "nullable": false,
        "default": null
      },
      "expires_at": {
        "type": "bigint",
        "nullable": false,
        "default": null
      },
      "data": {
        "type": "jsonb",
        "nullable": false,
        "default": null
      }
    },
    "constraints": {
      "challenge_invites_not_self": {
        "type": "c",
        "definition": "CHECK ((sender_id <> receiver_id))"
      },
      "challenge_invites_pkey": {
        "type": "p",
        "definition": "PRIMARY KEY (id)"
      },
      "challenge_invites_receiver_id_fkey": {
        "type": "f",
        "definition": "FOREIGN KEY (receiver_id) REFERENCES users(id) ON DELETE CASCADE"
      },
      "challenge_invites_sender_id_fkey": {
        "type": "f",
        "definition": "FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE"
      },
      "challenge_invites_status_check": {
        "type": "c",
        "definition": "CHECK ((status = ANY (ARRAY['pending'::text, 'accepted'::text, 'declined'::text, 'cancelled'::text, 'expired'::text])))"
      }
    },
    "indexes": {
      "challenge_invites_pkey": "CREATE UNIQUE INDEX challenge_invites_pkey ON challenge_invites USING btree (id)",
      "idx_challenge_invites_sender": "CREATE INDEX idx_challenge_invites_sender ON challenge_invites USING btree (sender_id, created_at DESC)",
      "idx_challenge_invites_receiver": "CREATE INDEX idx_challenge_invites_receiver ON challenge_invites USING btree (receiver_id, created_at DESC)"
    },
    "triggers": [],
  },
  "challenge_cooldowns": {
    "columns": {
      "sender_id": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "receiver_id": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "until_at": {
        "type": "bigint",
        "nullable": false,
        "default": null
      },
      "reason": {
        "type": "text",
        "nullable": false,
        "default": null
      }
    },
    "constraints": {
      "challenge_cooldowns_pkey": {
        "type": "p",
        "definition": "PRIMARY KEY (sender_id, receiver_id)"
      },
      "challenge_cooldowns_reason_check": {
        "type": "c",
        "definition": "CHECK ((reason = ANY (ARRAY['declined'::text, 'expired'::text])))"
      },
      "challenge_cooldowns_receiver_id_fkey": {
        "type": "f",
        "definition": "FOREIGN KEY (receiver_id) REFERENCES users(id) ON DELETE CASCADE"
      },
      "challenge_cooldowns_sender_id_fkey": {
        "type": "f",
        "definition": "FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE"
      }
    },
    "indexes": {
      "challenge_cooldowns_pkey": "CREATE UNIQUE INDEX challenge_cooldowns_pkey ON challenge_cooldowns USING btree (sender_id, receiver_id)"
    },
    "triggers": [],
  },
  "challenge_rooms": {
    "columns": {
      "id": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "invite_id": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "user_a": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "user_b": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "status": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "started_at": {
        "type": "bigint",
        "nullable": false,
        "default": null
      },
      "ends_at": {
        "type": "bigint",
        "nullable": false,
        "default": null
      },
      "data": {
        "type": "jsonb",
        "nullable": false,
        "default": null
      }
    },
    "constraints": {
      "challenge_rooms_invite_id_key": {
        "type": "u",
        "definition": "UNIQUE (invite_id)"
      },
      "challenge_rooms_pkey": {
        "type": "p",
        "definition": "PRIMARY KEY (id)"
      },
      "challenge_rooms_status_check": {
        "type": "c",
        "definition": "CHECK ((status = ANY (ARRAY['active'::text, 'ended'::text])))"
      },
      "challenge_rooms_user_a_fkey": {
        "type": "f",
        "definition": "FOREIGN KEY (user_a) REFERENCES users(id) ON DELETE CASCADE"
      },
      "challenge_rooms_user_b_fkey": {
        "type": "f",
        "definition": "FOREIGN KEY (user_b) REFERENCES users(id) ON DELETE CASCADE"
      }
    },
    "indexes": {
      "challenge_rooms_pkey": "CREATE UNIQUE INDEX challenge_rooms_pkey ON challenge_rooms USING btree (id)",
      "challenge_rooms_invite_id_key": "CREATE UNIQUE INDEX challenge_rooms_invite_id_key ON challenge_rooms USING btree (invite_id)",
      "idx_challenge_rooms_user_a": "CREATE INDEX idx_challenge_rooms_user_a ON challenge_rooms USING btree (user_a, started_at DESC)",
      "idx_challenge_rooms_user_b": "CREATE INDEX idx_challenge_rooms_user_b ON challenge_rooms USING btree (user_b, started_at DESC)"
    },
    "triggers": [],
  },
  "icebreaker_cards": {
    "columns": {
      "id": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "sender_id": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "receiver_id": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "status": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "created_at": {
        "type": "bigint",
        "nullable": false,
        "default": null
      },
      "data": {
        "type": "jsonb",
        "nullable": false,
        "default": null
      }
    },
    "constraints": {
      "icebreaker_cards_pkey": {
        "type": "p",
        "definition": "PRIMARY KEY (id)"
      },
      "icebreaker_cards_receiver_id_fkey": {
        "type": "f",
        "definition": "FOREIGN KEY (receiver_id) REFERENCES users(id) ON DELETE CASCADE"
      },
      "icebreaker_cards_sender_id_fkey": {
        "type": "f",
        "definition": "FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE"
      },
      "icebreaker_cards_status_check": {
        "type": "c",
        "definition": "CHECK ((status = ANY (ARRAY['sent'::text, 'replied'::text, 'dismissed'::text])))"
      }
    },
    "indexes": {
      "icebreaker_cards_pkey": "CREATE UNIQUE INDEX icebreaker_cards_pkey ON icebreaker_cards USING btree (id)",
      "idx_icebreaker_cards_receiver": "CREATE INDEX idx_icebreaker_cards_receiver ON icebreaker_cards USING btree (receiver_id, created_at DESC)",
      "idx_icebreaker_cards_sender": "CREATE INDEX idx_icebreaker_cards_sender ON icebreaker_cards USING btree (sender_id, created_at DESC)"
    },
    "triggers": [],
  },
  "safety_reports": {
    "columns": {
      "id": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "reporter_id": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "target_id": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "created_at": {
        "type": "bigint",
        "nullable": false,
        "default": null
      },
      "data": {
        "type": "jsonb",
        "nullable": false,
        "default": null
      }
    },
    "constraints": {
      "safety_reports_pkey": {
        "type": "p",
        "definition": "PRIMARY KEY (id)"
      },
      "safety_reports_reporter_id_fkey": {
        "type": "f",
        "definition": "FOREIGN KEY (reporter_id) REFERENCES users(id) ON DELETE CASCADE"
      },
      "safety_reports_target_id_fkey": {
        "type": "f",
        "definition": "FOREIGN KEY (target_id) REFERENCES users(id) ON DELETE CASCADE"
      }
    },
    "indexes": {
      "safety_reports_pkey": "CREATE UNIQUE INDEX safety_reports_pkey ON safety_reports USING btree (id)",
      "idx_safety_reports_target": "CREATE INDEX idx_safety_reports_target ON safety_reports USING btree (target_id)"
    },
    "triggers": [],
  },
  "direct_messages": {
    "columns": {
      "id": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "pair_key": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "sender_id": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "receiver_id": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "text": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "created_at": {
        "type": "bigint",
        "nullable": false,
        "default": null
      }
    },
    "constraints": {
      "direct_messages_not_self": {
        "type": "c",
        "definition": "CHECK ((sender_id <> receiver_id))"
      },
      "direct_messages_pkey": {
        "type": "p",
        "definition": "PRIMARY KEY (id)"
      },
      "direct_messages_receiver_id_fkey": {
        "type": "f",
        "definition": "FOREIGN KEY (receiver_id) REFERENCES users(id) ON DELETE CASCADE"
      },
      "direct_messages_sender_id_fkey": {
        "type": "f",
        "definition": "FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE"
      },
      "direct_messages_text_length": {
        "type": "c",
        "definition": "CHECK (((char_length(text) >= 1) AND (char_length(text) <= 2000)))"
      }
    },
    "indexes": {
      "direct_messages_pkey": "CREATE UNIQUE INDEX direct_messages_pkey ON direct_messages USING btree (id)",
      "idx_direct_messages_pair": "CREATE INDEX idx_direct_messages_pair ON direct_messages USING btree (pair_key, created_at)",
      "idx_direct_messages_sender": "CREATE INDEX idx_direct_messages_sender ON direct_messages USING btree (sender_id)",
      "idx_direct_messages_receiver": "CREATE INDEX idx_direct_messages_receiver ON direct_messages USING btree (receiver_id)"
    },
    "triggers": [],
  },
  "conversation_prefs": {
    "columns": {
      "user_id": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "partner_id": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "pinned": {
        "type": "boolean",
        "nullable": false,
        "default": "false"
      },
      "pinned_at": {
        "type": "bigint",
        "nullable": true,
        "default": null
      },
      "deleted_before_at": {
        "type": "bigint",
        "nullable": true,
        "default": null
      },
      "last_read_at": {
        "type": "bigint",
        "nullable": false,
        "default": "0"
      }
    },
    "constraints": {
      "conversation_prefs_partner_id_fkey": {
        "type": "f",
        "definition": "FOREIGN KEY (partner_id) REFERENCES users(id) ON DELETE CASCADE"
      },
      "conversation_prefs_pkey": {
        "type": "p",
        "definition": "PRIMARY KEY (user_id, partner_id)"
      },
      "conversation_prefs_user_id_fkey": {
        "type": "f",
        "definition": "FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE"
      }
    },
    "indexes": {
      "conversation_prefs_pkey": "CREATE UNIQUE INDEX conversation_prefs_pkey ON conversation_prefs USING btree (user_id, partner_id)"
    },
    "triggers": [],
  },
  "conversation_icebreakers": {
    "columns": {
      "pair_key": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "text": {
        "type": "text",
        "nullable": false,
        "default": null
      },
      "created_at": {
        "type": "bigint",
        "nullable": false,
        "default": null
      }
    },
    "constraints": {
      "conversation_icebreakers_pkey": {
        "type": "p",
        "definition": "PRIMARY KEY (pair_key)"
      }
    },
    "indexes": {
      "conversation_icebreakers_pkey": "CREATE UNIQUE INDEX conversation_icebreakers_pkey ON conversation_icebreakers USING btree (pair_key)"
    },
    "triggers": [],
  }
};
